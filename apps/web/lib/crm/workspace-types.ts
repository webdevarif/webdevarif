import type { ProviderId } from "./channels";

/**
 * Workspace types. The type shapes the workspace: which tabs it shows and
 * which connections it suggests. Every workspace can still connect anything
 * (a Shopify app can have its own YouTube, Pinterest and Instagram).
 */

export type WorkspaceTab = "overview" | "production" | "blog" | "calendar" | "outreach" | "analytics" | "roadmap";

type TypeDef = { label: string; blurb: string; suggest: ProviderId[]; tabs: WorkspaceTab[] };

export const WORKSPACE_TYPES = {
  general: { label: "General / personal", blurb: "Tasks, goals and a calendar", suggest: [], tabs: ["overview", "calendar", "roadmap"] },
  shopify_app: {
    label: "Shopify app",
    blurb: "App installs, MRR and churn, plus its own marketing channels",
    suggest: ["shopify_app", "youtube", "pinterest", "instagram", "facebook", "linkedin"],
    tabs: ["overview", "production", "blog", "calendar", "outreach", "analytics", "roadmap"],
  },
  saas: {
    label: "SaaS product",
    blurb: "A web product outside Shopify: signups, payments, roadmap and its marketing",
    suggest: ["website", "facebook", "youtube", "linkedin", "instagram"],
    tabs: ["overview", "production", "blog", "calendar", "outreach", "analytics", "roadmap"],
  },
  website: { label: "Website", blurb: "Site analytics, content and posts", suggest: ["website", "facebook", "pinterest", "linkedin"], tabs: ["overview", "production", "blog", "calendar", "analytics", "roadmap"] },
  social: {
    label: "Social & affiliate",
    blurb: "Pinterest, Instagram and other accounts that earn from products or affiliate links",
    suggest: ["pinterest", "instagram", "facebook", "youtube"],
    tabs: ["overview", "production", "calendar", "analytics"],
  },
  youtube: { label: "YouTube channel", blurb: "Video plan, channel stats and its Facebook Page", suggest: ["youtube", "facebook", "instagram"], tabs: ["overview", "production", "calendar", "analytics"] },
  outreach: { label: "Outreach", blurb: "Prospects, emails and follow-ups", suggest: ["linkedin"], tabs: ["overview", "calendar", "outreach"] },
} satisfies Record<string, TypeDef>;

export type WorkspaceType = keyof typeof WORKSPACE_TYPES;
export const WORKSPACE_TYPE_KEYS = Object.keys(WORKSPACE_TYPES) as WorkspaceType[];

export function typeOf(t: string | null | undefined): TypeDef {
  return WORKSPACE_TYPES[(t as WorkspaceType) ?? "general"] ?? WORKSPACE_TYPES.general;
}

export function hasTab(type: string | null | undefined, tab: WorkspaceTab): boolean {
  return typeOf(type).tabs.includes(tab);
}

/** How a workspace is meant to earn. A workspace can have several. */
export const MONEY_GOALS = {
  own_product: { label: "Own product or app", hint: "Installs, signups and subscriptions of something you built" },
  services: { label: "Services / clients", hint: "Leads for paid work" },
  gumroad: { label: "Gumroad products", hint: "Digital products sold on Gumroad" },
  marketplace: { label: "Template marketplace", hint: "Envato, Creative Market and similar" },
  affiliate: { label: "Affiliate links", hint: "Shopify, Hostinger, Elementor and other programmes" },
  amazon: { label: "Amazon affiliate", hint: "Amazon Associates links, with the required disclosure" },
  ads: { label: "Platform ads", hint: "YouTube AdSense, Facebook content monetisation" },
  sponsorship: { label: "Sponsorships", hint: "Paid placements" },
} as const;
export type MoneyGoal = keyof typeof MONEY_GOALS;
export const MONEY_GOAL_KEYS = Object.keys(MONEY_GOALS) as MoneyGoal[];
