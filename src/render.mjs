// The edition as two printed pages of HTML. Every list here is deliberately
// longer than the page can hold: src/fit.js runs in the browser before
// printing and removes the lowest-priority items until each region fits, so
// the columns end full rather than ragged.

import QRCode from "qrcode";
import * as hyphenModule from "hyphen/en-us/index.js";
import { dateParts, escapeHtml, roman } from "./util.mjs";

const hyphenateSync = hyphenModule.hyphenateSync ?? hyphenModule.default?.hyphenateSync;

// Narrow justified columns need hyphenation, and headless Chromium cannot be
// relied on to ship dictionaries, so soft hyphens go in here.
function hy(text) {
  return hyphenateSync(escapeHtml(text), { minWordLength: 7 });
}

const h = escapeHtml;

function longDate(iso) {
  const { weekday, month, day, year } = dateParts(iso);
  return `${weekday}, ${month} ${day}, ${year}`;
}

function paragraphs(list) {
  return list.map((p) => `<p>${hy(p)}</p>`).join("");
}

function story(s, { cls, cols, rank, maxLines, minSize, byline }) {
  if (!s) return "";
  return `
  <article class="story ${cls}">
    <div class="kicker">${h(s.kicker)}</div>
    <h2 class="headline" data-max-lines="${maxLines}" data-min-size="${minSize}">${h(s.headline)}</h2>
    <p class="dek">${h(s.dek)}</p>
    <div class="byline">By ${h(byline)}</div>
    <div class="body cols-${cols}" data-trim="${rank}" data-trim-mode="middle">${paragraphs(s.paragraphs)}</div>
    ${s.sources?.length ? `<div class="story-sources">Reporting drawn from ${h(s.sources.slice(0, 6).join(", "))}.</div>` : ""}
  </article>`;
}

function briefsList(items, { keep = 3 } = {}) {
  return items
    .map(
      (b, i) => `<li${i >= keep ? ` data-drop="${i}"` : ""}><b>${h(b.kicker)}.</b> ${h(b.text)}${
        b.outlet ? ` <span class="via">${h(b.outlet)}</span>` : ""
      }</li>`,
    )
    .join("");
}

function plainList(items, { keep = 2, cls = "list" } = {}) {
  return `<ul class="${cls}">${items
    .map(
      (b, i) => `<li${i >= keep ? ` data-drop="${i}"` : ""}>${h(b.text)} <span class="via">${h(b.outlet)}</span></li>`,
    )
    .join("")}</ul>`;
}

function section(title, aside, body, group) {
  if (!body) return "";
  return `<section class="block"${group != null ? ` data-drop-group="${group}"` : ""}>
    <h3 class="section-head"><span>${h(title)}</span>${aside ? `<small>${h(aside)}</small>` : ""}</h3>
    ${body}
  </section>`;
}

function weatherEar(w) {
  if (!w) {
    return `<div class="ear-label">Today's Weather</div><div class="ear-sky">Look outside</div>`;
  }
  const rain = w.rain != null && w.rain >= 20 ? ` · Rain ${w.rain}%` : "";
  return `
    <div class="ear-label">${h(w.place)}</div>
    <div class="ear-sky">${h(w.summary)}</div>
    <div class="ear-text">High ${w.high}° · Low ${w.low}°${h(rain)}</div>
    <div class="ear-small">Sunrise ${h(w.sunrise)} · Sunset ${h(w.sunset)}</div>`;
}

// "anthropic/claude-sonnet-5.5" reads as "Claude Sonnet 5.5" in print.
function modelName(id) {
  return String(id)
    .replace(/^[^/]+\//, "")
    .split("-")
    .map((w) => (/^\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1)))
    .join(" ");
}

async function qr(url) {
  return QRCode.toString(url, {
    type: "svg",
    margin: 0,
    errorCorrectionLevel: "M",
    color: { dark: "#000000", light: "#ffffff00" },
  });
}

