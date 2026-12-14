"use server";

import { readAudience, templateOffersOptOut } from "@post-lead/core";
import { campaigns, eq } from "@post-lead/db";
import { cancelCampaign, createCampaign, pauseCampaign, resumeCampaign } from "@post-lead/services";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOperation, requireUser } from "@/lib/auth";
import { campaignTemplates } from "@/lib/campaignTemplates";
import { getDb } from "@/lib/server";

export type CreateState = { error: string | null };

const MAX_DAILY = 10_000;

export async function createCampaignAction(operationId: string, _prev: CreateState, form: FormData): Promise<CreateState> {
  const user = await requireUser();
  const operation = await requireOperation(user.id, operationId);
  if (!operation) return { error: "Sem acesso a este cliente." };
  if (!operation.phoneNumberId) return { error: "Conecte o WhatsApp do cliente antes de criar campanhas." };
  if (form.get("confirm") !== "on") return { error: "Confirme o público e o custo antes de enviar." };

  const name = String(form.get("name") ?? "").trim();
  if (!name) return { error: "Dê um nome para a campanha." };

  const { templates } = await campaignTemplates(operation);
  const template = templates.find((t) => t.name === form.get("template"));
  if (!template) return { error: "Escolha um modelo." };
  if (template.problem) return { error: `Este modelo não pode ser usado: ${template.problem}.` };
  if (!templateOffersOptOut(template.body, template.buttons)) return { error: "O modelo precisa oferecer uma forma de sair da lista." };

  const audience = readAudience({
    stages: form.getAll("stages").map(String),
    origin: String(form.get("origin") ?? "all"),
    receivedWithinDays: Number(form.get("days")) || null,
  });
  if (audience.stages.length === 0) return { error: "Escolha pelo menos uma etapa." };

  const dailyLimit = Math.round(Number(form.get("dailyLimit")));
  if (!Number.isFinite(dailyLimit) || dailyLimit < 1 || dailyLimit > MAX_DAILY) return { error: `O máximo por dia precisa ficar entre 1 e ${MAX_DAILY}.` };

  let campaignId: string;
  try {
    const campaign = await createCampaign(getDb(), {
      operationId,
      name,
      template: template.name,
      templateBody: template.body,
      buttons: template.buttons,
      audience,
      dailyLimit,
      createdBy: user.email ?? user.id,
    });
    campaignId = campaign.id;
  } catch (error) {
    return { error: (error as Error).message };
  }
  revalidatePath(`/panel/operations/${operationId}/campaigns`);
  redirect(`/panel/operations/${operationId}/campaigns/${campaignId}`);
}

async function owned(operationId: string, campaignId: string) {
  const user = await requireUser();
  if (!(await requireOperation(user.id, operationId))) return false;
  const [campaign] = await getDb().select({ operationId: campaigns.operationId }).from(campaigns).where(eq(campaigns.id, campaignId));
  return campaign?.operationId === operationId;
}

export async function campaignControl(operationId: string, campaignId: string, action: "pause" | "resume" | "cancel") {
  if (!(await owned(operationId, campaignId))) return;
  const db = getDb();
  if (action === "pause") await pauseCampaign(db, campaignId);
  else if (action === "resume") await resumeCampaign(db, campaignId);
  else await cancelCampaign(db, campaignId);
  revalidatePath(`/panel/operations/${operationId}/campaigns/${campaignId}`);
  revalidatePath(`/panel/operations/${operationId}/campaigns`);
}
