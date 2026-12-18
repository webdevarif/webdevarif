import { cn } from "@kit/ui/lib/utils";

import { fmtWeekday } from "@/lib/crm/dates";

/**
 * Two charts in the reference style: hatched paired bars, and a donut with
 * a total in the middle. Plain HTML/SVG — no chart library, nothing to
 * hydrate, so the home page stays light.
 */

export function WeekBars({
  data,
  today,
}: {
  data: { day: string; touches: number; done: number }[];
  today: string;
}) {
  const max = Math.max(4, ...data.map((d) => Math.max(d.touches, d.done)));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1]!;

  return (
    <div>
      <div className="mb-3 flex items-center justify-end gap-4 text-[0.75rem] text-muted-foreground">
        <Legend className="crm-hatch" label="Activity" />
        <Legend className="crm-hatch-soft" label="Finished" />
      </div>
      <div className="relative grid grid-cols-[2rem_1fr] gap-2">
        <div className="relative h-48">
          {ticks.map((t) => (
            <span
              key={t}
              className="num absolute right-0 -translate-y-1/2 text-[0.6875rem] text-[var(--crm-faint)]"
              style={{ bottom: `${(t / top) * 100}%` }}
            >
              {t}
            </span>
          ))}
        </div>
        <div className="relative h-48">
          {ticks.map((t) => (
            <span
              key={t}
              aria-hidden
              className="absolute inset-x-0 border-t border-dashed border-[var(--crm-line)]"
              style={{ bottom: `${(t / top) * 100}%` }}
            />
          ))}
          <div className="relative flex h-full items-end justify-between gap-2">
            {data.map((d) => (
              <div key={d.day} className="flex h-full flex-1 items-end justify-center gap-1" title={`${d.day}: ${d.touches} activity, ${d.done} finished`}>
                <Bar value={d.touches} top={top} className="crm-hatch" />
                <Bar value={d.done} top={top} className="crm-hatch-soft" />
              </div>
            ))}
          </div>
        </div>
        <div />
        <div className="flex justify-between gap-2">
          {data.map((d) => (
            <span
              key={d.day}
              className={cn(
                "flex-1 text-center text-[0.75rem]",
                d.day === today ? "font-semibold text-foreground" : "text-muted-foreground",
              )}
            >
              {d.day === today ? "Today" : fmtWeekday(d.day)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Bar({ value, top, className }: { value: number; top: number; className: string }) {
  return (
    <div
      className={cn("w-full max-w-[22px] rounded-t-[4px]", className)}
      style={{ height: value ? `${Math.max(3, (value / top) * 100)}%` : "2px", opacity: value ? 1 : 0.5 }}
    />
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-2.5 rounded-[2px]", className)} />
      {label}
    </span>
  );
}

function niceTicks(max: number): number[] {
  const step = max <= 4 ? 1 : max <= 10 ? 2 : max <= 25 ? 5 : max <= 50 ? 10 : Math.ceil(max / 5 / 10) * 10;
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top; v += step) out.push(v);
  return out;
}

export function Donut({
  segments,
  total,
  label,
  size = 168,
}: {
  segments: { key: string; value: number; color: string; label: string }[];
  total: React.ReactNode;
  label: string;
  size?: number;
}) {
  const stroke = 26;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const sum = segments.reduce((n, s) => n + s.value, 0);
  let offset = 0;

  return (
    <div className="flex flex-col items-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90" width={size} height={size} aria-hidden>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#f2f2ef" strokeWidth={stroke} />
          {sum > 0
            ? segments
                .filter((s) => s.value > 0)
                .map((s) => {
                  const len = (s.value / sum) * c;
                  const gap = segments.filter((x) => x.value > 0).length > 1 ? 2 : 0;
                  const el = (
                    <circle
                      key={s.key}
                      cx={size / 2}
                      cy={size / 2}
                      r={r}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={stroke}
                      strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
                      strokeDashoffset={-offset}
                    />
                  );
                  offset += len;
                  return el;
                })
            : null}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[0.75rem] text-muted-foreground">{label}</span>
          <span className="num text-[1.625rem] font-semibold leading-tight text-foreground">{total}</span>
        </div>
      </div>
    </div>
  );
}
