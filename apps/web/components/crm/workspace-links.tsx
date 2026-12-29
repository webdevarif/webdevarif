import Link from "next/link";

import { humanClicksSince, listShortLinksBy } from "@kit/database";

import { fmtNum } from "@/lib/crm/format";
import { shortUrlOf } from "@/lib/links/service";

/**
 * A workspace's tracked short links (pins, posts, video descriptions) with
 * people-clicks: all time, last 7 and 30 days. Bots are already left out.
 */
/** People-clicks per link in the last 7 and 30 days (outside the component: it reads the clock). */
async function recentClicks(ids: string[]) {
  const now = Date.now();
  return Promise.all([humanClicksSince(ids, new Date(now - 7 * 86_400_000)), humanClicksSince(ids, new Date(now - 30 * 86_400_000))]);
}

export async function WorkspaceLinks({ userId, workspaceId, workspaceName }: { userId: string; workspaceId: string; workspaceName: string }) {
  const links = await listShortLinksBy(userId, { workspaceId, limit: 100 });
  const ids = links.map((l) => l.id);
  const [d7, d30] = await recentClicks(ids);
  const total30 = [...d30.values()].reduce((a, b) => a + b, 0);
  return (
    <section className="crm-card mb-3 p-0" aria-label="Tracked links">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--crm-line)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[0.9375rem] font-semibold">Tracked links</h2>
          <p className="text-[0.75rem] text-muted-foreground">
            {links.length
              ? `${links.length} link${links.length === 1 ? "" : "s"} earning for ${workspaceName} · ${fmtNum(total30)} people clicked in the last 30 days (preview bots left out).`
              : `Short links made for ${workspaceName} show their clicks here. Pick this workspace when you create one.`}
          </p>
        </div>
        <Link href="/dashboard/link-shortener" className="crm-btn crm-btn-secondary crm-btn-sm">
          New link
        </Link>
      </header>
      {links.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[0.8125rem]">
            <thead>
              <tr className="text-left text-[0.6875rem] text-muted-foreground">
                <th className="px-4 pb-1.5 pt-2.5 font-medium">Link</th>
                <th className="pb-1.5 pt-2.5 font-medium">Posted on</th>
                <th className="pb-1.5 pt-2.5 text-right font-medium">7 days</th>
                <th className="pb-1.5 pt-2.5 text-right font-medium">30 days</th>
                <th className="px-4 pb-1.5 pt-2.5 text-right font-medium">All time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--crm-line)]">
              {links.map((l) => (
                <tr key={l.id}>
                  <td className="max-w-0 px-4 py-2">
                    <Link href={`/dashboard/link-shortener/${l.id}`} className="block truncate font-medium hover:underline">
                      {l.title || `/go/${l.slug}`}
                    </Link>
                    <span className="block truncate text-[0.75rem] text-muted-foreground" title={l.originalUrl}>
                      {shortUrlOf(l.slug).replace(/^https?:\/\//, "")} → {l.originalUrl.replace(/^https?:\/\//, "")}
                    </span>
                  </td>
                  <td className="py-2 text-muted-foreground">{l.source ? l.source[0]!.toUpperCase() + l.source.slice(1) : "–"}</td>
                  <td className="num py-2 text-right">{fmtNum(d7.get(l.id) ?? 0)}</td>
                  <td className="num py-2 text-right">{fmtNum(d30.get(l.id) ?? 0)}</td>
                  <td className="num px-4 py-2 text-right font-semibold">{fmtNum(l.clickCount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
