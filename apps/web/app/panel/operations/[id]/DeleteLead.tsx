"use client";

import { useState, useTransition } from "react";
import { deleteLead } from "./actions";

/** Two-step delete: the first click asks, the second deletes. */
export function DeleteLead({ operationId, leadId, name }: { operationId: string; leadId: string; name: string }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();

  if (!confirming) {
    return (
      <button type="button" className="linklike small row-action" onClick={() => setConfirming(true)}>
        Excluir
      </button>
    );
  }
  return (
    <span className="confirm-delete">
      <span className="small">Excluir {name} e o histórico?</span>
      <button
        type="button"
        className="linklike small danger"
        disabled={pending}
        onClick={() => start(() => deleteLead(operationId, leadId))}
      >
        {pending ? "Excluindo…" : "Sim, excluir"}
      </button>
      <button type="button" className="linklike small" onClick={() => setConfirming(false)} disabled={pending}>
        Cancelar
      </button>
    </span>
  );
}
