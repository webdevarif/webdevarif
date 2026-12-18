"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  BuildingIcon,
  CalendarIcon,
  CodeIcon,
  DashboardIcon,
  FileTextIcon,
  GlobeIcon,
  InvoiceIcon,
  LinkIcon,
  MagicWandIcon,
  NetworkIcon,
  PlusIcon,
  RocketIcon,
  SettingsIcon,
  StoreIcon,
  TargetIcon,
  VideoIcon,
} from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { colorOf } from "@/lib/crm/palette";

export type SidebarWorkspace = { slug: string; name: string; color: string; alert?: boolean };

type Leaf = { href: string; label: string; icon: React.ComponentType<{ className?: string }> };

const OVERVIEW: Leaf[] = [
  { href: "/dashboard", label: "Home", icon: DashboardIcon },
  { href: "/dashboard/calendar", label: "Calendar", icon: CalendarIcon },
  { href: "/dashboard/workspaces", label: "Workspaces", icon: TargetIcon },
];

const BUSINESS: Leaf[] = [
  { href: "/dashboard/clients", label: "Clients", icon: BuildingIcon },
  { href: "/dashboard/clients/invoices", label: "Invoices", icon: InvoiceIcon },
  { href: "/dashboard/clients/settings", label: "Invoice settings", icon: SettingsIcon },
];

const GROWTH: Leaf[] = [
  { href: "/dashboard/projects", label: "Site analytics", icon: GlobeIcon },
  { href: "/dashboard/shopify", label: "Shopify apps", icon: StoreIcon },
  { href: "/dashboard/outreach", label: "Outreach log", icon: RocketIcon },
  { href: "/dashboard/tools/social-studio", label: "Social studio", icon: MagicWandIcon },
  { href: "/dashboard/videos", label: "Videos", icon: VideoIcon },
  { href: "/dashboard/link-shortener", label: "Short links", icon: LinkIcon },
];

const SYSTEM: Leaf[] = [
  { href: "/dashboard/api", label: "Tools & MCP", icon: CodeIcon },
  { href: "/dashboard/projects/settings/api-keys", label: "API keys", icon: FileTextIcon },
  { href: "/dashboard/profile", label: "Profile", icon: NetworkIcon },
];

/** Longest matching href wins, so /clients/invoices lights Invoices, not Clients. */
function activeHref(pathname: string, hrefs: string[]): string | null {
  let best: string | null = null;
  for (const h of hrefs) {
    if ((pathname === h || pathname.startsWith(`${h}/`)) && (!best || h.length > best.length)) best = h;
  }
  return best;
}

export function Sidebar({ workspaces }: { workspaces: SidebarWorkspace[] }) {
  return (
    <aside
      data-print-hide
      className="sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col border-r border-border bg-[var(--sidebar)] md:flex"
    >
      <SidebarContent workspaces={workspaces} />
    </aside>
  );
}

export function SidebarContent({
  workspaces,
  onNavigate,
}: {
  workspaces: SidebarWorkspace[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const wsLinks = workspaces.map((w) => `/dashboard/workspaces/${w.slug}`);
  const all = [...OVERVIEW, ...BUSINESS, ...GROWTH, ...SYSTEM].map((l) => l.href).concat(wsLinks);
  const active = activeHref(pathname, all);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center gap-2.5 px-5">
        <span className="flex size-8 items-center justify-center rounded-[9px] bg-gradient-to-b from-[#ff7a3d] to-[#ff5b14] text-[0.9375rem] font-bold text-white shadow-[0_4px_10px_-4px_rgb(255_91_20/0.7)]">
          w
        </span>
        <div className="leading-tight">
          <div className="text-[0.9375rem] font-semibold text-foreground">webdevarif</div>
          <div className="text-[0.75rem] text-muted-foreground">Personal CRM</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Dashboard">
        <Section title="Overview">
          {OVERVIEW.map((l) => (
            <NavLink key={l.href} leaf={l} active={active === l.href} onNavigate={onNavigate} />
          ))}
        </Section>

        <Section
          title="Workspaces"
          action={
            <Link
              href="/dashboard/workspaces#new"
              onClick={onNavigate}
              aria-label="New workspace"
              className="flex size-6 items-center justify-center rounded-[6px] text-[var(--crm-faint)] transition-colors hover:bg-white hover:text-foreground"
            >
              <PlusIcon className="size-3.5" />
            </Link>
          }
        >
          {workspaces.length ? (
            workspaces.map((w) => {
              const href = `/dashboard/workspaces/${w.slug}`;
              return (
                <li key={w.slug}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={active === href ? "page" : undefined}
                    className={itemClass(active === href)}
                  >
                    <span className="flex size-4 items-center justify-center">
                      <span className="size-2.5 rounded-[3px]" style={{ background: colorOf(w.color).solid }} />
                    </span>
                    <span className="truncate">{w.name}</span>
                    {w.alert ? (
                      <span className="ml-auto size-1.5 shrink-0 rounded-full bg-[#e5484d]" title="Needs attention" />
                    ) : null}
                  </Link>
                </li>
              );
            })
          ) : (
            <li className="px-2.5 py-1.5 text-[0.8125rem] text-muted-foreground">None yet</li>
          )}
        </Section>

        <Section title="Business">
          {BUSINESS.map((l) => (
            <NavLink key={l.href} leaf={l} active={active === l.href} onNavigate={onNavigate} />
          ))}
        </Section>

        <Section title="Growth">
          {GROWTH.map((l) => (
            <NavLink key={l.href} leaf={l} active={active === l.href} onNavigate={onNavigate} />
          ))}
        </Section>

        <Section title="System">
          {SYSTEM.map((l) => (
            <NavLink key={l.href} leaf={l} active={active === l.href} onNavigate={onNavigate} />
          ))}
        </Section>
      </nav>
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mt-5 first:mt-1">
      <div className="mb-1.5 flex h-6 items-center justify-between px-2.5">
        <p className="crm-section">{title}</p>
        {action}
      </div>
      <ul className="space-y-0.5">{children}</ul>
    </div>
  );
}

function itemClass(active: boolean) {
  return cn(
    "flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[0.875rem] transition-[background-color,color,box-shadow] duration-150",
    active
      ? "bg-white font-medium text-foreground shadow-[0_1px_2px_rgb(16_24_40/0.06),0_0_0_1px_rgb(16_24_40/0.05)]"
      : "text-[var(--crm-ink-2)] hover:bg-white/70 hover:text-foreground",
  );
}

function NavLink({ leaf, active, onNavigate }: { leaf: Leaf; active: boolean; onNavigate?: () => void }) {
  const Icon = leaf.icon;
  return (
    <li>
      <Link href={leaf.href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={itemClass(active)}>
        <Icon className={cn("size-4 shrink-0", active ? "text-[#ff5b14]" : "text-[var(--crm-faint)]")} />
        <span className="truncate">{leaf.label}</span>
      </Link>
    </li>
  );
}
