"use client";

import { useState } from "react";

import { CheckIcon, ClipboardIcon } from "@kit/ui/icons";

/** The tracker <script> line for a site, with a copy button. */
export function snippetFor(baseUrl: string, publicKey: string) {
  return `<script async src="${baseUrl.replace(/\/$/, "")}/t/${publicKey}.js"></script>`;
}

export function InstallSnippet({ snippet, domain }: { snippet: string; domain?: string | null }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="text-[0.8125rem] text-muted-foreground">
        Paste this into the <code className="rounded-[5px] bg-[#f1f1ee] px-1">&lt;head&gt;</code> of every page
        {domain ? ` on ${domain}` : ""}. Visitors start showing up within a minute of the first visit.
      </p>
      <div className="mt-2 flex items-stretch gap-2">
        <code className="min-w-0 flex-1 break-all rounded-[7px] border border-border bg-[#fafaf8] px-3 py-2 font-mono text-[0.75rem] leading-relaxed text-[var(--crm-ink-2)] shadow-[inset_0_1px_2px_rgb(16_24_40/0.04)]">
          {snippet}
        </code>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(snippet);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          }}
          className="crm-btn crm-btn-secondary shrink-0 self-start"
        >
          {copied ? <CheckIcon /> : <ClipboardIcon />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
