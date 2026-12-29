import "server-only";

import { createShortLink, findWorkspace, isSlugTaken, type ShortLinkRow } from "@kit/database";

import { randomSlug, slugProblem, SOURCES, targetProblem, type LinkSource } from "./rules";

/** Creating short links: one path for the dashboard form, the Tools API and MCP. */

export class LinkError extends Error {}

export const OWN_HOSTS = ["webdevarif.com"];
export const shortBase = () => (process.env.NEXT_PUBLIC_APP_URL || "https://webdevarif.com").replace(/\/$/, "");
export const shortUrlOf = (slug: string) => `${shortBase()}/go/${slug}`;

export async function createLink(
  userId: string,
  input: { url: string; slug?: string | null; title?: string | null; workspace?: string | null; source?: string | null },
): Promise<ShortLinkRow & { shortUrl: string }> {
  const url = input.url.trim();
  const bad = targetProblem(url, OWN_HOSTS);
  if (bad) throw new LinkError(bad);
  const source = input.source?.trim().toLowerCase() || null;
  if (source && !(SOURCES as readonly string[]).includes(source)) throw new LinkError(`Source must be one of: ${SOURCES.join(", ")}.`);
  let workspaceId: string | null = null;
  if (input.workspace?.trim()) {
    const ws = await findWorkspace(userId, input.workspace.trim());
    if (!ws) throw new LinkError(`No workspace "${input.workspace}".`);
    workspaceId = ws.id;
  }
  let slug = input.slug?.trim().toLowerCase() || "";
  if (slug) {
    const p = slugProblem(slug);
    if (p) throw new LinkError(p);
    if (await isSlugTaken(slug)) throw new LinkError("This slug is already taken.");
  } else {
    slug = randomSlug();
    while (await isSlugTaken(slug)) slug = randomSlug();
  }
  const row = await createShortLink({ userId, slug, originalUrl: url, title: input.title?.trim() || null, workspaceId, source: source as LinkSource | null });
  return { ...row, shortUrl: shortUrlOf(slug) };
}
