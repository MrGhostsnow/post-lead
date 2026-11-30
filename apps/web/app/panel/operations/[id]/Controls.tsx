"use client";

import { useState } from "react";
import { revokeClientLinks } from "./actions";

export function ClientLinkControl({ operationId, url }: { operationId: string; url: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="stack">
      <p className="small">O dono abre quando quiser para ver os leads e os números. Só leitura, sem login.</p>
      <div className="actions">
        <button
          type="button"
          className="button secondary small-button"
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? "Link copiado" : "Copiar link"}
        </button>
        <a href={url} target="_blank" rel="noreferrer" className="button secondary small-button">Abrir</a>
        <form action={revokeClientLinks.bind(null, operationId)}>
          <button type="submit" className="linklike small">Trocar o link</button>
        </form>
      </div>
    </div>
  );
}
