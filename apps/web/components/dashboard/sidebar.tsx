"use client";

import { Menu } from "@base-ui/react/menu";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import {
  AnalyticsIcon,
  BoardIcon,
  BriefcaseIcon,
  BuildingIcon,
  CalendarIcon,
  CheckIcon,
  CodeIcon,
  LogoutIcon,
  FileEditIcon,
  FileTextIcon,
  GearIcon,
  InvoiceIcon,
  LayersIcon,
  LinkIcon,
  MagicWandIcon,
  NetworkIcon,
  PlugIcon,
  OverviewIcon,
  PlusIcon,
  RocketIcon,
  RoadmapIcon,
  SettingsIcon,
  SwitcherIcon,
  VideoIcon,
} from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

import { useLogout } from "@/lib/auth/hooks";

import { NewWorkspaceDialog } from "@/components/crm/new-workspace";
import { BrandMark } from "@/components/crm/ui";
import { WorkspaceAvatar } from "@/components/crm/workspace-avatar";
import { typeOf, type WorkspaceTab } from "@/lib/crm/workspace-types";

export type SidebarWorkspace = {
  id: string;
  slug: string;
  name: string;
  color: string;
  type: string;
  iconKey: string | null;
  /** Tabs to show, from the workspace type plus any tab that already holds data. */
  tabs: readonly WorkspaceTab[];
  alert?: boolean;
};

export type SidebarUser = { name: string; email: string };

type Leaf = { href: string; label: string; icon: React.ComponentType<{ className?: string }>; exact?: boolean };

/** Everything across all workspaces (and personal). */
const OVERVIEW: Leaf[] = [
  { href: "/dashboard", label: "Home", icon: OverviewIcon, exact: true },
  { href: "/dashboard/calendar", label: "Calendar", icon: CalendarIcon },
  { href: "/dashboard/outreach", label: "Outreach", icon: RocketIcon },
  { href: "/dashboard/workspaces", label: "All workspaces", icon: BriefcaseIcon, exact: true },
];

const BUSINESS: Leaf[] = [
  { href: "/dashboard/clients", label: "Clients", icon: BuildingIcon },
  { href: "/dashboard/clients/invoices", label: "Invoices", icon: InvoiceIcon },
  { href: "/dashboard/clients/settings", label: "Invoice settings", icon: SettingsIcon },
];

const CONTENT: Leaf[] = [
  { href: "/dashboard/videos", label: "Videos", icon: VideoIcon },
  { href: "/dashboard/tools/social-studio", label: "Social studio", icon: MagicWandIcon },
  { href: "/dashboard/link-shortener", label: "Short links", icon: LinkIcon },
];

const SYSTEM: Leaf[] = [
  { href: "/dashboard/api", label: "Tools & MCP", icon: CodeIcon },
  { href: "/dashboard/api-keys", label: "API keys", icon: FileTextIcon },
  { href: "/dashboard/connections", label: "Connections & keys", icon: PlugIcon },
  { href: "/dashboard/profile", label: "Profile", icon: NetworkIcon },
];

function workspaceNav(ws: SidebarWorkspace): Leaf[] {
  const base = `/dashboard/workspaces/${ws.slug}`;
  const all: (Leaf & { tab: WorkspaceTab })[] = [
    { tab: "overview", href: base, label: "Overview", icon: BoardIcon, exact: true },
    { tab: "production", href: `${base}/production`, label: "Production", icon: VideoIcon },
    { tab: "blog", href: `${base}/blog`, label: "Blog", icon: FileEditIcon },
    { tab: "calendar", href: `${base}/calendar`, label: "Calendar", icon: CalendarIcon },
    { tab: "outreach", href: `${base}/outreach`, label: "Outreach", icon: RocketIcon },
    { tab: "analytics", href: `${base}/analytics`, label: "Analytics", icon: AnalyticsIcon },
    { tab: "roadmap", href: `${base}/roadmap`, label: "Roadmap", icon: RoadmapIcon },
  ];
  return all.filter((l) => l.tab === "overview" || ws.tabs.includes(l.tab));
}

