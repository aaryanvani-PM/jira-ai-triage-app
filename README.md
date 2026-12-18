# Jira AI Triage - Atlassian Forge App (Prototype)

A Jira Cloud app built on Atlassian Forge that turns a rough issue description into a structured, ready-to-work ticket: suggested title, acceptance criteria, assignee hint, priority, and labels. It productises the LLM-assisted JIRA workflow Aryan built at Silverpush (grounded in PRDs and historical tickets, adopted by multiple PMs, 80% faster ticket creation) as an installable Marketplace-style app.

Status: prototype scaffold. **Not deployed, not registered with Atlassian, and not published to the Atlassian Marketplace** — there is no app id in `manifest.yml` yet, because `forge register` requires the owner's Atlassian developer account. No usage figures claimed. The logic is unit-tested locally; the Forge wiring has not been exercised against a live Jira site.

## What it does
- Adds an issue panel in Jira Cloud ("AI Triage").
- **No LLM call on panel open.** Triage runs only when the user clicks "Generate triage suggestions", so viewing an issue costs nothing and sends no issue text anywhere. Repeat clicks for an unchanged issue within 10 minutes reuse a cached result (in-flight clicks are debounced); "Regenerate" forces a fresh call.
- On Generate, reads the current issue summary/description via the Jira REST API (Forge `requestJira`), flattens the ADF description to text, truncates it (6,000 chars) to bound cost/data exposure, and sends it to Anthropic with a structured prompt that treats issue text as untrusted data (prompt-injection guard). Returns JSON: title, acceptance criteria, priority, labels, assignee hint, and a single **overall** confidence score.
- Shows suggestions in the panel; the user applies them with one click (update summary, **merge** labels into the existing ones — never overwrite human-set labels — set priority, add acceptance criteria as a comment). Apply is idempotent: the comment carries a deterministic marker, so re-applying the same suggestion does not duplicate it. The server re-validates the apply payload strictly before writing. Nothing is written without user confirmation.
- Fallback rule-based triage (keyword scoring) when no LLM key is configured, so the app is demoable offline.

## Architecture
- `manifest.yml` - Forge app manifest: `jira:issuePanel` module, resolver function, permissions (`read:jira-work`, `write:jira-work`; external fetch allowlisted to `*.anthropic.com` only, matching the code). No storage scope — the app stores nothing.
- `package.json` - Forge dependencies declared (`@forge/api`, `@forge/resolver`, `@forge/react`, `@forge/bridge`, `react`); ESM throughout (`"type": "module"`), the format Forge templates use for resolver + UI Kit frontend.
- `src/index.js` - Forge resolver: `getTriage` (explicit-click only, cached/debounced) and `applyTriage` (server-side re-validation, label merge, idempotent comment) handlers.
- `src/triage.js` - pure triage logic (prompt building, response parsing/validation, rule-based fallback, label merge, idempotency marker, TTL cache). Unit-tested with plain Node, no Forge runtime needed.
- `src/frontend.jsx` - UI Kit panel component (Generate button first; no auto-run).
- `test/triage.test.js` - Node tests for parsing, validation, fallback scoring, label merge, idempotency, cache.

## Run locally (logic tests)
```
npm test   # 10 tests, plain Node, no Forge runtime or network needed
```

## Deploy to a Jira Cloud dev site
Requires Atlassian Forge CLI and a free Atlassian developer account:
```
npm install            # install declared Forge dependencies
npm install -g @forge/cli
forge login
forge register   # creates the app id in manifest.yml
forge deploy
forge install    # pick your Jira Cloud site
```
Set the LLM key as a Forge environment variable: `forge variables set LLM_API_KEY <key>`.

## Product decisions worth talking about in interviews
- Human-in-the-loop: suggestions only, one-click apply, never auto-write. Trust and auditability over automation.
- Structured JSON output with schema validation and a deterministic fallback; the app never breaks the issue view if the LLM fails.
- A single **overall** confidence score is shown for the whole suggestion (not per-field, and not calibrated — treat it as a rough signal, not a probability). Per-field confidence/editing is roadmap, not implemented.
- Permissions scoped to read/write Jira work items only, external fetch allowlisted to Anthropic only; no storage scope and no data retention in the app beyond a 10-minute in-memory result cache. Issue text (truncated) is sent to Anthropic only on an explicit Generate click, if a key is configured — set a spend cap on the Anthropic key, as the app has no per-user quota.
- Roadmap: historical-ticket grounding (RAG over resolved issues), assignee recommendation from ownership history, duplicate detection, admin settings page, Marketplace listing with privacy/security review.

## Resume bullet (use only after deploying to a dev site)
Built a prototype Atlassian Forge app for Jira Cloud that turns rough issue descriptions into structured tickets with suggested titles, acceptance criteria, priority, and labels, with one-click apply and a rule-based fallback when no LLM is configured.

## License
MIT — see [LICENSE](LICENSE).
