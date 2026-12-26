import "server-only";

import { addOutreachEvent, getOutreachById, updateOutreach, type OutreachTrackerRow } from "@kit/database";

import { isPreviewLink, type Situation } from "./fit";
import { adminTool } from "./gofitment-admin";

/**
 * Personal store previews: the prospect's own home page and one product page
 * with GoFitment added, made by the GoFitment admin (MCP preview_create) and
 * served at gofitment.com/p/<token>. One hosted link in the mail, never an
 * attachment. Made only for stores we have a reason to write to (no vehicle
 * search now, or unhappy with their tool), never for happy users of a rival.
 */

/** What the preview shows: search where theirs would be, garage, advisor, fit badge and table. */
const WIDGETS = ["search", "garage", "advisor", "badge", "table"];
/** A headless Shopify store (no theme): GoFitment's widgets cannot run there, so it is not a fit. */
export const isHeadlessError = (error: string | null | undefined) => !!error && /not_shopify|headless/i.test(error);
/** When to try a failed preview again: blocked in an hour, busy or throttled in 12 hours, headless never, other failures in a week. */
export function retryAfterMs(error: string): number {
  if (isHeadlessError(error)) return Number.POSITIVE_INFINITY;
  if (/\bblocked\b/i.test(error)) return 3600_000;
  if (/daily_cap|fetch_failed|timed? ?out|did not answer|reach/i.test(error)) return 12 * 3600_000;
  return 7 * 86_400_000;
}

export type StoredPreview = {
  id: string | null;
  url: string | null;
  status: string;
  at: string;
  expiresAt: string | null;
  error?: string;
  views?: number;
  viewsAt?: string;
};

type Created = { id: string; url: string; status: "ready" | "partial" | "failed"; reused?: boolean; expires_at?: string; warnings?: string[] };

export const previewWorthy = (s: Pick<Situation, "action" | "kind"> | null | undefined) =>
  !!s && s.action === "write" && (s.kind === "removed" || s.kind === "no_ymm" || s.kind === "unhappy");

function domainOf(p: OutreachTrackerRow): string | null {
  const e = ((p.leadData ?? {}) as { enrich?: { domain?: string } }).enrich;
  const raw = e?.domain ?? p.website ?? null;
  if (!raw) return null;
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** A usable preview link for this prospect: the stored one, or a new one. Null when none can be made. */
export async function ensurePreview(p: OutreachTrackerRow): Promise<string | null> {
  const data = (p.leadData ?? {}) as { preview?: StoredPreview };
  const old = data.preview;
  const now = Date.now();
  if (old?.url && old.status !== "failed" && (!old.expiresAt || Date.parse(old.expiresAt) > now + 3 * 86_400_000)) return old.url;
  if (old?.error && now - Date.parse(old.at) < retryAfterMs(old.error)) return null;
  const domain = domainOf(p);
  if (!domain) return null;

  const r = await adminTool<Created>("preview_create", { url: `https://${domain}`, widgets: WIDGETS, lead_id: p.id, note: `CRM prospect ${p.companyName ?? domain}` }, 90_000);
  const at = new Date().toISOString();
  const fresh = (await getOutreachById(p.id, p.userId)) ?? p;
  const base = (fresh.leadData ?? {}) as object;
  if (!r.ok || r.data.status === "failed" || !isPreviewLink(r.data.url)) {
    const error = r.ok ? `status ${r.data.status}${r.data.warnings?.length ? `: ${r.data.warnings.join("; ")}` : ""}` : r.error;
    await updateOutreach(p.id, p.userId, { leadData: { ...base, preview: { id: r.ok ? r.data.id : null, url: null, status: "failed", at, expiresAt: null, error } satisfies StoredPreview } });
    await addOutreachEvent({ userId: p.userId, outreachId: p.id, kind: "note", subject: "Store preview not made", body: `GoFitment could not make a preview of ${domain}: ${error}. The email goes without one.`, source: "pipeline", externalId: `preview-fail:${at.slice(0, 13)}` });
    return null;
  }
  const preview: StoredPreview = { id: r.data.id, url: r.data.url, status: r.data.status, at, expiresAt: r.data.expires_at ?? null };
  await updateOutreach(p.id, p.userId, { leadData: { ...base, preview } });
  await addOutreachEvent({
    userId: p.userId,
    outreachId: p.id,
    kind: "note",
    subject: "Store preview made",
    body: `${r.data.url}${r.data.status === "partial" ? " (home page only: the product page could not be copied)" : ""}\nOpen it with ?qa=1 to look without counting a view.`,
    source: "pipeline",
    externalId: `preview:${r.data.id}`,
  });
  return r.data.url;
}

type Seen = { views?: { total?: number } };

/** Reads how often the prospect opened the preview (link scanners excluded) and keeps it. */
export async function refreshPreviewViews(p: OutreachTrackerRow): Promise<number | null> {
  const data = (p.leadData ?? {}) as { preview?: StoredPreview };
  if (!data.preview?.id) return null;
  const r = await adminTool<Seen>("preview_get", { id: data.preview.id });
  if (!r.ok) return null;
  const views = Number(r.data.views?.total ?? 0);
  if (views !== (data.preview.views ?? 0)) {
    const fresh = (await getOutreachById(p.id, p.userId)) ?? p;
    const d = (fresh.leadData ?? {}) as { preview?: StoredPreview };
    await updateOutreach(p.id, p.userId, { leadData: { ...d, preview: { ...d.preview!, views, viewsAt: new Date().toISOString() } } });
    if (views > 0 && !(data.preview.views ?? 0)) {
      await addOutreachEvent({ userId: p.userId, outreachId: p.id, kind: "note", direction: "in", subject: "Opened the store preview", body: `${p.companyName ?? "They"} opened their GoFitment preview (${views} view${views === 1 ? "" : "s"}).`, source: "pipeline", externalId: `preview-seen:${data.preview.id}` });
    }
  }
  return views;
}
