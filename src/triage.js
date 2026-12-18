// Pure triage logic: prompt building, LLM response parsing/validation,
// and a deterministic rule-based fallback. No Forge imports, so it is
// unit-testable with plain Node.

const PRIORITIES = ["Highest", "High", "Medium", "Low", "Lowest"];

function buildPrompt(issue) {
  return [
    "You are a product manager triaging a Jira issue.",
    "Given the rough issue text below, return ONLY valid JSON with keys:",
    "title (string, imperative, under 80 chars),",
    "acceptanceCriteria (array of 2-5 strings, Given/When/Then style),",
    "priority (one of Highest, High, Medium, Low, Lowest),",
    "labels (array of 1-4 lowercase hyphenated strings),",
    "assigneeHint (string, team or role, or empty string),",
    "confidence (number 0-1).",
    "",
    `Summary: ${issue.summary || ""}`,
    `Description: ${issue.description || ""}`,
  ].join("\n");
}

function parseTriageResponse(text) {
  if (typeof text !== "string") throw new Error("LLM response is not text");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("No JSON object in LLM response");
  }
  const raw = JSON.parse(text.slice(start, end + 1));
  return validateTriage(raw);
}

function validateTriage(raw) {
  if (!raw || typeof raw !== "object") throw new Error("Triage is not an object");
  const title = String(raw.title || "").trim().slice(0, 80);
  if (!title) throw new Error("Triage title is empty");
  const acceptanceCriteria = (Array.isArray(raw.acceptanceCriteria)
    ? raw.acceptanceCriteria
    : []
  )
    .map((s) => String(s).trim())
    .filter(Boolean)
    .slice(0, 5);
  const priority = PRIORITIES.includes(raw.priority) ? raw.priority : "Medium";
  const labels = (Array.isArray(raw.labels) ? raw.labels : [])
    .map((s) => String(s).toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-"))
    .filter(Boolean)
    .slice(0, 4);
  const assigneeHint = String(raw.assigneeHint || "").trim();
  let confidence = Number(raw.confidence);
  if (!Number.isFinite(confidence)) confidence = 0.5;
  confidence = Math.min(1, Math.max(0, confidence));
  return { title, acceptanceCriteria, priority, labels, assigneeHint, confidence };
}

// Deterministic fallback used when no LLM is configured or the call fails.
function ruleBasedTriage(issue) {
  const text = `${issue.summary || ""} ${issue.description || ""}`.toLowerCase();
  const labels = [];
  if (/\b(bug|broken|error|crash|fails?|failure)\b/.test(text)) labels.push("bug");
  if (/\b(api|endpoint|integration|webhook)\b/.test(text)) labels.push("api");
  if (/\b(ui|screen|button|layout|design)\b/.test(text)) labels.push("frontend");
  if (/\b(slow|latency|performance|timeout)\b/.test(text)) labels.push("performance");
  if (labels.length === 0) labels.push("triage");

  let priority = "Medium";
  if (/\b(urgent|critical|outage|down|blocker|production)\b/.test(text)) {
    priority = "Highest";
  } else if (/\b(important|deadline|client|customer)\b/.test(text)) {
    priority = "High";
  } else if (/\b(nice to have|minor|cosmetic|typo)\b/.test(text)) {
    priority = "Low";
  }

  const summary = String(issue.summary || "Untitled issue").trim();
  return {
    title: summary.slice(0, 80),
    acceptanceCriteria: [
      "Given the reported issue, when the fix is applied, then the expected behaviour is restored.",
      "Given the change, when regression tests run, then no existing workflow breaks.",
    ],
    priority,
    labels,
    assigneeHint: "",
    confidence: 0.4,
  };
}

module.exports = { buildPrompt, parseTriageResponse, validateTriage, ruleBasedTriage, PRIORITIES };
