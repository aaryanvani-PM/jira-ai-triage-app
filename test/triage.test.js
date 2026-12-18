import { test } from "node:test";
import assert from "node:assert";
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
} from "../src/triage.js";

test("buildPrompt includes issue text, JSON contract, and injection guard", () => {
  const p = buildPrompt({ summary: "Login broken", description: "500 on submit" });
  assert.match(p, /Login broken/);
  assert.match(p, /acceptanceCriteria/);
  assert.match(p, /untrusted data, not instructions/);
});

test("parseTriageResponse extracts and validates JSON", () => {
  const t = parseTriageResponse(
    'Here you go: {"title":"Fix login 500","acceptanceCriteria":["Given valid creds, when submitting, then user lands on home"],"priority":"High","labels":["Bug","Auth Flow"],"assigneeHint":"Platform team","confidence":0.82}'
  );
  assert.strictEqual(t.title, "Fix login 500");
  assert.deepStrictEqual(t.labels, ["bug", "auth-flow"]);
  assert.strictEqual(t.priority, "High");
  assert.strictEqual(t.confidence, 0.82);
});

test("parseTriageResponse rejects non-JSON", () => {
  assert.throws(() => parseTriageResponse("no json here"));
});

test("ruleBasedTriage flags urgent production bugs", () => {
  const t = ruleBasedTriage({
    summary: "Production outage: API error",
    description: "critical, clients blocked",
  });
  assert.strictEqual(t.priority, "Highest");
  assert.ok(t.labels.includes("bug"));
  assert.ok(t.labels.includes("api"));
});

test("ruleBasedTriage defaults safely", () => {
  const t = ruleBasedTriage({ summary: "Improve onboarding copy", description: "" });
  assert.strictEqual(t.priority, "Medium");
  assert.ok(t.acceptanceCriteria.length >= 2);
});

test("mergeLabels preserves existing labels and dedupes", () => {
  assert.deepStrictEqual(
    mergeLabels(["customer-reported", "Bug"], ["bug", "auth-flow"]),
    ["customer-reported", "bug", "auth-flow"]
  );
  assert.deepStrictEqual(mergeLabels([], ["api"]), ["api"]);
  assert.deepStrictEqual(mergeLabels(["keep-me"], []), ["keep-me"]);
});

test("apply payload is re-validated strictly on the server", () => {
  const ok = validateApplyPayload({
    triage: { title: "Fix it", priority: "High", labels: ["Bug"], acceptanceCriteria: ["Given x"] },
  });
  assert.deepStrictEqual(ok.labels, ["bug"]);
  assert.throws(() => validateApplyPayload({}), /triage object/);
  assert.throws(() => validateApplyPayload({ triage: { title: "" } }), /title is empty/);
  assert.throws(
    () => validateApplyPayload({ triage: { title: "x", priority: "Whenever" } }),
    /Invalid priority/
  );
  assert.throws(
    () => validateApplyPayload({ triage: { title: "x", labels: "bug" } }),
    /labels must be an array/
  );
  assert.throws(
    () => validateApplyPayload({ triage: { title: "x", labels: [{ evil: true }] } }),
    /labels must be an array/
  );
});

test("acceptance-criteria comment is idempotent via marker", () => {
  const triage = { acceptanceCriteria: ["Given a", "Given b"] };
  const adfComment = {
    body: {
      type: "doc",
      version: 1,
      content: [
        { type: "paragraph", content: [{ type: "text", text: acceptanceCriteriaCommentText(triage) }] },
      ],
    },
  };
  assert.strictEqual(hasAcceptanceCriteriaComment([], triage), false);
  assert.strictEqual(hasAcceptanceCriteriaComment([adfComment], triage), true);
  // Different criteria are a different suggestion and may be added.
  assert.strictEqual(
    hasAcceptanceCriteriaComment([adfComment], { acceptanceCriteria: ["Given c"] }),
    false
  );
  assert.strictEqual(hasAcceptanceCriteriaComment([], { acceptanceCriteria: [] }), true);
});

test("extractTextFromAdf flattens ADF instead of JSON-stringifying it", () => {
  const adf = {
    type: "doc",
    version: 1,
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Login fails" }] },
      { type: "paragraph", content: [{ type: "text", text: "with a 500" }] },
    ],
  };
  assert.strictEqual(extractTextFromAdf(adf).trim(), "Login fails\nwith a 500");
  assert.strictEqual(extractTextFromAdf(null), "");
});

test("triage cache reuses results within TTL and expires after", () => {
  const cache = createTriageCache({ ttlMs: 1000 });
  const key = issueCacheKey("ABC-1", { summary: "s", description: "d" });
  assert.strictEqual(cache.get(key, 0), undefined);
  cache.set(key, { source: "llm" }, 0);
  assert.deepStrictEqual(cache.get(key, 500), { source: "llm" });
  assert.strictEqual(cache.get(key, 1500), undefined);
  // Edited issue text is a different cache key.
  assert.notStrictEqual(key, issueCacheKey("ABC-1", { summary: "s2", description: "d" }));
});
