import { listApiKeys } from "@kit/database";

import { requireUser } from "@/lib/auth/session";

import { ApiKeysPanel } from "./_components/api-keys-panel";

export const metadata = {
  title: "API Keys · webdevarif",
};

export default async function ProjectsApiKeysPage() {
  const user = await requireUser();
  const keys = await listApiKeys(user.id);

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="mb-8">
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.01em]">
          API Keys
        </h1>
        <p className="text-comment mt-2">
          {`Manage api keys for programmatic access to the tracker ingest + project endpoints`}
        </p>
      </header>

      <ApiKeysPanel keys={keys} />
    </div>
  );
}
