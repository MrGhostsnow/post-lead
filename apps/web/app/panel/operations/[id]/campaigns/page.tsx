import Link from "next/link";
import { notFound } from "next/navigation";
import { campaigns, desc, eq } from "@post-lead/db";
import { campaignReports } from "@post-lead/services";
import { requireOperation, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/server";
import { AutoRefresh } from "../../../AutoRefresh";
import { formatDateTime } from "../../../ui";
import { CampaignStatusBadge, pct } from "./shared";

export const dynamic = "force-dynamic";
export const metadata = { title: "Campanhas · Post Lead" };

export default async function CampaignsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const operation = await requireOperation(user.id, id);
  if (!operation) notFound();

  const db = getDb();
  const list = await db.select().from(campaigns).where(eq(campaigns.operationId, operation.id)).orderBy(desc(campaigns.createdAt));
  const reports = await campaignReports(db, list.map((c) => c.id));
  const running = list.some((c) => c.status === "sending");

  return (
    <main className="page">
      <Link href={`/panel/operations/${operation.id}`} className="crumb">← {operation.name}</Link>
      <div className="page-head">
        <div>
          <h1>Campanhas</h1>
          <p className="muted">Mensagens de oferta ou retomada enviadas para vários leads de {operation.name} de uma vez.</p>
        </div>
        <div className="actions">
          <Link href={`/panel/operations/${operation.id}/campaigns/new`} className="button primary">Nova campanha</Link>
        </div>
      </div>
      {running && <AutoRefresh />}

      {list.length === 0 ? (
        <section className="card empty-state">
          <h2>Nenhuma campanha ainda</h2>
          <p className="small">
            Escolha um modelo aprovado e um público, por exemplo leads sem resposta dos últimos 90 dias. O Post Lead mostra quantos
            recebem e o custo antes de enviar.
          </p>
        </section>
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Campanha</th>
                  <th>Situação</th>
                  <th className="num">Enviadas</th>
                  <th className="num">Lidas</th>
                  <th className="num">Respostas</th>
                  <th className="num">Saíram</th>
                  <th className="num">Vendas</th>
                </tr>
              </thead>
              <tbody>
                {list.map((c) => {
                  const r = reports.get(c.id);
                  return (
                    <tr key={c.id}>
                      <td>
                        <Link href={`/panel/operations/${operation.id}/campaigns/${c.id}`}><b>{c.name}</b></Link>
                        <div className="small">{formatDateTime(c.createdAt)} · {c.template}</div>
                      </td>
                      <td><CampaignStatusBadge status={c.status} /></td>
                      <td className="num">{r ? `${r.sent}/${r.recipients}` : "–"}</td>
                      <td className="num">{r ? pct(r.read, r.sent) : "–"}</td>
                      <td className="num">{r ? `${r.replied} · ${pct(r.replied, r.sent)}` : "–"}</td>
                      <td className="num">{r ? r.optedOut : "–"}</td>
                      <td className="num">{r ? r.won : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
