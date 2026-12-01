"use client";

import { useActionState } from "react";
import { createDemoTemplate, createMissingTemplates, type TemplateActionState } from "./actions";

const idle: TemplateActionState = { status: "idle" };

export function TemplateButtons() {
  const [missing, runMissing, missingPending] = useActionState(createMissingTemplates, idle);
  const [demo, runDemo, demoPending] = useActionState(createDemoTemplate, idle);
  const last = demoPending || missingPending ? null : demo.status !== "idle" ? demo : missing;

  return (
    <div className="stack">
      <div className="actions">
        <form action={runMissing}>
          <button className="button secondary small-button" disabled={missingPending}>
            {missingPending ? "Criando…" : "Criar modelos que faltam"}
          </button>
        </form>
        <form action={runDemo}>
          <button className="linklike small" disabled={demoPending}>
            {demoPending ? "Criando…" : "Criar modelo de demonstração"}
          </button>
        </form>
      </div>
      {last && last.status !== "idle" && (
        <p className={last.status === "error" ? "error" : "small"} role="status">
          {last.message}
        </p>
      )}
    </div>
  );
}
