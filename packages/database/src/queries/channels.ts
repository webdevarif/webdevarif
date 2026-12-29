import "server-only";

import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";

import { db } from "../client";
import {
  channelProfiles,
  workspaces,
  youtubeVideoStats,
  youtubeVideos,
  type ChannelProfileRow,
  type YoutubeVideoRow,
  type YoutubeVideoStatRow,
} from "../schema/crm";

/**
 * Channel profiles (role, audience, micro-niches, phone ledger) and the
 * per-video history of connected YouTube channels.
 */

export async function getChannelProfile(userId: string, workspaceId: string): Promise<ChannelProfileRow | null> {
  const [row] = await db
    .select()
    .from(channelProfiles)
    .where(and(eq(channelProfiles.workspaceId, workspaceId), eq(channelProfiles.userId, userId)))
    .limit(1);
  return row ?? null;
}

export type ChannelProfilePatch = Partial<Pick<ChannelProfileRow, "role" | "audience" | "language" | "promise" | "microNiches" | "phoneLabel" | "phoneVerifiedOn" | "notes">>;

/** Creates the profile on first save; later saves change only the fields given. */
export async function saveChannelProfile(userId: string, workspaceId: string, patch: ChannelProfilePatch): Promise<ChannelProfileRow> {
  const [row] = await db
    .insert(channelProfiles)
    .values({ workspaceId, userId, ...patch, updatedAt: new Date() })
    .onConflictDoUpdate({ target: channelProfiles.workspaceId, set: { ...patch, updatedAt: new Date() }, where: eq(channelProfiles.userId, userId) })
    .returning();
  if (!row) throw new Error("saveChannelProfile: the workspace belongs to someone else");
  return row;
}

/** Every channel profile of a user, with its workspace name (for the phone ledger). */
export async function listChannelProfiles(userId: string): Promise<(ChannelProfileRow & { workspaceName: string; workspaceSlug: string })[]> {
  const rows = await db
    .select({ p: channelProfiles, name: workspaces.name, slug: workspaces.slug })
    .from(channelProfiles)
    .innerJoin(workspaces, eq(workspaces.id, channelProfiles.workspaceId))
    .where(eq(channelProfiles.userId, userId))
    .orderBy(asc(workspaces.name));
  return rows.map((r) => ({ ...r.p, workspaceName: r.name, workspaceSlug: r.slug }));
}

export type VideoSeen = { videoId: string; title: string; publishedAt: string; durationSec: number; views: number; likes: number; comments: number };

/** Keeps today's numbers for every video the channel load saw (one row per video per day; later loads overwrite). */
export async function saveVideoDay(connectionId: string, day: string, videos: VideoSeen[]): Promise<void> {
  if (!videos.length) return;
  await db
    .insert(youtubeVideos)
    .values(videos.map((v) => ({ connectionId, videoId: v.videoId, title: v.title, publishedAt: new Date(v.publishedAt), durationSec: v.durationSec })))
    .onConflictDoUpdate({
      target: [youtubeVideos.connectionId, youtubeVideos.videoId],
      set: { title: sql`excluded.title`, publishedAt: sql`excluded.published_at`, durationSec: sql`excluded.duration_sec` },
    });
  await db
    .insert(youtubeVideoStats)
    .values(videos.map((v) => ({ connectionId, videoId: v.videoId, day, views: v.views, likes: v.likes, comments: v.comments })))
    .onConflictDoUpdate({
      target: [youtubeVideoStats.connectionId, youtubeVideoStats.videoId, youtubeVideoStats.day],
      set: { views: sql`excluded.views`, likes: sql`excluded.likes`, comments: sql`excluded.comments` },
    });
}

export async function listChannelVideos(connectionId: string): Promise<YoutubeVideoRow[]> {
  return db.select().from(youtubeVideos).where(eq(youtubeVideos.connectionId, connectionId)).orderBy(sql`${youtubeVideos.publishedAt} desc`);
}

/** Daily points of a channel's videos since a day, oldest first. */
export async function listVideoStats(connectionId: string, sinceDay: string, videoIds?: string[]): Promise<YoutubeVideoStatRow[]> {
  return db
    .select()
    .from(youtubeVideoStats)
    .where(
      and(
        eq(youtubeVideoStats.connectionId, connectionId),
        gte(youtubeVideoStats.day, sinceDay),
        ...(videoIds?.length ? [inArray(youtubeVideoStats.videoId, videoIds)] : []),
      ),
    )
    .orderBy(asc(youtubeVideoStats.day));
}

/**
 * Tags a video with a micro-niche. An AI guess never replaces a tag the
 * owner (or Hermes) set; null clears it.
 */
export async function setVideoNiche(connectionId: string, videoId: string, microNiche: string | null, source: "owner" | "mcp" | "ai"): Promise<boolean> {
  const rows = await db
    .update(youtubeVideos)
    .set({ microNiche, nicheSource: microNiche ? source : null })
    .where(
      and(
        eq(youtubeVideos.connectionId, connectionId),
        eq(youtubeVideos.videoId, videoId),
        ...(source === "ai" ? [sql`coalesce(${youtubeVideos.nicheSource}, 'ai') = 'ai'`] : []),
      ),
    )
    .returning({ id: youtubeVideos.id });
  return rows.length > 0;
}
