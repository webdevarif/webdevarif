import * as React from "react"

import { cn } from "../lib/utils"

// Canonical page header: `.text-label` eyebrow + Syne h1 + `// ...` description,
// with an optional right-aligned action slot. Locks the H1 scale that ~38 pages
// already use, so peer pages stop rendering titles at 30/36/48/60px at random.
//   default → every standard feature page (text-3xl/sm:4xl)
//   hero    → the /dashboard landing only (text-4xl/sm:5xl)
//   detail  → dense detail/sub pages (text-2xl/sm:3xl)
const TITLE_SIZE = {
  default: "text-[1.75rem] font-semibold leading-tight tracking-[-0.01em]",
  hero: "text-[2rem] font-semibold leading-tight tracking-[-0.01em]",
  detail: "text-[1.5rem] font-semibold leading-tight tracking-[-0.01em]",
} as const

/**
 * Canonical page header: title, one plain line under it, actions on the
 * right. `eyebrow` is accepted for old call sites but no longer rendered.
 */
function PageHeader({
  eyebrow: _eyebrow,
  title,
  description,
  action,
  size = "default",
  className,
  ...props
}: Omit<React.ComponentProps<"header">, "title"> & {
  eyebrow?: React.ReactNode
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  size?: keyof typeof TITLE_SIZE
}) {
  return (
    <header
      data-slot="page-header"
      className={cn("mb-6 flex flex-wrap items-end justify-between gap-4", className)}
      {...props}
    >
      <div className="min-w-0">
        <h1 className={cn("text-foreground", TITLE_SIZE[size])}>{title}</h1>
        {description ? <p className="mt-1 text-[0.9375rem] text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
    </header>
  )
}

export { PageHeader }
