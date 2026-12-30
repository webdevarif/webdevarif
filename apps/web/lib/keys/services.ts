/**
 * Outside services the CRM calls with the owner's own keys. Pure parts
 * (tested in tests/service-keys.test.ts): the list, where each key comes
 * from, shape checks and the hint shown after saving.
 */

export type ServiceId = "anthropic" | "gemini" | "vidiq" | "openrouter" | "modal" | "groq" | "hermes";

export type ServiceField = { name: string; label: string; placeholder: string; pattern: RegExp; problem: string };

export type ServiceInfo = {
  id: ServiceId;
  name: string;
  /** What the CRM uses it for, in one line. */
  use: string;
  /** Where the owner makes the key. */
  getUrl: string;
  steps: string[];
  fields: ServiceField[];
  /** Server env var used when no key is saved here. */
  envFallback?: string;
};

export const SERVICES: ServiceInfo[] = [
  {
    id: "anthropic",
    name: "Claude (Anthropic API)",
    use: "Writes scripts and checks them.",
    getUrl: "https://platform.claude.com/settings/keys",
    steps: ["Sign in at platform.claude.com.", "Settings → API keys → Create key.", "Billing: add at least $5 credit (separate from a Claude subscription)."],
    fields: [{ name: "key", label: "API key", placeholder: "sk-ant-…", pattern: /^sk-ant-[A-Za-z0-9_-]{20,}$/, problem: "A Claude key starts with sk-ant-." }],
  },
  {
    id: "gemini",
    name: "Google Gemini",
    use: "Narration voice (Gemini text-to-speech, free tier first).",
    getUrl: "https://aistudio.google.com/apikey",
    steps: ["Sign in at aistudio.google.com with your Google account.", "Get API key → Create API key.", "No card needed for the free tier."],
    // AI Studio keys made since May 2026 are authorization keys ("AQ.…"), older ones "AIza…"; the format may change
    // again, so accept any key that is not obviously another service's and let Google's own test decide.
    fields: [{ name: "key", label: "API key", placeholder: "AQ.… or AIza…", pattern: /^(?!sk-|ak-|as-)[^\s]{20,}$/, problem: "That does not look like a Gemini key (copy it with the Copy key button in AI Studio)." }],
  },
  {
    id: "vidiq",
    name: "vidIQ",
    use: "Finds video ideas and checks competitors (5 credits a search).",
    getUrl: "https://app.vidiq.com/account/settings/mcp",
    steps: ["Sign in at app.vidiq.com.", "Account settings → MCP → API keys → Create key.", "The key is read-only: it can research, not change videos."],
    fields: [{ name: "key", label: "API key", placeholder: "vidIQ key", pattern: /^\S{20,}$/, problem: "Paste the whole vidIQ key (no spaces)." }],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    use: "Pin pictures and other AI images.",
    getUrl: "https://openrouter.ai/settings/keys",
    steps: ["Sign in at openrouter.ai.", "Settings → Keys → Create key."],
    fields: [{ name: "key", label: "API key", placeholder: "sk-or-…", pattern: /^sk-or-[A-Za-z0-9_-]{20,}$/, problem: "An OpenRouter key starts with sk-or-." }],
    envFallback: "OPENROUTER_API_KEY",
  },
  {
    id: "groq",
    name: "Groq (speech to text)",
    use: "Matches the voice to the words on screen (Whisper large-v3, word times). Free tier: about 2 hours of audio a day, no card.",
    getUrl: "https://console.groq.com/keys",
    steps: ["Sign in at console.groq.com.", "API Keys → Create API Key.", "No card needed for the free tier."],
    fields: [{ name: "key", label: "API key", placeholder: "gsk_…", pattern: /^gsk_[A-Za-z0-9]{20,}$/, problem: "A Groq key starts with gsk_." }],
  },
  {
    id: "hermes",
    name: "AI agent (harness)",
    use: "The agent that runs reviews and follow-ups. Any Hermes harness works: it reaches this CRM with its own API key; swap it by giving a new harness a new key.",
    getUrl: "https://hermes.oyolloo.com",
    steps: ["API keys page: create a key for the harness (name it after the machine, e.g. \"Hermes server\").", "In the harness, add the MCP server https://webdevarif.com/api/mcp with that key.", "Add the harness address here to check it from the CRM. Retire an old harness by revoking its key."],
    fields: [{ name: "key", label: "Server address", placeholder: "https://hermes.oyolloo.com", pattern: /^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i, problem: "Use the server's https address, e.g. https://hermes.oyolloo.com." }],
  },
  {
    id: "modal",
    name: "Modal (video render server)",
    use: "Renders videos on Modal's servers, paid per second.",
    getUrl: "https://modal.com/settings/tokens",
    steps: ["Sign in at modal.com.", "Settings → API tokens → New token.", "Copy both the Token ID (ak-…) and the Token secret (as-…)."],
    fields: [
      { name: "tokenId", label: "Token ID", placeholder: "ak-…", pattern: /^ak-[A-Za-z0-9]{10,}$/, problem: "The token ID starts with ak-." },
      { name: "tokenSecret", label: "Token secret", placeholder: "as-…", pattern: /^as-[A-Za-z0-9]{10,}$/, problem: "The token secret starts with as-." },
    ],
  },
];

export const serviceInfo = (id: string): ServiceInfo | null => SERVICES.find((s) => s.id === id) ?? null;

/** Trimmed values, or the first problem. */
export function checkServiceFields(info: ServiceInfo, input: Record<string, unknown>): { values: Record<string, string> } | { problem: string } {
  const values: Record<string, string> = {};
  for (const f of info.fields) {
    const v = String(input[f.name] ?? "").replace(/\s+/g, "");
    if (!v) return { problem: `${f.label} is empty.` };
    if (!f.pattern.test(v)) return { problem: f.problem };
    values[f.name] = v;
  }
  return { values };
}

/** One string to encrypt: the key itself, or JSON for two-part tokens. */
export const packSecret = (info: ServiceInfo, values: Record<string, string>): string =>
  info.fields.length === 1 ? values[info.fields[0]!.name]! : JSON.stringify(values);

export function unpackSecret(info: ServiceInfo, secret: string): Record<string, string> {
  if (info.fields.length === 1) return { [info.fields[0]!.name]: secret };
  try {
    return JSON.parse(secret) as Record<string, string>;
  } catch {
    return {};
  }
}

/** "…a1b2"; for two-part tokens the id's ending (the secret part is never shown). */
export function hintOf(info: ServiceInfo, values: Record<string, string>): string {
  const v = values[info.fields[0]!.name] ?? "";
  return v.length > 8 ? `…${v.slice(-4)}` : "…";
}
