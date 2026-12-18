"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { AnalyticsIcon, BoardIcon, CalendarIcon, GearIcon, RocketIcon } from "@kit/ui/icons";

/** Workspace tabs; the current one follows the URL. */
export function WorkspaceTabs({ slug, analytics }: { slug: string; analytics: boolean }) {
  const pathname = usePathname();
  const base = `/dashboard/workspaces/${slug}`;
  const tabs = [
    { href: base, label: "Overview", icon: <BoardIcon />, exact: true },
    { href: `${base}/calendar`, label: "Calendar", icon: <CalendarIcon /> },
    { href: `${base}/outreach`, label: "Outreach", icon: <RocketIcon /> },
    ...(analytics ? [{ href: `${base}/analytics`, label: "Analytics", icon: <AnalyticsIcon /> }] : []),
    { href: `${base}/settings`, label: "Settings", icon: <GearIcon /> },
  ];
  return (
    <nav className="crm-tabs" aria-label="Workspace sections">
      {tabs.map((t) => {
        const current = t.exact ? pathname === t.href : pathname === t.href || pathname.startsWith(`${t.href}/`);
        return (
          <Link key={t.href} href={t.href} aria-current={current ? "page" : undefined} className="crm-tab">
            {t.icon}
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
