import Link from "next/link";
import { AutoRefresh } from "./AutoRefresh";
import { agencyIdsFor, requireUser } from "@/lib/auth";
import { readAssistantSettings } from "@post-lead/core";
import { lastSevenDays, operationsOverview } from "@/lib/panelData";

export const dynamic = "force-dynamic";
export const metadata = { title: "Visão geral · Post Lead" };

export default async function PanelHome() {
  const user = await requireUser();
  const agencies = await agencyIdsFor(user.id);

  if (agencies.length === 0) {
    return (
      <main className="page">
        <div className="empty-state">
          <h2>Seu acesso ainda não foi liberado</h2>
          <p className="muted">O login funciona, mas este e-mail ainda não faz parte de nenhuma agência. Peça a quem administra o Post Lead para incluir você.</p>
          <p className="small">Para quem administra: <span className="code">npm run add-member -w @post-lead/worker -- --user-id {user.id}</span></p>
        </div>
      </main>
    );
  }

  const rows = await operationsOverview(agencies);
  const weeks = await Promise.all(rows.map((r) => lastSevenDays(r.operation.id)));
  const lateTotal = rows.reduce((sum, r) => sum + r.late, 0);
  const waitingTotal = rows.reduce((sum, r) => sum + r.waiting, 0);
  const needing = rows.filter((r) => r.late + r.waiting > 0).length;
  // Who needs someone first: late, then waiting, then disconnected, then the rest by name.
  const ordered = rows
    .map((r, i) => ({ ...r, week: weeks[i] }))
    .sort((a, b) => b.late - a.late || b.waiting - a.waiting || Number(!a.operation.phoneNumberId) - Number(!b.operation.phoneNumberId));

  const owed = lateTotal + waitingTotal;
  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>Agora, em todos os clientes</h1>
          <p className="muted">
            {rows.length === 0
              ? "Cadastre o primeiro cliente para começar a receber os leads dele."
              : owed === 0
                ? `Nenhum lead esperando resposta em ${rows.length} ${rows.length === 1 ? "cliente" : "clientes"}.`
                : `${owed} ${owed === 1 ? "lead esperando" : "leads esperando"} resposta em ${needing} ${needing === 1 ? "cliente" : "clientes"}${lateTotal ? `, ${lateTotal} além do prazo` : ""}.`}
          </p>
        </div>
        <Link href="/panel/operations/new" className="button">Novo cliente</Link>
      </div>

      <AutoRefresh />

      {rows.length === 0 ? (
        <div className="empty-state">
          <h2>Nenhum cliente ainda</h2>
          <p className="muted">Depois de cadastrar, conecte o WhatsApp do cliente pela página dele e os leads começam a aparecer aqui.</p>
          <Link href="/panel/operations/new" className="button secondary">Cadastrar cliente</Link>
        </div>
      ) : (
        <ul className="health">
          {ordered.map(({ operation, leadsLast7Days, open, late, waiting, week }) => {
            const ok = Math.max(open - late - waiting, 0);
            const connected = Boolean(operation.phoneNumberId);
            const ai = readAssistantSettings(operation.assistant)?.enabled;
            return (
              <li key={operation.id}>
                <Link href={`/panel/operations/${operation.id}`} className={`health-card${late ? " is-late" : ""}`}>
                  <span className="health-head">
                    <span>
                      <span className="health-name">{operation.name}</span>
                      <span className="small">
                        {operation.mode === "team" ? "Equipe de vendedores" : "Dono atende"}
                        {ai ? " · IA ligada" : ""}
                      </span>
                    </span>
                    {late > 0 ? (
                      <span className="badge t-late">{late} {late === 1 ? "atrasado" : "atrasados"}</span>
                    ) : waiting > 0 ? (
                      <span className="badge t-waiting">{waiting} aguardando</span>
                    ) : connected ? (
                      <span className="badge t-ok">em dia</span>
                    ) : (
                      <span className="badge t-closed">sem WhatsApp</span>
                    )}
                  </span>
                  {connected ? (
                    <>
                      <span className="health-figures">
                        <span><b>{leadsLast7Days}</b><span>leads em 7 dias</span></span>
                        <span><b>{week?.medianBusinessResponseMinutes == null ? "–" : `${Math.round(week.medianBusinessResponseMinutes)} min`}</b><span>resposta da equipe</span></span>
                        <span><b>{open}</b><span>em aberto</span></span>
                      </span>
                      {open > 0 && (
                        <span className="health-bar" role="img" aria-label={`${late} atrasados, ${waiting} aguardando, ${ok} em dia`}>
                          {late > 0 && <span className="is-late" style={{ flex: late }} />}
                          {waiting > 0 && <span className="is-waiting" style={{ flex: waiting }} />}
                          {ok > 0 && <span className="is-ok" style={{ flex: ok }} />}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="small">Conecte o WhatsApp do cliente para os leads começarem a chegar.</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
