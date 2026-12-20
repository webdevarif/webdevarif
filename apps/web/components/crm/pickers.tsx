"use client";

import { Popover } from "@base-ui/react/popover";
import { useEffect, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";

import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon, TimeIcon } from "@kit/ui/icons";
import { cn } from "@kit/ui/lib/utils";

/**
 * The one date and time picker used across the dashboard (react-day-picker in
 * a Base UI popover). Values are plain strings: "YYYY-MM-DD" and "HH:MM".
 * With `name`, a hidden input carries the value, so they drop into any form.
 */

const toDate = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : undefined);
const toStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const label = (s: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(toDate(s)!);

function useValue(value: string | undefined, defaultValue: string | undefined, onChange?: (v: string) => void) {
  const [inner, setInner] = useState(defaultValue ?? "");
  const v = value ?? inner;
  const set = (n: string) => {
    if (value === undefined) setInner(n);
    onChange?.(n);
  };
  return [v, set] as const;
}

const trigger =
  "crm-field flex items-center gap-2 text-left data-[popup-open]:border-[#f68a55] data-[popup-open]:shadow-[0_0_0_3px_rgb(242_88_18/0.14)]";
const popup =
  "z-[60] rounded-[12px] border border-border bg-white p-3 shadow-[var(--crm-shadow-pop)] outline-none origin-[var(--transform-origin)] transition-[opacity,transform] data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0";

export function DatePicker({
  name,
  value,
  defaultValue,
  onChange,
  min,
  max,
  placeholder = "Pick a day",
  required,
  small,
  className,
  id,
  "aria-label": ariaLabel,
}: {
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  required?: boolean;
  small?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
}) {
  const [v, set] = useValue(value, defaultValue, onChange);
  const [open, setOpen] = useState(false);
  const sel = toDate(v);
  const disabled = [...(min ? [{ before: toDate(min)! }] : []), ...(max ? [{ after: toDate(max)! }] : [])];
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      {name ? <input type="hidden" name={name} value={v} required={required} /> : null}
      <Popover.Trigger id={id} aria-label={ariaLabel ?? "Pick a day"} className={cn(trigger, small && "crm-field-sm", className)}>
        <CalendarIcon className="size-4 shrink-0 text-[#f25812]" />
        <span className={cn("truncate", !v && "text-[var(--crm-faint)]")}>{v ? label(v) : placeholder}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="z-[60] pointer-events-auto">
          <Popover.Popup className={popup}>
            <DayPicker
              mode="single"
              weekStartsOn={1}
              selected={sel}
              defaultMonth={sel}
              disabled={disabled}
              onSelect={(d) => {
                if (!d) return;
                set(toStr(d));
                setOpen(false);
              }}
              components={{ Chevron: ({ orientation }) => (orientation === "left" ? <ChevronLeftIcon className="size-4" /> : <ChevronRightIcon className="size-4" />) }}
              classNames={{
                root: "text-[0.8125rem]",
                months: "relative",
                month_caption: "flex h-8 items-center px-1 font-semibold text-[0.875rem]",
                nav: "absolute right-0 top-0 flex gap-1",
                button_previous: "crm-btn crm-btn-ghost crm-btn-sm crm-btn-icon",
                button_next: "crm-btn crm-btn-ghost crm-btn-sm crm-btn-icon",
                month_grid: "mt-2 border-collapse",
                weekday: "h-8 w-9 text-[0.6875rem] font-semibold uppercase text-[var(--crm-faint)]",
                day: "p-0.5 text-center",
                day_button:
                  "num size-8 rounded-[7px] text-[0.8125rem] hover:bg-[#fff1e9] hover:text-[#b93f08] disabled:pointer-events-none",
                selected:
                  "[&>button]:bg-gradient-to-b [&>button]:from-[#ff7c3d] [&>button]:to-[#f25812] [&>button]:font-semibold [&>button]:text-white [&>button]:shadow-[0_2px_4px_-1px_rgb(242_88_18/0.5)]",
                today: "[&>button]:font-bold [&>button]:text-[#f25812]",
                outside: "opacity-40",
                disabled: "opacity-30",
              }}
            />
            <div className="mt-2 flex justify-between border-t border-[var(--crm-line)] pt-2">
              <button
                type="button"
                className="crm-btn crm-btn-ghost crm-btn-sm"
                onClick={() => {
                  set(toStr(new Date()));
                  setOpen(false);
                }}
              >
                Today
              </button>
              {!required && v ? (
                <button
                  type="button"
                  className="crm-btn crm-btn-ghost crm-btn-sm text-muted-foreground"
                  onClick={() => {
                    set("");
                    setOpen(false);
                  }}
                >
                  Clear
                </button>
              ) : null}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));
const fmt12 = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

export function TimePicker({
  name,
  value,
  defaultValue,
  onChange,
  placeholder = "Pick a time",
  required,
  small,
  className,
  id,
  "aria-label": ariaLabel,
}: {
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  small?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
}) {
  const [v, set] = useValue(value, defaultValue, onChange);
  const [open, setOpen] = useState(false);
  const [h, m] = v ? v.split(":") : ["", ""];
  const hourRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => hourRef.current?.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "center" }), 30);
    return () => clearTimeout(t);
  }, [open]);
  const pick = (nh: string, nm: string) => set(`${nh}:${nm}`);
  const col = "flex max-h-56 w-14 flex-col gap-0.5 overflow-y-auto pr-1";
  const cell = (on: boolean) =>
    cn("num h-8 shrink-0 rounded-[7px] text-[0.8125rem]", on ? "bg-gradient-to-b from-[#ff7c3d] to-[#f25812] font-semibold text-white" : "hover:bg-[#fff1e9] hover:text-[#b93f08]");
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      {name ? <input type="hidden" name={name} value={v} required={required} /> : null}
      <Popover.Trigger id={id} aria-label={ariaLabel ?? "Pick a time"} className={cn(trigger, small && "crm-field-sm", className)}>
        <TimeIcon className="size-4 shrink-0 text-[#f25812]" />
        <span className={cn("num truncate", !v && "text-[var(--crm-faint)]")}>{v ? `${v} · ${fmt12(v)}` : placeholder}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="z-[60] pointer-events-auto">
          <Popover.Popup className={popup}>
            <div className="flex gap-2">
              <div>
                <p className="mb-1 text-center text-[0.6875rem] font-semibold uppercase text-[var(--crm-faint)]">Hour</p>
                <div ref={hourRef} className={col}>
                  {HOURS.map((x) => (
                    <button key={x} type="button" aria-pressed={x === h} className={cell(x === h)} onClick={() => pick(x, m || "00")}>
                      {x}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1 text-center text-[0.6875rem] font-semibold uppercase text-[var(--crm-faint)]">Min</p>
                <div className={col}>
                  {MINUTES.map((x) => (
                    <button
                      key={x}
                      type="button"
                      aria-pressed={x === m}
                      className={cell(x === m)}
                      onClick={() => {
                        pick(h || "10", x);
                        setOpen(false);
                      }}
                    >
                      {x}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
