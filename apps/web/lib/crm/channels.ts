/**
 * Everything a workspace can connect to, and what a post on each needs.
 * Client-safe: no secrets, no fetch. The server side (verify, list pages,
 * publish) lives in lib/crm/connections.ts.
 *
 *   connect    how the account is linked:
 *     "meta"     paste a Meta user token → pick one of your Pages
 *     "token"    paste an API token (+ maybe pick a board) → checked live
 *     "handle"   just your @handle; posts become reminders you post yourself
 *     "internal" pick something already tracked in this dashboard
 *   publish    "api" posts go out on schedule by themselves; "manual" ones
 *              stay as reminders until you mark them posted.
 */

export type ProviderId =
  | "facebook"
  | "instagram"
  | "linkedin"
  | "youtube"
  | "pinterest"
  | "google"
  | "x"
  | "tiktok"
  | "website"
  | "shopify_app"
  | "smtp"
  | "composio";

export type ConnectField = {
  name: string;
  label: string;
  type?: "text" | "password" | "url" | "email" | "number";
  placeholder?: string;
  hint?: string;
  required?: boolean;
};

export type PostField = {
  name: string;
  label: string;
  type: "text" | "textarea" | "url" | "tags" | "select";
  placeholder?: string;
  hint?: string;
  required?: boolean;
  max?: number;
  options?: { value: string; label: string }[];
};

export type Provider = {
  id: ProviderId;
  name: string;
  /** Logo in /public/brand, or null for an icon drawn by the UI. */
  logo: string | null;
  color: string;
  group: "social" | "data" | "email";
  connect: "meta" | "token" | "handle" | "internal" | "oauth";
  publish: "api" | "manual" | "none";
  /** One line under the name in the connect menu. */
  blurb: string;
  connectFields: ConnectField[];
  /** Where to get the token, shown in the connect dialog. */
  help?: { text: string; url: string };
  postFields: PostField[];
  /** Kind of work item a post on this channel creates. */
  itemKind: "post" | "video";
};

const HASHTAGS: PostField = {
  name: "hashtags",
  label: "Hashtags",
  type: "tags",
  placeholder: "shopify, ecommerce, growth",
  hint: "Comma separated, without #. Added to the end of the post.",
};

