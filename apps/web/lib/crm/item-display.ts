/** Display-only helpers for work items (safe on the client). */

/** Hermes once prefixed YouTube titles with "YT ·"; the logo says it now, so it is dropped for display. */
export function displayTitle(title: string): string {
  return title.replace(/^YT\s*[·\-:]\s*/i, "").trim() || title;
}

const eastern = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: "America/New_York" });
const dhaka = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Dhaka" });

export const dhakaTime = (d: Date) => dhaka.format(d);
export const easternTime = (d: Date) => eastern.format(d);
