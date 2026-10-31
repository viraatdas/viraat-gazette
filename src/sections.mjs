// Everything on the back page that churper already curated: the timeline,
// Hacker News, the city, money, culture, the pulse, the day's idea and its
// long reads. No model calls here; churper did that work at its own refresh.

import { printable, smarten, truncate } from "./util.mjs";

const source = (t) => t.source ?? "twitter";

function line(t, max = 210) {
  return smarten(truncate(printable(t.text).replace(/\n+/g, " "), max));
}

function brief(t, max) {
  return {
    text: line(t, max),
    outlet: source(t) === "twitter" ? `@${t.author}` : t.sourceLabel || source(t),
  };
}

function pick(tweets, predicate, n, max = 190) {
  return tweets.filter(predicate).slice(0, n).map((t) => brief(t, max));
}

// A tweet worth printing reads on its own: long enough to say something,
// short enough to quote, and not a reply into a thread the page cannot show.
function quotable(t) {
  if (source(t) !== "twitter") return false;
  const text = printable(t.text);
  if (text.length < 70 || text.length > 260) return false;
  // Replies and quote-replies need the tweet they answer to make sense.
  if (/^[@>]/.test(text)) return false;
  return !["city"].includes(t.category);
}

export function buildSections(payload, config) {
  const tweets = payload?.tweets ?? [];
  const site = config.churper.site;

  const timeline = tweets.filter(quotable).slice(0, 12).map((t) => ({
    text: smarten(printable(t.text).replace(/\n+/g, " ")),
    author: t.author,
    name: printable(t.displayName ?? "").replace(/[;|].*$/, "").trim(),
  }));

  const hackerNews = tweets
    .filter((t) => source(t) === "hackernews")
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, 8)
    .map((t) => {
      const text = printable(t.text);
      const [title, ...rest] = text.split(/\s+[—–]\s+/);
      return {
        title: smarten(truncate(title, 130)),
        note: rest.length ? smarten(truncate(rest.join(" — "), 120)) : "",
        score: t.score ?? null,
        comments: t.commentCount ?? null,
      };
    });

  const notTwitter = (t) => source(t) !== "twitter";
  const city = pick(tweets, (t) => t.category === "city" && notTwitter(t), 8, 150);
  const money = pick(tweets, (t) => t.category === "money" && notTwitter(t), 8, 150);
  const culture = pick(
    tweets,
    (t) => t.category === "culture" && ["press", "news"].includes(source(t)),
    8,
    150,
  );
  const science = pick(
    tweets,
    (t) => t.category === "ideas" && ["press", "news"].includes(source(t)),
    6,
    150,
  );
  const pulse = pick(tweets, (t) => source(t) === "pulse", 8, 150);

  const idea = payload?.idea
    ? {
        title: smarten(payload.idea.title),
        line: smarten(payload.idea.line),
        mechanism: payload.idea.mechanism
          .split(/\n\s*\n/)
          .map((p) => smarten(printable(p)))
          .filter(Boolean),
        paper: payload.idea.paper,
        field: payload.idea.field,
        url: `${site}/idea/${payload.idea.slug}`,
      }
    : null;

  const longReads = (payload?.articles ?? []).map((a) => ({
    title: smarten(a.title),
    dek: smarten(a.dek),
    minutes: a.readingMinutes,
    url: `${site}/article/${a.slug}`,
  }));

  return { timeline, hackerNews, city, money, culture, science, pulse, idea, longReads };
}
