import { headers } from "next/headers";

import { listShortLinks, listWorkspaces } from "@kit/database";

import { requireUser } from "@/lib/auth/session";

import { CreateLinkForm } from "./_components/create-link-form";
import { LinksTable } from "./_components/links-table";

export const metadata = {
  title: "Link Shortener · webdevarif",
};

export default async function LinkShortenerPage() {
  const user = await requireUser();
  const [links, baseUrl, workspaces] = await Promise.all([
    listShortLinks(user.id),
    resolveBaseUrl(),
    listWorkspaces(user.id),
  ]);

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="mb-8">
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.01em]">
          Link Shortener
        </h1>
        <p className="text-comment mt-2">
          {`Shorten URLs, customize slugs, and track every click. Clicks count people only; Pinterest, Facebook and other preview bots are set apart.`}
        </p>
      </header>

      <section className="rounded-xl border border-border bg-card p-5">
        <CreateLinkForm baseUrl={baseUrl} workspaces={workspaces.map((w) => ({ id: w.id, name: w.name }))} />
      </section>

      <section className="mt-8">
        <div className="mb-4">
          <h2 className="text-xl font-semibold">Your Links</h2>
          <p className="text-comment mt-1">
            {`${links.length} link${links.length === 1 ? "" : "s"} total`}
          </p>
        </div>
        <LinksTable links={links} baseUrl={baseUrl} />
      </section>
    </div>
  );
}

async function resolveBaseUrl(): Promise<string> {
  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "https";
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "webdevarif.com";
  return `${proto}://${host}`;
}
