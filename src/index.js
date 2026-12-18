import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import {
  acceptanceCriteriaCommentText,
  buildPrompt,
  createTriageCache,
  extractTextFromAdf,
  hasAcceptanceCriteriaComment,
  issueCacheKey,
  mergeLabels,
  parseTriageResponse,
  ruleBasedTriage,
  validateApplyPayload,
} from "./triage.js";

const resolver = new Resolver();

// Warm-container cache: repeat "Generate" clicks for an unchanged issue
// within 10 minutes reuse the result instead of another paid LLM call.
// The panel never calls getTriage on open — only on explicit button click.
const cache = createTriageCache({ ttlMs: 10 * 60_000 });
const inFlight = new Map();

async function fetchIssue(issueKey) {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels`);
  if (!res.ok) throw new Error(`Jira read failed: ${res.status}`);
  const data = await res.json();
  return {
    summary: data.fields.summary || "",
    description: extractTextFromAdf(data.fields.description).trim(),
    labels: data.fields.labels || [],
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

async function triageIssue(issueKey, issue) {
  try {
    const text = await callLlm(buildPrompt(issue));
    if (text) return { source: "llm", triage: parseTriageResponse(text) };
  } catch (e) {
    // fall through to rule-based triage; never break the issue view
  }
  return { source: "rules", triage: ruleBasedTriage(issue) };
}

resolver.define("getTriage", async ({ payload, context }) => {
  const issueKey = context.extension.issue.key;
  const issue = await fetchIssue(issueKey);
  const key = issueCacheKey(issueKey, issue);
  if (!payload?.force) {
    const cached = cache.get(key);
    if (cached) return { ...cached, cached: true };
    if (inFlight.has(key)) return inFlight.get(key); // debounce double-clicks
  }
  const promise = triageIssue(issueKey, issue)
    .then((result) => { cache.set(key, result); return result; })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
});

resolver.define("applyTriage", async ({ payload, context }) => {
  const issueKey = context.extension.issue.key;
  // Re-validate on the server: never trust the client payload as-is.
  const triage = validateApplyPayload(payload);

  // Non-destructive: merge suggested labels into the issue's current
  // labels instead of overwriting labels a human already set.
  const current = await fetchIssue(issueKey);
  const labels = mergeLabels(current.labels, triage.labels);

  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fields: {
        summary: triage.title,
        labels,
        priority: { name: triage.priority },
      },
    }),
  });
  if (!res.ok) throw new Error(`Jira update failed: ${res.status}`);

  // Idempotent: skip the comment if this exact suggestion was already
  // applied (marker check), so re-clicking Apply adds no duplicates.
  let commentAdded = false;
  if (triage.acceptanceCriteria.length) {
    const commentsRes = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueKey}/comment?maxResults=100`);
    const comments = commentsRes.ok ? (await commentsRes.json()).comments : [];
    if (!hasAcceptanceCriteriaComment(comments, triage)) {
      const commentRes = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          body: {
            type: "doc",
            version: 1,
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: acceptanceCriteriaCommentText(triage) }],
              },
            ],
          },
        }),
      });
      if (!commentRes.ok) {
        throw new Error(
          `Issue fields were updated, but adding the acceptance-criteria comment failed: ${commentRes.status}`
        );
      }
      commentAdded = true;
    }
  }
  return { applied: true, commentAdded, labels };
});

export const handler = resolver.getDefinitions();
