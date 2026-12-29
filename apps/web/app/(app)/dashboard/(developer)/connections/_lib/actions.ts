"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { KeyError, removeServiceKey, saveServiceKey, testServiceKey } from "@/lib/keys/vault";

type FormState = { ok: boolean; message: string } | null;

const PATH = "/dashboard/connections";

export async function saveServiceKeyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const service = String(fd.get("service") ?? "");
  const input = Object.fromEntries([...fd.entries()].filter(([k]) => k !== "service").map(([k, v]) => [k, String(v)]));
  try {
    const r = await saveServiceKey(user.id, service, input);
    revalidatePath(PATH);
    // Saved even when the test fails, so the owner sees why on the card.
    return { ok: true, message: r.test.ok ? `Saved and tested: ${r.test.message}` : `Saved, but the test failed: ${r.test.message}` };
  } catch (err) {
    if (err instanceof KeyError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function testServiceKeyAction(service: string): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();
  try {
    const r = await testServiceKey(user.id, service);
    revalidatePath(PATH);
    return r;
  } catch (err) {
    if (err instanceof KeyError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function removeServiceKeyAction(service: string): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();
  try {
    const gone = await removeServiceKey(user.id, service);
    revalidatePath(PATH);
    return { ok: gone, message: gone ? "Key removed." : "There was no key to remove." };
  } catch (err) {
    if (err instanceof KeyError) return { ok: false, message: err.message };
    throw err;
  }
}
