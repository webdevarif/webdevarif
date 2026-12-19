import type { WorkItemRow } from "@kit/database";
import { MailIcon } from "@kit/ui/icons";

import { PROVIDERS, type Provider, type ProviderId } from "@/lib/crm/channels";

import { ProviderLogo } from "./channels";

const NAMES: [RegExp, ProviderId][] = [
  [/pinterest/i, "pinterest"],
  [/facebook/i, "facebook"],
  [/instagram/i, "instagram"],
  [/linkedin/i, "linkedin"],
  [/youtube/i, "youtube"],
  [/shopify/i, "shopify_app"],
];

/** Networks an item is about: its channel, plus any network named in the title ("Pinterest + Facebook"). */
export function itemNetworks(item: Pick<WorkItemRow, "channel" | "title">): Provider[] {
  const ids = new Set<ProviderId>();
  const own = PROVIDERS[(item.channel ?? "") as ProviderId];
  if (own) ids.add(own.id);
  for (const [re, id] of NAMES) if (re.test(item.title)) ids.add(id);
  return [...ids].map((id) => PROVIDERS[id]).filter((p): p is Provider => Boolean(p));
}

/** The brand logo(s) for an item; outreach with no network gets a mail mark. Renders nothing for a plain task. */
export function ItemIcons({ item, size = 18 }: { item: Pick<WorkItemRow, "channel" | "title" | "kind">; size?: number }) {
  const nets = itemNetworks(item);
  return (
    <span className="flex shrink-0 items-center -space-x-1" style={{ minWidth: size + 14 }} aria-hidden>
      {!nets.length && item.kind !== "outreach" ? (
        <span className="flex items-center justify-center rounded-full bg-[#f4f4f1] ring-1 ring-[#e6e6e1]" style={{ width: size, height: size }}>
          <span className="size-1.5 rounded-full bg-[#c4c4bd]" />
        </span>
      ) : nets.length ? (
        nets.slice(0, 3).map((p) => (
          <span key={p.id} className="flex items-center justify-center rounded-full bg-white p-[2px] ring-1 ring-[#e6e6e1]">
            <ProviderLogo provider={p} size={size - 4} />
          </span>
        ))
      ) : (
        <span className="flex items-center justify-center rounded-full bg-[#eef2ff] text-[#4a5bd0] ring-1 ring-[#e0e5fb]" style={{ width: size, height: size }}>
          <MailIcon className="size-[60%]" />
        </span>
      )}
    </span>
  );
}