export const PROVIDERS: Record<ProviderId, Provider> = {
  facebook: {
    id: "facebook",
    name: "Facebook",
    logo: "/brand/facebook.svg",
    color: "#0866FF",
    group: "social",
    connect: "meta",
    publish: "api",
    blurb: "Post to a Facebook Page you manage",
    connectFields: [
      {
        name: "userToken",
        label: "Meta user access token",
        type: "password",
        required: true,
        hint: "Needs pages_show_list, pages_read_engagement and pages_manage_posts. Only used to list your Pages; the Page's own token is stored.",
      },
    ],
    help: { text: "Get a token in Graph API Explorer", url: "https://developers.facebook.com/tools/explorer/" },
    postFields: [
      { name: "message", label: "Post text", type: "textarea", required: true, max: 5000, placeholder: "What do you want to say?" },
      { name: "link", label: "Link", type: "url", placeholder: "https://…", hint: "Facebook shows a preview card for it." },
      { name: "imageUrl", label: "Image URL", type: "url", placeholder: "https://…/image.jpg", hint: "Optional. A public image link; posts as a photo." },
      HASHTAGS,
    ],
    itemKind: "post",
  },
  instagram: {
    id: "instagram",
    name: "Instagram",
    logo: "/brand/instagram.svg",
    color: "#E4405F",
    group: "social",
    connect: "meta",
    publish: "api",
    blurb: "Business account linked to a Facebook Page",
    connectFields: [
      {
        name: "userToken",
        label: "Meta user access token",
        type: "password",
        required: true,
        hint: "Needs instagram_basic and instagram_content_publish, plus the Page permissions.",
      },
    ],
    help: { text: "Get a token in Graph API Explorer", url: "https://developers.facebook.com/tools/explorer/" },
    postFields: [
      { name: "imageUrl", label: "Image URL", type: "url", required: true, placeholder: "https://…/image.jpg", hint: "Instagram needs an image. JPEG, public link." },
      { name: "message", label: "Caption", type: "textarea", max: 2200, placeholder: "Caption" },
      HASHTAGS,
    ],
    itemKind: "post",
  },
  linkedin: {
    id: "linkedin",
    name: "LinkedIn",
    logo: "/brand/linkedin.svg",
    color: "#0A66C2",
    group: "social",
    connect: "token",
    publish: "api",
    blurb: "Post as yourself or a company page",
    connectFields: [
      { name: "token", label: "Access token", type: "password", required: true, hint: "Scopes: openid, profile, w_member_social (w_organization_social for a page)." },
      { name: "organization", label: "Company page id (optional)", placeholder: "e.g. 108123456", hint: "Leave empty to post as yourself." },
    ],
    help: { text: "Create a token in the LinkedIn developer portal", url: "https://www.linkedin.com/developers/tools/oauth/token-generator" },
    postFields: [
      { name: "message", label: "Post text", type: "textarea", required: true, max: 3000, placeholder: "Share an update" },
      { name: "link", label: "Link", type: "url", placeholder: "https://…" },
      HASHTAGS,
    ],
    itemKind: "post",
  },
  youtube: {
    id: "youtube",
    name: "YouTube",
    logo: "/brand/youtube.svg",
    color: "#FF0000",
    group: "social",
    connect: "token",
    publish: "manual",
    blurb: "Live subscribers, views and per-video stats; uploads stay a reminder",
    connectFields: [
      { name: "channel", label: "Channel", required: true, placeholder: "@yourchannel", hint: "The @handle, the channel link, or the id (UC…). Any public channel works." },
      { name: "apiKey", label: "YouTube Data API key", type: "password", required: true, hint: "Free. A Google Cloud API key with YouTube Data API v3 enabled; it is stored encrypted and only used to read public numbers." },
    ],
    help: { text: "Create a free API key in Google Cloud", url: "https://console.cloud.google.com/apis/credentials" },
    postFields: [
      { name: "title", label: "Video title", type: "text", required: true, max: 100 },
      { name: "message", label: "Description", type: "textarea", max: 5000 },
      { name: "link", label: "Video file or draft link", type: "url", placeholder: "Drive / Studio link", hint: "Uploads need YouTube Studio; this keeps the plan and reminds you." },
      {
        name: "visibility",
        label: "Visibility",
        type: "select",
        options: [
          { value: "public", label: "Public" },
          { value: "unlisted", label: "Unlisted" },
          { value: "private", label: "Private" },
        ],
      },
      { ...HASHTAGS, label: "Tags", hint: "Comma separated." },
    ],
    itemKind: "video",
  },
  pinterest: {
    id: "pinterest",
    name: "Pinterest",
    logo: "/brand/pinterest.svg",
    color: "#E60023",
    group: "social",
    connect: "token",
    publish: "api",
    blurb: "Pin to one of your boards",
    connectFields: [
      { name: "token", label: "Access token", type: "password", required: true, hint: "Scopes: boards:read, pins:write, user_accounts:read." },
    ],
    help: { text: "Generate a token in Pinterest apps", url: "https://developers.pinterest.com/apps/" },
    postFields: [
      { name: "title", label: "Pin title", type: "text", max: 100 },
      { name: "imageUrl", label: "Image", type: "url", placeholder: "https://…/image.jpg", hint: "Drop a picture above, or paste a public link." },
      { name: "message", label: "Description", type: "textarea", max: 500 },
      { name: "link", label: "Destination link", type: "url", placeholder: "https://…" },
      HASHTAGS,
    ],
    itemKind: "post",
  },
  x: {
    id: "x",
    name: "X",
    logo: "/brand/x.svg",
    color: "#111111",
    group: "social",
    connect: "oauth",
    publish: "api",
    blurb: "Post to your X account",
    connectFields: [],
    postFields: [
      { name: "message", label: "Post", type: "textarea", required: true, max: 280 },
      { name: "link", label: "Link", type: "url", hint: "Counts as 23 characters on X." },
      { name: "imageUrl", label: "Image URL", type: "url", hint: "Optional. Or drop a picture above." },
      HASHTAGS,
    ],
    itemKind: "post",
  },
  tiktok: {
    id: "tiktok",
    name: "TikTok",
    logo: "/brand/tiktok.svg",
    color: "#111111",
    group: "social",
    connect: "handle",
    publish: "manual",
    blurb: "Plan videos; you post them yourself",
    connectFields: [{ name: "handle", label: "Your @handle", required: true, placeholder: "@webdevarif" }],
    postFields: [
      { name: "message", label: "Caption", type: "textarea", required: true, max: 2200 },
      { name: "link", label: "Video file link", type: "url" },
      HASHTAGS,
    ],
    itemKind: "video",
  },
  website: {
    id: "website",
    name: "Website analytics",
    logo: null,
    color: "#0EA5E9",
    group: "data",
    connect: "internal",
    publish: "none",
    blurb: "Visitors, pages and sessions from the tracker",
    connectFields: [],
    postFields: [],
    itemKind: "post",
  },
  google: {
    id: "google",
    name: "Google Analytics & Search Console",
    logo: "/brand/google.svg",
    color: "#4285F4",
    group: "data",
    connect: "oauth",
    publish: "none",
    blurb: "Visitors from GA4 and search clicks from Search Console, read only",
    connectFields: [],
    postFields: [],
    itemKind: "post",
  },
  shopify_app: {
    id: "shopify_app",
    name: "Shopify app",
    logo: "/brand/shopify.svg",
    color: "#5E8E3E",
    group: "data",
    connect: "internal",
    publish: "none",
    blurb: "Installs, MRR and churn from the Partner API",
    connectFields: [],
    postFields: [],
    itemKind: "post",
  },
  smtp: {
    id: "smtp",
    name: "Email (SMTP)",
    logo: null,
    color: "#f25812",
    group: "email",
    connect: "token",
    publish: "none",
    blurb: "Send outreach emails from your own mailbox with an app password",
    connectFields: [
      { name: "email", label: "Email address", type: "email", required: true, placeholder: "you@gmail.com" },
      { name: "password", label: "App password", type: "password", required: true, placeholder: "16 letters from Google", hint: "Not your normal password. Gmail: Google account → Security → 2-Step Verification → App passwords." },
      { name: "fromName", label: "Sender name", placeholder: "Arif from GoFitment" },
      { name: "host", label: "SMTP server", placeholder: "smtp.gmail.com", hint: "Leave empty for Gmail. Outlook: smtp.office365.com (port 587)." },
      { name: "port", label: "Port", type: "number", placeholder: "465" },
    ],
    help: { text: "Make a Gmail app password", url: "https://myaccount.google.com/apppasswords" },
    postFields: [],
    itemKind: "post",
  },
  composio: {
    id: "composio",
    name: "Composio Gmail",
    logo: null,
    color: "#111111",
    group: "email",
    connect: "token",
    publish: "none",
    blurb: "Reads your Gmail once a day for replies from prospects (and can send when no SMTP is connected)",
    connectFields: [
      { name: "apiKey", label: "Composio API key", type: "password", required: true, placeholder: "uak_… or ak_…", hint: "Composio dashboard → Settings → API keys. The Gmail account must already be connected in Composio." },
    ],
    help: { text: "Open Composio", url: "https://dashboard.composio.dev" },
    postFields: [],
    itemKind: "post",
  },
};

export const EMAIL_PROVIDERS = Object.values(PROVIDERS).filter((p) => p.group === "email");
export const SOCIAL_PROVIDERS = Object.values(PROVIDERS).filter((p) => p.group === "social");
export const DATA_PROVIDERS = Object.values(PROVIDERS).filter((p) => p.group === "data");

export function providerOf(id: string | null | undefined): Provider | null {
  return id && id in PROVIDERS ? PROVIDERS[id as ProviderId] : null;
}

/** Post text with hashtags appended the way every network expects. */
export function composeText(payload: Record<string, unknown>): string {
  const message = String(payload.message ?? "").trim();
  const tags = String(payload.hashtags ?? "")
    .split(/[,\s]+/)
    .map((t) => t.replace(/^#/, "").trim())
    .filter(Boolean)
    .map((t) => `#${t}`);
  return [message, tags.join(" ")].filter(Boolean).join("\n\n");
}

/** A connection as the browser may see it: never the secret. */
export type PublicConnection = {
  id: string;
  workspaceId: string;
  provider: ProviderId;
  label: string;
  externalId: string | null;
  status: string;
  lastError: string | null;
  config: Record<string, unknown>;
};
