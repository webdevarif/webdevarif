import "server-only";

import { and, asc, eq } from "drizzle-orm";

import { db } from "../client";
import { serviceKeys, type ServiceKeyRow } from "../schema/service-keys";

/** What the dashboard may see: everything except the encrypted secret. */
export type ServiceKeyPublic = Omit<ServiceKeyRow, "secretEncrypted">;

const publicCols = {
  id: serviceKeys.id,
  userId: serviceKeys.userId,
  service: serviceKeys.service,
  hint: serviceKeys.hint,
  meta: serviceKeys.meta,
  status: serviceKeys.status,
  lastTestedAt: serviceKeys.lastTestedAt,
  lastTestMessage: serviceKeys.lastTestMessage,
  createdAt: serviceKeys.createdAt,
  updatedAt: serviceKeys.updatedAt,
};

export async function listServiceKeys(userId: string): Promise<ServiceKeyPublic[]> {
  return db.select(publicCols).from(serviceKeys).where(eq(serviceKeys.userId, userId)).orderBy(asc(serviceKeys.service));
}

/** Full row including the encrypted secret. Server-side use only. */
export async function findServiceKeyRow(userId: string, service: string): Promise<ServiceKeyRow | null> {
  const [row] = await db
    .select()
    .from(serviceKeys)
    .where(and(eq(serviceKeys.userId, userId), eq(serviceKeys.service, service)))
    .limit(1);
  return row ?? null;
}

/** Save (or replace) a key. A new key starts untested. */
export async function upsertServiceKey(input: { userId: string; service: string; secretEncrypted: string; hint: string }): Promise<ServiceKeyPublic> {
  const [row] = await db
    .insert(serviceKeys)
    .values({ ...input, status: "untested", meta: {} })
    .onConflictDoUpdate({
      target: [serviceKeys.userId, serviceKeys.service],
      set: {
        secretEncrypted: input.secretEncrypted,
        hint: input.hint,
        status: "untested",
        meta: {},
        lastTestedAt: null,
        lastTestMessage: null,
        updatedAt: new Date(),
      },
    })
    .returning(publicCols);
  if (!row) throw new Error("service key upsert returned no row");
  return row;
}

export async function recordServiceKeyTest(
  userId: string,
  service: string,
  result: { ok: boolean; message: string; meta?: Record<string, unknown> },
): Promise<void> {
  await db
    .update(serviceKeys)
    .set({
      status: result.ok ? "ok" : "failed",
      lastTestedAt: new Date(),
      lastTestMessage: result.message.slice(0, 500),
      ...(result.meta ? { meta: result.meta } : {}),
    })
    .where(and(eq(serviceKeys.userId, userId), eq(serviceKeys.service, service)));
}

export async function deleteServiceKey(userId: string, service: string): Promise<boolean> {
  const rows = await db
    .delete(serviceKeys)
    .where(and(eq(serviceKeys.userId, userId), eq(serviceKeys.service, service)))
    .returning({ id: serviceKeys.id });
  return rows.length > 0;
}
