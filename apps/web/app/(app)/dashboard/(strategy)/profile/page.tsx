import Link from "next/link";

import { getUserProfile, upsertUserProfile } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { seedProfileFromBase } from "@/lib/profile/seed";

import { ProfileEditor } from "./_components/profile-editor";

export const metadata = {
  title: "My Profile · webdevarif",
};

export default async function ProfilePage() {
  const user = await requireUser();

  let row = await getUserProfile(user.id);
  if (!row) {
    // First-time bootstrap: seed from the static base resume data.
    row = await upsertUserProfile({
      userId: user.id,
      data: seedProfileFromBase(),
    });
  }

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.01em]">
            My Profile
          </h1>
          <Link href="/dashboard/connections" className="crm-btn crm-btn-secondary">
            Connections &amp; keys
          </Link>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          The full pool of skills, experiences, projects, and achievements
          the Resume Generator pulls from. Add freely — the AI picks the
          most relevant subset per job, so a bigger brain just means
          better-tailored resumes.
        </p>
        <p className="text-comment mt-2">
          {`Last updated ${row.updatedAt.toLocaleString()}`}
        </p>
      </header>

      <ProfileEditor initial={row.data} />
    </div>
  );
}
