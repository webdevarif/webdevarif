/**
 * The blog's Markdown as a small tree, read line by line (the same reading as
 * the worker's preview, blog_preview.py render()). Pure: the dialog draws the
 * tree with React elements, so nothing from an article is ever put on the page
 * as HTML. Covers what the GoFitment articles use: front matter, LEAD:, #..####
 * headings, tables, - * and 1. lists, > quotes, fenced code, ![pictures],
 * **bold**, *italic*, `code` and [links](url).
 */

export type Inline = { t: "text"; v: string } | { t: "b"; c: Inline[] } | { t: "i"; c: Inline[] } | { t: "code"; v: string } | { t: "a"; href: string | null; c: Inline[] };

export type Block =
  | { t: "h"; level: 2 | 3 | 4; c: Inline[] }
  | { t: "p"; c: Inline[]; lead?: boolean }
  | { t: "ul" | "ol"; items: Inline[][] }
  | { t: "quote"; c: Inline[] }
  | { t: "table"; head: Inline[][]; rows: Inline[][][] }
  | { t: "code"; v: string }
  | { t: "img"; alt: string; src: string | null; caption: string | null };

/** A link the page may open: http(s), or a path on the article's site. Anything else (javascript:, data:) is dropped. */
export function safeHref(h: string, site: string | null = null): string | null {
  const x = h.trim();
  if (/^https?:\/\//i.test(x)) return x;
  if (site && x.startsWith("/") && !x.startsWith("//")) return site + x;
  return null;
}

/** Inline marks. Unclosed marks stay as the plain characters. */
export function parseInline(s: string, site: string | null = null): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ t: "text", v: buf });
    buf = "";
  };
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === "\\" && i + 1 < s.length && /[\\`*_[\]()|#>!-]/.test(s[i + 1]!)) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      const j = s.indexOf("`", i + 1);
      if (j > i) {
        flush();
        out.push({ t: "code", v: s.slice(i + 1, j) });
        i = j + 1;
        continue;
      }
    }
    if (ch === "*" && s[i + 1] === "*") {
      const j = s.indexOf("**", i + 2);
      if (j > i + 2) {
        flush();
        out.push({ t: "b", c: parseInline(s.slice(i + 2, j), site) });
        i = j + 2;
        continue;
      }
    }
    if ((ch === "*" || ch === "_") && s[i + 1] !== ch && s[i + 1] !== " " && (i === 0 || !/[A-Za-z0-9]/.test(s[i - 1]!))) {
      const j = s.indexOf(ch, i + 1);
      if (j > i + 1 && s[j - 1] !== " " && !/[A-Za-z0-9]/.test(s[j + 1] ?? "")) {
        flush();
        out.push({ t: "i", c: parseInline(s.slice(i + 1, j), site) });
        i = j + 1;
        continue;
      }
    }
    if (ch === "[") {
      const close = s.indexOf("](", i + 1);
      const end = close > i ? s.indexOf(")", close + 2) : -1;
      if (close > i && end > close) {
        flush();
        const href = s.slice(close + 2, end).trim().split(/\s+/)[0] ?? "";
        out.push({ t: "a", href: safeHref(href, site), c: parseInline(s.slice(i + 1, close), site) });
        i = end + 1;
        continue;
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

/** Cells of a table row: split on | that are not escaped and not inside `code`. */
export function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  let code = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "\\" && s[i + 1] === "|") {
      cur += "|";
      i++;
      continue;
    }
    if (ch === "`") code = !code;
    if (ch === "|" && !code) {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

const isSep = (cells: string[]) => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
const FENCE = /^(\s*)(```|~~~)/;
const HEAD = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const UL = /^\s*[-*+]\s+/;
const OL = /^\s*\d+[.)]\s+/;
const IMG = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$/;

function startsBlock(l: string): boolean {
  return FENCE.test(l) || HEAD.test(l) || l.trimStart().startsWith("|") || UL.test(l) || OL.test(l) || l.startsWith(">") || IMG.test(l.trim()) || l.startsWith("LEAD: ");
}

export function parseMarkdown(md: string, site: string | null = null): Block[] {
  const inl = (x: string) => parseInline(x, site);
  let text = md.replace(/\r\n?/g, "\n");
  // Front matter, as the site keeps it at the top of each file.
  const fm = text.match(/^---\n[\s\S]*?\n---\n/);
  if (fm) text = text.slice(fm[0].length);
  const ls = text.split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < ls.length) {
    const l = ls[i]!;
    if (!l.trim()) {
      i++;
      continue;
    }
    const fence = l.match(FENCE);
    if (fence) {
      const mark = fence[2]!;
      let j = i + 1;
      while (j < ls.length && !ls[j]!.trimStart().startsWith(mark)) j++;
      out.push({ t: "code", v: ls.slice(i + 1, j).join("\n") });
      i = j + 1;
      continue;
    }
    if (l.startsWith("LEAD: ")) {
      out.push({ t: "p", c: inl(l.slice(6)), lead: true });
      i++;
      continue;
    }
    const h = l.match(HEAD);
    if (h) {
      const n = h[1]!.length;
      out.push({ t: "h", level: (n <= 2 ? 2 : n === 3 ? 3 : 4) as 2 | 3 | 4, c: inl(h[2]!) });
      i++;
      continue;
    }
    if (l.trimStart().startsWith("|")) {
      const rows: string[][] = [];
      while (i < ls.length && ls[i]!.trimStart().startsWith("|")) rows.push(splitRow(ls[i++]!));
      const sep = rows.findIndex(isSep);
      const head = sep === 1 ? rows[0]! : [];
      const body = rows.filter((r, k) => !isSep(r) && !(sep === 1 && k === 0));
      const width = Math.max(head.length, ...body.map((r) => r.length));
      const pad = (r: string[]) => [...r, ...Array(Math.max(0, width - r.length)).fill("")];
      out.push({ t: "table", head: head.length ? pad(head).map((x) => inl(x)) : [], rows: body.map((r) => pad(r).map((x) => inl(x))) });
      continue;
    }
    const img = l.trim().match(IMG);
    if (img) {
      out.push({ t: "img", alt: img[1]!, src: safeHref(img[2]!, site), caption: img[3] ? img[3].replace(/^\d+x\d+\s*/, "") || null : null });
      i++;
      continue;
    }
    const listRe = UL.test(l) ? UL : OL.test(l) ? OL : null;
    if (listRe) {
      const items: string[] = [];
      while (i < ls.length && ls[i]!.trim()) {
        const cur = ls[i]!;
        if (listRe.test(cur)) items.push(cur.replace(listRe, ""));
        else if (/^\s+\S/.test(cur) && items.length && !startsBlock(cur.trimStart())) items[items.length - 1] += ` ${cur.trim()}`;
        else break;
        i++;
      }
      out.push({ t: listRe === UL ? "ul" : "ol", items: items.map((x) => inl(x)) });
      continue;
    }
    if (l.startsWith(">")) {
      const parts: string[] = [];
      while (i < ls.length && ls[i]!.startsWith(">")) parts.push(ls[i++]!.replace(/^>\s?/, ""));
      out.push({ t: "quote", c: inl(parts.join(" ")) });
      continue;
    }
    // A paragraph runs until a blank line or the start of another block.
    const parts = [l.trim()];
    i++;
    while (i < ls.length && ls[i]!.trim() && !startsBlock(ls[i]!)) parts.push(ls[i++]!.trim());
    out.push({ t: "p", c: inl(parts.join(" ")) });
  }
  return out;
}

/** All shown text of a tree (for tests: nothing of the Markdown syntax may be left in it). */
export function plainText(blocks: Block[]): string {
  const inl = (c: Inline[]): string => c.map((x) => (x.t === "text" || x.t === "code" ? x.v : inl(x.c))).join("");
  return blocks
    .map((b) => {
      if (b.t === "h" || b.t === "p" || b.t === "quote") return inl(b.c);
      if (b.t === "ul" || b.t === "ol") return b.items.map(inl).join("\n");
      if (b.t === "table") return [b.head.map(inl).join("\t"), ...b.rows.map((r) => r.map(inl).join("\t"))].join("\n");
      if (b.t === "img") return `${b.alt} ${b.caption ?? ""}`;
      return "";
    })
    .join("\n");
}
