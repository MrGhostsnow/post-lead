"use client";

import { useState } from "react";

export type TemplateOption = { name: string; label: string; preview: string };
type Unit = "min" | "h" | "d";
type Step = { amount: string; unit: Unit; template: string };

const FACTOR: Record<Unit, number> = { min: 1, h: 60, d: 1440 };

function toStep(minutes: number, template: string): Step {
  if (minutes % 1440 === 0) return { amount: String(minutes / 1440), unit: "d", template };
  if (minutes % 60 === 0) return { amount: String(minutes / 60), unit: "h", template };
  return { amount: String(minutes), unit: "min", template };
}

/** Parses the stored "minutes template_name" lines. */
function parse(value: string): Step[] {
  return value
    .split("\n")
    .map((l) => l.trim().match(/^(\d+)\s+([a-z0-9_]+)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => toStep(Number(m[1]), m[2]!));
}

/** Follow-ups as rows: "after [2] [hours], send [template]". Submits the same text format as before. */
export function FollowUpsField({ initial, options }: { initial: string; options: TemplateOption[] }) {
  const [steps, setSteps] = useState<Step[]>(() => parse(initial));
  const update = (i: number, patch: Partial<Step>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const serialized = steps
    .filter((s) => Number(s.amount) > 0 && s.template)
    .map((s) => `${Number(s.amount) * FACTOR[s.unit]} ${s.template}`)
    .join("\n");
  const known = new Set(options.map((o) => o.name));

  return (
    <div className="field">
      <span>Retornos para quem parou de responder</span>
      <input type="hidden" name="followUps" value={serialized} />
      {steps.length === 0 && <p className="small">Nenhum retorno: o lead que parar de responder não recebe mensagem automática.</p>}
      <ol className="followups">
        {steps.map((s, i) => (
          <li key={i}>
            <span className="small">Depois de</span>
            <input
              type="number"
              min={1}
              value={s.amount}
              onChange={(e) => update(i, { amount: e.target.value })}
              aria-label={`Tempo do retorno ${i + 1}`}
              className="followup-amount"
            />
            <select value={s.unit} onChange={(e) => update(i, { unit: e.target.value as Unit })} aria-label="Unidade" className="followup-unit">
              <option value="min">minutos</option>
              <option value="h">horas</option>
              <option value="d">dias</option>
            </select>
            <span className="small">enviar</span>
            <select value={s.template} onChange={(e) => update(i, { template: e.target.value })} aria-label={`Modelo do retorno ${i + 1}`}>
              {!known.has(s.template) && <option value={s.template}>{s.template}</option>}
              {options.map((o) => (
                <option key={o.name} value={o.name}>{o.label}</option>
              ))}
            </select>
            <button type="button" className="linklike small" onClick={() => setSteps((x) => x.filter((_, j) => j !== i))}>
              Remover
            </button>
            {options.find((o) => o.name === s.template) && (
              <p className="followup-preview">“{options.find((o) => o.name === s.template)!.preview}”</p>
            )}
          </li>
        ))}
      </ol>
      <div>
        <button
          type="button"
          className="button secondary small-button"
          onClick={() => setSteps((s) => [...s, { amount: s.length ? "1" : "1", unit: s.length ? "d" : "h", template: options[0]?.name ?? "" }])}
        >
          Adicionar retorno
        </button>
      </div>
      <small>Contado a partir da primeira resposta. Para se o lead responder ou alguém da equipe falar com ele.</small>
    </div>
  );
}
