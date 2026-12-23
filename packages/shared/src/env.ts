import { z } from "zod";

// Single source of truth for environment variables. Validate at load time
// so the app fails fast (build/start) when something is missing or malformed.
// Per blueprint §7: do not read process.env.X outside this module.

const EnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.url().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters"),
  SESSION_MAX_AGE: z.coerce.number().int().positive().default(604_800),

  // Google Maps Platform — server-side key used by the GM Prospecting
  // feature for Places Text Search + Place Details. Permissive at parse
  // time (empty string treated as unset) so a bad value doesn't break the
  // whole app's module evaluation. The Maps client checks length at the
  // call site and throws an actionable error.
  GOOGLE_MAPS_API_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  // OpenRouter — single LLM gateway covering Anthropic / OpenAI / Google /
  // Meta / Mistral / DeepSeek etc. Used by AI-powered tools. Empty string
  // treated as unset; LLM helpers throw an actionable error at call time
  // when missing, so the absence doesn't break unrelated routes.
  OPENROUTER_API_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  // FreeLLMAPI — self-hosted OpenAI-compatible chat-completion gateway.
  // When BOTH vars are set, chat() / chatJson() prefer FreeLLMAPI for
  // pure-text LLM calls and use the magic "auto" model (FreeLLMAPI does
  // its own internal routing). Calls that need OpenRouter-specific
  // features (web search plugin, vision/image_url parts, image
  // generation) automatically stay on OpenRouter. Leave unset to keep
  // behavior identical to OpenRouter-only.
  FREELLMAPI_BASE_URL: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  FREELLMAPI_API_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  // Groq — OpenAI-compatible API. Used for fast, free-tier Whisper
  // speech-to-text (whisper-large-v3) powering the English drill / tutor
  // "speak it back" feature. Far more reliable and cross-browser than the
  // browser Web Speech API. Empty string treated as unset; /api/transcribe
  // returns 501 with an actionable message when missing, and the client
  // falls back to the browser recognizer — so its absence breaks nothing.
  // Get a free key at https://console.groq.com/keys
  GROQ_API_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  // 32-byte symmetric key (base64) for AES-256-GCM encryption of secrets
  // at rest — currently the Shopify Partner access token. Generate with:
  //   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  // Empty string treated as unset; Shopify settings page refuses to save
  // credentials without it.
  SHOPIFY_ENCRYPTION_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  // Cloudflare Workers AI — free tier (~10k neurons/day) used as the
  // default FLUX image generator for Social Studio. Both optional —
  // when missing, the image generator falls back to OpenRouter (paid).
  // Find Account ID at dash.cloudflare.com (right sidebar).
  // Create an API token with permission "Account → Workers AI → Read".
  CF_ACCOUNT_ID: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  CF_API_TOKEN: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  // Tracker Machine — daily-rollup cron protection. The /api/track/cron
  // route demands `Authorization: Bearer <CRON_SECRET>`. Empty string
  // treated as unset; the route returns 401 when missing so an
  // unconfigured deployment fails closed. Kept in env because cron
  // auth is infra-level — the agent-facing /api/track/summary endpoint
  // uses DB-managed api_keys instead.
  // Pinterest app (developers.pinterest.com/apps) for the one-click
  // "Continue with Pinterest" connect. PINTEREST_ENV is "sandbox" while the
  // app has Trial access (pins are visible only to their creator) and
  // "production" once Standard access is approved.
  PINTEREST_APP_ID: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  PINTEREST_APP_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  PINTEREST_ENV: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  // Own developer apps for "Continue with Facebook" (Meta app, Pages API use
  // case) and "Continue with LinkedIn". LINKEDIN_SCOPES must match the
  // products on the LinkedIn app (see lib/crm/social-oauth.ts).
  X_CLIENT_ID: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  X_CLIENT_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  META_APP_ID: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  META_APP_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  LINKEDIN_CLIENT_ID: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  LINKEDIN_CLIENT_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  LINKEDIN_SCOPES: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  // Google OAuth client for "Continue with Google" (GA4 + Search Console, read only).
  GOOGLE_OAUTH_CLIENT_ID: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  GOOGLE_OAUTH_CLIENT_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  // GoFitment admin MCP (mcp.gofitment.com): the lead pipeline renders
  // prospect emails with its stored templates (template_render, read-only).
  // Unset = drafts are kept as plain text only.
  // Composio (server-side key): lists the Gmail accounts connected there and
  // makes the one-click "Connect Gmail" link, so nobody pastes a key in the
  // CRM. A user key (uak_) or a project key (ak_) both work.
  COMPOSIO_API_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  GOFITMENT_ADMIN_MCP_URL: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  GOFITMENT_ADMIN_MCP_TOKEN: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  CRON_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),

  // AuthPass — "Sign in with AuthPass" OIDC login, offered alongside the
  // existing email/password form. Register the app at
  // https://authpass.site (Dashboard → Connected apps) to get the client
  // id/secret; redirect URI must exactly match one saved there (scheme,
  // host, port, path) — register both prod and localhost URIs.
  // Optional: the button is hidden when unset.
  AUTHPASS_CLIENT_ID: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  AUTHPASS_CLIENT_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  AUTHPASS_ISSUER: z.url().default("https://authpass.site"),
});

export type Env = z.infer<typeof EnvSchema>;

function parseEnv(): Env {
  // During Next.js build (page data collection), env vars may not be
  // available. Return safe defaults so the build succeeds — real
  // validation happens at runtime when the server starts.
  if (process.env.NEXT_PHASE === "phase-production-build") {
    return {
      NODE_ENV: "production",
      DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://localhost:5432/placeholder",
      JWT_SECRET: process.env.JWT_SECRET ?? "build-time-placeholder-secret-that-is-long-enough",
      SESSION_MAX_AGE: 604_800,
      GOOGLE_MAPS_API_KEY: undefined,
      OPENROUTER_API_KEY: undefined,
      FREELLMAPI_BASE_URL: undefined,
      FREELLMAPI_API_KEY: undefined,
      GROQ_API_KEY: undefined,
      SHOPIFY_ENCRYPTION_KEY: undefined,
      CF_ACCOUNT_ID: undefined,
      CF_API_TOKEN: undefined,
      CRON_SECRET: undefined,
      COMPOSIO_API_KEY: undefined,
      GOFITMENT_ADMIN_MCP_URL: undefined,
      GOFITMENT_ADMIN_MCP_TOKEN: undefined,
      PINTEREST_APP_ID: undefined,
      PINTEREST_APP_SECRET: undefined,
      PINTEREST_ENV: undefined,
      X_CLIENT_ID: undefined,
      X_CLIENT_SECRET: undefined,
      META_APP_ID: undefined,
      META_APP_SECRET: undefined,
      LINKEDIN_CLIENT_ID: undefined,
      LINKEDIN_CLIENT_SECRET: undefined,
      LINKEDIN_SCOPES: undefined,
      GOOGLE_OAUTH_CLIENT_ID: undefined,
      GOOGLE_OAUTH_CLIENT_SECRET: undefined,
      AUTHPASS_CLIENT_ID: undefined,
      AUTHPASS_CLIENT_SECRET: undefined,
      AUTHPASS_ISSUER: "https://authpass.site",
    } as Env;
  }

  const result = EnvSchema.safeParse(process.env);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment variables:\n${issues}`);
  }
  return result.data;
}

export const env: Env = parseEnv();
