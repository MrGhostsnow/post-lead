"use client";

import { useActionState } from "react";
import { createCampaignAction, type CreateState } from "../actions";

type Hidden = { name: string; template: string; origin: string; days: string; dailyLimit: string; stages: string[] };

/** Sends exactly the filters shown in the summary; editing the filters needs "Atualizar público" first. */
export function ConfirmCampaign({
  operationId,
  hidden,
  templateName,
  eligible,
  cost,
  changed,
}: {
  operationId: string;
  hidden: Hidden;
  templateName: string;
  eligible: number;
  cost: string;
  changed: boolean;
}) {
  const [state, action, pending] = useActionState(createCampaignAction.bind(null, operationId) as (s: CreateState, f: FormData) => Promise<CreateState>, {
    error: null,
  });
  return (
    <form action={action} className="stack">
      {Object.entries(hidden).map(([key, value]) =>
        Array.isArray(value) ? value.map((v) => <input key={`${key}-${v}`} type="hidden" name={key} value={v} />) : <input key={key} type="hidden" name={key} value={value} />,
      )}
      {changed && <p className="notice small">O modelo escolhido não está disponível; será usado “{templateName}”.</p>}
      {!hidden.name && <p className="small">Dê um nome à campanha e clique em “Atualizar público”.</p>}
      <label className="confirm-check">
        <input type="checkbox" name="confirm" required disabled={eligible === 0} />
        <span>
          Conferi o público. Enviar “{templateName}” para {eligible} {eligible === 1 ? "lead" : "leads"}, com custo estimado de {cost} na
          conta da Meta do cliente.
        </span>
      </label>
      {state.error && <p className="error">{state.error}</p>}
      <div>
        <button className="button primary" type="submit" disabled={pending || eligible === 0 || !hidden.name} aria-busy={pending}>
          {pending ? "Criando…" : "Criar e começar a enviar"}
        </button>
      </div>
    </form>
  );
}
