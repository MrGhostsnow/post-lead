"use client";

import { useActionState } from "react";
import { createDemoTemplate, createMissingTemplates, syncAllClients, type TemplateActionState } from "./actions";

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
            {missingPending ? "Criando…" : "Criar os que faltam na conta da agência"}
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

/** Re-submits the library and the system's lead templates to every connected client. */
export function SyncClientsButton() {
  const [state, run, pending] = useActionState(syncAllClients, idle);
  return (
    <form action={run} className="sync-clients">
      <button className="linklike small" disabled={pending}>{pending ? "Enviando…" : "Reenviar o que falta aos clientes"}</button>
      {state.status !== "idle" && <span className={state.status === "error" ? "error" : "small"}>{state.message}</span>}
    </form>
  );
}
