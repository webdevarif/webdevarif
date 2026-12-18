/**
 * The full site report, inside the workspace. Same page as the old
 * /dashboard/projects/<id>; it only reads `id`, so the extra `slug` param
 * is harmless. Route config cannot be re-exported, so it is declared here.
 */
export { default, metadata } from "@/app/(app)/dashboard/(projects)/projects/[id]/page";

export const dynamic = "force-dynamic";
