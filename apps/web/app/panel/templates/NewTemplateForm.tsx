"use client";

import { useActionState, useMemo, useState } from "react";
import { toTemplateName } from "@/lib/templateName";
import { createCustomTemplate, type TemplateActionState } from "./actions";

export type AccountOption = { id: string; label: string; kind: "agency" | "client" };

const idle: TemplateActionState = { status: "idle" };

export function NewTemplateForm({ accounts, defaultAccount }: { accounts: AccountOption[]; defaultAccount: string }) {
  const [state, action, pending] = useActionState(createCustomTemplate, idle);
  const [account, setAccount] = useState(defaultAccount);
  const [label, setLabel] = useState("");
  const [body, setBody] = useState("");
  const [examples, setExamples] = useState<string[]>([]);
  const [buttons, setButtons] = useState<string[]>(["", "", ""]);

  const varCount = useMemo(() => new Set([...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1])).size, [body]);
  const name = toTemplateName(label);
  const kind = accounts.find((a) => a.id === account)?.kind;
  const preview = body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => examples[Number(n) - 1] || `{{${n}}}`);
  const filledButtons = buttons.map((b) => b.trim()).filter(Boolean);

  const addVariable = () => setBody((b) => `${b}${b && !b.endsWith(" ") ? " " : ""}{{${varCount + 1}}}`);

  return (
    <form action={action} className="template-form">
      <div className="stack">
        <label className="field">
          <span>Conta do WhatsApp</span>
          <select name="account" value={account} onChange={(e) => setAccount(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </select>
          <small>
            {kind === "agency"
              ? "Sai do número do Post Lead, para o dono ou a equipe do cliente."
              : "Sai do número do cliente, para os leads dele (por exemplo, um retorno para quem parou de responder)."}
          </small>
        </label>

        <div className="row">
          <label className="field">
            <span>Nome do modelo</span>
            <input name="name" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Retorno depois de 2 dias" required />
            {name && <small>Na Meta: <span className="code">{name}</span></small>}
          </label>
          <label className="field">
            <span>Tipo</span>
            <select name="category" defaultValue="MARKETING">
              <option value="MARKETING">Marketing (retornos, ofertas, lembretes)</option>
              <option value="UTILITY">Utilidade (confirmação de algo que a pessoa pediu)</option>
            </select>
            <small>Na dúvida, Marketing. A Meta reclassifica se discordar.</small>
          </label>
        </div>

        <label className="field">
          <span>Texto da mensagem</span>
          <textarea
            name="body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={5}
            maxLength={1024}
            placeholder="Oi, {{1}}! Passando para saber se ainda posso te ajudar. Se preferir não receber mais mensagens, responda SAIR."
            required
          />
          <small>
            Use {"{{1}}"}, {"{{2}}"}… onde entra algo que muda a cada envio, como o nome.{" "}
            <button type="button" className="linklike" onClick={addVariable}>Inserir variável</button>
            {" · "}{body.length}/1024
          </small>
        </label>

        {varCount > 0 && (
          <fieldset className="examples">
            <legend>Exemplos para a Meta</legend>
            <p className="small">A Meta pede um exemplo de cada variável para aprovar.</p>
            <div className="row">
              {Array.from({ length: varCount }, (_, i) => (
                <label key={i} className="field">
                  <span>{`{{${i + 1}}}`}</span>
                  <input
                    value={examples[i] ?? ""}
                    onChange={(e) => setExamples((ex) => Object.assign([...ex], { [i]: e.target.value }))}
                    placeholder={i === 0 ? "Maria" : "exemplo"}
                    required
                  />
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <input type="hidden" name="examples" value={examples.slice(0, varCount).join("\n")} />

        <div className="field">
          <span>Botões de resposta (opcional, até 3)</span>
          <div className="row">
            {buttons.map((b, i) => (
              <input
                key={i}
                value={b}
                maxLength={25}
                onChange={(e) => setButtons((bs) => Object.assign([...bs], { [i]: e.target.value }))}
                placeholder={["Tenho interesse", "Agora não", ""][i] || "Botão"}
                aria-label={`Botão ${i + 1}`}
              />
            ))}
          </div>
        </div>
        <input type="hidden" name="buttons" value={filledButtons.join("\n")} />

        {state.status === "error" && <p className="error" role="alert">{state.message}</p>}
        {state.status === "done" && <p className="notice" role="status">{state.message}</p>}
        <div>
          <button type="submit" className="button primary" disabled={pending} aria-busy={pending}>
            {pending ? "Enviando para a Meta…" : "Enviar para aprovação"}
          </button>
        </div>
      </div>

      <aside className="wa-preview" aria-label="Prévia">
        <span className="small">Prévia no WhatsApp</span>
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
