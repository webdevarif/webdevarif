/**
 * Step templates for work items. Client-safe (no server code).
 *
 * A template is a registry entry: add one here and it shows up in "Add item"
 * (for the workspace types it lists) and in the MCP tools, no migration. The
 * step keys are stable ids: Hermes ticks steps by key, so never rename one.
 */

export type StepOwner = "hermes" | "argus" | "arif";
export const STEP_OWNERS: StepOwner[] = ["hermes", "argus", "arif"];

/** dueOffsetDays counts from the item's scheduled day (0 = that day, 7 = a week later). */
export type TemplateStep = { key: string; phase: string; label: string; owner: StepOwner; dueOffsetDays?: number };

export type ItemTemplate = {
  key: string;
  label: string;
  kind: "task" | "post" | "video" | "outreach" | "milestone";
  channel: string | null;
  /** Workspace types that offer it in "Add item". */
  workspaceTypes: string[];
  steps: TemplateStep[];
};

const ARGUS = new Set(["A3", "C5", "D5", "E7", "F3", "G11"]);
const ARIF = new Set(["G1", "F4", "G2", "D4", "G10", "H5"]);
const OFFSET: Record<string, number> = { H5: 0, I1: 3, I2: 7, I3: 7 };

const step = ([key, phase, label]: [string, string, string]): TemplateStep => ({
  key,
  phase,
  label,
  owner: ARGUS.has(key) ? "argus" : ARIF.has(key) ? "arif" : "hermes",
  ...(key in OFFSET ? { dueOffsetDays: OFFSET[key] } : {}),
});

const YOUTUBE_VIDEO: [string, string, string][] = [
    ["A1", "A. Idea and script", "Idea logged in qa/IDEAS.md (own question, primary source, filters: no advice, halal-safe, no kids)"],
    ["A2", "A. Idea and script", "Script + claim table + sources written"],
    ["A3", "A. Idea and script", "Argus script check PASS (G6)"],
    ["B1", "B. Voice and timing", "Narration text final (hard names spelled phonetically in the TTS text only)"],
    ["B2", "B. Voice and timing", "Voice rendered (Kokoro am_michael) and loudness checked"],
    ["B3", "B. Voice and timing", "Word timing and timing.json made"],
    ["C1", "C. Picture and build", "Scene table / shot list"],
    ["C2", "C. Picture and build", "Assets ready (sprites, graphics, SFX; no stock, no music)"],
    ["C3", "C. Picture and build", "Assembly rendered"],
    ["C4", "C. Picture and build", "preflight: video 6 Mbps or more, keyframe gap 1 s or less, bt709, faststart, keep source file name"],
    ["C5", "C. Picture and build", "Argus video QA PASS (G1-G5, G9)"],
    ["D1", "D. Copyright, rights and policy", "Voice licence checked (Kokoro Apache-2.0 evidence in research/28-data)"],
    ["D2", "D. Copyright, rights and policy", "Images, fonts, libraries, SFX, room tone checked (no stock photo, no third-party music)"],
    ["D3", "D. Copyright, rights and policy", "Third-party claims: sources are public data, made-up brand names searched, no logos"],
    ["D4", "D. Copyright, rights and policy", "YouTube policy: AI label, made-for-kids answer, no advice, human-input log updated"],
    ["D5", "D. Copyright, rights and policy", "Argus rights audit PASS (G7)"],
    ["E1", "E. Title, description, keywords", "Keywords researched (vidIQ or reused data)"],
    ["E2", "E. Title, description, keywords", "Title chosen and scored"],
    ["E3", "E. Title, description, keywords", "Description written (keyword in first 2 lines, chapters, sources, disclosure, 3 hashtags)"],
    ["E4", "E. Title, description, keywords", "Tags written"],
    ["E5", "E. Title, description, keywords", "Chapters match timing.json (first at 0:00, each 10 s or longer)"],
    ["E6", "E. Title, description, keywords", "Captions (SRT) built and checked"],
    ["E7", "E. Title, description, keywords", "Argus metadata check PASS (G8)"],
    ["F1", "F. Thumbnail", "2-3 thumbnails designed (1280x720, under 2 MB, EXAMPLE label where numbers are made up)"],
    ["F2", "F. Thumbnail", "Thumbnail SEO and readability checked (4 words or fewer, legible at 168 px, matches title, honest)"],
    ["F3", "F. Thumbnail", "Argus thumbnail check"],
    ["F4", "F. Thumbnail", "Owner picked one"],
    ["G1", "G. Upload as PRIVATE and read-back", "Owner approved the final cut"],
    ["G2", "G. Upload as PRIVATE and read-back", "Video uploaded as private"],
    ["G3", "G. Upload as PRIVATE and read-back", "Title read back from Studio"],
    ["G4", "G. Upload as PRIVATE and read-back", "Description read back"],
    ["G5", "G. Upload as PRIVATE and read-back", "Tags read back"],
    ["G6", "G. Upload as PRIVATE and read-back", "Thumbnail verified in Studio"],
    ["G7", "G. Upload as PRIVATE and read-back", "SRT uploaded and shown as Published"],
    ["G8", "G. Upload as PRIVATE and read-back", "Audience, AI label, paid promotion, category, language, comments read back"],
    ["G9", "G. Upload as PRIVATE and read-back", "Added to the right playlist"],
    ["G10", "G. Upload as PRIVATE and read-back", "End screen added"],
    ["G11", "G. Upload as PRIVATE and read-back", "Argus upload QA PASS"],
    ["H1", "H. Schedule and publish", "Publish slot chosen (day, time, reason)"],
    ["H2", "H. Schedule and publish", "Scheduled in Studio (Visibility shows Scheduled)"],
    ["H3", "H. Schedule and publish", "Calendar item in webdevarif set"],
    ["H4", "H. Schedule and publish", "Went public (auto-checked from the public feed)"],
    ["H5", "H. Schedule and publish", "Pinned comment posted"],
    ["H6", "H. Schedule and publish", "After going live: thumbnail, captions, playlist re-read"],
    ["I1", "I. After publish", "Day-3 analytics logged"],
    ["I2", "I. After publish", "Day-7 analytics logged and fixes decided"],
    ["I3", "I. After publish", "Goals updated"],
    ["I4", "I. After publish", "Feedback (Argus, owner) logged below and lessons added to qa/LESSONS.md"],
    ["I5", "I. After publish", "Idea scan from reference channels updated"],
];

