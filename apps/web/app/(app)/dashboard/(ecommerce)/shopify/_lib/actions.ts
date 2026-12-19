"use server";

import { revalidatePath } from "next/cache";

import {
  deleteShopifyPartnerApp,
  findShopifyPartnerApp,
  upsertShopifyPartnerApp,
} from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import {
  encryptSecret,
  isEncryptionConfigured,
} from "@/lib/shopify/crypto";
import {
  fetchAppById,
  makePartnerClient,
} from "@/lib/shopify/partner-api";
import { syncShopifyApp, type SyncResult } from "@/lib/shopify/sync";

export type AddAppState =
  | { ok: true; appGid: string; appName: string }
  | { ok: false; error: { message: string } };

/**
 * Unified add-app action. User provides org ID + access token + app ID
 * all in one form. Credentials are stored per-app so different apps
 * can belong to different Partner organisations.
 */
export async function addAppAction(input: {
  organizationId: string;
  accessToken: string;
  appId: string;
  appStoreUrl?: string;
}): Promise<AddAppState> {
  const user = await requireUser();

  if (!isEncryptionConfigured()) {
    return {
      ok: false,
      error: {
        message:
          "SHOPIFY_ENCRYPTION_KEY is not set on the server. Add it to apps/web/.env and restart.",
      },
    };
  }

  const orgId = input.organizationId.trim();
  const token = input.accessToken.trim();
  const rawAppId = input.appId.trim();

  if (!orgId || !/^[0-9]+$/.test(orgId)) {
    return {
      ok: false,
      error: {
        message:
          "Organization ID must be numeric (from your Partner Dashboard URL).",
      },
    };
  }
  if (!token || token.length < 20) {
    return {
      ok: false,
      error: {
        message:
          "Access token looks too short — copy from Partner Dashboard → Settings → Partner API clients.",
      },
    };
  }

  const appGid = normaliseAppGid(rawAppId);
  if (!appGid) {
    return {
      ok: false,
      error: {
        message:
          "Enter a Partner app GID (gid://partners/App/123456) or just the numeric ID.",
      },
    };
  }

  // Validate credentials + app in one shot.
  const client = makePartnerClient({
    organizationId: orgId,
    accessToken: token,
  });

  const info = await fetchAppById(client, appGid);
  if (!info.ok) {
    if (info.error.kind === "not_found") {
      return {
        ok: false,
        error: {
          message: `No app found with GID ${appGid} in org ${orgId}. Check the IDs.`,
        },
      };
    }
    const e = info.error;
    const friendly =
      e.kind === "http_error"
        ? e.status === 401 || e.status === 403
          ? "Token rejected — check it has Manage apps permission and that the org ID matches."
          : `Partner API ${e.status}: ${e.message}`
        : e.kind === "graphql_error"
          ? e.messages.join(" · ")
          : e.kind === "timeout"
            ? "Partner API timed out."
            : `Network error: ${e.message}`;
    return { ok: false, error: { message: friendly } };
  }

  // App Store URL: user provides just the slug, we build the full URL.
  const slug = input.appStoreUrl?.trim().replace(/^\//, "").replace(/\/$/, "");
  const appStoreUrl = slug
    ? `https://apps.shopify.com/${slug}`
    : null;

  await upsertShopifyPartnerApp({
    userId: user.id,
    appGid: info.data.id,
    appName: info.data.name,
    apiKey: info.data.apiKey,
    organizationId: orgId,
    accessTokenEncrypted: encryptSecret(token),
    ...(appStoreUrl ? { appStoreUrl } : {}),
  });

  revalidatePath("/dashboard/shopify");
  return { ok: true, appGid: info.data.id, appName: info.data.name };
}

function normaliseAppGid(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("gid://partners/App/")) return trimmed;
  if (/^[0-9]+$/.test(trimmed)) return `gid://partners/App/${trimmed}`;
  return null;
}

export type RemoveAppState =
  | { ok: true }
  | { ok: false; error: { message: string } };

export async function removeAppAction(
  appGid: string,
): Promise<RemoveAppState> {
  const user = await requireUser();
  await deleteShopifyPartnerApp(user.id, appGid);
  revalidatePath("/dashboard/shopify");
  return { ok: true };
}

export async function syncAppAction(appGid: string): Promise<SyncResult> {
  const user = await requireUser();
  const result = await syncShopifyApp(user.id, appGid);
  revalidatePath("/dashboard/shopify");
  revalidatePath(`/dashboard/shopify/apps/${encodeURIComponent(appGid)}`);

  // Auto-generate intelligence report after successful sync (fire-and-forget)
  if (result.ok) {
    const { generateIntelligenceAction } = await import(
      "@/app/(app)/dashboard/(ecommerce)/shopify/apps/[appId]/_lib/actions"
    );
    generateIntelligenceAction(appGid).catch(() => {});
  }

  return result;
}

/**
 * Replace the Partner API token of a tracked app (the old one was revoked or
 * expired). Checked against Shopify before it is saved; the app, its events
 * and its workspace links stay as they are. Optionally syncs right after.
 */
export async function updateAppTokenAction(appGid: string, accessToken: string): Promise<SyncResult | { ok: false; error: { message: string } }> {
  const user = await requireUser();
  if (!isEncryptionConfigured()) return { ok: false, error: { message: "SHOPIFY_ENCRYPTION_KEY is not set on the server." } };
  const token = accessToken.trim();
  if (token.length < 20) return { ok: false, error: { message: "That token looks too short. Copy it from Partner Dashboard, Settings, Partner API clients." } };
  const app = await findShopifyPartnerApp(user.id, appGid);
  if (!app || !app.organizationId) return { ok: false, error: { message: "App not found. Remove it and add it again." } };
  const info = await fetchAppById(makePartnerClient({ organizationId: app.organizationId, accessToken: token }), appGid);
  if (!info.ok) {
    const e = info.error;
    const message =
      e.kind === "http_error" && (e.status === 401 || e.status === 403)
        ? "Shopify rejected this token. It needs the Manage apps permission and must belong to the same organization."
        : e.kind === "not_found"
          ? "This token cannot see the app. Use a token from the organization that owns it."
          : "Could not check the token with Shopify. Try again.";
    return { ok: false, error: { message } };
  }
  await upsertShopifyPartnerApp({
    userId: user.id,
    appGid,
    appName: app.appName,
    apiKey: app.apiKey,
    organizationId: app.organizationId,
    accessTokenEncrypted: encryptSecret(token),
  });
  revalidatePath("/dashboard/workspaces", "layout");
  return syncAppAction(appGid);
}
