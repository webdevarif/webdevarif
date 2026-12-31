"use client";

import { Fragment, useEffect, useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@kit/ui/dialog";
import { cn } from "@kit/ui/lib/utils";

import { blogArticleAction, type ArticleView } from "@/app/(app)/dashboard/_crm/blog-actions";
import { STAGE_LABEL, keywordSpans, type Stage } from "@/lib/crm/blog-rules";

/**
 * One article in a dialog: the text on the left with its keywords marked
 * (main keyword in orange, the others in blue), the facts on the right.
 * Read only. The Markdown is turned into React text: no HTML from the article
 * is ever put on the page as HTML, so a <script> in it shows as text.
 */

type Marks = { main: string[]; other: string[] };

function highlight(text: string, marks: Marks, key: string): React.ReactNode[] {
  const spans = keywordSpans(text, [...marks.main, ...marks.other]);
  if (!spans.length) return [text];
  const out: React.ReactNode[] = [];
  let at = 0;
  spans.forEach((s, i) => {
    if (s.start > at) out.push(text.slice(at, s.start));
    const main = marks.main.some((m) => m.toLowerCase() === s.keyword.toLowerCase());
    out.push(
      <mark key={`${key}-${i}`} className={cn("rounded-[3px] px-0.5", main ? "bg-[#ffe3d3] text-[#9a3412]" : "bg-[#e0f2fe] text-[#075985]")} title={main ? "Main keyword" : "Keyword"}>
        {text.slice(s.start, s.end)}
      </mark>,
    );
    at = s.end;
  });
  if (at < text.length) out.push(text.slice(at));
  return out;
}

const safeHref = (h: string) => (/^(https?:\/\/|\/)/i.test(h) ? h : null);

/** Inline Markdown: **bold**, `code`, [text](url). Everything else is plain text. */
function inline(text: string, marks: Marks, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\))/g;
  let at = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text))) {
    if (m.index > at) out.push(...highlight(text.slice(at, m.index), marks, `${key}t${n}`));
    if (m[2]) out.push(<strong key={`${key}b${n}`}>{highlight(m[2], marks, `${key}bb${n}`)}</strong>);
    else if (m[3]) out.push(<code key={`${key}c${n}`} className="rounded bg-[#f2f2ef] px-1 text-[0.8125em]">{m[3]}</code>);
    else if (m[4]) {
      const href = safeHref(m[5]!);
      out.push(
        href ? (
          <a key={`${key}a${n}`} href={href.startsWith("/") ? `https://gofitment.com${href}` : href} target="_blank" rel="noopener noreferrer" className="text-[#c2410c] underline underline-offset-2">
            {highlight(m[4], marks, `${key}aa${n}`)}
          </a>
        ) : (
          <Fragment key={`${key}a${n}`}>{m[4]}</Fragment>
        ),
      );
    }
    at = m.index + m[0].length;
    n++;
  }
  if (at < text.length) out.push(...highlight(text.slice(at), marks, `${key}e`));
  return out;
}

function Markdown({ md, marks }: { md: string; marks: Marks }) {
  const blocks = md.replace(/\r\n/g, "\n").split(/\n{2,}/);
  return (
    <div className="space-y-3 text-[0.9375rem] leading-relaxed text-[var(--crm-ink-1,#1f2023)]">
      {blocks.map((b, i) => {
        const t = b.trim();
        if (!t) return null;
        const h = t.match(/^(#{1,4})\s+(.*)$/);
        if (h && !t.includes("\n")) {
          const lvl = h[1]!.length;
          const cls = lvl <= 2 ? "pt-2 text-[1.125rem] font-semibold" : "pt-1 text-[1rem] font-semibold";
          return lvl <= 2 ? (
            <h3 key={i} className={cls}>
              {inline(h[2]!, marks, `h${i}`)}
            </h3>
          ) : (
            <h4 key={i} className={cls}>
              {inline(h[2]!, marks, `h${i}`)}
            </h4>
          );
        }
        const lines = t.split("\n");
        if (lines.every((l) => /^\s*[-*]\s+/.test(l)))
          return (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*[-*]\s+/, ""), marks, `u${i}.${j}`)}</li>
              ))}
            </ul>
          );
        if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l)))
          return (
            <ol key={i} className="list-decimal space-y-1 pl-5">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*\d+[.)]\s+/, ""), marks, `o${i}.${j}`)}</li>
              ))}
            </ol>
          );
        if (lines.every((l) => l.startsWith(">")))
          return (
            <blockquote key={i} className="border-l-2 border-[#ffd9c4] pl-3 text-[var(--crm-ink-2)]">
              {inline(lines.map((l) => l.replace(/^>\s?/, "")).join(" "), marks, `q${i}`)}
            </blockquote>
          );
        if (lines.length > 1 && lines.every((l) => l.trim().startsWith("|")))
          return (
            <pre key={i} className="overflow-x-auto rounded-[8px] bg-[#f7f7f5] p-3 text-[0.75rem] leading-snug">
              {t}
            </pre>
          );
        return <p key={i}>{inline(lines.join(" "), marks, `p${i}`)}</p>;
      })}
    </div>
  );
}