/** The automatic reel line: every step is done by agents except the owner's approval. */
const AUTO_REEL: TemplateStep[] = (
  [
    ["R1", "1. Idea", "Ideas found (vidIQ breakouts + channel data)", "hermes"],
    ["R2", "1. Idea", "Topic picked and scored", "hermes"],
    ["R3", "2. Research", "Primary sources saved", "hermes"],
    ["R4", "2. Research", "Claims checked against the sources", "hermes"],
    ["R5", "3. Script", "Script written on the template", "hermes"],
    ["R6", "3. Script", "Script passes the template checks", "hermes"],
    ["R7", "4. Voice", "Voice made (Gemini)", "hermes"],
    ["R8", "4. Voice", "Voice timed to the words", "hermes"],
    ["R9", "5. Video", "Video built and checked", "hermes"],
    ["R10", "5. Video", "Rendered on Modal", "hermes"],
    ["R11", "6. Review", "Argus quality review (8/10 or better)", "argus"],
    ["R12", "6. Review", "Rights review", "argus"],
    ["R13", "7. Your OK", "You approve the reel", "arif"],
    ["R14", "8. Publish", "Scheduled at the best free time", "hermes"],
  ] as [string, string, string, StepOwner][]
).map(([key, phase, label, owner]) => ({ key, phase, label, owner }));

/** A reel that is already made (e.g. a planned calendar day): review, your OK, then both networks by API. */
const AUTO_PUBLISH: TemplateStep[] = (
  [
    ["P1", "1. Film", "Film built and passed the technical checks", "hermes"],
    ["P2", "2. Review", "Argus video review (every frame, text, sources)", "argus"],
    ["P3", "3. Your OK", "You approve the reel", "arif"],
    ["P4", "4. Publish", "Scheduled on YouTube", "hermes"],
    ["P5", "4. Publish", "Scheduled on the Facebook Page", "hermes"],
  ] as [string, string, string, StepOwner][]
).map(([key, phase, label, owner]) => ({ key, phase, label, owner }));

export const ITEM_TEMPLATES: Record<string, ItemTemplate> = {
  auto_publish: {
    key: "auto_publish",
    label: "Reel ready to publish (review, your OK, YouTube + Facebook)",
    kind: "video",
    channel: "youtube",
    workspaceTypes: ["youtube"],
    steps: AUTO_PUBLISH,
  },
  auto_reel: {
    key: "auto_reel",
    label: "Reel (automatic line)",
    kind: "video",
    channel: "youtube",
    workspaceTypes: ["youtube"],
    steps: AUTO_REEL,
  },
  youtube_video: {
    key: "youtube_video",
    label: "YouTube video",
    kind: "video",
    channel: "youtube",
    workspaceTypes: ["youtube"],
    steps: YOUTUBE_VIDEO.map(step),
  },
};

export const TEMPLATE_KEYS = Object.keys(ITEM_TEMPLATES);

export function templateOf(key: string | null | undefined): ItemTemplate | null {
  return key && key in ITEM_TEMPLATES ? ITEM_TEMPLATES[key]! : null;
}

export function templatesFor(workspaceType: string | null | undefined): ItemTemplate[] {
  return Object.values(ITEM_TEMPLATES).filter((t) => !!workspaceType && t.workspaceTypes.includes(workspaceType));
}

/** Steps whose ticking is worth a line in the diary (the rest would flood it). */
export const MILESTONE_STEPS = new Set(["C5", "D5", "E7", "G2", "H2", "H4"]);
