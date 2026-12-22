import Link from "next/link";
import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth";
import { NavLink } from "./NavLink";
import { ThemeToggle } from "../ThemeToggle";
import { HelpChat } from "./help/HelpChat";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();

  return (
    <>
      <a href="#main" className="skip">Pular para o conteúdo</a>
      <header className="topbar">
        <div className="topbar-inner">
          <nav className="topnav" aria-label="Principal">
            <Link href="/panel" className="brand">
              <span className="brand-mark" aria-hidden>P</span>
              Post Lead
            </Link>
            <NavLink href="/panel" also={["/panel/operations"]}>Clientes</NavLink>
            <NavLink href="/panel/templates">Modelos</NavLink>
            <NavLink href="/panel/sandbox">Sandbox</NavLink>
          </nav>
          <form action="/auth/signout" method="post">
            <ThemeToggle />
            <span>{user.email}</span>
            <button type="submit" className="linklike">Sair</button>
          </form>
        </div>
      </header>
      <div id="main">{children}</div>
      <HelpChat />
    </>
  );
}
