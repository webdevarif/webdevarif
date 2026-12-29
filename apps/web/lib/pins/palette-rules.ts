/**
 * Palette pins, pure parts (tested in tests/palette-pins.test.ts): colours
 * taken from a photo, the topic rotation, pin copy and the posting slots.
 */

export type RGB = [number, number, number];

export const hexOf = (c: RGB) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();
export const lumOf = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const dist = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const satOf = (c: RGB) => {
  const mx = Math.max(...c);
  return mx ? (mx - Math.min(...c)) / mx : 0;
};

/**
 * Five colours that describe a photo: bucket the pixels (4 bits a channel),
 * keep buckets with at least 0.6% of the picture, drop near-white and
 * near-black when at least three others remain, then take the lightest, the darkest
 * and the most distinct of the rest (saturated accents weigh more). Sorted
 * light to dark. `rgba` is 4 bytes a pixel.
 */
export function extractPalette(rgba: Uint8Array, width: number, height: number, n = 5, opt: { minShare?: number; satWeight?: number } = {}): RGB[] {
  const minShare = opt.minShare ?? 0.006;
  const satWeight = opt.satWeight ?? 2.2;
  const total = width * height;
  const step = Math.max(1, Math.floor(Math.sqrt(total / 40_000)));
  const bins = new Map<number, { r: number; g: number; b: number; k: number }>();
  let seen = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bin = bins.get(key) ?? { r: 0, g: 0, b: 0, k: 0 };
      bin.r += r;
      bin.g += g;
      bin.b += b;
      bin.k += 1;
      bins.set(key, bin);
      seen += 1;
    }
  }
  let cols: RGB[] = [...bins.values()]
    .filter((b) => b.k / seen > minShare)
    .sort((a, b) => b.k - a.k)
    .map((b) => [b.r / b.k, b.g / b.k, b.b / b.k] as RGB);
  const mid = cols.filter((c) => lumOf(c) > 22 && lumOf(c) < 243);
  if (mid.length >= Math.min(n, 3)) cols = mid;
  if (!cols.length) return [];
  const pick: RGB[] = [cols.reduce((a, c) => (lumOf(c) > lumOf(a) ? c : a)), cols.reduce((a, c) => (lumOf(c) < lumOf(a) ? c : a))];
  if (dist(pick[0]!, pick[1]!) < 1) pick.pop();
  while (pick.length < n) {
    let best: RGB | null = null;
    let score = -1;
    for (const c of cols) {
      if (pick.includes(c)) continue;
      const d = Math.min(...pick.map((p) => dist(c, p)));
      const s = d * (1 + satWeight * satOf(c));
      if (s > score) {
        score = s;
        best = c;
      }
    }
    if (!best || Math.min(...pick.map((p) => dist(best!, p))) < 28) break;
    pick.push(best);
  }
  return pick.sort((a, b) => lumOf(b) - lumOf(a));
}

// ─── Topics ───────────────────────────────────────────────────────────

export type FontPair = { mood: string; heading: string; headingWeight: number; body: string; bodyWeight: number };

/** Google Fonts (OFL, free for commercial use). */
export const FONT_PAIRS: Record<string, FontPair> = {
  warm: { mood: "warm", heading: "Playfair Display", headingWeight: 600, body: "Lato", bodyWeight: 400 },
  calm: { mood: "calm", heading: "Cormorant Garamond", headingWeight: 600, body: "Montserrat", bodyWeight: 400 },
  trust: { mood: "trust", heading: "Libre Baskerville", headingWeight: 700, body: "Source Sans 3", bodyWeight: 400 },
  beauty: { mood: "beauty", heading: "DM Serif Display", headingWeight: 400, body: "DM Sans", bodyWeight: 400 },
  modern: { mood: "modern", heading: "Fraunces", headingWeight: 600, body: "Inter", bodyWeight: 400 },
  tech: { mood: "tech", heading: "Space Grotesk", headingWeight: 600, body: "Inter", bodyWeight: 400 },
  bold: { mood: "bold", heading: "Syne", headingWeight: 700, body: "Manrope", bodyWeight: 400 },
  friendly: { mood: "friendly", heading: "Nunito", headingWeight: 800, body: "Nunito Sans", bodyWeight: 400 },
};

export type PaletteTopic = { key: string; title: string; mood: keyof typeof FONT_PAIRS; scene: string };

