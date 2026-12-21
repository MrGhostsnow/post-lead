/**
 * How long people take to answer leads, counted only inside business hours,
 * across the whole conversation. Pure: feeds the panel and the weekly report.
 */
import type { BusinessHours, Weekday } from "./cadence";

const MIN_MS = 60_000;
const DAY_MS = 24 * 60 * MIN_MS;

const WEEKDAY: Record<string, Weekday> = { Mon: "mon", Tue: "tue", Wed: "wed", Thu: "thu", Fri: "fri", Sat: "sat", Sun: "sun" };

/** Local calendar parts of an instant in a time zone. */
function localParts(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    y: Number(get("year")),
    m: Number(get("month")),
    d: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    weekday: WEEKDAY[get("weekday")],
  };
}

/** UTC instant of a local wall-clock time in a time zone. */
function zonedToUtc(y: number, m: number, d: number, hhmm: string, timeZone: string): Date {
  const [h, mi] = hhmm.split(":").map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, h, mi);
  // Offset of the zone at that moment, by reading the guess back as local time.
  const p = localParts(new Date(guess), timeZone);
  const asLocal = Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute);
  const offset = asLocal - guess;
  return new Date(guess - offset);
}

/**
 * Minutes between two instants that fall inside business hours. Without a
 * schedule (or with an always-closed one), plain wall-clock minutes.
 */
export function businessMinutesBetween(start: Date, end: Date, hours: BusinessHours | null | undefined): number {
  if (end <= start) return 0;
  const plain = (end.getTime() - start.getTime()) / MIN_MS;
  if (!hours || Object.keys(hours.days).length === 0) return plain;

  let total = 0;
  const first = localParts(start, hours.timezone);
  // Walk local calendar days, from the day of `start` until past `end` (capped).
  for (let i = 0; i < 62; i++) {
    const noon = new Date(Date.UTC(first.y, first.m - 1, first.d + i, 12));
    const day = localParts(noon, hours.timezone);
    const dayStart = zonedToUtc(day.y, day.m, day.d, "00:00", hours.timezone);
    if (dayStart > end) break;
    const range = day.weekday ? hours.days[day.weekday] : undefined;
    if (!range) continue;
    const open = zonedToUtc(day.y, day.m, day.d, range[0], hours.timezone);
    const close = zonedToUtc(day.y, day.m, day.d, range[1], hours.timezone);
    const from = Math.max(open.getTime(), start.getTime());
    const to = Math.min(close.getTime(), end.getTime());
    if (to > from) total += (to - from) / MIN_MS;
  }
  return total;
}

export type ConversationMessage = { sender: "lead" | "automation" | "business_app"; sentAt: Date };

/** One time the lead waited for a person: answered (`end`) or still open. */
export type Wait = { start: Date; end: Date | null; minutes: number; first: boolean };

/**
 * Every wait for a person in one conversation. A wait starts at the lead's
 * first unanswered message and ends at the next message a person sends from the
 * WhatsApp Business app; automation (first reply, AI) never ends it.
 * `humanFrom` is when a person became responsible: the lead's arrival, or the
 * AI handoff. Null while the AI is still talking: no wait yet.
 */
export function conversationWaits(
  messages: ConversationMessage[],
  humanFrom: Date | null,
  hours: BusinessHours | null | undefined,
  now: Date,
): Wait[] {
  if (!humanFrom) return [];
  const sorted = [...messages].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  const waits: Wait[] = [];
  let open: Date | null = null;

  for (const m of sorted) {
    if (m.sender === "lead") {
      if (!open) open = m.sentAt < humanFrom ? humanFrom : m.sentAt;
    } else if (m.sender === "business_app") {
      if (open && m.sentAt >= open) {
        waits.push({ start: open, end: m.sentAt, minutes: businessMinutesBetween(open, m.sentAt, hours), first: waits.length === 0 });
      }
      open = null;
    }
  }
  if (open && now > open) {
    waits.push({ start: open, end: null, minutes: businessMinutesBetween(open, now, hours), first: waits.length === 0 });
  }
  return waits;
}

/**
 * Christian's bands, in business minutes. First reply of a conversation:
 * good up to 30, moderate up to 50, bad up to 75, terrible after. Later
 * replies get 20% more room: 36 / 60 / 90.
 */
