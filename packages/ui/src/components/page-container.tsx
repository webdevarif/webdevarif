import * as React from "react"

import { cn } from "../lib/utils"

// Canonical page wrapper. The (app) layout's <main> applies no width/padding,
// so every page used to re-declare `mx-auto max-w-Nxl px-N py-10` and they
// drifted (5 distinct widths, px-8 vs px-6/sm:px-8). One source of truth here;
// pick the measure with a prop.
//   default → data/standard pages   wide → wide tables/dashboards
//   narrow  → reading-width          form → single-form / settings
// Every width maps to the same container on purpose: the dashboard keeps one
// page width everywhere (same as the CRM PageShell). Narrow content sets its
// own max-width inside, left-aligned.
const CONTAINER = "mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
const WIDTHS = {
  default: CONTAINER,
  wide: CONTAINER,
  narrow: CONTAINER,
  form: CONTAINER,
} as const

function PageContainer({
  width = "default",
  className,
  ...props
}: React.ComponentProps<"div"> & { width?: keyof typeof WIDTHS }) {
  return (
    <div
      data-slot="page-container"
      className={cn(WIDTHS[width], className)}
      {...props}
    />
  )
}

export { PageContainer, CONTAINER as PAGE_CONTAINER }
