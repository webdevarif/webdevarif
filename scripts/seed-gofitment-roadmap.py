"""Seed the GoFitment roadmap through the MCP server (idempotent; safe to run twice).
Usage: python3 seed_roadmap.py <base_url> <api_key_env_name_or_key>
"""
import json, os, subprocess, sys, urllib.request

BASE, KEY = sys.argv[1], sys.argv[2]
DOC = "~/Documents/GoFitment/06-marketing/research/BETA-CHAPTERS-STANDARD-REQUIREMENTS-2026-12.md"
n = [0]


def call(tool, args):
    n[0] += 1
    req = urllib.request.Request(BASE + "/api/mcp", data=json.dumps({"jsonrpc": "2.0", "id": n[0], "method": "tools/call", "params": {"name": tool, "arguments": {"workspace": "gofitment", **args}}}).encode(),
                                 headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json", "Accept": "application/json, text/event-stream", "User-Agent": "hermes-seed"})
    raw = urllib.request.urlopen(req, timeout=120).read().decode()
    if "data:" in raw:
        raw = [l[5:].strip() for l in raw.splitlines() if l.startswith("data:")][0]
    r = json.loads(raw)["result"]
    t = r["content"][0]["text"]
    if r.get("isError"):
        raise SystemExit(f"{tool} failed: {t}")
    return t


print(call("roadmap_track_upsert", {"name": "Shopify app", "defaults": True}).split("\n")[0])

md = subprocess.run(["git", "-C", os.path.expanduser("~/Projects/GoFitment"), "show", "origin/main:CHANGELOG.md"], capture_output=True, text=True, check=True).stdout
print(call("release_import_changelog", {"changelog": md, "track": "Shopify app", "dryRun": False}).split("\n")[0])
print(call("note_add", {"release": "v2026.12.13", "title": "Rollback target and changelog commit (not verified)",
                        "body": "Rollback image b1f9ca3c is from the owner's notes; not checked against Dokploy.\nProduction and beta were reported on 390826a2 (the changelog commit, #671); the code in v2026.12.13 is 190e1c40 (#669), with changelog PRs #670 and #671.",
                        "tags": ["release", "unverified"]}).split("\n")[0])

src = "Source: BETA-CHAPTERS-STANDARD-REQUIREMENTS-2026-12.md (Standard Auto Part requirements, 2026-12-19). No dates were given."
chapters = [
    ("C1", "Widget not rendering for a huge shop: diagnosis and fix", "Shopify app", "S", None, [], "Standard reported on 2026-08-01 that no YMM options showed on their live storefront; the widget was not rendering (theme or app embed setup), with two other YMM apps in the theme."),
    ("C2", "Admin slow or blank for huge shops", "Shopify app", "M", None, [], "Standard: nothing loads in the Shopify admin. The home loader runs about 12 sequential queries, 3 of them scanning fitment_mappings for the shop."),
    ("C3", "YMM to collection redirect (per-shop setting)", "Shopify app", "S", None, [], "Standard asked (2026-07-31) to send shoppers to the matching collection page after they pick Year/Make/Model."),
    ("C4", "Import hardening for big files", "Shopify app", "M", "L3", [], "Standard's file is 569 MB, 4.4M rows expanding to 31M+ mappings. L3: the concurrency cap changes server behaviour."),
    ("C5", "Advisor vehicle context and entitlement gate", "Shopify app", "M", None, [], "From the Advisor competitor research: vehicle context and the entitlement gate have bugs."),
    ("C6", "Rate limits and abuse protection", "Infrastructure", "S-M", "L3", [], "From RATE-LIMIT-AND-BOT-PROTECTION-2026-12.md. L3: Cloudflare/Traefik changes are infrastructure. Config-only items are safe now."),
    ("C7", "Compressed storage model spec (Model C)", "Infrastructure", "L", "L3", ["C4"], "Spec only for now; the build is XL. L3: migration, 3 new tables, import rewrite."),
    ("C8", "Database capacity guardrails", "Infrastructure", "S", "L3", [], "From STORAGE-CAPACITY-AND-ALTERNATIVES-2026-12.md. L3: shared_buffers needs a restart; the disk alert is infrastructure."),
    ("C9", "Big-client onboarding runbook", "Docs", "S", None, ["C1", "C2", "C4"], "Standard was onboarded without capacity and setup checks."),
]
for code, title, track, size, level, deps, why in chapters:
    a = {"code": code, "title": title, "track": track, "size": size, "why": why, "knowledge": src}
    if level:
        a.update(decisionLevel=level, ownerApproved=False)
    if deps:
        a["dependsOn"] = deps
    print(call("chapter_create", a).split("\n")[0])

open_items = [
    ("Admin polish: charts and sidebar", "Admin dashboard", ["PR #667 equal chart height (7 and 28 days), compact Realtime card", "PR #668 polish the sidebar"]),
    ("Blog launch", "Website", ["PR #672 add /blog with three launch posts"]),
    ("Content MCP foundation", "API and MCP", ["PR #673 PR-based content MCP: read tools and allow-listed propose"]),
    ("Pricing decision: Pro cap and Enterprise plan", "Marketing", ["Decide the Pro catalogue cap and the Enterprise offer (see PRICING-AND-LIMITS-LARGE-CATALOGUE-2026-12.md)"]),
    ("Explainer video", "Marketing", ["Finish and publish the GoFitment explainer video"]),
    ("Standard Auto Part re-onboarding", "Shopify app", ["Fresh install and re-import (their shop left the shops table)", "Start with their smaller B2B site, as they offered on 2026-12-17"]),
]
for title, track, tasks in open_items:
    a = {"title": title, "track": track}
    if title.startswith("Pricing"):
        a.update(decisionLevel="L3", ownerApproved=False, why="Pricing and billing changes need the owner's decision.")
    if title.startswith("Standard"):
        a["dependsOn"] = ["C1", "C2", "C4", "C9"]
    print(call("chapter_create", a).split("\n")[0])
    print(call("task_bulk_add", {"chapter": title, "tasks": [{"title": t} for t in tasks], "dryRun": False}).split("\n")[0])

print(call("roadmap_overview", {})[:900])
