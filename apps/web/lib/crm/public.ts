import type { ConnectionRow } from "@kit/database";

import type { ProviderId, PublicConnection } from "./channels";

/** A connection as it may be sent to the browser: everything but the token. */
export function toPublic(c: ConnectionRow): PublicConnection {
  return {
    id: c.id,
    workspaceId: c.workspaceId,
    provider: c.provider as ProviderId,
    label: c.label,
    externalId: c.externalId,
    status: c.status,
    lastError: c.lastError,
    config: c.config ?? {},
  };
}
