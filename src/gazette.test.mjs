import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFeed } from "./feeds.mjs";
import { buildSections } from "./sections.mjs";
import { daysBetween, localDate, printable, roman, smarten, titleCase } from "./util.mjs";

test("titleCase capitalises like a headline and leaves acronyms alone", () => {
  assert.equal(
    titleCase("Mines choke Hormuz as Qatar races a possible post-election US strike"),
    "Mines Choke Hormuz as Qatar Races a Possible Post-Election US Strike",
  );
  assert.equal(titleCase("the war in the north"), "The War in the North");
  assert.equal(titleCase("what iPhone sales say of $6.3bn"), "What iPhone Sales Say of $6.3bn");
});

test("the paper is dated by the Pacific calendar", () => {
  // 05:30 UTC on Oct 31 is still the evening of Oct 30 in San Francisco.
  assert.equal(localDate("America/Los_Angeles", new Date("2026-10-31T05:30:00Z")), "2026-10-30");
  assert.equal(localDate("America/Los_Angeles", new Date("2026-10-31T13:15:00Z")), "2026-10-31");
  assert.equal(daysBetween("2026-10-31", "2027-10-31"), 365);
  assert.equal(roman(1), "I");
  assert.equal(roman(14), "XIV");
});

test("printable strips what the fonts cannot set", () => {
  assert.equal(printable("ship it 🚀🚀 https://t.co/abc"), "ship it");
  assert.equal(smarten(`"it's done" -- he said...`), "“it’s done” — he said…");
});

test("parseFeed reads RSS and Atom", () => {
  const rss = `<rss><channel><item><title><![CDATA[Talks resume in Doha]]></title>
    <link>https://example.com/a</link><pubDate>Fri, 30 Oct 2026 20:00:00 GMT</pubDate>
    <description>&lt;p&gt;Mediators met for 12 hours.&lt;/p&gt;</description></item></channel></rss>`;
  const [item] = parseFeed(rss, "Wire");
  assert.equal(item.headline, "Talks resume in Doha");
  assert.equal(item.summary, "Mediators met for 12 hours.");
  assert.equal(item.url, "https://example.com/a");
  assert.equal(item.date, "2026-10-30T20:00:00.000Z");

  const atom = `<feed><entry><title>Vote set for June</title><link href="https://example.com/b"/>
    <updated>2026-10-30T10:00:00Z</updated><summary>Parliament agreed.</summary></entry></feed>`;
  assert.equal(parseFeed(atom, "Wire")[0].url, "https://example.com/b");
});

test("sections skip replies and rank Hacker News by points", () => {
  const payload = {
    generatedAt: "2026-10-31T02:00:00Z",
    tweets: [
      { id: "1", source: "twitter", category: "tech", author: "a", text: "@b this is a reply that is long enough to otherwise count as a quote" },
      { id: "2", source: "twitter", category: "ideas", author: "c", displayName: "C", text: "A standalone thought that is comfortably long enough to print as a quote." },
      { id: "3", source: "hackernews", category: "tech", text: "Small thing — a note", score: 10 },
      { id: "4", source: "hackernews", category: "tech", text: "Big thing — a note", score: 500 },
    ],
    articles: [{ slug: "s", title: "T", dek: "D", readingMinutes: 4 }],
  };
  const s = buildSections(payload, { churper: { site: "https://churper.viraat.dev" } });
  assert.deepEqual(s.timeline.map((q) => q.author), ["c"]);
  assert.deepEqual(s.hackerNews.map((h) => h.title), ["Big thing", "Small thing"]);
  assert.equal(s.longReads[0].url, "https://churper.viraat.dev/article/s");
});
