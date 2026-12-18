import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Text,
  Button,
  Stack,
  Badge,
  SectionMessage,
} from "@forge/react";
import { invoke } from "@forge/bridge";

const App = () => {
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    invoke("getTriage")
      .then((res) => setState({ loading: false, ...res }))
      .catch((e) => setState({ loading: false, error: String(e) }));
  }, []);

  if (state.loading) return <Text>Triaging this issue...</Text>;
  if (state.error)
    return (
      <SectionMessage appearance="error">
        <Text>AI Triage could not load: {state.error}</Text>
      </SectionMessage>
    );

  const t = state.triage;
  return (
    <Stack space="space.100">
      <Text>
        <Badge>{state.source === "llm" ? "LLM" : "Rule-based fallback"}</Badge>{" "}
        Confidence {Math.round(t.confidence * 100)}%
      </Text>
      <Text>Suggested title: {t.title}</Text>
      <Text>Priority: {t.priority}</Text>
      <Text>Labels: {t.labels.join(", ") || "none"}</Text>
      {t.assigneeHint ? <Text>Assignee hint: {t.assigneeHint}</Text> : null}
      <Text>Acceptance criteria:</Text>
      {t.acceptanceCriteria.map((c, i) => (
        <Text key={i}>- {c}</Text>
      ))}
      <Button
        appearance="primary"
        onClick={() =>
          invoke("applyTriage", { triage: t }).then(() =>
            setState({ ...state, applied: true })
          )
        }
      >
        {state.applied ? "Applied" : "Apply suggestions"}
      </Button>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
