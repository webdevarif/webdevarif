"use client";

import type { TrackedProjectRow, TrackedSiteRow } from "@kit/database";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { removeProjectAction } from "@/app/(app)/dashboard/_crm/site-actions";
import { InstallSnippet, snippetFor } from "@/components/crm/sites/install-snippet";
import { ProjectForm, type ProjectFormInitial } from "@/components/crm/sites/project-form";

export function SetupTab({
  project,
  site,
  baseUrl,
  afterRemoveHref,
}: {
  project: TrackedProjectRow;
  site: TrackedSiteRow | null;
  baseUrl: string;
  /** Where to go once the website is removed (its workspace's Analytics). */
  afterRemoveHref: string;
}) {
  const initial: ProjectFormInitial = {
    id: project.id,
    name: project.name,
    domain: project.domain ?? site?.domain ?? "",
    projectUrl: project.projectUrl ?? null,
    platform: project.platform,
    apiEndpoint: project.apiEndpoint ?? null,
    hasApiKey: !!project.apiKeyEncrypted,
    analyticsEnabled: project.analyticsEnabled,
    apiMetricsEnabled: project.apiMetricsEnabled,
    healthChecksEnabled: project.healthChecksEnabled,
    replayEnabled: site?.replayEnabled ?? false,
    replaySampleRate: site?.replaySampleRate ?? 10,
  };

  const snippet = site && project.analyticsEnabled ? snippetFor(baseUrl, site.publicKey) : null;

  return (
    <div className="space-y-3">
      {snippet ? (
        <section className="crm-card p-5">
          <h2 className="mb-2 text-[0.9375rem] font-semibold">Install the tracker</h2>
          <InstallSnippet snippet={snippet} domain={project.domain ?? site?.domain} />
          <p className="mt-2 text-[0.75rem] text-muted-foreground">
            Visits only count from {project.domain ?? site?.domain} and its subdomains.
          </p>
        </section>
      ) : null}

      <section className="crm-card p-5">
        <h2 className="mb-3 text-[0.9375rem] font-semibold">Website settings</h2>
        <ProjectForm initial={initial} />
      </section>

      {project.apiMetricsEnabled && project.apiEndpoint ? (
        <section className="crm-card p-5">
          <h2 className="text-[0.9375rem] font-semibold">API metrics</h2>
          <p className="mt-1 text-[0.8125rem] text-muted-foreground">Pulled as JSON on a schedule and when you press Sync now.</p>
          <dl className="mt-3 grid gap-1.5 text-[0.8125rem]">
            <div className="flex gap-2">
              <dt className="w-20 shrink-0 text-muted-foreground">Endpoint</dt>
              <dd className="break-all font-mono text-[0.75rem]">{project.apiEndpoint}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-20 shrink-0 text-muted-foreground">API key</dt>
              <dd>{project.apiKeyEncrypted ? "Stored (encrypted)" : "Not set"}</dd>
            </div>
          </dl>
        </section>
      ) : null}

      {project.healthChecksEnabled ? (
        <section className="crm-card p-5">
          <h2 className="text-[0.9375rem] font-semibold">Health checks</h2>
          <p className="mt-1 text-[0.8125rem] text-muted-foreground">
            Every 5 minutes we check {project.projectUrl}: whether it is up, how fast it answers, and when its SSL certificate expires.
          </p>
        </section>
      ) : null}

      <RemoveWebsite id={project.id} name={project.name} afterHref={afterRemoveHref} />
    </div>
  );
}

/** Delete the website and all its visits, sessions and replays. Type its name to confirm. */
function RemoveWebsite({ id, name, afterHref }: { id: string; name: string; afterHref: string }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="crm-card border-[#f3d0cc] p-5">
      <h2 className="text-[0.9375rem] font-semibold text-[#b42318]">Remove this website</h2>
      <p className="mt-1 text-[0.8125rem] text-muted-foreground">
        Deletes the website and all of its visits, sessions and replays, and disconnects it from every workspace. This cannot be undone.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder={`Type ${name} to confirm`}
          aria-label="Type the website name to confirm"
          className="crm-field max-w-xs"
        />
        <button
          type="button"
          disabled={pending || confirm.trim() !== name}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await removeProjectAction({ projectId: id, confirmName: confirm });
              if (!r.ok) return setError(r.error.message);
              router.push(afterHref);
              router.refresh();
            })
          }
          className="crm-btn crm-btn-danger"
        >
          {pending ? "Removing…" : "Remove website"}
        </button>
      </div>
      {error ? <p role="alert" className="mt-2 text-[0.8125rem] text-[#b42318]">{error}</p> : null}
    </section>
  );
}
