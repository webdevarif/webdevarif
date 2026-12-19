import { headers } from "next/headers";

import { listApiKeys } from "@kit/database";

import { API_SCOPES } from "@/lib/api/scopes";
import { requireUser } from "@/lib/auth/session";
import { CRM_TOOL_SCOPES, TRACKER_TOOL_SCOPES, listClientTrackerToolDocs, listCrmToolDocs,
  listRoadmapToolDocs,
  ROADMAP_TOOL_SCOPES } from "@/lib/mcp/catalog";
import { allToolSpecs } from "@/lib/toolbox/spec";
import { TOOL_GROUPS } from "@/lib/toolbox/types";

import { ApiKeysPanel } from "@/app/(app)/dashboard/(developer)/api-keys/_components/api-keys-panel";

import { CodeBlock } from "./_components/code-block";
import { ToolAccordion, TrackerToolAccordion } from "./_components/tool-accordion";

export const metadata = {
  title: "Tools & MCP · webdevarif",
};

/**
 * Documentation for every reusable tool. There are deliberately no forms
 * here: tools run from Hermes / Claude over MCP, or over REST. Everything on
 * this page is generated from lib/toolbox/registry.ts and the MCP tracker
 * definitions, so it always matches what the endpoints really accept.
 */
export default async function ToolsDocsPage() {
  const user = await requireUser();
  const [keys, baseUrl] = await Promise.all([listApiKeys(user.id), resolveBaseUrl()]);
  const specs = allToolSpecs({ withEnvStatus: true });
  const trackerTools = listClientTrackerToolDocs();
  const crmTools = listCrmToolDocs();
  const roadmapTools = listRoadmapToolDocs();
  const notReady = specs.filter((s) => s.requires.some((r) => r.configured === false)).length;

  const mcpUrl = `${baseUrl}/api/mcp`;
  const claudeCmd = `claude mcp add --transport http webdevarif ${mcpUrl} \\\n  --header "Authorization: Bearer <your api key>"`;
  const hermesYaml = `mcp_servers:\n  webdevarif:\n    url: ${mcpUrl}\n    headers:\n      Authorization: "Bearer \${WEBDEVARIF_API_KEY}"`;

  const chip =
    "rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground";

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.01em]">Tools &amp; MCP</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Every reusable tool, as documentation only. Run them from Hermes, Claude or any MCP
            client, or over REST with an API key. Open a tool to see how it works, what to send and
            what comes back.
          </p>
        </div>
        <a
          href="/api/v1/tools?format=md"
          download="webdevarif-tools.md"
          className="inline-flex h-8 items-center rounded-md border border-border px-3 text-sm transition-colors hover:bg-muted/40"
        >
          Download .md
        </a>
      </header>

      <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Toolbox tools" value={specs.length} />
        <Stat label="CRM, client & invoice tools" value={crmTools.length + trackerTools.length} />
        <Stat label="Groups" value={TOOL_GROUPS.length + 2} />
        <Stat label="Waiting for a key" value={notReady} warn={notReady > 0} />
      </dl>

      <nav aria-label="Tool groups" className="mt-6 flex flex-wrap gap-2">
        {TOOL_GROUPS.map((g) => (
          <a key={g.id} href={`#group-${g.id}`} className={chip}>
            {g.label}
          </a>
        ))}
        <a href="#group-crm" className={chip}>
          CRM
        </a>
        <a href="#group-clients" className={chip}>
          Clients &amp; invoices
        </a>
        <a href="#connect" className={chip}>
          Connect &amp; keys
        </a>
      </nav>

      <div className="mt-10 space-y-12">
        {TOOL_GROUPS.map((g) => {
          const inGroup = specs.filter((s) => s.group === g.id);
          if (!inGroup.length) return null;
          return (
            <section key={g.id} id={`group-${g.id}`} className="scroll-mt-24 space-y-3">
              <GroupHeading title={g.label} blurb={g.blurb} count={inGroup.length} />
              <div className="space-y-2">
                {inGroup.map((s) => (
                  <ToolAccordion key={s.name} spec={s} baseUrl={baseUrl} />
                ))}
              </div>
            </section>
          );
        })}

        <section id="group-crm" className="scroll-mt-24 space-y-3">
          <GroupHeading
            title="CRM"
            blurb="Workspaces, items (tasks, posts, videos, outreach), goals and the activity diary. This is how Hermes reads where things stand and writes what it did."
            count={crmTools.length}
          />
          <div className="space-y-2">
            {crmTools.map((t) => (
              <TrackerToolAccordion
                key={t.name}
                name={t.name}
                description={t.description}
                scope={CRM_TOOL_SCOPES[t.name]}
                fields={t.fields}
              />
            ))}
          </div>
        </section>

        <section id="group-roadmap" className="scroll-mt-24 space-y-3">
          <GroupHeading
            title="Roadmap"
            blurb="Tracks, the release log and the now-and-next view of a workspace. Needs the roadmap:read or roadmap:write scope."
            count={roadmapTools.length}
          />
          <div className="space-y-2">
            {roadmapTools.map((t) => (
              <TrackerToolAccordion key={t.name} name={t.name} description={t.description} scope={ROADMAP_TOOL_SCOPES[t.name]} fields={t.fields} />
            ))}
          </div>
        </section>

        <section id="group-clients" className="scroll-mt-24 space-y-3">
          <GroupHeading
            title="Clients & invoices"
            blurb="Log priced work for a client, turn it into a PDF invoice, send it and record payment."
            count={trackerTools.length}
          />
          <div className="space-y-2">
            {trackerTools.map((t) => (
              <TrackerToolAccordion
                key={t.name}
                name={t.name}
                description={t.description}
                scope={TRACKER_TOOL_SCOPES[t.name]}
                fields={t.fields}
              />
            ))}
          </div>
        </section>

        <section id="connect" className="scroll-mt-24 space-y-5">
          <GroupHeading
            title="Connect & keys"
            blurb="One API key, one MCP URL. The key's scopes decide which tools it may run."
          />
          <div className="grid gap-3 lg:grid-cols-2">
            <CodeBlock label="MCP url (streamable http)" code={mcpUrl} />
            <CodeBlock
              label="REST"
              code={`POST ${baseUrl}/api/v1/tools/<name>\nGET  ${baseUrl}/api/v1/tools        (list as JSON)\nGET  ${baseUrl}/api/v1/tools?format=md`}
            />
            <CodeBlock label="Claude Code" code={claudeCmd} />
            <CodeBlock label="Hermes config.yaml" code={hermesYaml} />
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-label">Scopes</p>
            <ul className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
              {API_SCOPES.map((s) => (
                <li key={s.id} className="text-xs text-muted-foreground">
                  <code className="font-mono text-foreground">{s.id}</code> — {s.description}
                </li>
              ))}
            </ul>
          </div>
          <ApiKeysPanel keys={keys} />
        </section>
      </div>
    </div>
  );
}

function GroupHeading({ title, blurb, count }: { title: string; blurb: string; count?: number }) {
  return (
    <div className="flex items-end justify-between gap-4 border-b border-border pb-2">
      <div>
        <h2 className="text-xl font-semibold">{title}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{blurb}</p>
      </div>
      {count != null ? <span className="text-meta shrink-0">{count} tools</span> : null}
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <dt className="text-label">{label}</dt>
      <dd
        className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${warn ? "text-warning" : "text-foreground"}`}
      >
        {value}
      </dd>
    </div>
  );
}

async function resolveBaseUrl(): Promise<string> {
  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "https";
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "webdevarif.com";
  return `${proto}://${host}`;
}
