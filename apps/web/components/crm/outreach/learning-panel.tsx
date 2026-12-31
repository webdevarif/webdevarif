import { MAPS_MAX_CALLS_PER_DAY } from "@/lib/leads/maps-rules";
import type { Learning } from "@/lib/outreach/learn";
import { ANGLES, angleScore } from "@/lib/outreach/learning";

/**
 * Read-only: how the workspace's cold mail is learning (results per angle,
 * the lessons drafts follow) and today's Google Maps lead source. The AI runs
 * all of it; the owner only reads.
 */
export function LearningPanel({ learning }: { learning: Learning }) {
  const { stats, lessons, maps } = learning;
  const sent = stats.reduce((n, s) => n + s.sent, 0);
  const best = sent ? [...stats].sort((a, b) => angleScore(b) - angleScore(a))[0] : null;
  return (
    <details className="crm-card group mt-3 px-4 py-3" aria-label="What the AI is learning">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-[0.875rem]">
        <span className="font-semibold">What the AI is learning</span>
        <span className="text-[0.8125rem] text-muted-foreground">
          {maps?.enabled ? `Google Maps: ${maps.added}/${maps.perDay} new stores today` : "Google Maps leads off"}
          {" · "}
          {lessons.length} lesson{lessons.length === 1 ? "" : "s"}
          {best ? ` · best opening so far: ${ANGLES[best.angle].label}` : " · trying 3 openings"}
        </span>
      </summary>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <div className="min-w-0">
          <h3 className="mb-1.5 text-[0.8125rem] font-semibold">How the first mail opens</h3>
          <div className="overflow-x-auto rounded-[8px] border border-[var(--crm-line)]">
            <table className="w-full min-w-[360px] text-left text-[0.8125rem]">
              <thead className="bg-[#fafaf8] text-[0.75rem] text-muted-foreground">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Opening</th>
                  <th className="px-2 py-1.5 text-right font-medium">Sent</th>
                  <th className="px-2 py-1.5 text-right font-medium">Opened preview</th>
                  <th className="px-3 py-1.5 text-right font-medium">Replies</th>
                </tr>
              </thead>
              <tbody>
                {stats.map((s) => (
                  <tr key={s.angle} className="border-t border-[var(--crm-line)]">
                    <td className="px-3 py-1.5">{ANGLES[s.angle].label}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{s.sent}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{s.opened}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {s.replied}
                      {s.positive ? <span className="text-[#1a7f37]"> ({s.positive} interested)</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1.5 text-[0.75rem] text-muted-foreground">Each opening is tried a few times; then the one with more opens and replies is used more often.</p>
          {maps ? (
            <p className="mt-2 text-[0.8125rem]">
              <span className="font-medium">Google Maps leads:</span>{" "}
              {maps.enabled
                ? `${maps.added} of ${maps.perDay} stores with an email today, ${maps.calls} of ${MAPS_MAX_CALLS_PER_DAY} searches.${maps.last ? ` Last: "${maps.last.query}", ${maps.last.shopify} Shopify store${maps.last.shopify === 1 ? "" : "s"} of ${maps.last.places}.` : ""}`
                : "off."}
            </p>
          ) : null}
        </div>
        <div className="min-w-0">
          <h3 className="mb-1.5 text-[0.8125rem] font-semibold">Lessons every draft follows</h3>
          {lessons.length ? (
            <ul className="space-y-1.5 text-[0.8125rem]">
              {lessons.slice(0, 8).map((l) => (
                <li key={`${l.at}${l.text}`} className="rounded-[7px] bg-[#fafaf8] px-2.5 py-1.5">
                  {l.text}
                  <span className="block text-[0.6875rem] text-muted-foreground">
                    {l.source === "reply" ? "from a reply" : l.source === "analyst" ? "from the AI analyst" : "from you"} · {l.at.slice(0, 10)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[0.8125rem] text-muted-foreground">None yet. Every reply adds one.</p>
          )}
        </div>
      </div>
    </details>
  );
}
