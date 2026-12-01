import "server-only";
import { TEMPLATE_DEFINITIONS } from "@post-lead/core";
import { libraryFor } from "./templateAccounts";

export type TemplateOption = { name: string; label: string; preview: string };

const SYSTEM_LABEL: Record<string, string> = {
  follow_up_1: "Retorno padrão 1",
  follow_up_2: "Retorno padrão 2",
  reengage_1: "Retomada padrão",
};

/** Templates a client can send to its leads: the system's and the agency's own. */
export async function leadTemplateOptions(agencyIds: string[]): Promise<TemplateOption[]> {
  const system = TEMPLATE_DEFINITIONS.filter((t) => t.audience === "lead").map((t) => ({
    name: t.name,
    label: SYSTEM_LABEL[t.name] ?? t.name,
    preview: t.body.replaceAll("{{1}}", "Maria"),
  }));
  const library = (await libraryFor(agencyIds)).map((t) => ({
    name: t.name,
    label: t.name.replaceAll("_", " "),
    preview: t.body.replaceAll("{{1}}", t.example ?? "Maria"),
  }));
  return [...system, ...library];
}
