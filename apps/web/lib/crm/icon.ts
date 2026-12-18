/** URL of a workspace's uploaded icon, or null. `v` changes with each upload, so it can be cached forever. */
export function workspaceIconUrl(ws: { id: string; iconKey?: string | null }): string | null {
  if (!ws.iconKey) return null;
  return `/api/workspaces/${ws.id}/icon?v=${encodeURIComponent(ws.iconKey.split("/").pop() ?? "")}`;
}
