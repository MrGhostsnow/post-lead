const STATUS: Record<string, { label: string; tone: string }> = {
  sending: { label: "Enviando", tone: "t-ok" },
  paused: { label: "Pausada", tone: "t-late" },
  done: { label: "Concluída", tone: "t-closed" },
  cancelled: { label: "Encerrada", tone: "t-closed" },
};

export function CampaignStatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, tone: "t-closed" };
  return <span className={`badge ${s.tone}`}>{s.label}</span>;
}

export function pct(part: number, total: number) {
  return total ? `${Math.round((part / total) * 100)}%` : "–";
}

export const RECIPIENT_LABEL: Record<string, string> = {
  pending: "Na fila",
  sending: "Enviando",
  sent: "Enviada",
  delivered: "Entregue",
  read: "Lida",
  failed: "Não entregue",
  skipped: "Não enviada",
};
