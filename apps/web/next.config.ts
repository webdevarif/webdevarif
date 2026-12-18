import type { NextConfig } from "next";

// Old dashboard tool slugs. Their form pages were removed: the tools now
// run over MCP / REST and are documented at /dashboard/api. Old links land
// on those docs. Scoped by slug so the PUBLIC marketing tools at
// /tools/css-clamp-generator etc. (see (marketing)/tools/) are untouched.
const RETIRED_TOOL_SLUGS = [
  "ab-testing",
  "ai-seo",
  "buyer-persona",
  "cms-detector",
  "competitor-analysis",
  "competitor-finder",
  "domain-hosting",
  "email-finder",
  "email-validator",
  "entity-seo",
  "geo",
  "marketing-funnel",
  "mobile-responsiveness",
  "resume-generator",
  "semantic-seo",
  "shopify-store-hunter",
  "social-profile-optimizer",
  "website-speed",
] as const;

const nextConfig: NextConfig = {
  // The dev-only "N" badge covered the sidebar's account card (bottom-left)
  // or the top bar (top-right). Hidden; dev errors still show as overlays.
  devIndicators: false,
  // Local verification builds set NEXT_DIST_DIR=.next-build so they never
  // overwrite the dev server's .next (that made every dev route 404).
  // Unset in production, where the default .next is used.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  output: "standalone",
  transpilePackages: ["@kit/database", "@kit/shared", "@kit/ui"],
  // Native Rust binaries inside `impit` (browser-fingerprinted HTTP client
  // used by `google-maps-review-scraper`) can't be bundled by Turbopack.
  // Marking the chain as external loads them via Node's require at
  // runtime — server-side only, never ships to the client.
  serverExternalPackages: [
    "google-maps-review-scraper",
    "impit",
    "simple-wappalyzer",
    "playwright",
    "playwright-core",
  ],
  // `output: "standalone"` traces imports to copy a minimal node_modules
  // tree. `playwright-core` ships JSON/binary descriptors (browsers.json,
  // protocol.yml, .so/.dylib helpers) that are loaded via dynamic
  // require() at runtime and missed by static tracing — without these,
  // the prod server crashes with `Cannot find module ...browsers.json`
  // as soon as a PDF route fires. Force-copy the whole package.
  // (Invoice PDFs still render through Chromium until the light renderer
  // replaces it — see docs/PLAN-crm-restructure.md, Stage 4.)
  outputFileTracingIncludes: {
    "/api/invoices/[id]/pdf": [
      "../../node_modules/.pnpm/playwright-core@*/node_modules/playwright-core/**/*",
      "../../node_modules/.pnpm/playwright@*/node_modules/playwright/**/*",
    ],
    "/i/[token]/pdf": [
      "../../node_modules/.pnpm/playwright-core@*/node_modules/playwright-core/**/*",
      "../../node_modules/.pnpm/playwright@*/node_modules/playwright/**/*",
    ],
  },
  async redirects() {
    // Every protected route moved under /dashboard/*. Forward the
    // legacy top-level URLs (and the long-gone tracker URLs) so
    // bookmarks, external links, and stale browser tabs keep working.
    // 308 (permanent: true) — the moves are durable.
    return [
      // Websites (the old tracker, then "Projects") live inside
      // workspaces now. The list goes to the workspaces; a single
      // /dashboard/projects/<id> forwards itself to its workspace.
      { source: "/tools/tracker", destination: "/dashboard/workspaces", permanent: true },
      { source: "/tools/tracker/settings", destination: "/dashboard/api-keys", permanent: true },
      { source: "/tools/tracker/sites/:id", destination: "/dashboard/workspaces", permanent: true },
      { source: "/dashboard/projects", destination: "/dashboard/workspaces", permanent: true },
      { source: "/dashboard/projects/settings/api-keys", destination: "/dashboard/api-keys", permanent: true },

      // Legacy feature URLs → /dashboard prefix. Wildcards catch
      // every sub-path in one rule per feature.
      { source: "/projects/:rest*", destination: "/dashboard/projects/:rest*", permanent: true },
      { source: "/projects", destination: "/dashboard/projects", permanent: true },
      { source: "/gm-prospecting/:rest*", destination: "/dashboard/gm-prospecting/:rest*", permanent: true },
      { source: "/gm-prospecting", destination: "/dashboard/gm-prospecting", permanent: true },
      // /tools/* is shared with the PUBLIC marketing tools, so only the
      // retired dashboard slugs are redirected (to the tool docs).
      ...RETIRED_TOOL_SLUGS.flatMap((slug) => [
        { source: `/tools/${slug}/:rest*`, destination: "/dashboard/api", permanent: false },
        { source: `/tools/${slug}`, destination: "/dashboard/api", permanent: false },
        { source: `/dashboard/tools/${slug}/:rest*`, destination: "/dashboard/api", permanent: false },
        { source: `/dashboard/tools/${slug}`, destination: "/dashboard/api", permanent: false },
      ]),
      { source: "/tools/social-studio/:rest*", destination: "/dashboard/tools/social-studio/:rest*", permanent: true },
      { source: "/tools/social-studio", destination: "/dashboard/tools/social-studio", permanent: true },
      { source: "/dashboard/shopify/listing-optimizer", destination: "/dashboard/api#tool-shopify_listing_audit", permanent: false },
      { source: "/dashboard/ai/:rest*", destination: "/dashboard/api#group-media", permanent: false },
      { source: "/shopify/:rest*", destination: "/dashboard/shopify/:rest*", permanent: true },
      { source: "/shopify", destination: "/dashboard/shopify", permanent: true },
      { source: "/ai/:rest*", destination: "/dashboard/api#group-media", permanent: false },
      { source: "/profile/:rest*", destination: "/dashboard/profile/:rest*", permanent: true },
      { source: "/profile", destination: "/dashboard/profile", permanent: true },
      { source: "/outreach/:rest*", destination: "/dashboard/outreach/:rest*", permanent: true },
      { source: "/outreach", destination: "/dashboard/outreach", permanent: true },
      { source: "/videos/:rest*", destination: "/dashboard/videos/:rest*", permanent: true },
      { source: "/videos", destination: "/dashboard/videos", permanent: true },
      { source: "/library/:rest*", destination: "/dashboard/library/:rest*", permanent: true },
      { source: "/library", destination: "/dashboard/library", permanent: true },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn-icons-png.flaticon.com",
      },
      {
        // Google Places Photo API — used for business thumbnails.
        protocol: "https",
        hostname: "places.googleapis.com",
      },
      {
        // Some Places photos redirect to Google's user-content CDN.
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
};

export default nextConfig;
