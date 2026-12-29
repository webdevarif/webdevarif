/**
 * Central catalog of API-key scopes for the public Developer API.
 *
 * Single source of truth shared by:
 *   - the key-creation server action (validates requested scopes)
 *   - the key-management UI (renders the toggle pills)
 *   - the `/api/v1/*` route handlers (gate each endpoint)
 *   - the Developer / API docs page (lists what each scope unlocks)
 *
 * Plain module (NOT `"use server"`) so const values can be imported into
 * client components without tripping the server-action export rules.
 */

export type ApiScope = {
  /** Stored verbatim in `api_keys.scopes` and checked at the endpoint. */
  id: string;
  /** Short human label for the dashboard. */
  label: string;
  /** One-line description of what the scope unlocks. */
  description: string;
};

export const API_SCOPES = [
  {
    id: "crm:read",
    label: "CRM — Read",
    description: "Read workspaces, items, goals, activity and the overview (where do I stand).",
  },
  {
    id: "crm:write",
    label: "CRM — Write",
    description: "Create and update workspaces, items, goals, and log what was done.",
  },
  {
    id: "roadmap:read",
    label: "Roadmap — Read",
    description: "Read a workspace's roadmap: tracks, releases, chapters, notes and schedule changes.",
  },
  {
    id: "roadmap:write",
    label: "Roadmap — Write",
    description: "Add and update tracks, releases, chapters, tasks and notes; import CHANGELOG.md.",
  },
  {
    id: "outreach:send",
    label: "Outreach — Send",
    description:
      "Lets an agent list waiting email drafts and send one from the workspace's connected mailbox (same checks and daily limit as the Send button).",
  },
  {
    id: "outreach:import",
    label: "Outreach — Import",
    description:
      "Lets the browser extension add App Store reviews you collect as outreach prospects. Nothing else.",
  },
  {
    id: "summary:read",
    label: "Project Summary",
    description:
      "Read project analytics, API metrics and uptime via /api/track/summary.",
  },
  {
    id: "gm:read",
    label: "GM / Google Maps",
    description:
      "Search Google Maps businesses and fetch full place details + lead score.",
  },
  {
    id: "website:read",
    label: "Website Details",
    description:
      "CMS detector, website speed, domain & hosting, mobile responsiveness.",
  },
  {
    id: "seo:read",
    label: "SEO Analysis",
    description:
      "AI SEO audit, entity SEO, semantic SEO, and GEO (generative engine optimization).",
  },
  {
    id: "leads:read",
    label: "Lead Generation",
    description:
      "Email finder, email validator, and Shopify store hunter.",
  },
  {
    id: "strategy:read",
    label: "Strategy & Research",
    description:
      "Competitor finder and analysis, buyer personas, funnel and A/B-test calculators.",
  },
  {
    id: "shopify:read",
    label: "Shopify Tools",
    description: "Shopify App Store listing audit.",
  },
  {
    id: "social:read",
    label: "Social Tools",
    description: "Social profile review from a screenshot or URL.",
  },
  {
    id: "youtube:read",
    label: "YouTube Research",
    description: "YouTube autocomplete, competitor upload watcher, outliers, Wikipedia trends and the title check (free sources).",
  },
  {
    id: "media:write",
    label: "Image Tools",
    description:
      "Generate and critique images (each call costs money on OpenRouter).",
  },
  {
    id: "focus:write",
    label: "Focus — Write",
    description:
      "Sync focus/break sessions from the FocusFlow desktop app to your account.",
  },
  {
    id: "focus:read",
    label: "Focus — Read",
    description:
      "Read your synced focus sessions and daily focus totals.",
  },
  {
    id: "clients:read",
    label: "Clients — Read",
    description:
      "List clients, read their tasks, and see what is ready to bill.",
  },
  {
    id: "clients:write",
    label: "Clients — Write",
    description:
      "Create clients and tasks, and move tasks through to done.",
  },
  {
    id: "invoices:read",
    label: "Invoices — Read",
    description:
      "List invoices, read line items, and get the public share link.",
  },
  {
    id: "invoices:write",
    label: "Invoices — Write",
    description:
      "Generate invoices from unbilled work, email them, and record payments.",
  },
] as const satisfies readonly ApiScope[];

export type Scope = (typeof API_SCOPES)[number]["id"];

export const ALL_SCOPES: Scope[] = API_SCOPES.map((s) => s.id);

/** True when `value` is a known scope id. */
export function isScope(value: string): value is Scope {
  return (ALL_SCOPES as readonly string[]).includes(value);
}
