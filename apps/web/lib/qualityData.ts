import "server-only";
import {
  conversationWaits,
  distribution,
  readQualityReview,
  weeklyQuality,
  type BusinessHours,
  type QualityReview,
} from "@post-lead/core";
import { and, desc, eq, gte, leads, operations, people } from "@post-lead/db";
import { humanResponsibleFrom, messagesByLead } from "@post-lead/services";
import { getDb } from "./server";

type Operation = typeof operations.$inferSelect;

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKS = 8;
/** The distributions cover the last four weeks. */
const RECENT_DAYS = 28;

export type ReviewedLead = {
  id: string;
  name: string;
  ownerName: string | null;
  receivedAt: Date;
  review: QualityReview;
};

export async function operationQuality(operation: Operation, now = new Date()) {
  const db = getDb();
  const timeZone = operation.businessHours?.timezone ?? "America/Sao_Paulo";
  const hours: BusinessHours | null = operation.businessHours ?? null;

  const rows = await db
    .select({ lead: leads, ownerName: people.name })
    .from(leads)
    .leftJoin(people, eq(people.id, leads.ownerPersonId))
    .where(and(eq(leads.operationId, operation.id), gte(leads.receivedAt, new Date(now.getTime() - WEEKS * 7 * DAY_MS))))
    .orderBy(desc(leads.receivedAt));
  const byLead = await messagesByLead(db, rows.map((r) => r.lead.id));

  const qualityLeads = rows.map(({ lead }) => ({
    receivedAt: lead.receivedAt,
    humanFrom: humanResponsibleFrom(lead),
    messages: byLead.get(lead.id) ?? [],
    qualityScore: readQualityReview(lead.qualityReview)?.score ?? null,
  }));

  const recentFrom = new Date(now.getTime() - RECENT_DAYS * DAY_MS);
  const recentWaits = qualityLeads
    .filter((l) => l.receivedAt >= recentFrom)
    .flatMap((l) => conversationWaits(l.messages, l.humanFrom, hours, now));

  const reviewed: ReviewedLead[] = rows
    .map(({ lead, ownerName }) => {
      const review = readQualityReview(lead.qualityReview);
      return review ? { id: lead.id, name: lead.contactName ?? "Sem nome", ownerName, receivedAt: lead.receivedAt, review } : null;
    })
    .filter((r): r is ReviewedLead => r !== null);

  // Leads with a conversation that can be reviewed now (business spoke, 3+ messages), not reviewed yet.
  const reviewable = rows
    .filter(({ lead }) => !readQualityReview(lead.qualityReview))
    .filter(({ lead }) => {
      const m = byLead.get(lead.id) ?? [];
      return m.length >= 3 && m.some((x) => x.sender !== "lead");
    })
    .slice(0, 10)
    .map(({ lead, ownerName }) => ({ id: lead.id, name: lead.contactName ?? "Sem nome", ownerName, receivedAt: lead.receivedAt }));

  const recentReviews = reviewed.filter((r) => r.receivedAt >= recentFrom);
  const avg = (pick: (r: QualityReview) => number) =>
    recentReviews.length ? Math.round((recentReviews.reduce((s, r) => s + pick(r.review), 0) / recentReviews.length) * 10) / 10 : null;

  return {
    hours,
    first: distribution(recentWaits.filter((w) => w.first)),
    all: distribution(recentWaits),
    weeks: weeklyQuality(qualityLeads, hours, timeZone, now, WEEKS),
    reviews: {
      count: recentReviews.length,
      score: avg((r) => r.score),
      cordiality: avg((r) => r.criteria.cordiality),
      answeredQuestions: avg((r) => r.criteria.answeredQuestions),
      movedToSale: avg((r) => r.criteria.movedToSale),
      improvements: recentReviews.flatMap((r) => r.review.improvements.map((text) => ({ text, lead: r.name }))).slice(0, 8),
    },
    reviewed: reviewed.slice(0, 30),
    reviewable,
  };
}
