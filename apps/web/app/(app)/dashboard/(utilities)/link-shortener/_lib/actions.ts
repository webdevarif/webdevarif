"use server";

import { revalidatePath } from "next/cache";

import {
  deleteShortLink,
  updateShortLink,
} from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { createLink, LinkError } from "@/lib/links/service";

const SLUG_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const RESERVED = new Set(["api", "go", "dashboard", "login", "signup", "admin"]);

export async function createLinkAction(formData: FormData) {
  const user = await requireUser();
  const str = (k: string) => ((formData.get(k) as string | null) ?? "").trim();
  if (!str("url")) return { error: "URL is required" };
  try {
    const link = await createLink(user.id, { url: str("url"), slug: str("slug"), title: str("title"), workspace: str("workspaceId") || null, source: str("source") || null });
    revalidatePath("/dashboard/link-shortener");
    return { ok: true, link };
  } catch (err) {
    if (err instanceof LinkError) return { error: err.message };
    throw err;
  }
}

export async function updateLinkAction(formData: FormData) {
  const user = await requireUser();
  const id = formData.get("id") as string;
  const originalUrl = (formData.get("url") as string)?.trim();
  const newSlug = (formData.get("slug") as string)?.trim().toLowerCase();
  const title = (formData.get("title") as string)?.trim() || null;
  const isActive = formData.get("isActive") === "true";

  if (!id) return { error: "Link ID is required" };
  if (!originalUrl) return { error: "URL is required" };

  try {
    new URL(originalUrl);
  } catch {
    return { error: "Invalid URL" };
  }

  if (newSlug) {
    if (!SLUG_RE.test(newSlug)) {
      return { error: "Slug can only contain lowercase letters, numbers, and hyphens" };
    }
    if (RESERVED.has(newSlug)) {
      return { error: "This slug is reserved" };
    }
  }

  const result = await updateShortLink(id, user.id, {
    originalUrl,
    ...(newSlug ? { slug: newSlug } : {}),
    title,
    isActive,
  });

  if (!result) return { error: "Link not found" };

  revalidatePath("/dashboard/link-shortener");
  return { ok: true, link: result };
}

export async function deleteLinkAction(id: string) {
  const user = await requireUser();
  const deleted = await deleteShortLink(id, user.id);
  if (!deleted) return { error: "Link not found" };
  revalidatePath("/dashboard/link-shortener");
  return { ok: true };
}
