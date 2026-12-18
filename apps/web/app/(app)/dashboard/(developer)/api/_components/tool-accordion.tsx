import { Badge } from "@kit/ui/badge";
import { cn } from "@kit/ui/lib/utils";

import type { ToolField, ToolSpec } from "@/lib/toolbox/spec";

import { CodeBlock } from "./code-block";

/**
 * One tool as a native <details> accordion: no client JS, keyboard and
 * screen-reader friendly, and Chrome's find-in-page opens a closed panel
 * when the match is inside it.
 */
export function ToolAccordion({ spec, baseUrl }: { spec: ToolSpec; baseUrl: string }) {
  const missing = spec.requires.filter((r) => r.configured === false);
  const curl = [
    `curl -X POST ${baseUrl}${spec.restPath} \\`,
    `  -H "Authorization: Bearer $WEBDEVARIF_API_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${JSON.stringify(spec.inputExample)}'`,
  ].join("\n");

  return (
    <details
      id={`tool-${spec.name}`}
      className="group scroll-mt-24 rounded-lg border border-border bg-card open:border-foreground/20"
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 marker:hidden [&::-webkit-details-marker]:hidden">
        <Chevron />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-foreground">{spec.title}</span>
            <code className="font-mono text-xs text-muted-foreground">{spec.name}</code>
          </div>
          <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground group-open:hidden">
            {spec.summary}
          </p>
        </div>
        <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
          <span className="text-meta">{spec.speed}</span>
          <Badge variant={missing.length ? "warning" : "success"}>
            {missing.length ? "needs key" : "ready"}
          </Badge>
        </div>
      </summary>

      <div className="space-y-6 border-t border-border px-4 py-5">
        <p className="text-sm leading-relaxed text-foreground">{spec.summary}</p>

        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <Meta label="MCP tool"><code className="font-mono">{spec.name}</code></Meta>
          <Meta label="Scope"><code className="font-mono">{spec.scope}</code></Meta>
          <Meta label="REST">
            <code className="font-mono">POST {spec.restPath}</code>
            {spec.legacyPath ? (
              <span className="text-meta block">also {spec.legacyPath}</span>
            ) : null}
          </Meta>
          <Meta label="Time · cost">
            {spec.speed} · {spec.cost}
          </Meta>
        </dl>

        {spec.requires.length ? (
          <Section title="Needs">
            <ul className="flex flex-wrap gap-2">
              {spec.requires.map((r) => (
                <li key={r.label}>
                  <Badge
                    variant={r.configured === false ? "warning" : r.configured ? "success" : "neutral"}
                    className="normal-case tracking-normal"
                  >
                    {r.label}
                    {r.configured === false ? " — not set" : r.configured ? " — set" : ""}
                  </Badge>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        <Section title="How it works">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground marker:font-mono marker:text-xs">
            {spec.howItWorks.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </Section>

        <Section title="Input">
          <FieldTable fields={spec.fields} />
        </Section>

        <Section title="Output">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            {spec.output.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </Section>

        {spec.notes.length ? (
          <Section title="Notes">
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-warning">
              {spec.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </Section>
        ) : null}

        <div className="grid gap-3 lg:grid-cols-2">
          <CodeBlock label="MCP arguments" code={JSON.stringify(spec.inputExample, null, 2)} />
          <CodeBlock label="output data (shortened)" code={JSON.stringify(spec.outputExample, null, 2)} />
        </div>
        <CodeBlock label="REST · curl" code={curl} />
      </div>
    </details>
  );
}

/** A Client Tracker tool: description + input only (output is a text summary). */
export function TrackerToolAccordion({
  name,
  description,
  scope,
  fields,
}: {
  name: string;
  description: string;
  scope: string | undefined;
  fields: ToolField[];
}) {
  return (
    <details id={`tool-${name}`} className="group scroll-mt-24 rounded-lg border border-border bg-card open:border-foreground/20">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <Chevron />
        <div className="min-w-0 flex-1">
          <code className="font-mono text-sm text-foreground">{name}</code>
          <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground group-open:hidden">{description}</p>
        </div>
        {scope ? <Badge className="hidden sm:inline-flex">{scope}</Badge> : null}
      </summary>
      <div className="space-y-5 border-t border-border px-4 py-5">
        <p className="text-sm leading-relaxed text-foreground">{description}</p>
        <Section title="Input">
          <FieldTable fields={fields} />
        </Section>
        <Section title="Output">
          <p className="text-sm text-muted-foreground">
            A short, readable text summary for the agent (amounts formatted in the client&apos;s currency, ids included for follow-up calls).
          </p>
        </Section>
      </div>
    </details>
  );
}

function FieldTable({ fields }: { fields: ToolField[] }) {
  if (!fields.length) return <p className="text-sm text-muted-foreground">No input.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="bg-muted/30">
          <tr className="text-label">
            <th className="px-3 py-2 font-normal">Field</th>
            <th className="px-3 py-2 font-normal">Type</th>
            <th className="px-3 py-2 font-normal">Required</th>
            <th className="px-3 py-2 font-normal">Notes</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((f) => (
            <tr key={f.name} className="border-t border-border align-top">
              <td className="px-3 py-2">
                <code className="font-mono text-foreground">{f.name}</code>
              </td>
              <td className="px-3 py-2">
                <code className="text-data text-muted-foreground">{f.type}</code>
              </td>
              <td className="px-3 py-2">
                {f.required ? (
                  <Badge variant="primary">yes</Badge>
                ) : (
                  <span className="text-meta">
                    no{f.defaultValue ? ` · default ${f.defaultValue}` : ""}
                  </span>
                )}
              </td>
              <td className="px-3 py-2 text-muted-foreground">
                {f.description}
                {f.constraints ? <span className="text-meta block">{f.constraints}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h4 className="text-label">{title}</h4>
      {children}
    </section>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-background/50 px-3 py-2">
      <dt className="text-label">{label}</dt>
      <dd className="mt-1 break-words text-foreground">{children}</dd>
    </div>
  );
}

function Chevron({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden
      className={cn(
        "size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-90",
        className,
      )}
    >
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
