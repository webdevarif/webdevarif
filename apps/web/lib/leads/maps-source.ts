import "server-only";

import { createOutreach, listOutreachWebsites, logActivity, patchConnectionConfig, storeHost, updateOutreach } from "@kit/database";

import { searchPlaces } from "@/lib/maps/places";
import { allMailboxes } from "@/lib/outreach/mailbox";

import { enrichFromMapsSite, fetchPage } from "./enrich";
import { MAPS_SEEN_KEEP, mapsDoneReason, mapsQuery, mapsStateOf, skipMapsHost } from "./maps-rules";
import { readShopifySignals } from "./store-match";

/**
 * Daily lead source: one Google Maps text search per run for each workspace
 * that turned it on (mailbox config `mapsLeads`), until its stores with an
 * email for the day are in or its searches are used up. Only Shopify stores
 * become prospects; from Google only the website is used. The found store
 * then goes through the normal pipeline (email + MX check, fit, preview, draft).
 */
export type MapsRun = { workspaces: number; searches: number; opened: number; shopify: number; added: number; withEmail: number; errors: string[] };

let running = false;

export async function runMapsSource(budgetMs: number): Promise<MapsRun> {
  const started = Date.now();
  const res: MapsRun = { workspaces: 0, searches: 0, opened: 0, shopify: 0, added: 0, withEmail: 0, errors: [] };
  if (running) return res;
  running = true;
  try {
    const today = new Date().toISOString().slice(0, 10);
    for (const { userId, workspaceId, boxes } of await allMailboxes()) {
      const conn = boxes.sender?.conn;
      if (!conn || Date.now() - started > budgetMs) continue;
      const s = mapsStateOf(conn.config as Record<string, unknown>, today);
      if (mapsDoneReason(s)) continue;
      res.workspaces += 1;
      const q = mapsQuery(s.next);
      const label = `${q.keyword} in ${q.location}`;
      s.next += 1;
      s.calls += 1;
      let places: Awaited<ReturnType<typeof searchPlaces>> = [];
      try {
        places = await searchPlaces({ keyword: q.keyword, location: q.location, radiusKm: 50, maxResults: 20 });
        res.searches += 1;
      } catch (e) {
        res.errors.push(`${label}: ${String((e as Error).message).slice(0, 160)}`);
        await patchConnectionConfig(conn.id, { mapsLeads: s });
        continue;
      }
      const known = new Set((await listOutreachWebsites(userId)).map((w) => storeHost(w)).filter((h): h is string => !!h));
      const seen = new Set(s.seen);
      let shopify = 0;
      let added = 0;
      for (const place of places) {
        if (Date.now() - started > budgetMs || s.added >= s.perDay) break;
        const host = storeHost(place.website);
        if (!host || known.has(host) || seen.has(host)) continue;
        seen.add(host);
        s.seen.unshift(host);
        if (skipMapsHost(host)) continue;
        const page = await fetchPage(`https://${host}/`);
        res.opened += 1;
        if (!page.ok) continue;
        const final = storeHost(page.finalUrl);
        if (!final || skipMapsHost(final) || known.has(final)) continue;
        const signals = readShopifySignals(page.html);
        if (!signals.isShopify || signals.passwordPage) continue;
        shopify += 1;
        res.shopify += 1;
        const name = (signals.siteName ?? signals.title ?? final).replace(/\s+/g, " ").trim().slice(0, 200);
        const p = await createOutreach({
          userId,
          workspaceId,
          companyName: name,
          website: `https://${final}`,
          country: q.country,
          channel: "email",
          status: "draft",
          source: "Google Maps",
          leadStage: "enriching",
          leadData: { maps: { placeId: place.placeId, query: label, at: new Date().toISOString() } },
        });
        known.add(final);
        res.added += 1;
        const r = await enrichFromMapsSite(p, { host: final, finalUrl: page.finalUrl, html: page.html, signals }).catch(async () => {
          // The name search of the normal finder tries again later.
          await updateOutreach(p.id, userId, { leadStage: "collected" });
          return null;
        });
        if (r?.email) {
          s.added += 1;
          added += 1;
          res.withEmail += 1;
        }
      }
      s.seen = s.seen.slice(0, MAPS_SEEN_KEEP);
      s.last = { at: new Date().toISOString(), query: label, places: places.length, shopify, added };
      await patchConnectionConfig(conn.id, { mapsLeads: s });
      await logActivity({
        userId,
        workspaceId,
        kind: "outreach_step",
        summary: `Google Maps leads ("${label}"): ${places.length} places, ${shopify} Shopify store${shopify === 1 ? "" : "s"}, ${added} with an email · today ${s.added}/${s.perDay}`,
        source: "system",
      });
    }
  } finally {
    running = false;
  }
  return res;
}
