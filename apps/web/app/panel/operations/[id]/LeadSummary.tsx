"use client";

import { useRef } from "react";

/** "Procura: sofá · Ambiente: sala · Motivo: dados completos" → rows + reason. */
function parseSummary(summary: string) {
  const rows: { label: string; value: string }[] = [];
  let reason: string | null = null;
  for (const part of summary.split(" · ")) {
    const at = part.indexOf(":");
    const label = at > 0 ? part.slice(0, at).trim() : "";
    const value = at > 0 ? part.slice(at + 1).trim() : part.trim();
    if (!value) continue;
    if (label === "Motivo") reason = value;
    else rows.push({ label: label || "Nota", value });
  }
  return { rows, reason };
}

/** A short "Ver resumo" link that opens what the AI collected in a modal. */
export function LeadSummary({ name, label, summary }: { name: string; label: string | null; summary: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { rows, reason } = parseSummary(summary);

  return (
    <>
      <button type="button" className="linklike small" onClick={() => dialog.current?.showModal()}>
        Ver resumo da IA
      </button>
      <dialog
        ref={dialog}
        className="modal"
        aria-labelledby={`summary-${name}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="modal-body">
          <header className="modal-head">
            <div>
              <h2 id={`summary-${name}`}>Resumo da IA</h2>
              <p className="small">{name}{label ? ` · ${label}` : ""}</p>
            </div>
            <button type="button" className="linklike" aria-label="Fechar" onClick={() => dialog.current?.close()}>
              Fechar
            </button>
          </header>
          {rows.length > 0 ? (
            <dl className="summary-list">
              {rows.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="muted">A IA não coletou dados nesta conversa.</p>
          )}
          {reason && <p className="small">Passou para o atendimento porque: {reason}</p>}
        </div>
      </dialog>
    </>
  );
}
