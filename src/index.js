import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import { buildPrompt, parseTriageResponse, ruleBasedTriage } from "./triage";

const resolver = new Resolver();

async function fetchIssue(issueKey) {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description`);
  if (!res.ok) throw new Error(`Jira read failed: ${res.status}`);
  const data = await res.json();
  return {
    summary: data.fields.summary || "",
    // ADF description flattened naively for the prototype.
    description: JSON.stringify(data.fields.description || ""),
  };
}

async function callLlm(prompt) {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) return null;
  const res = await api.fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-5",
      max_tokens: 800,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data?.content?.[0]?.text || null;
}

resolver.define("getTriage", async ({ context }) => {
  const issueKey = context.extension.issue.key;
  const issue = await fetchIssue(issueKey);
  try {
    const text = await callLlm(buildPrompt(issue));
    if (text) return { source: "llm", triage: parseTriageResponse(text) };
  } catch (e) {
    // fall through to rule-based triage; never break the issue view
  }
  return { source: "rules", triage: ruleBasedTriage(issue) };
});

resolver.define("applyTriage", async ({ payload, context }) => {
  const issueKey = context.extension.issue.key;
  const { triage } = payload;
  // One-click apply, only ever triggered by the user in the panel.
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fields: {
        summary: triage.title,
        labels: triage.labels,
        priority: { name: triage.priority },
      },
    }),
  });
  if (!res.ok) throw new Error(`Jira update failed: ${res.status}`);
  if (triage.acceptanceCriteria?.length) {
    await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        body: {
          type: "doc",
          version: 1,
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  text:
                    "Acceptance criteria (AI Triage):\n" +
                    triage.acceptanceCriteria.map((c) => `- ${c}`).join("\n"),
                },
              ],
            },
          ],
        },
      }),
    });
  }
  return { applied: true };
});

export const handler = resolver.getDefinitions();
