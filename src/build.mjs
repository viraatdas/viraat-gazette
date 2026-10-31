#!/usr/bin/env node
// Build one edition of the paper.
//
//   node src/build.mjs --payload data/categorized-tweets.json
//   node src/build.mjs --render-only          # re-render the saved edition JSON
//   node src/build.mjs --no-llm               # World Desk from churper alone
//
// Writes out/edition-<date>.json (the words), out/viraat-gazette-<date>.html
// and out/viraat-gazette-<date>.pdf (the paper).

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { buildDesk } from "./desk.mjs";
import { printPdf } from "./print.mjs";
import { renderEdition } from "./render.mjs";
import { buildSections } from "./sections.mjs";
import { daysBetween, hoursAgo, localDate } from "./util.mjs";
import { fetchWeather } from "./weather.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const { values: args } = parseArgs({
  options: {
    date: { type: "string" },
    payload: { type: "string" },
    out: { type: "string", default: "out" },
    config: { type: "string", default: path.join(ROOT, "gazette.config.json") },
    "render-only": { type: "boolean", default: false },
    "no-llm": { type: "boolean", default: false },
    previews: { type: "boolean", default: false },
  },
});

const config = JSON.parse(await readFile(args.config, "utf8"));
const date = args.date ?? localDate(config.timezone);
const outDir = path.resolve(args.out);
await mkdir(outDir, { recursive: true });

const editionPath = path.join(outDir, `edition-${date}.json`);
const base = path.join(outDir, `viraat-gazette-${date}`);

let edition;
if (args["render-only"]) {
  edition = JSON.parse(await readFile(editionPath, "utf8"));
  console.log(`Re-rendering ${editionPath}`);
} else {
  const payloadPath = args.payload ?? process.env.CHURPER_PAYLOAD ?? "data/categorized-tweets.json";
  const payload = JSON.parse(await readFile(payloadPath, "utf8"));
  const age = hoursAgo(payload.generatedAt);
  console.log(`churper payload from ${payload.generatedAt} (${age?.toFixed(1)}h old, ${payload.tweets.length} items)`);
  if (age > 36) console.warn("  churper has not refreshed in over a day; printing what it has");

  if (args["no-llm"]) delete process.env.OPENROUTER_API_KEY;

  const [desk, weather] = await Promise.all([
    buildDesk({ config, payload, date }),
    fetchWeather(config.weather, config.timezone, date),
  ]);
  const days = daysBetween(config.firstEdition, date);
  edition = {
    date,
    number: days + 1,
    volume: Math.floor(days / 365) + 1,
    generatedAt: new Date().toISOString(),
    churperGeneratedAt: payload.generatedAt,
    weather,
    desk,
    sections: buildSections(payload, config),
  };
  await writeFile(editionPath, JSON.stringify(edition, null, 2));
  console.log(`World Desk: ${desk.mode}${desk.reason ? ` (${desk.reason})` : ""}`);
}

// Fonts go into the page as data URIs: a file:// font can lose the race with
// the first layout in a fresh browser and print as zero-width glyphs, and an
// HTML file that carries its own type can be opened anywhere.
async function inlineFonts(css) {
  const urls = [...new Set([...css.matchAll(/url\("(fonts\/[^"]+)"\)/g)].map((m) => m[1]))];
  for (const url of urls) {
    const data = (await readFile(path.join(ROOT, url))).toString("base64");
    css = css.replaceAll(`url("${url}")`, `url("data:font/ttf;base64,${data}")`);
  }
  return css;
}

const html = await renderEdition(edition, config, {
  css: await inlineFonts(await readFile(path.join(ROOT, "template/gazette.css"), "utf8")),
  fitScript: await readFile(path.join(ROOT, "src/fit.js"), "utf8"),
  baseHref: pathToFileURL(`${ROOT}/`).href,
});
await writeFile(`${base}.html`, html);

const report = await printPdf(`${base}.html`, `${base}.pdf`, {
  previewPrefix: args.previews ? base : null,
});
console.log(
  `Printed ${base}.pdf: ${report.pageCount} pages, ${report.dropped} items and ${report.groups} sections cut to fit`,
);
for (const [where, t] of Object.entries(report.trimmed)) {
  console.log(`  ${where}: ${t.wordsPrinted} words printed, ${t.sentencesCut} sentences cut`);
}
// A box that is still a line too full prints clipped, which is worth a
// warning but not worth a missed morning. A third page would print a third
// sheet, so that one fails the build.
if (report.overflowing.length) {
  console.warn(`::warning::Still overflowing after fitting: ${report.overflowing.join(", ")}`);
}
if (report.pageCount !== 2) {
  console.error(`Expected 2 pages, got ${report.pageCount}`);
  process.exitCode = 1;
}
