"use server";

import { createClaudeQualityReviewer } from "@post-lead/core";
import { reviewLeadConversation } from "@post-lead/services";
import { revalidatePath } from "next/cache";
import { requireOperation, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/server";

export type ReviewState = { status: "idle" } | { status: "error"; message: string } | { status: "done" };

/** Reviews one conversation now (the worker also does it on its own once a conversation goes quiet). */
export async function reviewNow(operationId: string, leadId: string): Promise<ReviewState> {
  const user = await requireUser();
  if (!(await requireOperation(user.id, operationId))) return { status: "error", message: "Sem acesso a este cliente." };
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { status: "error", message: "IA indisponível neste ambiente." };

  const reviewer = createClaudeQualityReviewer({ apiKey, model: process.env.ANTHROPIC_MODEL ?? "claude-haiku-5-5" });
  try {
    const result = await reviewLeadConversation(getDb(), reviewer, leadId);
    if (result.status === "skipped") return { status: "error", message: `Não avaliada: ${result.reason}.` };
  } catch (error) {
    return { status: "error", message: `A avaliação falhou: ${(error as Error).message}` };
  }
  revalidatePath(`/panel/operations/${operationId}/quality`);
  return { status: "done" };
}
