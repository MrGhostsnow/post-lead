"use client";

import { useState, useTransition } from "react";
import { campaignControl } from "./actions";

export function CampaignControls({ operationId, campaignId, status }: { operationId: string; campaignId: string; status: string }) {
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const run = (action: "pause" | "resume" | "cancel") => start(() => campaignControl(operationId, campaignId, action));
  if (status !== "sending" && status !== "paused") return null;

  if (confirming) {
    return (
      <div className="actions cancel-confirm">
        <span className="small">Quem ainda não recebeu fica de fora desta campanha.</span>
        <button type="button" className="button danger" disabled={pending} onClick={() => run("cancel")}>
          {pending ? "Encerrando…" : "Encerrar campanha"}
        </button>
        <button type="button" className="linklike" onClick={() => setConfirming(false)}>Voltar</button>
      </div>
    );
  }
  return (
    <div className="actions">
      {status === "sending" ? (
        <button type="button" className="button secondary" disabled={pending} onClick={() => run("pause")}>{pending ? "Pausando…" : "Pausar"}</button>
      ) : (
        <button type="button" className="button primary" disabled={pending} onClick={() => run("resume")}>{pending ? "Retomando…" : "Retomar envio"}</button>
      )}
      <button type="button" className="button secondary" disabled={pending} onClick={() => setConfirming(true)}>Encerrar</button>
    </div>
  );
}
