"use client";

import { useState, useTransition } from "react";
import { reviewNow, type ReviewState } from "./actions";

export function ReviewButton({ operationId, leadId, again = false }: { operationId: string; leadId: string; again?: boolean }) {
  const [state, setState] = useState<ReviewState>({ status: "idle" });
  const [pending, start] = useTransition();
  return (
    <span className="review-button">
      <button
        type="button"
        className={again ? "linklike small" : "button secondary small-button"}
        disabled={pending}
        aria-busy={pending}
        onClick={() => start(async () => setState(await reviewNow(operationId, leadId)))}
      >
        {pending ? "Avaliando…" : again ? "Avaliar de novo" : "Avaliar agora"}
      </button>
      {state.status === "error" && <span className="error small">{state.message}</span>}
    </span>
  );
}
