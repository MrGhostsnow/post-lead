import Link from "next/link";
import { AutoRefresh } from "./AutoRefresh";
import { agencyIdsFor, requireUser } from "@/lib/auth";
import { operationsOverview } from "@/lib/panelData";

export const dynamic = "force-dynamic";
export const metadata = { title: "Clientes · Post Lead" };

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
  const lateTotal = rows.reduce((sum, r) => sum + r.late, 0);
  const leadsWeek = rows.reduce((sum, r) => sum + r.leadsLast7Days, 0);

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>Clientes</h1>
          <p className="muted">
            {rows.length === 0
              ? "Cadastre o primeiro cliente para começar a receber os leads dele."
              : `${rows.length} ${rows.length === 1 ? "cliente" : "clientes"} · ${leadsWeek} ${leadsWeek === 1 ? "lead" : "leads"} nos últimos 7 dias`}
          </p>
        </div>
        <Link href="/panel/operations/new" className="button primary">Novo cliente</Link>
      </div>

      <AutoRefresh />
      {lateTotal > 0 && (
        <p className="callout" role="status">
          <b>{lateTotal}</b> {lateTotal === 1 ? "lead está esperando" : "leads estão esperando"} resposta além do prazo.
        </p>
      )}

      {rows.length === 0 ? (
        <div className="empty-state">
          <h2>Nenhum cliente ainda</h2>
          <p className="muted">Depois de cadastrar, conecte o WhatsApp do cliente pela página dele e os leads começam a aparecer aqui.</p>
          <Link href="/panel/operations/new" className="button secondary">Cadastrar cliente</Link>
        </div>
      ) : (
        <ul className="clients">
          {rows.map(({ operation, leadsLast7Days, open, late, waiting }) => (
            <li key={operation.id}>
              <Link href={`/panel/operations/${operation.id}`}>
                <div>
                  <div className="name">{operation.name}</div>
                  <span className="small">
                    {operation.mode === "team" ? "Equipe de vendedores" : "Atendido pelo dono"} ·{" "}
                    {operation.phoneNumberId ? "WhatsApp conectado" : "WhatsApp não conectado"}
                  </span>
                </div>
                <div className="cell"><b>{leadsLast7Days}</b><span>leads em 7 dias</span></div>
                <div className="cell"><b>{open}</b><span>{waiting > 0 ? `abertos · ${waiting} aguardando` : "abertos"}</span></div>
                <div className={`cell${late > 0 ? " late" : ""}`}><b>{late}</b><span>atrasados</span></div>
                <span className="go">Abrir →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