/** [industry key, title, font mood, scene, colour directions]. One topic per colour direction. */
const RAW: [string, string, keyof typeof FONT_PAIRS, string, string[]][] = [
  ["coffee", "Coffee Shop", "warm", "a specialty coffee shop counter, latte art cup, ceramic mugs, plants", ["warm wood and cream", "dark roast espresso brown and brass", "soft sage green and oat"]],
  ["bakery", "Bakery", "warm", "a patisserie counter with croissants, macarons and sourdough loaves on marble", ["pistachio green and blush pink", "butter yellow and warm white", "chocolate brown and caramel"]],
  ["spa", "Day Spa", "calm", "a spa treatment room with folded towels, eucalyptus and smooth stones", ["sage green and soft cream", "warm sand and terracotta", "cool stone grey and white"]],
  ["skincare", "Skincare Brand", "beauty", "minimal skincare bottles on a pedestal with dried flowers and soft shadows", ["terracotta and blush pink", "clean white and pale aqua", "olive green and beige"]],
  ["law", "Law Firm", "trust", "a refined law office desk with books, a brass lamp and a leather chair", ["deep navy and brass", "dark green leather and walnut", "charcoal grey and ivory"]],
  ["saas", "SaaS Startup", "tech", "a bright modern startup desk with a laptop and abstract glass shapes", ["teal and soft sky blue", "electric blue and white", "mint green and graphite"]],
  ["realestate", "Real Estate Agency", "modern", "a bright modern living room with large windows and a city view", ["warm white and oak", "navy blue and gold", "soft grey and olive"]],
  ["florist", "Florist", "calm", "a florist's workbench with peonies, ranunculus and wrapping paper", ["blush pink and sage", "bright coral and leaf green", "lavender and cream"]],
  ["fitness", "Fitness Studio", "bold", "a modern gym studio with kettlebells, a rowing machine and big windows", ["black and neon lime", "warm orange and charcoal", "cool blue and white"]],
  ["yoga", "Yoga Studio", "calm", "a calm yoga studio with mats, bolsters and morning light", ["warm sand and terracotta", "soft lilac and white", "forest green and natural wood"]],
  ["restaurant", "Italian Restaurant", "warm", "a cosy Italian trattoria table with pasta, wine and candles", ["tomato red and cream", "olive green and terracotta", "deep burgundy and gold"]],
  ["sushi", "Sushi Bar", "modern", "a minimal sushi counter with nigiri on a slate plate and chopsticks", ["black and salmon pink", "natural wood and white", "deep indigo and red"]],
  ["dental", "Dental Clinic", "friendly", "a bright friendly dental clinic reception with plants", ["fresh mint and white", "soft blue and white", "warm peach and white"]],
  ["wedding", "Wedding Planner", "beauty", "an elegant wedding table setting with roses, candles and linen", ["dusty rose and gold", "sage green and ivory", "champagne and white"]],
  ["photography", "Photographer Portfolio", "bold", "a photographer's desk with a film camera, prints and a light table", ["black and warm white", "muted film tones", "deep teal and orange"]],
  ["architecture", "Architecture Studio", "modern", "an architecture studio with a white scale model and concrete walls", ["concrete grey and white", "warm stone and black", "sand and olive"]],
  ["interior", "Interior Designer", "beauty", "a styled living room corner with a boucle chair, lamp and art", ["warm neutrals and oak", "terracotta and cream", "deep green and brass"]],
  ["pets", "Pet Shop", "friendly", "a cheerful pet shop shelf with toys, treats and a happy dog bed", ["sunny yellow and sky blue", "warm orange and cream", "mint and coral"]],
  ["kids", "Kids Clothing Store", "friendly", "a playful kids clothing rack with small sweaters and toys", ["pastel rainbow", "mustard and teal", "soft peach and mint"]],
  ["jewelry", "Jewelry Brand", "beauty", "delicate gold jewelry on silk fabric with soft light", ["gold and ivory", "silver and dusty blue", "emerald and gold"]],
  ["fashion", "Fashion Boutique", "bold", "a minimal fashion boutique rail with neutral clothes and a mirror", ["black and white", "camel and cream", "cobalt blue and blush"]],
  ["candles", "Candle Shop", "warm", "handmade candles in amber jars with dried orange slices", ["amber and cream", "smoky grey and blush", "forest green and ivory"]],
  ["tea", "Tea Shop", "calm", "a tea set with matcha, loose leaf jars and a bamboo whisk", ["matcha green and cream", "rooibos red and sand", "jasmine white and soft gold"]],
  ["bookstore", "Bookstore", "trust", "a cosy independent bookstore corner with an armchair and stacked books", ["deep green and walnut", "burgundy and cream", "navy and mustard"]],
  ["consulting", "Business Consultant", "trust", "a clean consulting office desk with a notebook, laptop and plant", ["navy and white", "slate blue and sand", "charcoal and soft orange"]],
  ["finance", "Finance & Accounting Firm", "trust", "a bright accounting office with a calculator, documents and a plant", ["deep teal and white", "navy and soft green", "graphite and gold"]],
  ["travel", "Travel Agency", "modern", "a travel flat lay with a passport, sunglasses, a map and a straw hat", ["ocean blue and sand", "sunset coral and cream", "palm green and white"]],
  ["hotel", "Boutique Hotel", "beauty", "a boutique hotel room with crisp linen, a velvet chair and warm lamps", ["deep green and brass", "warm taupe and white", "navy velvet and gold"]],
  ["barber", "Barber Shop", "bold", "a vintage barber shop chair, razors and a mirror", ["black and copper", "deep red and cream", "navy and white stripes"]],
  ["plants", "Plant Shop", "calm", "a plant shop shelf with monstera, pothos and terracotta pots", ["leaf green and terracotta", "deep green and cream", "sage and white"]],
  ["icecream", "Ice Cream Shop", "friendly", "a colourful ice cream counter with cones and pastel scoops", ["strawberry pink and mint", "vanilla cream and chocolate", "lemon yellow and blue"]],
  ["podcast", "Podcast Studio", "tech", "a podcast desk with a microphone, headphones and acoustic panels", ["deep purple-free indigo and orange", "black and warm yellow", "teal and coral"]],
  ["ecoproducts", "Eco Products Store", "calm", "zero-waste products: glass jars, wooden brushes, linen bags", ["natural wood and sage", "kraft brown and white", "forest green and cream"]],
  ["wine", "Wine Bar", "warm", "a wine bar counter with glasses of red wine, cheese and candlelight", ["burgundy and gold", "deep plum and cream", "dark green and copper"]],
  ["gaming", "Gaming Studio", "tech", "a gaming desk with a glowing keyboard, headset and monitor", ["black and electric blue", "dark grey and lime", "navy and hot pink"]],
];

