"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { LogoutIcon, MenuIcon } from "@kit/ui/icons";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@kit/ui/sheet";

import { useLogout } from "@/lib/auth/hooks";

import { SidebarContent, type SidebarWorkspace } from "./sidebar";

export type TopbarUser = { username: string; email: string; fullName?: string | null };

const NAMES: Record<string, string> = {
  dashboard: "Home",
  calendar: "Calendar",
  workspaces: "Workspaces",
  clients: "Clients",
  invoices: "Invoices",
  settings: "Settings",
  projects: "Site analytics",
  shopify: "Shopify apps",
  outreach: "Outreach",
  analytics: "Analytics",
  site: "Website",
  app: "Shopify app",
  videos: "Videos",
  "link-shortener": "Short links",
  api: "Tools & MCP",
  "api-keys": "API keys",
  profile: "Profile",
  tools: "Tools",
  "social-studio": "Social studio",
  "gm-prospecting": "GM prospecting",
};

export function Topbar({
  user,
  workspaces,
  today,
}: {
  user: TopbarUser;
  workspaces: SidebarWorkspace[];
  /** Pre-formatted on the server so it matches on hydration. */
  today: string;
}) {
  const pathname = usePathname();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const crumbs = breadcrumbs(pathname, workspaces);
  const initials = (user.fullName || user.username).split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();

  return (
    <header
      data-print-hide
      className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border bg-[color-mix(in_srgb,var(--background)_85%,transparent)] px-4 backdrop-blur-md sm:px-6 lg:px-8"
    >
      <div className="flex min-w-0 items-center gap-2">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <button type="button" aria-label="Open navigation" className="crm-btn crm-btn-ghost -ml-2 md:hidden">
              <MenuIcon className="size-5" />
            </button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[280px] border-r border-border bg-[var(--sidebar)] p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <SidebarContent workspaces={workspaces} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>

        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[0.875rem]">
          {crumbs.map((c, i) => (
            <span key={c.href} className="flex min-w-0 items-center gap-1.5">
              {i > 0 ? <span className="text-[var(--crm-faint)]">/</span> : null}
              {i === crumbs.length - 1 ? (
                <span className="truncate font-medium text-foreground">{c.label}</span>
              ) : (
                <Link href={c.href} className="truncate text-muted-foreground hover:text-foreground">
                  {c.label}
                </Link>
              )}
            </span>
          ))}
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <span className="hidden text-[0.8125rem] text-muted-foreground lg:inline">{today}</span>
        <div className="flex items-center gap-2.5 rounded-full border border-border bg-white py-1 pl-1 pr-3 shadow-[var(--crm-shadow)]">
          <span className="flex size-7 items-center justify-center rounded-full bg-gradient-to-b from-[#ffe1d2] to-[#ffd0b8] text-[0.6875rem] font-semibold text-[#c2410c]">
            {initials}
          </span>
          <span className="hidden max-w-[10rem] truncate text-[0.8125rem] font-medium text-foreground sm:inline">
            {user.fullName || user.username}
          </span>
        </div>
        <button
          type="button"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
          aria-label="Sign out"
          title="Sign out"
          className="crm-btn crm-btn-ghost"
        >
          <LogoutIcon className="size-4" />
        </button>
      </div>
    </header>
  );
}

function breadcrumbs(pathname: string, workspaces: SidebarWorkspace[]) {
  const parts = pathname.split("/").filter(Boolean);
  const out: { href: string; label: string }[] = [];
  let href = "";
  for (const p of parts) {
    href += `/${p}`;
    const ws = workspaces.find((w) => w.slug === p);
    const raw = decodeURIComponent(p);
    const label = ws?.name ?? NAMES[p] ?? (p.length > 24 || raw.startsWith("gid:") ? "Details" : raw.charAt(0).toUpperCase() + raw.slice(1));
    // Section folders like /site and /app have no page of their own.
    if (p === "site" || p === "app") continue;
    out.push({ href, label });
  }
  return out.length ? out : [{ href: "/dashboard", label: "Home" }];
}
