/**
 * How cold mail learns (pure, tested). Each first mail is written in one of a
 * few angles; the angle that earns more preview opens and replies is used more
 * often, the others keep a share so a weak start does not lock one in. Replies
 * and analyst findings become short lessons that every new draft and the
 * pre-send check must follow.
 */

export const ANGLES = {
  preview: {
    label: "Their store, with GoFitment",
    prompt: "ANGLE: open with one concrete thing you saw on their store, then make the one link the main point (their personal preview when there is one).",
  },
  question: {
    label: "A question first",
    prompt:
      "ANGLE: open with one short, specific question about how their shoppers find parts that fit their vehicle today, based on what you saw on their store. Then one line on what GoFitment adds, then the preview or listing link.",
  },
  setup: {
    label: "Done-for-you setup",
    prompt:
      "ANGLE: lead with the offer that Arif personally sets up their first fitment import from the file they already have, so they do not do the data work. Then the preview or listing link.",
  },
} as const;

export type AngleKey = keyof typeof ANGLES;
export const ANGLE_KEYS = Object.keys(ANGLES) as AngleKey[];
export const isAngle = (x: unknown): x is AngleKey => typeof x === "string" && (ANGLE_KEYS as string[]).includes(x);

export type AngleStat = { angle: AngleKey; sent: number; opened: number; replied: number; positive: number };

/** One sent first mail, as the stats see it. */
export type SentRow = { angle: unknown; opened: boolean; replied: boolean; positive: boolean };

export function angleStats(rows: SentRow[]): AngleStat[] {
  const by = new Map<AngleKey, AngleStat>(ANGLE_KEYS.map((a) => [a, { angle: a, sent: 0, opened: 0, replied: 0, positive: 0 }]));
  for (const r of rows) {
    if (!isAngle(r.angle)) continue;
    const s = by.get(r.angle)!;
    s.sent += 1;
    if (r.opened) s.opened += 1;
    if (r.replied) s.replied += 1;
    if (r.positive) s.positive += 1;
  }
  return [...by.values()];
}

/** Higher is better. A positive reply outweighs any number of opens; the +1/+3 keeps small samples modest. */
export const angleScore = (s: AngleStat) => (s.positive * 10 + s.replied * 4 + s.opened + 1) / (s.sent + 3);

/** Each angle is tried this many times before results steer the choice. */
export const EXPLORE_EACH = 4;

/**
 * Which angle the next draft uses. Until every angle has EXPLORE_EACH sends,
 * the least-tried one. Then the best-scoring one 70% of the time and the
 * least-tried other one otherwise.
 */
export function pickAngle(stats: AngleStat[], rand: number, waiting: Partial<Record<AngleKey, number>> = {}): AngleKey {
  const all = ANGLE_KEYS.map((a) => stats.find((s) => s.angle === a) ?? { angle: a, sent: 0, opened: 0, replied: 0, positive: 0 });
  // Drafts already written but not sent count as tried, so a queue of new drafts spreads over the angles.
  const tried = (s: AngleStat) => s.sent + (waiting[s.angle] ?? 0);
  const leastTried = [...all].sort((a, b) => tried(a) - tried(b) || ANGLE_KEYS.indexOf(a.angle) - ANGLE_KEYS.indexOf(b.angle));
  if (tried(leastTried[0]!) < EXPLORE_EACH) return leastTried[0]!.angle;
  const best = [...all].sort((a, b) => angleScore(b) - angleScore(a) || a.sent - b.sent)[0]!;
  if (rand < 0.7) return best.angle;
  return leastTried.find((s) => s.angle !== best.angle)!.angle;
}

export type Lesson = { at: string; text: string; source: "reply" | "analyst" | "owner"; from?: string | null };
export const MAX_LESSONS = 25;

/** What a sorted reply teaches the next drafts. Auto-replies and opt-outs teach nothing about the mail. */
export function lessonFromReply(intent: string, summary: string, from: string | null, at: Date): Lesson | null {
  const s = summary.replace(/\s+/g, " ").trim().slice(0, 220);
  if (!s || /could not sort/i.test(s)) return null;
  const what: Record<string, string> = { no: "said no", not_now: "said not now", question: "asked", interested: "was interested", other: "replied" };
  const verb = what[intent];
  if (!verb) return null;
  return { at: at.toISOString(), text: `A store ${verb}: ${s}`, source: "reply", from };
}

/** Newest first, no duplicate text, at most MAX_LESSONS. */
export function addLesson(list: Lesson[] | null | undefined, l: Lesson): Lesson[] {
  const norm = (t: string) => t.toLowerCase().replace(/\W+/g, " ").trim();
  const old = (list ?? []).find((x) => norm(x.text) === norm(l.text));
  const rest = (list ?? []).filter((x) => x !== old);
  // A lesson heard again moves to the top with the new date; its first wording stays.
  return [old ? { ...old, at: l.at } : l, ...rest].slice(0, MAX_LESSONS);
}

export function lessonsOf(config: Record<string, unknown> | null | undefined): Lesson[] {
  const raw = (config as { lessons?: unknown } | null)?.lessons;
  return Array.isArray(raw) ? raw.filter((x): x is Lesson => !!x && typeof (x as Lesson).text === "string").slice(0, MAX_LESSONS) : [];
}

/** The lessons as a prompt block; empty when there are none. */
export function lessonsBlock(lessons: Lesson[], max = 12): string {
  if (!lessons.length) return "";
  return `LESSONS from earlier mails and replies (follow them; never repeat what drew a "no"):\n${lessons
    .slice(0, max)
    .map((l) => `- ${l.text}`)
    .join("\n")}`;
}
