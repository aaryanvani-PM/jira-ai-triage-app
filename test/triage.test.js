const { test } = require("node:test");
const assert = require("node:assert");
const {
  buildPrompt,
  parseTriageResponse,
  ruleBasedTriage,
} = require("../src/triage");

test("buildPrompt includes issue text and JSON contract", () => {
  const p = buildPrompt({ summary: "Login broken", description: "500 on submit" });
  assert.match(p, /Login broken/);
  assert.match(p, /acceptanceCriteria/);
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
