import type { z } from "zod";

import type { Scope } from "@/lib/api/scopes";

/**
 * The toolbox: every reusable capability (scrapers, validators, audits, AI
 * analysers, calculators) defined ONCE. From one definition we derive:
 *
 *   - the MCP tool          (lib/mcp/toolbox.ts → /api/mcp)
 *   - the REST endpoint     (/api/v1/tools/<name> + the legacy /api/v1/* paths)
 *   - the docs accordion    (/dashboard/api, and the exported markdown)
 *
 * So docs cannot drift from code: the input table is generated from the zod
 * schema the endpoint actually validates with.
 *
 * Tools are STATELESS: they never write to the database (caches excepted)
 * and never need a logged-in browser session. That is what makes them safe
 * to call from Hermes, Claude, cron, or a script.
 */

export const TOOL_GROUPS = [
  { id: "maps", label: "Google Maps", blurb: "Find local businesses, read their details and reviews." },
  { id: "leads", label: "Lead generation", blurb: "Find and verify contact emails, hunt Shopify stores." },
  { id: "website", label: "Website", blurb: "Tech stack, speed, domain/hosting and mobile checks for any URL." },
  { id: "seo", label: "SEO & AI search", blurb: "AI-search readiness, GEO, semantic and entity SEO audits." },
  { id: "strategy", label: "Strategy & research", blurb: "Competitors, buyer personas and growth maths." },
  { id: "shopify", label: "Shopify", blurb: "Shopify App Store listing audits." },
  { id: "social", label: "Social", blurb: "Social profile review from a screenshot or URL." },
  { id: "media", label: "Images", blurb: "Generate or critique marketing images." },
  { id: "links", label: "Short links", blurb: "Tracked short links (webdevarif.com/go/…) for pins, posts and videos: who clicked, from where, per workspace." },
  { id: "youtube", label: "YouTube research", blurb: "What people search, what is rising, what competitors post and which of their videos broke out. Free sources." },
] as const;

export type ToolGroupId = (typeof TOOL_GROUPS)[number]["id"];

export type ToolContext = {
  /** Owner of the API key / session that called the tool. */
  userId: string;
};

export type ToolDef<I extends z.ZodObject = z.ZodObject> = {
  /** snake_case. The MCP tool name and the `/api/v1/tools/<name>` slug. */
  name: string;
  group: ToolGroupId;
  title: string;
  /** One or two sentences: what you get. Also the MCP tool description. */
  summary: string;
  /** Step by step, what the tool really does under the hood. */
  howItWorks: string[];
  scope: Scope;
  input: I;
  /** Plain-language notes on the important output fields. */
  output: string[];
  /** Shortened, realistic example of `data`. */
  outputExample: unknown;
  /** Example input used in the docs (MCP args + curl body). */
  inputExample: z.input<I>;
  /** Env vars this tool needs to work. Shown with configured/missing status. */
  requires: string[];
  /** Who pays and roughly how much. */
  cost: string;
  /** Typical wall-clock time. */
  speed: string;
  /** Extra caveats worth knowing before calling. */
  notes?: string[];
  /** Older REST path that keeps working for this tool, if any. */
  legacyPath?: string;
  run: (input: z.output<I>, ctx: ToolContext) => Promise<unknown>;
};

/** Identity helper that keeps the input/run types tied together. */
export function defineTool<I extends z.ZodObject>(def: ToolDef<I>): ToolDef<I> {
  return def;
}

/**
 * A failure the caller can act on. `status` is used by the REST layer; MCP
 * returns the message as an error result.
 */
export class ToolError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 502,
  ) {
    super(message);
    this.name = "ToolError";
  }
}
