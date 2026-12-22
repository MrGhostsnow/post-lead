"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { askHelp, type HelpTurn } from "./actions";

const STARTERS = [
  "Como conecto o WhatsApp de um cliente?",
  "Como configuro a IA de atendimento?",
  "Como leio a nota da avaliação?",
  "Como crio uma campanha?",
];

/** "Ajuda" button fixed in the corner; opens a small chat that answers how to use the panel. */
export function HelpChat() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<HelpTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [turns, pending]);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const send = (text: string) => {
    const question = text.trim();
    if (!question || pending) return;
    const next: HelpTurn[] = [...turns, { role: "user", text: question }];
    setTurns(next);
    setDraft("");
    setError(null);
    start(async () => {
      const answer = await askHelp({ turns: next, path });
      if (answer.ok) setTurns((t) => [...t, { role: "assistant", text: answer.text }]);
      else setError(answer.message);
    });
  };

  return (
    <>
      <button
        type="button"
        className={`help-fab${open ? " is-open" : ""}`}
        aria-expanded={open}
        aria-controls="help-chat"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Fechar ajuda" : "Ajuda"}
      </button>

      {open && (
        <section id="help-chat" className="help-chat" role="dialog" aria-label="Ajuda do Post Lead">
          <header className="help-head">
            <div>
              <strong>Ajuda</strong>
              <span className="small">Dúvidas sobre como usar o painel</span>
            </div>
            {turns.length > 0 && (
              <button type="button" className="linklike small" onClick={() => { setTurns([]); setError(null); }} disabled={pending}>
                Nova conversa
              </button>
            )}
          </header>

          <div className="help-log" ref={log} aria-live="polite">
            {turns.length === 0 && (
              <div className="help-empty">
                <p className="small">Pergunte como fazer algo no painel. Algumas ideias:</p>
                <div className="help-starters">
                  {STARTERS.map((q) => (
                    <button key={q} type="button" className="help-starter" onClick={() => send(q)}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t, i) => (
              <p key={i} className={`help-msg ${t.role === "user" ? "is-user" : "is-bot"}`}>
                {t.text}
              </p>
            ))}
            {pending && <p className="help-msg is-bot is-typing" aria-label="Respondendo">Pensando…</p>}
            {error && <p className="help-error small">{error}</p>}
          </div>

          <form
            className="help-form"
            onSubmit={(e) => {
              e.preventDefault();
              send(draft);
            }}
          >
            <textarea
              ref={input}
              rows={1}
              value={draft}
              maxLength={1500}
              placeholder="Escreva sua dúvida"
              aria-label="Sua dúvida"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(draft);
                }
              }}
            />
            <button type="submit" className="button" disabled={pending || !draft.trim()}>
              Enviar
            </button>
          </form>
          <p className="help-note">Respostas geradas por IA a partir do guia do painel. Ela não vê os dados dos clientes.</p>
        </section>
      )}
    </>
  );
}
