"use client";

import { useActionState, useRef, useState } from "react";
import { toTemplateName } from "@/lib/templateName";
import { createLibraryTemplate, type TemplateActionState } from "./actions";

const idle: TemplateActionState = { status: "idle" };
const NAME_VAR = "{{1}}";

export function NewTemplateForm({ clientCount }: { clientCount: number }) {
  const [state, action, pending] = useActionState(createLibraryTemplate, idle);
  const [label, setLabel] = useState("");
  const [body, setBody] = useState("");
  const [example, setExample] = useState("Maria");
  const [buttons, setButtons] = useState<string[]>(["", "", ""]);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const name = toTemplateName(label);
  const hasName = body.includes(NAME_VAR);
  const preview = body.replaceAll(NAME_VAR, example || "Maria");
  const filledButtons = buttons.map((b) => b.trim()).filter(Boolean);

  /** Puts {{1}} where the cursor is, once. */
  const insertName = () => {
    if (hasName) return;
    const el = textRef.current;
    const at = el?.selectionStart ?? body.length;
    const next = `${body.slice(0, at)}${NAME_VAR}${body.slice(at)}`;
    setBody(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + NAME_VAR.length, at + NAME_VAR.length);
    });
  };

  return (
    <form action={action} className="template-form">
      <div className="stack">
        <div className="row">
          <label className="field">
            <span>Nome do modelo</span>
            <input name="name" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Retorno depois de 2 dias" required />
            <small>{name ? <>Na Meta: <span className="code">{name}</span></> : "Só para vocês identificarem."}</small>
          </label>
          <label className="field">
            <span>Tipo</span>
            <select name="category" defaultValue="MARKETING">
              <option value="MARKETING">Marketing</option>
              <option value="UTILITY">Utilidade</option>
            </select>
            <small>Retornos e ofertas são Marketing. Na dúvida, deixe assim.</small>
          </label>
        </div>

        <label className="field">
          <span>Texto da mensagem</span>
          <textarea
            ref={textRef}
            name="body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={5}
            maxLength={1024}
            placeholder="Oi, {{1}}! Passando para saber se ainda posso te ajudar. Se preferir não receber mais mensagens, responda SAIR."
            required
          />
          <small className="field-foot">
            <span>
              <button type="button" className="linklike" onClick={insertName} disabled={hasName}>
                {hasName ? "Nome do lead incluído" : "Inserir nome do lead"}
              </button>
              {" · "}aparece como {NAME_VAR} e é trocado pelo primeiro nome de cada lead.
            </span>
            <span className="num">{body.length}/1024</span>
          </small>
        </label>

        {hasName && (
          <label className="field">
            <span>Nome de exemplo para a Meta</span>
            <input name="example" value={example} onChange={(e) => setExample(e.target.value)} required />
            <small>A Meta pede um exemplo para aprovar.</small>
          </label>
        )}

        <div className="field">
          <span>Botões de resposta (opcional, até 3)</span>
          <div className="row">
            {buttons.map((b, i) => (
              <input
                key={i}
                value={b}
                maxLength={25}
                onChange={(e) => setButtons((bs) => bs.map((x, j) => (j === i ? e.target.value : x)))}
                placeholder={["Tenho interesse", "Agora não", "Outro botão"][i]}
                aria-label={`Botão ${i + 1}`}
              />
            ))}
          </div>
        </div>
        <input type="hidden" name="buttons" value={filledButtons.join("\n")} />

        {state.status === "error" && <p className="error" role="alert">{state.message}</p>}
        {state.status === "done" && <p className="notice" role="status">{state.message}</p>}
        <div className="form-foot">
          <button type="submit" className="button primary" disabled={pending} aria-busy={pending}>
            {pending ? "Enviando para a Meta…" : "Salvar e enviar para aprovação"}
          </button>
          <span className="small">
            {clientCount > 0
              ? `Vai para os ${clientCount} ${clientCount === 1 ? "cliente conectado" : "clientes conectados"} e para os que conectarem depois.`
              : "Vai para cada cliente quando o WhatsApp dele for conectado."}
          </span>
        </div>
      </div>

      <aside className="wa-preview" aria-label="Prévia">
        <span className="small">Como o lead recebe</span>
        <div className="wa-screen">
          {body ? (
            <div className="wa-bubble">
              <p>{preview}</p>
              {filledButtons.length > 0 && (
                <div className="wa-buttons">
                  {filledButtons.map((b, i) => <span key={i}>{b}</span>)}
                </div>
              )}
            </div>
          ) : (
            <p className="small wa-empty">A mensagem aparece aqui enquanto você escreve.</p>
          )}
        </div>
      </aside>
    </form>
  );
}
