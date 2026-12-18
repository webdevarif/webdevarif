import type { ProviderId } from "./channels";

/**
 * Workspace types. The type only shapes the workspace: which tabs it opens
 * with and which connections it suggests. Every workspace can still connect
 * anything.
 */
export const WORKSPACE_TYPES = {
  general: { label: "General", blurb: "Tasks, goals and a calendar", suggest: [] as ProviderId[] },
  shopify_app: { label: "Shopify app", blurb: "App installs, MRR and churn, plus its marketing", suggest: ["shopify_app", "facebook", "linkedin"] as ProviderId[] },
  website: { label: "Website", blurb: "Site analytics, content and posts", suggest: ["website", "facebook", "linkedin"] as ProviderId[] },
  social: { label: "Social brand", blurb: "Pages and accounts you post to", suggest: ["facebook", "instagram", "linkedin", "pinterest"] as ProviderId[] },
  youtube: { label: "YouTube channel", blurb: "Video plan and channel stats", suggest: ["youtube", "pinterest"] as ProviderId[] },
  outreach: { label: "Outreach", blurb: "Prospects, emails and follow-ups", suggest: ["linkedin"] as ProviderId[] },
} as const;

export type WorkspaceType = keyof typeof WORKSPACE_TYPES;
export const WORKSPACE_TYPE_KEYS = Object.keys(WORKSPACE_TYPES) as WorkspaceType[];

export function typeOf(t: string | null | undefined) {
  return WORKSPACE_TYPES[(t as WorkspaceType) ?? "general"] ?? WORKSPACE_TYPES.general;
}
