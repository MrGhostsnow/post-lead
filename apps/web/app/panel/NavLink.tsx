"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Top-bar link that marks itself as the current page. */
export function NavLink({ href, also = [], children }: { href: string; also?: string[]; children: ReactNode }) {
  const path = usePathname();
  const current = [href, ...also].some((p) => path === p || (p !== "/panel" && path.startsWith(`${p}/`)));
  return (
    <Link href={href} className="nav-link" aria-current={current ? "page" : undefined}>
      {children}
    </Link>
  );
}
