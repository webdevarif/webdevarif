import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";

import {
  findActiveApiKeyByHash,
  touchApiKeyLastUsed,
  type ApiKeyRow,
} from "@kit/database";

import { ALL_SCOPES } from "@/lib/api/scopes";
import { registerClientTrackerTools } from "@/lib/mcp/client-tracker";
import { registerCrmTools } from "@/lib/mcp/crm";
import { registerRoadmapTools } from "@/lib/mcp/roadmap";
import { registerToolboxTools } from "@/lib/mcp/toolbox";
import { extractBearerToken, hashApiKey } from "@/lib/tracker/api-key";
import { allow } from "@/lib/tracker/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Remote MCP endpoint: the CRM (workspaces, items, goals, activity), the
 * Client Tracker (clients, tasks, invoices) and the
 * toolbox (maps, leads, website, SEO, strategy, Shopify, social, images).
 *
 * Streamable HTTP, stateless — one server instance per request, so any node
 * can serve any call and nothing has to be kept warm between them.
 *
 * Auth reuses the dashboard's API keys: `Authorization: Bearer <key>` is
 * hashed and looked up exactly the way `/api/v1/*` does it. Any scope lets a
 * key connect; every tool then re-checks the specific scope it needs, so a
 * read-only key can browse but never bill, and a leads key cannot run the
 * paid image tools.
 *
 * Connect from Claude Code:
 *   claude mcp add --transport http webdevarif https://<host>/api/mcp \
 *     --header "Authorization: Bearer <key>"
 */
/** Any known scope may connect; each tool re-checks the one it needs. */
const CONNECT_SCOPES: readonly string[] = ALL_SCOPES;

/** Generous for an agent, still capped if a key ever leaks. */
const PER_MINUTE = 120;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

type AuthOutcome =
  | { ok: true; key: ApiKeyRow }
  | { ok: false; response: Response };

/**
 * A 401 that tells the caller how to fix it. MCP clients surface this text
 * to the user, so a bad key should read as instructions, not a status code.
 */
function unauthorized(message: string, status = 401): Response {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32001, message }, id: null },
    {
      status,
      headers: {
        ...CORS_HEADERS,
        ...(status === 401
          ? { "WWW-Authenticate": 'Bearer realm="webdevarif"' }
          : {}),
      },
    },
  );
}

async function authenticate(req: Request): Promise<AuthOutcome> {
  const token = extractBearerToken(req);
  if (!token) {
    return {
      ok: false,
      response: unauthorized(
        "Missing 'Authorization: Bearer <key>'. Create a key in the dashboard under Projects → API Keys.",
      ),
    };
  }

  const key = await findActiveApiKeyByHash(hashApiKey(token));
  if (!key) {
    return { ok: false, response: unauthorized("Invalid or revoked API key.") };
  }

  if (!CONNECT_SCOPES.some((s) => key.scopes.includes(s))) {
    return {
      ok: false,
      response: unauthorized(
        "This key has no scopes. Edit it under Projects → API Keys and grant the scopes for the tools you want.",
        403,
      ),
    };
  }

  const verdict = allow(`mcp:${key.id}`, PER_MINUTE);
  if (!verdict.ok) {
    return {
      ok: false,
      response: Response.json(
        {
          jsonrpc: "2.0",
          error: { code: -32000, message: "Too many requests." },
          id: null,
        },
        {
          status: 429,
          headers: {
            ...CORS_HEADERS,
            "Retry-After": String(Math.ceil(verdict.retryAfterMs / 1000)),
          },
        },
      ),
    };
  }

  void touchApiKeyLastUsed(key.id);
  return { ok: true, key };
}

/** Origin of this deployment, so tools can hand back working links. */
function baseUrlOf(req: Request): string {
  const h = req.headers;
  const url = new URL(req.url);
  const proto = h.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? url.host;
  return `${proto}://${host}`;
}

/**
 * The handler is built once; the factory runs per request and receives the
 * `authInfo` we verified, so every server instance is already scoped to one
 * user's data before a single tool can run.
 */
const handler = createMcpHandler(({ authInfo }) => {
  const extra = authInfo?.extra as
    | { key: ApiKeyRow; baseUrl: string }
    | undefined;
  if (!extra) {
    // Unreachable via POST below, which authenticates first. Failing loudly
    // beats silently handing out an unscoped server.
    throw new Error("MCP handler invoked without verified auth context");
  }
  const server = new McpServer(
    { name: "webdevarif", version: "2.0.0" },
    { capabilities: { tools: {} } },
  );
  registerCrmTools(server, extra.key);
  registerRoadmapTools(server, extra.key);
  registerClientTrackerTools(server, extra.key, extra.baseUrl);
  registerToolboxTools(server, extra.key, extra.baseUrl);
  return server;
});

export async function POST(req: Request): Promise<Response> {
  const auth = await authenticate(req);
  if (!auth.ok) return auth.response;

  const res = await handler.fetch(req, {
    authInfo: {
      token: "api-key",
      clientId: auth.key.id,
      scopes: auth.key.scopes,
      extra: { key: auth.key, baseUrl: baseUrlOf(req) },
    },
  });

  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

/**
 * Stateless mode keeps no session to resume, so there is no server-initiated
 * stream to open. Answer with something a human who pasted the URL into a
 * browser can act on.
 */
export async function GET(): Promise<Response> {
  return Response.json(
    {
      name: "webdevarif",
      transport: "streamable-http",
      mode: "stateless",
      hint: 'POST JSON-RPC here with "Authorization: Bearer <api key>". Add it to Claude Code with: claude mcp add --transport http webdevarif <this-url> --header "Authorization: Bearer <key>"',
    },
    { status: 200, headers: CORS_HEADERS },
  );
}

export async function DELETE(): Promise<Response> {
  // No sessions to terminate in stateless mode; succeed so clients that
  // always send a teardown do not report a spurious error on disconnect.
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
