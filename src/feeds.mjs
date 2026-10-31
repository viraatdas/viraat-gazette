// The wires: publisher RSS for what happened, a Google News search for how
// widely it is being reported, and Wikipedia for what the thing is. Everything
// the World Desk writes is drawn from what these return on the morning of
// printing, not from a model's memory.

import { decodeEntities, htmlToText, truncate } from "./util.mjs";

const UA = "Mozilla/5.0 (compatible; viraat-gazette/1.0; +https://github.com/viraatdas/viraat-gazette)";

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i"));
  return m ? m[1].trim() : "";
}

function attr(block, name, attribute) {
  const m = block.match(new RegExp(`<${name}\\s[^>]*${attribute}="([^"]+)"`, "i"));
  return m ? decodeEntities(m[1]) : "";
}

async function get(url, timeoutMs = 15_000) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/rss+xml, application/xml, text/xml, */*" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// RSS 2.0, RDF and Atom all come through here; the differences that matter
// are only where the link and the date live.
export function parseFeed(xml, outlet) {
  const blocks = xml.split(/<item[\s>]|<entry[\s>]/).slice(1);
  const items = [];
  for (const raw of blocks) {
    const block = raw.split(/<\/item>|<\/entry>/)[0];
    const headline = htmlToText(tag(block, "title"));
    if (!headline) continue;
    const link = htmlToText(tag(block, "link")) || attr(block, "link", "href");
    const date =
      htmlToText(tag(block, "pubDate")) ||
      htmlToText(tag(block, "dc:date")) ||
      htmlToText(tag(block, "published")) ||
      htmlToText(tag(block, "updated"));
    const summary = htmlToText(
      tag(block, "description") || tag(block, "summary") || tag(block, "content"),
    );
    items.push({
      outlet,
      headline,
      summary: truncate(summary === headline ? "" : summary, 420),
      url: /^https?:\/\//.test(link) ? link : "",
      date: Number.isFinite(Date.parse(date)) ? new Date(date).toISOString() : null,
    });
  }
  return items;
}

export async function fetchFeeds(feeds, { maxAgeHours = 36, perFeed = 14 } = {}) {
  const cutoff = Date.now() - maxAgeHours * 3_600_000;
  const results = await Promise.all(
    feeds.map(async ({ name, url }) => {
      try {
        const items = parseFeed(await get(url), name)
          // Undated items are kept: a feed that omits dates is still a wire.
          .filter((it) => !it.date || Date.parse(it.date) >= cutoff)
          .slice(0, perFeed);
        return { name, items };
      } catch (err) {
        return { name, items: [], error: err.message };
      }
    }),
  );
  for (const r of results) {
    if (r.error) console.warn(`  feed ${r.name}: ${r.error}`);
  }
  return results.flatMap((r) => r.items);
}

export async function googleNewsSearch(query, { limit = 18, maxAgeHours = 96 } = {}) {
  const url =
    `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:4d`)}` +
    `&hl=en-US&gl=US&ceid=US:en`;
  try {
    const cutoff = Date.now() - maxAgeHours * 3_600_000;
    const out = [];
    for (const raw of (await get(url)).split("<item>").slice(1)) {
      const block = raw.split("</item>")[0];
      const outlet = htmlToText(tag(block, "source"));
      let headline = htmlToText(tag(block, "title"));
      if (outlet && headline.endsWith(` - ${outlet}`)) {
        headline = headline.slice(0, -(outlet.length + 3)).trim();
      }
      const date = htmlToText(tag(block, "pubDate"));
      if (!headline || (Date.parse(date) && Date.parse(date) < cutoff)) continue;
      // Google's links are redirect stubs, never cited; the outlet name is.
      out.push({ outlet, headline, date: Date.parse(date) ? new Date(date).toISOString() : null });
      if (out.length >= limit) break;
    }
    return out;
  } catch (err) {
    console.warn(`  news search "${query}": ${err.message}`);
    return [];
  }
}

export async function wikipediaExtract(subject) {
  if (!subject) return null;
  try {
    const search = await fetch(
      `https://en.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(subject)}&limit=1`,
      { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12_000) },
    );
    if (!search.ok) return null;
    const hit = (await search.json())?.pages?.[0];
    if (!hit?.key) return null;
    const page = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.key)}`,
      { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12_000) },
    );
    if (!page.ok) return null;
    const body = await page.json();
    if (!body?.extract) return null;
    return { title: body.title, extract: truncate(htmlToText(body.extract), 1100) };
  } catch {
    return null;
  }
}
