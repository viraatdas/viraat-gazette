// Small text and date helpers shared by every stage of the build.

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

export function decodeEntities(s) {
  return String(s ?? "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

export function htmlToText(s) {
  return decodeEntities(
    String(s ?? "")
      .replace(/<!\[CDATA\[|\]\]>/g, "")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function truncate(s, max) {
  const text = String(s ?? "").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${cut.slice(0, at > max * 0.6 ? at : max).replace(/[\s,;:—–-]+$/, "")}…`;
}

// The vendored fonts carry Latin, Greek and Cyrillic but no emoji, and a
// missing glyph prints as an empty box, so anything pictographic goes.
export function printable(s) {
  return String(s ?? "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, "")
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

export function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Typographer's quotes and dashes, so the page reads as set rather than typed.
export function smarten(s) {
  return String(s ?? "")
    .replace(/(^|[\s(\[{—–-])"/g, "$1“")
    .replace(/"/g, "”")
    .replace(/(^|[\s(\[{—–-])'/g, "$1‘")
    .replace(/'/g, "’")
    .replace(/\s--\s/g, " — ")
    .replace(/\.\.\./g, "…");
}

// Headline-style title case, applied in code because the model is not
// consistent about it. Words that already carry inner capitals (US, McCain,
// iPhone) and anything starting with a digit are left as written.
const MINOR = new Set("a an and as at but by for if in nor of off on or per the to vs via".split(" "));

export function titleCase(s) {
  const tokens = String(s ?? "").split(/(\s+)/);
  const words = tokens.map((t, i) => (/\S/.test(t) ? i : -1)).filter((i) => i >= 0);
  const first = words[0];
  const last = words[words.length - 1];
  return tokens
    .map((token, i) => {
      if (!/\S/.test(token)) return token;
      return token
        .split("-")
        .map((part, j) => {
          const [, pre, core] = part.match(/^([^\p{L}\p{N}]*)(.*)$/u);
          if (!core || /\p{Lu}/u.test(core.slice(1)) || /^\p{N}/u.test(core)) return part;
          const lower = core.toLowerCase();
          if (j === 0 && i !== first && i !== last && MINOR.has(lower.replace(/[^\p{L}]/gu, ""))) {
            return pre + lower;
          }
          return pre + core[0].toUpperCase() + core.slice(1);
        })
        .join("-");
    })
    .join("");
}

const STOP = new Set(
  "a an and are as at be by for from has have in into is it its of on or over says that the their this to under was were will with after amid new us".split(
    " ",
  ),
);

export function significantWords(s) {
  return new Set(
    String(s ?? "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}

export function overlap(a, b) {
  const A = significantWords(a);
  const B = significantWords(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / Math.min(A.size, B.size);
}

// The paper is dated by the reader's calendar, not the runner's: a 6am
// Pacific build is already the afternoon in UTC.
export function localDate(timeZone, at = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// Noon UTC keeps the weekday right for any zone within twelve hours of UTC.
export function dateParts(isoDate) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  const fmt = (opts) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...opts }).format(d);
  return {
    weekday: fmt({ weekday: "long" }),
    month: fmt({ month: "long" }),
    day: Number(fmt({ day: "numeric" })),
    year: Number(fmt({ year: "numeric" })),
  };
}

export function daysBetween(fromIso, toIso) {
  return Math.round(
    (Date.parse(`${toIso}T12:00:00Z`) - Date.parse(`${fromIso}T12:00:00Z`)) / 86_400_000,
  );
}

export function roman(n) {
  const map = [
    [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
    [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let out = "";
  for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
  return out;
}

export function clockTime(iso, timeZone) {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" })
    .format(new Date(iso))
    .replace("AM", "a.m.")
    .replace("PM", "p.m.");
}

export function hoursAgo(dateLike, now = Date.now()) {
  const t = Date.parse(dateLike);
  return Number.isFinite(t) ? (now - t) / 3_600_000 : null;
}
