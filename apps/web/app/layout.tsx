import type { ReactNode } from "react";
import { Geist_Mono, Libre_Franklin } from "next/font/google";
import "./globals.css";
import { THEME_SCRIPT } from "./ThemeToggle";

// One family for everything people read; mono only for codes and tokens.
const sans = Libre_Franklin({ subsets: ["latin", "latin-ext"], variable: "--font-sans", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata = {
  title: "Post Lead",
  description: "Painel da agência",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
