import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { parseInline, parseMarkdown, plainText, safeHref, splitRow } from "../lib/crm/blog-markdown";

/** Written like the site's article files: headings and lists right after a text line, tables, fences with blank lines. */
const SAMPLE = `---
slug: sample
title: Sample
---
LEAD: A **parts lookup by VIN** reads the 17 characters.

## What does a VIN actually contain?
A VIN has 17 characters. Each block has a job:

| Positions | What they hold |
|---|---|
| 1 to 3 | Manufacturer and **type** |
| 4 to 8 | Attributes, \`F-150\` \\| escaped |

It runs in two steps.
1. **Decode.** The tool sends the VIN.
2. **Match.** The store compares.
Text right after a list.
- one
  more of one
- two

### Can I use my VIN number to find parts?
Yes, see [the guide](/guides/import-fitment-csv/) and [bad](javascript:alert(1)).

\`\`\`
<App action="A">

  <Qty>1</Qty>
</App>
\`\`\`

![Diagram: one line becomes six rows](/img/blog/aces-to-csv.png "1424x720 From one line to six rows.")

> A quote that is *kept* as a quote.
<script>alert("x")</script>`;

const LEFT = [/(^|\n)#{1,6} /, /(^|\n)\s*\|/, /\*\*/, /(^|\n)LEAD: /, /(^|\n)```/, /\]\(/];

describe("blog markdown", () => {
  const b = parseMarkdown(SAMPLE, "https://gofitment.com");
  it("reads blocks line by line", () => {
    assert.deepEqual(
      b.map((x) => x.t),
      ["p", "h", "p", "table", "p", "ol", "p", "ul", "h", "p", "code", "img", "quote", "p"],
    );
    assert.equal(b[0]!.t === "p" && b[0]!.lead, true);
  });
  it("makes a real table with its head, cells and escaped bar", () => {
    const t = b[3]!;
    assert.ok(t.t === "table");
    if (t.t !== "table") return;
    assert.equal(t.head.length, 2);
    assert.equal(t.rows.length, 2);
    assert.deepEqual(t.rows[1]![1], [{ t: "text", v: "Attributes, " }, { t: "code", v: "F-150" }, { t: "text", v: " | escaped" }]);
  });
  it("keeps blank lines inside a fence and never reads the fence as markup", () => {
    const c = b[10]!;
    assert.ok(c.t === "code" && c.v.includes("\n\n  <Qty>"));
  });
  it("joins an indented line to its list item", () => {
    const u = b[7]!;
    assert.ok(u.t === "ul" && u.items.length === 2);
  });
  it("drops unsafe links and makes site paths absolute", () => {
    assert.equal(safeHref("javascript:alert(1)"), null);
    assert.equal(safeHref("//evil.com/x"), null);
    assert.equal(safeHref("/blog/x/", "https://gofitment.com"), "https://gofitment.com/blog/x/");
    assert.equal(safeHref("/blog/x/"), null); // no site known: a path is not linked
  });
  it("leaves no Markdown syntax in the shown text, and a script stays text", () => {
    const shown = plainText(b);
    for (const re of LEFT) assert.doesNotMatch(shown, re);
    assert.match(shown, /<script>alert\("x"\)<\/script>/);
  });
  it("leaves an unclosed mark as characters", () => {
    assert.deepEqual(parseInline("a ** b"), [{ t: "text", v: "a ** b" }]);
    assert.deepEqual(splitRow("| a | `x|y` |"), ["a", "`x|y`"]);
  });

  // The real article files, when this machine has them (the owner's Mac).
  const dirs = [process.env.BLOG_POSTS_DIR, `${process.env.HOME}/.hermes/work-gf/blog-free-vin-parts-lookup/apps/site/src/blog/posts`].filter(Boolean) as string[];
  const dir = dirs.find((d) => {
    try {
      return readdirSync(d).some((f) => f.endsWith(".md"));
    } catch {
      return false;
    }
  });
  it("reads every real article without leftovers", { skip: dir ? false : "no article files on this machine" }, () => {
    for (const f of readdirSync(dir!).filter((x) => x.endsWith(".md"))) {
      const blocks = parseMarkdown(readFileSync(join(dir!, f), "utf8"));
      const shown = plainText(blocks);
      for (const re of LEFT) assert.doesNotMatch(shown, re, `${f}: ${re}`);
      if (f === "free-vin-parts-lookup.md") assert.equal(blocks.filter((x) => x.t === "table").length, 3);
    }
  });
});
