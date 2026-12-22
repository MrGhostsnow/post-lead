"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "../ThemeToggle";

export type RailClient = { id: string; name: string; late: number; waiting: number; connected: boolean };

/** Dark side rail: every client with how many leads wait on it, then the tools. */
export function Rail({ clients, email }: { clients: RailClient[]; email: string }) {
  const path = usePathname();
  const current = (href: string) => path === href || path.startsWith(`${href}/`);

  return (
    <nav className="rail" aria-label="Principal">
      <Link href="/panel" className="rail-brand">
        <span className="brand-mark" aria-hidden>P</span>
        Post Lead
      </Link>

      <Link href="/panel" className="rail-link" aria-current={path === "/panel" ? "page" : undefined}>
        Visão geral
      </Link>

      <div className="rail-group">
        <span className="rail-label">Clientes</span>
        {clients.map((c) => {
          const href = `/panel/operations/${c.id}`;
          return (
            <Link key={c.id} href={href} className="rail-link" aria-current={current(href) ? "page" : undefined}>
              <span className="rail-name">{c.name}</span>
              {c.late > 0 ? (
                <span className="rail-count is-late" aria-label={`${c.late} atrasados`}>{c.late}</span>
              ) : c.waiting > 0 ? (
                <span className="rail-count is-waiting" aria-label={`${c.waiting} aguardando`}>{c.waiting}</span>
              ) : !c.connected ? (
                <span className="rail-off" aria-label="WhatsApp não conectado">sem WhatsApp</span>
              ) : null}
            </Link>
          );
        })}
        <Link href="/panel/operations/new" className="rail-link rail-add" aria-current={path === "/panel/operations/new" ? "page" : undefined}>
          + Novo cliente
        </Link>
      </div>

      <div className="rail-foot">
        <Link href="/panel/templates" className="rail-link" aria-current={current("/panel/templates") ? "page" : undefined}>
          Modelos de mensagem
        </Link>
        <Link href="/panel/sandbox" className="rail-link" aria-current={current("/panel/sandbox") ? "page" : undefined}>
          Sandbox
        </Link>
        <form action="/auth/signout" method="post" className="rail-user">
          <span className="rail-email" title={email}>{email}</span>
          <ThemeToggle />
          <button type="submit" className="rail-signout">Sair</button>
        </form>
      </div>
    </nav>
  );
}
