import { PageShell, PageTitle } from "@/components/crm/ui";
import { requireUser } from "@/lib/auth/session";
import { SERVICES, serviceKeysOf } from "@/lib/keys/vault";

import { ServiceKeysPanel, type ServiceCardData } from "./_components/service-keys-panel";

export const metadata = {
  title: "Connections & keys · webdevarif",
};

export const dynamic = "force-dynamic";

export default async function ConnectionsPage() {
  const user = await requireUser();
  const saved = new Map((await serviceKeysOf(user.id)).map((k) => [k.service, k]));
  const services: ServiceCardData[] = SERVICES.map((s) => {
    const k = saved.get(s.id);
    return {
      id: s.id,
      name: s.name,
      use: s.use,
      getUrl: s.getUrl,
      steps: s.steps,
      fields: s.fields.map(({ name, label, placeholder }) => ({ name, label, placeholder })),
      envFallback: !!(s.envFallback && process.env[s.envFallback]),
      saved: k
        ? { hint: k.hint, status: k.status, lastTestedAt: k.lastTestedAt?.toISOString() ?? null, lastTestMessage: k.lastTestMessage }
        : null,
    };
  });

  return (
    <PageShell>
      <PageTitle
        title="Connections & keys"
        subtitle="Keys for the services the CRM uses for you. Paste a key once; it is stored encrypted, tested, and used everywhere without code changes."
      />
      <ServiceKeysPanel services={services} />
    </PageShell>
  );
}
