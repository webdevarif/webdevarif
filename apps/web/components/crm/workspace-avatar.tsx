import { cn } from "@kit/ui/lib/utils";

import { workspaceIconUrl } from "@/lib/crm/icon";
import { colorOf } from "@/lib/crm/palette";

export type AvatarWorkspace = { id: string; name: string; color: string; iconKey?: string | null };

/**
 * A workspace's face: its uploaded icon, or its first letter on its colour.
 * Used in the sidebar switcher, the workspace header and the workspace cards.
 */
export function WorkspaceAvatar({ ws, size = 32, className }: { ws: AvatarWorkspace; size?: number; className?: string }) {
  const url = workspaceIconUrl(ws);
  const c = colorOf(ws.color);
  const radius = Math.max(5, Math.round(size * 0.24));
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- private, auth-gated image; next/image cannot fetch it
      <img
        src={url}
        alt=""
        width={size}
        height={size}
        className={cn("shrink-0 border border-black/[0.06] bg-white object-cover shadow-[0_1px_2px_rgb(16_24_40/0.08)]", className)}
        style={{ width: size, height: size, borderRadius: radius }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn("flex shrink-0 items-center justify-center font-semibold shadow-[inset_0_1px_0_rgb(255_255_255/0.7),0_1px_2px_rgb(16_24_40/0.08)]", className)}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: c.soft,
        color: c.ink,
        border: `1px solid ${c.solid}33`,
        fontSize: Math.round(size * 0.42),
      }}
    >
      {ws.name.slice(0, 1).toUpperCase()}
    </span>
  );
}