const fmtN = (n: number | null) => (n === null ? "not read" : n.toLocaleString("en-US"));

function Facts({ a, workspace }: { a: ArticleView; workspace: string }) {
  void workspace;
  const passed = a.checks.filter((c) => c.ok).length;
  const url = a.url ?? `https://gofitment.com/blog/${a.slug}/`;
  return (
    <div className="space-y-5 text-[0.8125rem]">
      <section>
        <h4 className="mb-1.5 text-[0.75rem] font-semibold uppercase tracking-wide text-muted-foreground">How Google may show it</h4>
        <div className="rounded-[8px] border border-[var(--crm-line)] bg-white p-3">
          <div className="truncate text-[0.75rem] text-[#3c7a3c]">{url.replace(/^https?:\/\//, "")}</div>
          <div className="mt-0.5 line-clamp-2 text-[1rem] leading-snug text-[#1a0dab]">{a.title}</div>
          <div className="mt-1 line-clamp-3 text-[0.8125rem] leading-snug text-[#4d5156]">{a.description ?? <span className="italic text-muted-foreground">No description sent yet.</span>}</div>
        </div>
      </section>

      <section>
        <h4 className="mb-1.5 text-[0.75rem] font-semibold uppercase tracking-wide text-muted-foreground">Keywords</h4>
        {a.keywords.length ? (
          <table className="w-full text-left">
            <thead className="text-[0.6875rem] text-muted-foreground">
              <tr>
                <th className="pb-1 font-medium">Search</th>
                <th className="pb-1 text-right font-medium">In post</th>
                <th className="pb-1 text-right font-medium">A month</th>
                <th className="pb-1 text-right font-medium">Difficulty</th>
              </tr>
            </thead>
            <tbody>
              {a.keywords.map((k) => (
                <tr key={k.keyword} className="border-t border-[var(--crm-line)]">
                  <td className="py-1 pr-2">
                    <mark className={cn("rounded-[3px] px-1", k.main ? "bg-[#ffe3d3] text-[#9a3412]" : "bg-[#e0f2fe] text-[#075985]")}>{k.keyword}</mark>
                    {k.main ? <span className="ml-1 text-[0.6875rem] text-muted-foreground">main</span> : null}
                  </td>
                  <td className="num py-1 text-right">{k.used}×</td>
                  <td className={cn("num py-1 text-right", k.volume === null && "text-muted-foreground")}>{fmtN(k.volume)}</td>
                  <td className={cn("num py-1 text-right", k.difficulty === null && "text-muted-foreground")}>{k.difficulty === null ? "not read" : `${k.difficulty}/100`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-muted-foreground">Not sent yet.</p>
        )}
      </section>

      <section>
        <h4 className="mb-1.5 text-[0.75rem] font-semibold uppercase tracking-wide text-muted-foreground">
          SEO checks {a.checks.length ? <span className="num font-normal normal-case">· {passed}/{a.checks.length} pass</span> : null}
        </h4>
        {a.checks.length ? (
          <ul className="space-y-1">
            {a.checks.map((c) => (
              <li key={c.check} className="flex items-start gap-2">
                <span className={cn("mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[0.625rem] font-bold text-white", c.ok ? "bg-[#15803d]" : "bg-[#be123c]")} aria-label={c.ok ? "pass" : "fail"}>
                  {c.ok ? "✓" : "!"}
                </span>
                <span>
                  {c.check}
                  {c.detail ? <span className="text-muted-foreground"> · {c.detail}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Not sent yet.</p>
        )}
      </section>

      <section>
        <h4 className="mb-1.5 text-[0.75rem] font-semibold uppercase tracking-wide text-muted-foreground">Pictures</h4>
        {a.images.length ? (
          <ul className="grid grid-cols-2 gap-2">
            {a.images.map((i) => (
              <li key={i.id} className="overflow-hidden rounded-[8px] border border-[var(--crm-line)] bg-[#f7f7f5]">
                {/* eslint-disable-next-line @next/next/no-img-element -- private picture streamed by the CRM */}
                <img src={`/api/crm/blog-image?id=${i.id}`} alt={i.scene} loading="lazy" className="aspect-video w-full object-cover" />
                <div className="px-2 py-1.5 text-[0.6875rem] leading-snug text-muted-foreground">
                  <span className="font-medium text-foreground">{i.role === "cover" ? "Cover" : "In text"}</span>
                  {i.costUsd !== null ? <span className="num"> · ${i.costUsd.toFixed(3)}</span> : null}
                  {i.width && i.height ? <span className="num"> · {i.width}×{i.height}</span> : null}
                  <span className="line-clamp-2" title={i.scene}>
                    {i.scene}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">No pictures made for it.</p>
        )}
      </section>

      <section>
        <h4 className="mb-1.5 text-[0.75rem] font-semibold uppercase tracking-wide text-muted-foreground">Links to our pages</h4>
        {a.internalLinks.length ? (
          <ul className="space-y-0.5">
            {a.internalLinks.map((l) => {
              const href = safeHref(l);
              return (
                <li key={l} className="truncate">
                  {href ? (
                    <a href={href.startsWith("/") ? `https://gofitment.com${href}` : href} target="_blank" rel="noopener noreferrer" className="text-[#c2410c] underline-offset-2 hover:underline">
                      {l.replace(/^https?:\/\//, "")}
                    </a>
                  ) : (
                    l
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-muted-foreground">None sent.</p>
        )}
      </section>

      <section>
        <h4 className="mb-1.5 text-[0.75rem] font-semibold uppercase tracking-wide text-muted-foreground">Questions it answers</h4>
        {a.questions.length ? (
          <ul className="list-disc space-y-0.5 pl-4">
            {a.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">None sent.</p>
        )}
      </section>

      {a.stages.length ? (
        <section>
          <h4 className="mb-1.5 text-[0.75rem] font-semibold uppercase tracking-wide text-muted-foreground">Steps</h4>
          <ul className="space-y-1">
            {a.stages.map((s) => (
              <li key={s.stage} className="flex items-start gap-2">
                <span className={cn("mt-1 size-2 shrink-0 rounded-full", s.state === "done" ? "bg-[#15803d]" : s.state === "failed" ? "bg-[#be123c]" : "animate-pulse bg-[#f25812]")} />
                <span>
                  {STAGE_LABEL[s.stage as Stage] ?? s.stage}: {s.state}
                  {s.note ? <span className="text-muted-foreground"> · {s.note}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export function ArticleButton({ workspace, slug, title, sub, children, className, autoOpen = false }: { workspace: string; slug: string; title: string; sub: string; children: React.ReactNode; className?: string; autoOpen?: boolean }) {
  const [open, setOpen] = useState(autoOpen);
  const [state, setState] = useState<{ loading: boolean; a: ArticleView | null; error: string | null }>({ loading: false, a: null, error: null });

  useEffect(() => {
    if (!open || state.a || state.loading) return;
    setState({ loading: true, a: null, error: null });
    blogArticleAction(workspace, slug)
      .then((r) => setState({ loading: false, a: r.ok ? r.article : null, error: r.ok ? null : r.message }))
      .catch(() => setState({ loading: false, a: null, error: "Could not load the article." }));
  }, [open, state.a, state.loading, workspace, slug]);

  const a = state.a;
  const marks: Marks = { main: a?.keywords.filter((k) => k.main).map((k) => k.keyword) ?? [], other: a?.keywords.filter((k) => !k.main).map((k) => k.keyword) ?? [] };
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-label={`Open ${title}`}>
        {children}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] w-[calc(100vw-1.5rem)] gap-0 overflow-hidden p-0 sm:max-w-[1180px]">
          <DialogHeader className="border-b border-[var(--crm-line)] px-5 pb-3 pt-5">
            <DialogTitle className="pr-8 text-[1.0625rem] font-semibold leading-snug">{title}</DialogTitle>
            <DialogDescription className="text-[0.8125rem]">{sub}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[calc(92vh-5.5rem)] overflow-y-auto">
            {state.loading ? <p className="px-5 py-8 text-[0.875rem] text-muted-foreground">Loading…</p> : null}
            {state.error ? <p className="px-5 py-8 text-[0.875rem] text-[#b42318]">{state.error}</p> : null}
            {a ? (
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px]">
                <div className="order-2 min-w-0 px-5 py-5 lg:order-1">
                  {a.markdown ? (
                    <>
                      <div className="mb-3 flex flex-wrap gap-3 text-[0.75rem] text-muted-foreground">
                        <span>
                          <mark className="rounded-[3px] bg-[#ffe3d3] px-1 text-[#9a3412]">main keyword</mark>
                        </span>
                        <span>
                          <mark className="rounded-[3px] bg-[#e0f2fe] px-1 text-[#075985]">other keywords</mark>
                        </span>
                        {a.updatedAt ? <span>Sent {new Date(a.updatedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" })}</span> : null}
                      </div>
                      <Markdown md={a.markdown} marks={marks} />
                    </>
                  ) : (
                    <p className="text-[0.875rem] text-muted-foreground">The text is not written yet. It shows here as soon as the worker sends it.</p>
                  )}
                </div>
                <aside className="order-1 border-b border-[var(--crm-line)] bg-[#fbfbfa] px-5 py-5 lg:order-2 lg:border-b-0 lg:border-l">
                  <Facts a={a} workspace={workspace} />
                </aside>
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