/** The workspace the URL is in, if any. */
function currentWorkspace(pathname: string, workspaces: SidebarWorkspace[]) {
  const m = pathname.match(/^\/dashboard\/workspaces\/([^/]+)/);
  return m ? (workspaces.find((w) => w.slug === decodeURIComponent(m[1]!)) ?? null) : null;
}

/** Longest matching href wins, so /clients/invoices lights Invoices, not Clients. */
function activeHref(pathname: string, leaves: Leaf[]): string | null {
  let best: string | null = null;
  for (const l of leaves) {
    const hit = l.exact ? pathname === l.href : pathname === l.href || pathname.startsWith(`${l.href}/`);
    if (hit && (!best || l.href.length > best.length)) best = l.href;
  }
  return best;
}

export function Sidebar({ workspaces, user }: { workspaces: SidebarWorkspace[]; user: SidebarUser }) {
  return (
    <aside
      data-print-hide
      className="sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col border-r border-border bg-[var(--sidebar)] md:flex"
    >
      <SidebarContent workspaces={workspaces} user={user} />
    </aside>
  );
}

export function SidebarContent({
  workspaces,
  user,
  onNavigate,
}: {
  workspaces: SidebarWorkspace[];
  user: SidebarUser;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const ws = currentWorkspace(pathname, workspaces);
  const top = ws ? workspaceNav(ws) : OVERVIEW;
  const active = activeHref(pathname, ws ? top : [...top, ...BUSINESS, ...CONTENT]);

  return (
    <div className="flex h-full flex-col">
      <Link href="/dashboard" onClick={onNavigate} className="flex h-16 shrink-0 items-center gap-2.5 px-5">
        <BrandMark size={32} />
        <div className="leading-tight">
          <div className="text-[0.9375rem] font-semibold text-foreground">webdevarif</div>
          <div className="text-[0.75rem] text-muted-foreground">Personal CRM</div>
        </div>
      </Link>

      <div className="px-3 pb-1">
        <WorkspaceSwitcher workspaces={workspaces} current={ws} onNavigate={onNavigate} />
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Dashboard">
        <Section title={ws ? ws.name : "Everything"}>
          {top.map((l) => (
            <NavLink key={l.href} leaf={l} active={active === l.href} onNavigate={onNavigate} />
          ))}
        </Section>

        {/* Business and Content belong to the main (all-workspaces) view
            only; inside a workspace the sidebar is that workspace alone. */}
        {ws ? null : (
          <>
            <Section title="Business">
              {BUSINESS.map((l) => (
                <NavLink key={l.href} leaf={l} active={active === l.href} onNavigate={onNavigate} />
              ))}
            </Section>

            <Section title="Content">
              {CONTENT.map((l) => (
                <NavLink key={l.href} leaf={l} active={active === l.href} onNavigate={onNavigate} />
              ))}
            </Section>
          </>
        )}
      </nav>

      <div className="shrink-0 border-t border-[var(--sidebar-border)] p-3">
        <UserMenu user={user} workspace={ws} active={pathname} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/**
 * The account card at the foot of the sidebar: photo, name, email. Its menu
 * holds settings (the current workspace's, when inside one), profile, keys,
 * Tools & MCP and sign out, so the top bar does not repeat them.
 */
function UserMenu({
  user,
  workspace,
  active,
  onNavigate,
}: {
  user: SidebarUser;
  workspace: SidebarWorkspace | null;
  active: string;
  onNavigate?: () => void;
}) {
  const logout = useLogout();
  const item =
    "flex w-full cursor-default items-center gap-2.5 rounded-[7px] px-2 py-1.5 text-left text-[0.8125rem] outline-none data-[highlighted]:bg-[#f4f4f1]";
  const links: Leaf[] = [
    ...(workspace ? [{ href: `/dashboard/workspaces/${workspace.slug}/settings`, label: `${workspace.name} settings`, icon: GearIcon }] : []),
    ...SYSTEM,
  ];
  const onSettingsPage = links.some((l) => active === l.href || active.startsWith(`${l.href}/`));

  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label="Account and settings"
        className={cn(
          "flex w-full items-center gap-2.5 rounded-[9px] p-1.5 pr-2 text-left transition-[background-color,box-shadow] hover:bg-white/80 hover:shadow-[0_1px_2px_rgb(16_24_40/0.06),0_0_0_1px_rgb(16_24_40/0.05)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f25812] data-[popup-open]:bg-white data-[popup-open]:shadow-[0_1px_2px_rgb(16_24_40/0.06),0_0_0_1px_rgb(16_24_40/0.05)]",
          onSettingsPage && "bg-white shadow-[0_1px_2px_rgb(16_24_40/0.06),0_0_0_1px_rgb(16_24_40/0.05)]",
        )}
      >
        <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#ffe1d2] to-[#ffcbb0] text-[0.6875rem] font-semibold text-[#b93f08] shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_0_0_1px_rgb(242_88_18/0.18)]">
          {initialsOf(user.name)}
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[0.8125rem] font-semibold text-foreground">{user.name}</span>
          <span className="block truncate text-[0.6875rem] text-muted-foreground">{user.email}</span>
        </span>
        <GearIcon className="size-4 shrink-0 text-[var(--crm-faint)]" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={8} className="pointer-events-auto z-[60]">
          <Menu.Popup className="w-[232px] origin-[var(--transform-origin)] rounded-[10px] border border-border bg-white p-1.5 shadow-[var(--crm-shadow-pop)] outline-none transition-[transform,opacity] duration-150 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
            <div className="px-2 pb-2 pt-1">
              <p className="truncate text-[0.8125rem] font-semibold">{user.name}</p>
              <p className="truncate text-[0.75rem] text-muted-foreground">{user.email}</p>
            </div>
            <Menu.Separator className="mb-1 h-px bg-[var(--crm-line)]" />
            {links.map((l) => {
              const Icon = l.icon;
              return (
                <Menu.LinkItem key={l.href} closeOnClick render={<Link href={l.href} onClick={onNavigate} />} className={item}>
                  <Icon className="size-4 shrink-0 text-[var(--crm-faint)]" />
                  <span className="truncate">{l.label}</span>
                </Menu.LinkItem>
              );
            })}
            <Menu.Separator className="my-1 h-px bg-[var(--crm-line)]" />
            <Menu.Item onClick={() => logout.mutate()} disabled={logout.isPending} className={cn(item, "text-[#b42318]")}>
              <LogoutIcon className="size-4 shrink-0" />
              {logout.isPending ? "Signing out…" : "Sign out"}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/**
 * The context switch under the logo: "All workspaces" or one workspace.
 * Picking a workspace turns the top of the sidebar into that workspace's
 * own menu; "Add workspace" opens the create dialog.
 */
function WorkspaceSwitcher({
  workspaces,
  current,
  onNavigate,
}: {
  workspaces: SidebarWorkspace[];
  current: SidebarWorkspace | null;
  onNavigate?: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const itemClass =
    "flex w-full cursor-default items-center gap-2.5 rounded-[7px] px-2 py-1.5 text-left text-[0.8125rem] outline-none data-[highlighted]:bg-[#f4f4f1]";

  return (
    <>
      <Menu.Root>
        <Menu.Trigger
          aria-label="Switch workspace"
          className="flex w-full items-center gap-2.5 rounded-[9px] border border-[#dedeD8] bg-gradient-to-b from-white to-[#f9f9f7] p-1.5 pr-2 text-left shadow-[inset_0_1px_0_#fff,0_1px_2px_rgb(16_24_40/0.07)] transition-[box-shadow,border-color] hover:border-[#cfcfc8] hover:shadow-[inset_0_1px_0_#fff,0_3px_8px_-4px_rgb(16_24_40/0.18)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f25812] data-[popup-open]:border-[#cfcfc8]"
        >
          {current ? (
            <WorkspaceAvatar ws={current} size={30} />
          ) : (
            <span className="flex size-[30px] shrink-0 items-center justify-center rounded-[7px] border border-[#e6e6e1] bg-[#f4f4f1] text-[var(--crm-ink-2)]">
              <LayersIcon className="size-4" />
            </span>
          )}
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[0.875rem] font-semibold text-foreground">{current ? current.name : "All workspaces"}</span>
            <span className="block truncate text-[0.6875rem] text-muted-foreground">
              {current ? typeOf(current.type).label : `${workspaces.length} workspace${workspaces.length === 1 ? "" : "s"} + personal`}
            </span>
          </span>
          <SwitcherIcon className="size-4 shrink-0 text-[var(--crm-faint)]" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner side="bottom" align="start" sideOffset={6} className="pointer-events-auto z-[60]">
            <Menu.Popup className="w-[232px] origin-[var(--transform-origin)] rounded-[10px] border border-border bg-white p-1.5 shadow-[var(--crm-shadow-pop)] outline-none transition-[transform,opacity] duration-150 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
              <Menu.LinkItem closeOnClick render={<Link href="/dashboard" onClick={onNavigate} />} className={itemClass}>
                <span className="flex size-6 shrink-0 items-center justify-center rounded-[6px] border border-[#e6e6e1] bg-[#f4f4f1] text-[var(--crm-ink-2)]">
                  <LayersIcon className="size-3.5" />
                </span>
                <span className="flex-1 font-medium">All workspaces</span>
                {!current ? <CheckIcon className="size-4 text-[#f25812]" /> : null}
              </Menu.LinkItem>
              <Menu.Separator className="my-1 h-px bg-[var(--crm-line)]" />
              <Menu.Group>
                <Menu.GroupLabel className="px-2 pb-1 pt-1 text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-[var(--crm-faint)]">
                  Workspaces
                </Menu.GroupLabel>
                <div className="max-h-[300px] overflow-y-auto">
                  {workspaces.map((w) => (
                    <Menu.LinkItem key={w.id} closeOnClick render={<Link href={`/dashboard/workspaces/${w.slug}`} onClick={onNavigate} />} className={itemClass}>
                      <WorkspaceAvatar ws={w} size={24} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{w.name}</span>
                      </span>
                      {w.alert ? <span className="size-1.5 shrink-0 rounded-full bg-[#dc3d43]" title="Needs attention" /> : null}
                      {current?.id === w.id ? <CheckIcon className="size-4 text-[#f25812]" /> : null}
                    </Menu.LinkItem>
                  ))}
                  {workspaces.length === 0 ? <p className="px-2 py-1.5 text-[0.8125rem] text-muted-foreground">None yet</p> : null}
                </div>
              </Menu.Group>
              <Menu.Separator className="my-1 h-px bg-[var(--crm-line)]" />
              <Menu.Item onClick={() => setCreating(true)} className={cn(itemClass, "font-medium text-[#b93f08]")}>
                <span className="flex size-6 shrink-0 items-center justify-center rounded-[6px] border border-dashed border-[#f4b998] bg-[#fff6f0]">
                  <PlusIcon className="size-3.5" />
                </span>
                Add workspace
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <NewWorkspaceDialog
        open={creating}
        onOpenChange={(o) => {
          setCreating(o);
          if (!o) onNavigate?.();
        }}
      />
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-5 first:mt-3">
      <div className="mb-1.5 flex h-6 items-center px-2.5">
        <p className="crm-section truncate">{title}</p>
      </div>
      <ul className="space-y-0.5">{children}</ul>
    </div>
  );
}

function itemClass(active: boolean) {
  return cn(
    "flex h-9 items-center gap-2.5 rounded-[var(--crm-r-control)] px-2.5 text-[0.875rem] transition-[background-color,color,box-shadow] duration-150",
    active
      ? "bg-gradient-to-b from-white to-[#fafaf8] font-medium text-foreground shadow-[inset_0_1px_0_#fff,0_1px_2px_rgb(16_24_40/0.08),0_0_0_1px_rgb(16_24_40/0.06)]"
      : "text-[var(--crm-ink-2)] hover:bg-white/70 hover:text-foreground",
  );
}

function NavLink({ leaf, active, onNavigate }: { leaf: Leaf; active: boolean; onNavigate?: () => void }) {
  const Icon = leaf.icon;
  return (
    <li>
      <Link href={leaf.href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={itemClass(active)}>
        <Icon className={cn("size-4 shrink-0", active ? "text-[#f25812]" : "text-[var(--crm-faint)]")} />
        <span className="truncate">{leaf.label}</span>
      </Link>
    </li>
  );
}
