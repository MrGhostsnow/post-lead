import type { ReactNode } from "react";
import { agencyIdsFor, requireUser } from "@/lib/auth";
import { operationsOverview } from "@/lib/panelData";
import { Rail } from "./Rail";
import { HelpChat } from "./help/HelpChat";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const overview = await operationsOverview(await agencyIdsFor(user.id));
  const clients = overview.map(({ operation, late, waiting }) => ({
    id: operation.id,
    name: operation.name,
    late,
    waiting,
    connected: Boolean(operation.phoneNumberId),
  }));

  return (
    <div className="shell">
      <a href="#main" className="skip">Pular para o conteúdo</a>
      <Rail clients={clients} email={user.email ?? ""} />
      <div id="main" className="shell-main">{children}</div>
      <HelpChat />
    </div>
  );
}
