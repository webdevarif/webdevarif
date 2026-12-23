import { z } from "zod";

/**
 * Validation and clean-up of one page of App Store reviews sent by the
 * browser extension. Pure (no server-only) so it is unit-tested directly.
 * The extension sends what the page shows; dates and stars are parsed here.
 */

/** Our own apps: their reviewers are our customers, never outreach. */
export const OWN_APP_HANDLES = ["gofitment", "table-pilot", "surfacly"] as const;

const HANDLE = /^[a-z0-9][a-z0-9-]{0,119}$/;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const tidyBody = (s: string) =>
  s
    .split(/\n{2,}/)
    .map(squash)
    .filter(Boolean)
    .join("\n\n");

/** "December 13, 2026" → "2026-12-13"; also accepts "2026-12-13". Null when unreadable. */
export function parseReviewDate(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = squash(text).replace(/^(edited|updated)\s+/i, "");
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (iso) return t;
  const m = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/.exec(t);
  if (!m) return null;
  const mi = MONTHS.indexOf(m[1]!.toLowerCase());
  const day = Number(m[2]);
  if (mi < 0 || day < 1 || day > 31) return null;
  return `${m[3]}-${String(mi + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** "5 out of 5 stars" → 5. */
export function parseStars(text: string | null | undefined): number | null {
  const m = /([1-5])\s*out of\s*5/i.exec(text ?? "");
  return m ? Number(m[1]) : null;
}

const rawReview = z.object({
  reviewId: z.string().trim().regex(/^\d{1,20}$/, "reviewId must be Shopify's numeric review id"),
  storeName: z.string().max(400),
  country: z.string().max(200).nullish(),
  usage: z.string().max(200).nullish(),
  stars: z.string().max(80).nullish(),
  date: z.string().max(80).nullish(),
  body: z.string().max(20000).nullish(),
  developerReply: z.string().max(20000).nullish(),
});

export const reviewBatchSchema = z.object({
  workspace: z.string().trim().min(1).max(120),
  app: z.object({
    handle: z.string().trim().toLowerCase().regex(HANDLE, "app.handle is the part after apps.shopify.com/"),
    name: z.string().max(300).nullish(),
  }),
  page: z.number().int().min(1).max(500).optional(),
  last: z.boolean().optional(),
  reviews: z.array(rawReview).max(50),
});

export type CleanReview = {
  reviewId: string;
  storeName: string;
  country: string | null;
  usage: string | null;
  rating: number | null;
  reviewedOn: string | null;
  body: string | null;
  developerReply: string | null;
};

export type CleanBatch = {
  workspace: string;
  app: { handle: string; name: string | null };
  page: number | null;
  last: boolean;
  reviews: CleanReview[];
  dropped: number;
};

/** Parses and cleans a batch. Reviews without a store name are dropped (counted). */
export function cleanReviewBatch(input: unknown): { ok: true; batch: CleanBatch } | { ok: false; message: string } {
  const parsed = reviewBatchSchema.safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { ok: false, message: `${i?.path.join(".") || "body"}: ${i?.message ?? "invalid"}` };
  }
  const b = parsed.data;
  if ((OWN_APP_HANDLES as readonly string[]).includes(b.app.handle)) {
    return { ok: false, message: `"${b.app.handle}" is one of your own apps; its reviewers are customers, not outreach.` };
  }
  const reviews: CleanReview[] = [];
  let dropped = 0;
  const seen = new Set<string>();
  for (const r of b.reviews) {
    const storeName = squash(r.storeName).slice(0, 200);
    if (!storeName || seen.has(r.reviewId)) {
      dropped++;
      continue;
    }
    seen.add(r.reviewId);
    const body = r.body ? tidyBody(r.body).slice(0, 8000) : "";
    const reply = r.developerReply ? tidyBody(r.developerReply).slice(0, 4000) : "";
    reviews.push({
      reviewId: r.reviewId,
      storeName,
      country: r.country ? squash(r.country).slice(0, 80) || null : null,
      usage: r.usage ? squash(r.usage).slice(0, 80) || null : null,
      rating: parseStars(r.stars),
      reviewedOn: parseReviewDate(r.date),
      body: body || null,
      developerReply: reply || null,
    });
  }
  return {
    ok: true,
    batch: {
      workspace: b.workspace,
      app: { handle: b.app.handle, name: b.app.name ? squash(b.app.name).slice(0, 300) || null : null },
      page: b.page ?? null,
      last: b.last ?? false,
      reviews,
      dropped,
    },
  };
}
