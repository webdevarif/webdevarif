/**
 * Service keys, pure parts.
 * Run: NODE_OPTIONS="--import ./tests/stub-server-only.mjs" pnpm exec tsx --test tests/service-keys.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { checkServiceFields, hintOf, packSecret, serviceInfo, SERVICES, unpackSecret } from "../lib/keys/services";

test("seven services, unique ids, every field has a pattern", () => {
  assert.deepEqual(SERVICES.map((s) => s.id), ["anthropic", "gemini", "vidiq", "openrouter", "groq", "hermes", "modal"]);
  for (const s of SERVICES) for (const f of s.fields) assert.ok(f.pattern instanceof RegExp, `${s.id}.${f.name}`);
});

test("groq key shape", () => {
  const g = serviceInfo("groq")!;
  assert.ok("values" in checkServiceFields(g, { key: "gsk_" + "a".repeat(40) }));
  assert.ok("problem" in checkServiceFields(g, { key: "sk-or-" + "a".repeat(40) }));
});

test("shape checks catch swapped or partial keys", () => {
  const a = serviceInfo("anthropic")!;
  assert.deepEqual(checkServiceFields(a, { key: "  sk-ant-api03-abcdefghijklmnopqrstuvwxyz  " }), { values: { key: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz" } });
  assert.match((checkServiceFields(a, { key: "sk-or-v1-abcdefghijklmnopqrstuv" }) as { problem: string }).problem, /sk-ant-/);
  assert.match((checkServiceFields(a, { key: "" }) as { problem: string }).problem, /empty/);
  const g = serviceInfo("gemini")!;
  assert.ok("values" in checkServiceFields(g, { key: "AIzaSyA1234567890abcdefghijklmnopqrstu" }));
  assert.ok("values" in checkServiceFields(g, { key: "AQ.Ab8RN6L-P_gpW6OFhbh9Dabcdefghijklmnopqrstuvwxyz0123" }));
  assert.ok("values" in checkServiceFields(g, { key: "AQ.Ab8RN6L+P/gpW6OF=hbh9D\nabcdefghijklmn" }), "odd characters and a pasted line break");
  assert.match((checkServiceFields(g, { key: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz" }) as { problem: string }).problem, /Gemini/);
  assert.match((checkServiceFields(g, { key: "AQ.short" }) as { problem: string }).problem, /Gemini/);
  const m = serviceInfo("modal")!;
  assert.ok("values" in checkServiceFields(m, { tokenId: "ak-AbC123xyz7890", tokenSecret: "as-ZyX987abc6543" }));
  assert.match((checkServiceFields(m, { tokenId: "as-ZyX987abc6543", tokenSecret: "ak-AbC123xyz7890" }) as { problem: string }).problem, /ak-/);
  assert.match((checkServiceFields(m, { tokenId: "ak-AbC123xyz7890" }) as { problem: string }).problem, /empty/);
});

test("pack/unpack round trip; hint never shows the secret part", () => {
  const m = serviceInfo("modal")!;
  const v = { tokenId: "ak-AbC123xyz7890", tokenSecret: "as-ZyX987abc6543" };
  assert.deepEqual(unpackSecret(m, packSecret(m, v)), v);
  assert.equal(hintOf(m, v), "…7890");
  assert.ok(!hintOf(m, v).includes("6543"));
  const o = serviceInfo("openrouter")!;
  assert.equal(packSecret(o, { key: "sk-or-v1-abcdefghijklmnopqrstuvwx" }), "sk-or-v1-abcdefghijklmnopqrstuvwx");
  assert.equal(hintOf(o, { key: "sk-or-v1-abcdefghijklmnopqrstuvwx" }), "…uvwx");
  assert.deepEqual(unpackSecret(m, "not json"), {});
});
