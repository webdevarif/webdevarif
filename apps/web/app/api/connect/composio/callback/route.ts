import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Composio sends the Google sign-in popup back here. Nothing is stored:
 * the Connect dialog that opened the popup reloads the Gmail list when the
 * popup closes. This page only says how it went and closes itself.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const ok = (q.get("status") ?? "success").toLowerCase() === "success";
  const msg = ok ? "Gmail connected. You can close this window." : "Gmail was not connected. Close this window and try again.";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gmail</title>
<style>body{font:15px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#faf7f2;color:#2b2722}p{padding:24px 28px;background:#fff;border:1px solid #eee5da;border-radius:10px}</style></head>
<body><p>${msg}</p><script>try{window.opener&&window.opener.postMessage({type:"composio-gmail",ok:${ok ? "true" : "false"}},location.origin)}catch(e){}setTimeout(function(){window.close()},${ok ? 900 : 4000})</script></body></html>`;
  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