export async function renderEdition(edition, config, { css, fitScript, baseHref }) {
  const { desk, sections: s, weather } = edition;
  const date = longDate(edition.date);
  const [lead, second, third] = desk.stories;
  const byline = config.desk.byline;
  const site = config.churper.site;
  const siteLabel = site.replace(/^https?:\/\//, "");

  const watch = desk.watch?.length
    ? `<div class="watch">
        <h4>What to Watch</h4>
        <dl>${desk.watch.map((w) => `<dt>${h(w.when)}</dt><dd>${h(w.what)}</dd>`).join("")}</dl>
      </div>`
    : "";

  const inside = [
    s.idea && `The Idea: ${s.idea.title}`,
    third && third.headline,
    s.timeline.length && "Overheard on the Timeline",
    s.hackerNews.length && "Hacker News",
    s.city.length && "The City",
    s.money.length && "Money",
    s.culture.length && "Culture",
  ].filter(Boolean);

  const idea = s.idea
    ? `<aside class="col-rail idea" data-fit>
        <h3 class="section-head centered"><span>The Idea</span></h3>
        <div class="idea-field">${h(s.idea.field ?? "")}</div>
        <div class="idea-title" data-max-lines="3" data-min-size="11">${h(s.idea.title)}</div>
        <p class="idea-line">${h(s.idea.line)}</p>
        <div class="idea-body" data-trim="1" data-trim-mode="tail">${paragraphs(s.idea.mechanism)}</div>
        <div class="idea-cite">${h(s.idea.paper?.title ?? "")}${
          s.idea.paper?.authors?.length ? `, ${h(s.idea.paper.authors.slice(0, 2).join(", "))}${s.idea.paper.authors.length > 2 ? " et al." : ""}` : ""
        }. The full ladder, maths included, is on churper.</div>
      </aside>`
    : `<aside class="col-rail" data-fit>${section("The Pulse", "what the world looked up", plainList(s.pulse))}</aside>`;

  const timeline = s.timeline.length
    ? `<ul class="quotes">${s.timeline
        .map(
          (q, i) => `<li${i >= 2 ? ` data-drop="${i}"` : ""}><q>${h(q.text)}</q><cite>${
            q.name ? `${h(q.name)} ` : ""
          }<span>@${h(q.author)}</span></cite></li>`,
        )
        .join("")}</ul>`
    : "";

  const hn = s.hackerNews.length
    ? `<ol class="hn">${s.hackerNews
        .map(
          (item, i) => `<li${i >= 2 ? ` data-drop="${i}"` : ""}><span class="pts">${item.score ?? ""}</span><div><span class="hn-title">${h(
            item.title,
          )}</span>${item.note ? ` <span class="hn-note">${h(item.note)}</span>` : ""}</div></li>`,
        )
        .join("")}</ol>`
    : "";

  const longReads = s.longReads.length
    ? s.longReads
        .map((r) => `<li><span class="lr-title">${h(r.title)}</span> <span class="via">${r.minutes} min</span></li>`)
        .join("")
    : "";

  const generated = new Intl.DateTimeFormat("en-US", {
    timeZone: config.timezone,
    hour: "numeric",
    minute: "2-digit",
  })
    .format(new Date(edition.generatedAt))
    .replace("AM", "a.m.")
    .replace("PM", "p.m.");

  const deskNote =
    desk.mode === "fallback"
      ? "The World Desk was unavailable this morning; its pages carry churper's long reads instead."
      : `World Desk pieces are written each morning by ${h(modelName(desk.model ?? config.desk.model))} from ${desk.candidates} wire reports, and draw every present-day fact from that reporting.`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${h(config.title)} — ${h(date)}</title>
<base href="${h(baseHref)}">
<style>${css}</style>
</head>
<body>
<section class="page front">
  <header class="masthead">
    <div class="ear"><div class="ear-box ear-motto">“${h(config.motto[0])}<br>${h(config.motto[1])}”</div></div>
    <div class="nameplate-cell"><span class="nameplate" data-fit-width>${h(config.title)}</span></div>
    <div class="ear"><div class="ear-box">${weatherEar(weather)}</div></div>
  </header>
  <div class="folio">
    <span>Vol. ${roman(edition.volume)} . . . No. ${edition.number}</span>
    <span class="folio-date">${h(config.dateline)}, ${h(date)}</span>
    <span>Printed at Dawn · Free</span>
  </div>
  <main class="grid front-grid">
    <div class="col-main" data-fit>
      ${story(lead, { cls: "lead grow", cols: 3, rank: 2, maxLines: 3, minSize: 26, byline })}
      ${second ? `<hr class="rule">${story(second, { cls: "second grow", cols: 3, rank: 1, maxLines: 2, minSize: 16, byline })}` : ""}
    </div>
    <aside class="col-rail" data-fit>
      <h3 class="section-head"><span>The World in Brief</span></h3>
      <ul class="briefs">${briefsList(desk.briefs)}</ul>
      ${watch}
    </aside>
  </main>
  <footer class="index-strip" data-fit="x"><b>Inside</b>${inside
    .map((x, i) => `<span class="entry"${i ? ` data-drop="${i}"` : ""}>${i ? '<span class="sep"></span>' : ""}${h(x)}</span>`)
    .join("")}</footer>
</section>

<section class="page back">
  <header class="running-head">
    <span class="rh-name">${h(config.title)}</span>
    <span class="rh-date">${h(date)}</span>
    <span class="rh-page">Page 2</span>
  </header>
  <div class="grid back-top">
    <div class="col-main" data-fit>
      ${story(third, { cls: "third grow", cols: 3, rank: 1, maxLines: 3, minSize: 18, byline })}
    </div>
    ${idea}
  </div>
  <div class="back-bottom">
    <div class="col" data-fit>
      ${section("Overheard on the Timeline", "via churper", timeline)}
    </div>
    <div class="col" data-fit>
      ${section("Hacker News", "by points", hn, 2)}
      ${section("The Pulse", "what the world looked up", plainList(s.pulse, { keep: 1 }), 1)}
      ${section("Science", null, plainList(s.science, { keep: 1 }), 3)}
    </div>
    <div class="col" data-fit>
      ${section("The City", null, plainList(s.city, { keep: 1 }), 3)}
      ${section("Money", null, plainList(s.money, { keep: 1 }), 1)}
      ${section("Culture", null, plainList(s.culture, { keep: 1 }), 2)}
    </div>
  </div>
  <footer class="colophon">
    <div class="on-churper">
      <h3 class="section-head"><span>On churper today</span><small>the long reads, in full, at ${h(siteLabel)}</small></h3>
      <ul>${longReads}</ul>
    </div>
    <div class="qr">${await qr(site)}<span>${h(siteLabel)}</span></div>
    <p class="fineprint">${h(config.title)} is compiled at ${h(generated)} Pacific from churper, refreshed ${h(
      new Intl.DateTimeFormat("en-US", { timeZone: config.timezone, weekday: "short", hour: "numeric", minute: "2-digit" })
        .format(new Date(edition.churperGeneratedAt))
        .replace("AM", "a.m.")
        .replace("PM", "p.m."),
    )}, and the morning wires. ${deskNote}</p>
  </footer>
</section>
<script>${fitScript}</script>
</body>
</html>`;
}