export const TIME_BANDS = { first: [30, 50, 75], later: [36, 60, 90] } as const;

export type TimeLevel = "good" | "moderate" | "bad" | "terrible";

export function timeLevel(minutes: number, first: boolean): TimeLevel {
  const [good, moderate, bad] = first ? TIME_BANDS.first : TIME_BANDS.later;
  if (minutes <= good) return "good";
  if (minutes <= moderate) return "moderate";
  if (minutes <= bad) return "bad";
  return "terrible";
}

/**
 * Waits by band. An answered wait falls in its band; a wait still open past
 * the terrible line counts as unanswered (shorter open waits are not counted yet).
 */
export type Distribution = {
  answered: number;
  good: number;
  moderate: number;
  bad: number;
  terrible: number;
  unanswered: number;
  /** Median of answered waits, in business minutes. */
  medianMinutes: number | null;
};

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export function distribution(waits: Wait[]): Distribution {
  const out: Distribution = { answered: 0, good: 0, moderate: 0, bad: 0, terrible: 0, unanswered: 0, medianMinutes: null };
  const answered: number[] = [];
  for (const w of waits) {
    if (w.end) {
      out.answered += 1;
      answered.push(w.minutes);
      out[timeLevel(w.minutes, w.first)] += 1;
    } else if (timeLevel(w.minutes, w.first) === "terrible") {
      out.unanswered += 1;
    }
  }
  const m = median(answered);
  out.medianMinutes = m === null ? null : Math.round(m * 10) / 10;
  return out;
}

/** Shares of a distribution, in whole percent of the counted waits (answered + unanswered). */
export function distributionShares(d: Distribution) {
  const total = d.answered + d.unanswered;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  return {
    total,
    good: pct(d.good),
    moderate: pct(d.moderate),
    bad: pct(d.bad),
    terrible: pct(d.terrible),
    unanswered: pct(d.unanswered),
  };
}

export type QualityLead = {
  receivedAt: Date;
  /** When a person became responsible (arrival, or the AI handoff); null while the AI talks. */
  humanFrom: Date | null;
  messages: ConversationMessage[];
  qualityScore: number | null;
};

export type QualityWeek = {
  /** Monday 00:00 of the week, in the operation's time zone. */
  weekStart: Date;
  leads: number;
  first: Distribution;
  all: Distribution;
  /** Average AI score (0–10) of the week's reviewed conversations. */
  avgScore: number | null;
  reviewed: number;
};

/** Monday 00:00 (local) of the week containing `at`. */
export function weekStartOf(at: Date, timeZone: string): Date {
  const p = localParts(at, timeZone);
  const back = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 }[p.weekday ?? "mon"];
  const monday = new Date(Date.UTC(p.y, p.m - 1, p.d - back, 12));
  const mp = localParts(monday, timeZone);
  return zonedToUtc(mp.y, mp.m, mp.d, "00:00", timeZone);
}

/** Week-by-week quality for the last `weeks` weeks (oldest first), by the lead's arrival. */
export function weeklyQuality(
  leads: QualityLead[],
  hours: BusinessHours | null | undefined,
  timeZone: string,
  now: Date,
  weeks = 8,
): QualityWeek[] {
  const current = weekStartOf(now, timeZone);
  const starts: Date[] = [];
  for (let i = weeks - 1; i >= 0; i--) starts.push(weekStartOf(new Date(current.getTime() - i * 7 * DAY_MS + DAY_MS / 2), timeZone));

  return starts.map((weekStart, i) => {
    const next = starts[i + 1] ?? new Date(weekStart.getTime() + 7 * DAY_MS);
    const inWeek = leads.filter((l) => l.receivedAt >= weekStart && l.receivedAt < next);
    const waits = inWeek.flatMap((l) => conversationWaits(l.messages, l.humanFrom, hours, now));
    const scores = inWeek.map((l) => l.qualityScore).filter((s): s is number => s !== null);
    return {
      weekStart,
      leads: inWeek.length,
      first: distribution(waits.filter((w) => w.first)),
      all: distribution(waits),
      avgScore: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null,
      reviewed: scores.length,
    };
  });
}
