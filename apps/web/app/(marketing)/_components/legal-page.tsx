import type { ReactNode } from "react";

export const LEGAL_UPDATED = "December 19, 2026";
export const LEGAL_CONTACT = "webdeveloperarif@gmail.com";

export type LegalSection = { id: string; title: string; body: ReactNode };

/** Shared shell for the public legal pages (dark site look, readable column). */
export function LegalPage({
  title,
  intro,
  sections,
}: {
  title: string;
  intro: ReactNode;
  sections: LegalSection[];
}) {
  return (
    <div className="mx-auto w-full max-w-3xl px-6 pb-24 pt-32 lg:px-8">
      <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{title}</h1>
      <p className="mt-3 text-sm text-muted-foreground">Last updated: {LEGAL_UPDATED}</p>
      <div className="mt-8 space-y-4 text-[0.95rem] leading-relaxed text-muted-foreground">{intro}</div>

      <nav aria-label="Contents" className="mt-10 rounded-lg border border-border bg-[#0a0a0a] p-5">
        <p className="text-sm font-bold text-foreground">Contents</p>
        <ol className="mt-3 grid gap-1.5 text-sm sm:grid-cols-2">
          {sections.map((s, i) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="text-muted-foreground transition-colors hover:text-primary">
                {i + 1}. {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="mt-12 space-y-10">
        {sections.map((s, i) => (
          <section key={s.id} id={s.id} className="scroll-mt-28">
            <h2 className="text-xl font-bold text-foreground">
              {i + 1}. {s.title}
            </h2>
            <div className="mt-3 space-y-3 text-[0.95rem] leading-relaxed text-muted-foreground [&_a]:text-primary [&_a:hover]:underline [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-foreground">
              {s.body}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
