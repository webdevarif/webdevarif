import Link from "next/link";

import { cn } from "@kit/ui/lib/utils";

import { colorOf } from "@/lib/crm/palette";

/**
 * Building blocks of the CRM look (Flowen / pipeline references): white
 * cards on a warm light canvas, grey "wells" that hold sub-tiles, small
 * coloured chips, thin progress bars. Server components, no client JS.
 */

/** The one page width for every dashboard screen (same as @kit/ui PageContainer). */
export const PAGE_CONTAINER = "mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8";

export function PageShell({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn(PAGE_CONTAINER, className)}>{children}</div>;
}

export function PageTitle({
  title,
  subtitle,
  actions,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  /** Accepted for old call sites; not rendered (no kicker above titles). */
  eyebrow?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.01em] text-foreground">{title}</h1>
        {subtitle ? <p className="mt-1 text-[0.9375rem] text-muted-foreground">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({
  title,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("crm-card", className)}>
      {title ? (
        <header className="flex items-center justify-between gap-3 px-5 pt-4">
          <h2 className="text-[0.9375rem] font-semibold text-foreground">{title}</h2>
          {action}
        </header>
      ) : null}
      <div className={cn("p-5", title ? "pt-3" : "", bodyClassName)}>{children}</div>
    </section>
  );
}

/** Grey container holding white stat tiles (the "Pipeline Value" group). */
export function MetricGroup({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("crm-well p-2", className)}>
      <h2 className="px-2.5 pb-2 pt-1.5 text-[0.875rem] font-semibold text-foreground">{title}</h2>
      <div className="grid grid-cols-2 gap-2">{children}</div>
    </section>
  );
}

export function StatTile({
  label,
  value,
  hint,
  trend,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  /** positive = good (green ↑), negative = bad (red ↓), null = neutral */
  trend?: { text: string; good: boolean | null } | null;
}) {
  return (
    <div className="rounded-[var(--crm-r-card)] border border-border bg-gradient-to-b from-white to-[#fdfdfc] px-3.5 py-3 shadow-[var(--crm-shadow)]">
      <div className="text-[0.8125rem] text-muted-foreground">{label}</div>
      <div className="num mt-1.5 text-[1.5rem] font-semibold leading-none tracking-[-0.01em] text-foreground">{value}</div>
      {trend || hint ? (
        <div className="mt-2 flex items-center gap-1.5 text-[0.75rem] text-muted-foreground">
          {trend ? (
            <span
              className={cn(
                "num font-semibold",
                trend.good === true && "text-[#16a34a]",
                trend.good === false && "text-[#e5484d]",
              )}
            >
              {trend.text}
            </span>
          ) : null}
          {hint ? <span>{hint}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

const CHIP_TONES = {
  neutral: "bg-[#f2f2ef] text-[#55575c] ring-[#e6e6e2]",
  orange: "bg-[#fff1ea] text-[#c2410c] ring-[#ffd9c4]",
  amber: "bg-[#fff7e6] text-[#a16207] ring-[#fde7b0]",
  rose: "bg-[#fff0f2] text-[#be123c] ring-[#fecdd6]",
  green: "bg-[#ecfdf3] text-[#15803d] ring-[#bbf0cf]",
  sky: "bg-[#ecf8fe] text-[#0369a1] ring-[#bae6fd]",
} as const;

export type ChipTone = keyof typeof CHIP_TONES;

export function Chip({ tone = "neutral", children, className }: { tone?: ChipTone; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[1.375rem] shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--crm-r-chip)] px-1.5 text-[0.75rem] font-medium ring-1 ring-inset",
        CHIP_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function WorkspaceDot({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-[3px]", className)} style={{ background: colorOf(color).solid }} />;
}

export function Progress({ value, color = "#ff5b14", className }: { value: number; color?: string; className?: string }) {
  return (
    <div
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-[#efefec]", className)}
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(2, value)}%`, background: color }} />
    </div>
  );
}

/** Ten small segments, warm to green — the lead-score look. */
export function SegmentScore({ value, className }: { value: number; className?: string }) {
  const filled = Math.round(value / 10);
  return (
    <span className={cn("inline-flex items-center gap-[2px]", className)} aria-label={`${value} of 100`}>
      {Array.from({ length: 10 }, (_, i) => (
        <span
          key={i}
          className="h-3 w-[3px] rounded-[1px]"
          style={{
            background: i < filled ? (filled >= 7 ? "#22c55e" : filled >= 4 ? "#f5a524" : "#ff5b14") : "#e6e6e2",
          }}
        />
      ))}
    </span>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[var(--crm-r-card)] border border-dashed border-[#d6d6d0] bg-[#f8f8f6] px-6 py-10 text-center">
      <p className="text-[0.9375rem] font-medium text-foreground">{title}</p>
      {body ? <p className="mt-1 max-w-sm text-sm text-muted-foreground">{body}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function TextLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "text-[0.8125rem] font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline",
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[0.8125rem] font-medium text-[var(--crm-ink-2)]">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[0.75rem] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

/** The real logo: the orange key with a rising "w". Same file as the favicon. */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a 1 KB static SVG; next/image adds nothing here
    <img src="/logo.svg" alt="" width={size} height={size} className={cn("shrink-0 drop-shadow-[0_2px_3px_rgb(242_88_18/0.25)]", className)} />
  );
}

/** Logo image for a connected network (Facebook, LinkedIn …). */
export function ChannelLogo({ src, name, size = 18, className }: { src: string | null; name: string; size?: number; className?: string }) {
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static brand SVGs from /public/brand
    <img src={src} alt={name} width={size} height={size} className={cn("shrink-0 object-contain", className)} />
  );
}

/** Underlined tabs under a page title; the current one gets the orange rule. */
export function Tabs({ items, current }: { items: { href: string; label: string; icon?: React.ReactNode; count?: number }[]; current: string }) {
  return (
    <nav className="crm-tabs" aria-label="Sections">
      {items.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.href === current ? "page" : undefined} className="crm-tab">
          {t.icon}
          {t.label}
          {t.count != null ? <span className="num rounded-[var(--crm-r-chip)] bg-[#ececE8] px-1.5 text-[0.6875rem] font-semibold text-muted-foreground">{t.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