export const PALETTE_TOPICS: PaletteTopic[] = RAW.flatMap(([key, title, mood, scene, dirs]) =>
  dirs.map((dir, i) => ({ key: `${key}-${i + 1}`, title, mood, scene: `${scene}, colour direction: ${dir}` })),
);

/**
 * Next topics to post: never one used in the last `recentKeys`, and never
 * two of the same industry in one batch. Deterministic for a given history.
 */
export function pickTopics(recentKeys: string[], n: number): PaletteTopic[] {
  const recent = new Set(recentKeys);
  const industryOf = (k: string) => k.replace(/-\d+$/, "");
  const lastUse = new Map(recentKeys.map((k, i) => [k, i]));
  const fresh = PALETTE_TOPICS.filter((t) => !recent.has(t.key));
  // When everything was used, reuse the ones used longest ago.
  const pool = fresh.length >= n ? fresh : [...fresh, ...PALETTE_TOPICS.filter((t) => recent.has(t.key)).sort((a, b) => (lastUse.get(b.key) ?? 0) - (lastUse.get(a.key) ?? 0))];
  const out: PaletteTopic[] = [];
  const recentIndustries = new Set(recentKeys.slice(0, 6).map(industryOf));
  // spread: walk the pool by industry, taking the first unused variant of each
  for (const pass of [0, 1]) {
    for (const t of pool) {
      if (out.length >= n) break;
      if (out.includes(t)) continue;
      const ind = industryOf(t.key);
      if (out.some((o) => industryOf(o.key) === ind)) continue;
      if (pass === 0 && recentIndustries.has(ind)) continue;
      out.push(t);
    }
  }
  for (const t of pool) if (out.length < n && !out.includes(t)) out.push(t);
  return out.slice(0, n);
}

/** Title, description and alt text, written from the data (no LLM, so always correct). */
export function pinCopy(topic: PaletteTopic, palette: string[], fonts: FontPair) {
  const title = `${topic.title} Website Color Palette + Fonts`;
  const description =
    `Website color palette for a ${topic.title.toLowerCase()}: ${palette.join(", ")}. ` +
    `Pair ${fonts.heading} headings with ${fonts.body} body text (both free on Google Fonts). ` +
    `Save it for your next ${topic.title.toLowerCase()} website, brand kit or Shopify store. ` +
    `#colorpalette #websitedesign #webdesign #branding #fontpairing`;
  const altText = `Color palette of ${palette.length} colors (${palette.join(", ")}) and the font pair ${fonts.heading} with ${fonts.body}, for a ${topic.title.toLowerCase()} website, shown under a photo of ${topic.scene.split(", colour direction")[0]}.`;
  return { title: title.slice(0, 100), description: description.slice(0, 500), altText: altText.slice(0, 500) };
}

// ─── Posting slots ────────────────────────────────────────────────────

/** UTC instant of a wall-clock day/time in an IANA zone. */
export function zonedInstant(day: string, time: string, tz: string): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(guess))
      .map((p) => [p.type, p.value]),
  );
  const asZone = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!);
  return new Date(guess - (asZone - guess));
}

/** Every slot from now for `days` days (day 0 = today in `tz`), soonest first. */
export function upcomingSlots(now: Date, days: number, times: string[], tz: string): Date[] {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const out: Date[] = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10);
    for (const t of times) {
      const at = zonedInstant(day, t, tz);
      if (at.getTime() > now.getTime() + 10 * 60_000) out.push(at);
    }
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}
