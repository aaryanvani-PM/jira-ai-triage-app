import React, { useState } from "react";
import ForgeReconciler, {
  Text,
  Button,
  Stack,
  Badge,
  SectionMessage,
} from "@forge/react";
import { invoke } from "@forge/bridge";

const App = () => {
  // No LLM call on panel open: triage runs only when the user explicitly
  // clicks Generate, so merely viewing an issue costs nothing and sends
  // no issue text to the LLM provider.
  const [state, setState] = useState({ phase: "idle" });

  const generate = (force = false) => {
    setState({ phase: "loading" });
    invoke("getTriage", { force })
      .then((res) => setState({ phase: "ready", ...res }))
      .catch((e) => setState({ phase: "error", error: String(e) }));
  };

  if (state.phase === "idle") {
    return (
      <Stack space="space.100">
        <Text>
          Generate a structured triage suggestion (title, acceptance criteria,
          priority, labels) for this issue. Nothing is sent to the LLM provider
          until you click, and nothing is written to the issue without your
          confirmation.
        </Text>
        <Button appearance="primary" onClick={() => generate(false)}>
          Generate triage suggestions
        </Button>
      </Stack>
    );
  }
  if (state.phase === "loading") return <Text>Triaging this issue...</Text>;
  if (state.phase === "error")
    return (
      <Stack space="space.100">
        <SectionMessage appearance="error">
          <Text>AI Triage could not load: {state.error}</Text>
        </SectionMessage>
        <Button onClick={() => generate(false)}>Try again</Button>
      </Stack>
    );

  const t = state.triage;
  const apply = () => {
    setState({ ...state, applying: true });
    invoke("applyTriage", { triage: t })
      .then((res) => setState({ ...state, applying: false, applied: true, commentAdded: res.commentAdded }))
      .catch((e) => setState({ ...state, applying: false, applyError: String(e) }));
  };

  return (
    <Stack space="space.100">
      <Text>
        <Badge>{state.source === "llm" ? "LLM" : "Rule-based fallback"}</Badge>{" "}
        Overall confidence {Math.round(t.confidence * 100)}%
        {state.cached ? " (cached result — Regenerate to re-run)" : ""}
      </Text>
      <Text>Suggested title: {t.title}</Text>
      <Text>Priority: {t.priority}</Text>
      <Text>Labels to add (existing labels are kept): {t.labels.join(", ") || "none"}</Text>
      {t.assigneeHint ? <Text>Assignee hint: {t.assigneeHint}</Text> : null}
      <Text>Acceptance criteria:</Text>
      {t.acceptanceCriteria.map((c, i) => (
        <Text key={i}>- {c}</Text>
      ))}
      {state.applyError ? (
        <SectionMessage appearance="error">
          <Text>Apply failed: {state.applyError}</Text>
        </SectionMessage>
      ) : null}
      {state.applied ? (
        <Text>
          Applied{state.commentAdded ? " (acceptance criteria added as a comment)" : " (comment already present, not duplicated)"}.
        </Text>
      ) : (
        <Button appearance="primary" isDisabled={state.applying} onClick={apply}>
          {state.applying ? "Applying..." : "Apply suggestions"}
        </Button>
      )}
      <Button onClick={() => generate(true)}>Regenerate</Button>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
