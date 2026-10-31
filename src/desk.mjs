// The World Desk: the paper's geopolitics. Three pieces and a column of
// briefs, chosen and written each morning from the wires and from churper's
// own world beat. Two model passes: one plans the edition from a numbered
// list of candidates, then each story is written from material fetched for
// it alone. Without a model the desk still prints, from churper's long reads.

import { fetchFeeds, googleNewsSearch, wikipediaExtract } from "./feeds.mjs";
import { callTool, hasModel } from "./llm.mjs";
import { dateParts, hoursAgo, overlap, printable, smarten, titleCase, truncate } from "./util.mjs";

const MAX_CANDIDATES = 150;

function churperCandidates(payload) {
  return (payload?.tweets ?? [])
    .filter((t) => {
      const source = t.source ?? "twitter";
      if (source === "pulse" || source === "hackernews") return false;
      return t.category === "world" || source === "world";
    })
    .map((t) => {
      const source = t.source ?? "twitter";
      return {
        outlet: source === "twitter" ? `@${t.author} on X` : t.sourceLabel || source,
        headline: truncate(printable(t.text).replace(/\n+/g, " "), 320),
        summary: "",
        // Google News links are redirect stubs; never worth printing.
        url: /news\.google\.com/.test(t.url) ? "" : t.url,
        date: t.createdAt ?? null,
      };
    });
}

function dedupe(items) {
  const kept = [];
  for (const item of items) {
    if (kept.some((k) => overlap(k.headline, item.headline) >= 0.6)) continue;
    kept.push(item);
  }
  return kept;
}

function age(date) {
  const h = hoursAgo(date);
  if (h == null) return "undated";
  if (h < 1) return "under an hour ago";
  if (h < 36) return `${Math.round(h)}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function candidateLines(candidates) {
  return candidates
    .map(
      (c) =>
        `[${c.id}] ${c.outlet} · ${age(c.date)} | ${c.headline}` +
        (c.summary ? ` | ${truncate(c.summary, 260)}` : ""),
    )
    .join("\n");
}

function humanDate(iso) {
  const { weekday, month, day, year } = dateParts(iso);
  return `${weekday}, ${month} ${day}, ${year}`;
}

const PLAN_TOOL = (config) => ({
  name: "plan_edition",
  description: "Plan this morning's World Desk: the stories to write, the briefs, and what to watch.",
  parameters: {
    type: "object",
    properties: {
      stories: {
        type: "array",
        minItems: config.desk.slots.length,
        maxItems: config.desk.slots.length,
        description:
          "In slot order: the lead (biggest consequences for how power is distributed between states), then the rest. Each a distinct story; no two on the same country pair or theme.",
        items: {
          type: "object",
          properties: {
            candidates: {
              type: "array",
              items: { type: "integer" },
              minItems: 1,
              maxItems: 8,
              description: "Ids of every candidate that reports on this story.",
            },
            topic: { type: "string", description: "What the story is, in one plain sentence." },
            angle: {
              type: "string",
              description:
                "The non-obvious angle worth 500 words: the mechanism, the second-order effect, who quietly gains or loses.",
            },
            search: {
              type: "string",
              description: "A Google News query (3-6 words) that finds more reporting on exactly this story.",
            },
            wikipedia: {
              type: "string",
              description: "The single Wikipedia subject that gives the best background (a country, conflict, treaty, or institution).",
            },
          },
          required: ["candidates", "topic", "angle", "search", "wikipedia"],
        },
      },
      briefs: {
        type: "array",
        minItems: 6,
        maxItems: config.desk.briefs,
        description:
          "Other geopolitically meaningful candidates worth one line each, most important first, spread across regions, none overlapping the stories.",
        items: {
          type: "object",
          properties: {
            candidate: { type: "integer" },
            kicker: {
              type: "string",
              description: "The place or theme in 1-2 words, e.g. 'Sudan', 'The Gulf', 'Rare earths'.",
            },
            text: {
              type: "string",
              description:
                "One sentence of at most 28 words carrying the key fact and why it matters. Present tense, no hype, from the candidate only.",
            },
          },
          required: ["candidate", "kicker", "text"],
        },
      },
      watch: {
        type: "array",
        maxItems: 5,
        description:
          "Upcoming dated events with geopolitical weight that the candidates explicitly mention (votes, summits, deadlines, talks, ceasefire expiries), soonest first. Skip entertainment and business launches. Empty if none is stated. Never invent a date.",
        items: {
          type: "object",
          properties: {
            when: { type: "string", description: "Short date, e.g. 'Tue., Nov. 3' or 'Dec. 12'." },
            what: { type: "string", description: "At most 14 words." },
          },
          required: ["when", "what"],
        },
      },
    },
    required: ["stories", "briefs", "watch"],
  },
});

const STORY_TOOL = {
  name: "file_story",
  description: "File the finished story for print.",
  parameters: {
    type: "object",
    properties: {
      kicker: {
        type: "string",
        description: "1-3 words above the headline naming the place or theme, e.g. 'Iran', 'The Sahel', 'Trade War'.",
      },
      headline: {
        type: "string",
        description:
          "A newspaper headline: concrete, active verb, no colon, no question, no clickbait. Respect the word limit given for the slot.",
      },
      dek: {
        type: "string",
        description: "One sentence under the headline, at most 28 words, that says why this matters.",
      },
      paragraphs: {
        type: "array",
        items: { type: "string" },
        minItems: 4,
        description: "The body, one string per paragraph.",
      },
      sources: {
        type: "array",
        items: { type: "integer" },
        description: "Numbers of the material items the story actually drew on.",
      },
    },
    required: ["kicker", "headline", "dek", "paragraphs", "sources"],
  },
};

function planPrompt(config, date, candidates, elsewhere) {
  const { desk } = config;
  const system = [
    `You are the foreign editor of ${config.title}, a two-page newspaper printed at dawn for one reader in ${config.dateline}.`,
    "The reader is curious, technical and widely read, and wants to understand how the world works rather than be told what to feel.",
    "",
    `The beat: ${desk.beat}`,
    `Prefer: ${desk.prefer}`,
    `Avoid: ${desk.avoid}`,
    "",
    "Choose only from the numbered candidates. They are this morning's wires; your own memory of current events is out of date and is not a source.",
  ].join("\n");
  const user = [
    `Today is ${humanDate(date)}.`,
    `Plan the World Desk: ${desk.slots.length} stories (in slot order: ${desk.slots.map((s) => s.name).join(", ")}), up to ${desk.briefs} briefs, and what to watch.`,
    elsewhere.length
      ? `Already covered elsewhere in the paper, do not duplicate:\n${elsewhere.map((t) => `- ${t}`).join("\n")}`
      : "",
    "",
    "CANDIDATES",
    candidateLines(candidates),
  ].join("\n");
  return { system, user };
}

function storyPrompt(config, date, slot, plan, material) {
  const { desk } = config;
  const system = [
    `You write for the World Desk of ${config.title}, a printed morning paper for one curious, technical reader.`,
    `Voice: ${desk.voice}`,
    "",
    "Rules:",
    "- Every fact about the present comes from the numbered material. Your memory of recent events and of who currently holds which office is out of date; do not use it. Durable background (geography, history, how an institution works) is fine.",
    "- Open on the most interesting concrete fact, not on scene-setting.",
    "- Explain the stakes: who wants what, what constrains them, and who else is affected. Second-order effects are the point.",
    "- Close on what to watch next: a concrete signal the reader can look for.",
    "- Every paragraph except the last must stand without the ones after it, so the page can be cut from the middle to fit; the last paragraph must work as a close.",
    "- Short paragraphs of 2-4 sentences. No subheads, bullets, or quotes you cannot attribute to the material. At most one em dash in the whole piece.",
    "- Never write 'it remains to be seen', 'in conclusion', 'only time will tell', or 'amid'.",
  ].join("\n");
  const user = [
    `Today is ${humanDate(date)}.`,
    `Slot: ${slot.name}. Length: ${slot.words} words; the column is a fixed size, so do not go over.`,
    `Headline: at most ${slot.headlineWords ?? 10} words.`,
    `Story: ${plan.topic}`,
    `Angle the editor wants: ${plan.angle}`,
    "",
    "MATERIAL",
    material.map((m) => `[${m.n}] ${m.text}`).join("\n"),
  ].join("\n");
  return { system, user };
}

async function gatherMaterial(plan, byId) {
  const [search, wiki] = await Promise.all([
    googleNewsSearch(plan.search),
    wikipediaExtract(plan.wikipedia),
  ]);
  const material = [];
  const push = (text, outlet, url) => material.push({ n: material.length + 1, text, outlet, url });
  for (const id of plan.candidates) {
    const c = byId.get(id);
    if (c) {
      push(
        `${c.outlet}, ${age(c.date)}: ${c.headline}${c.summary ? `. ${c.summary}` : ""}`,
        c.outlet,
        c.url,
      );
    }
  }
  // Related wires the planner did not tag, matched on the story's own words.
  const tagged = new Set(plan.candidates);
  const probe = `${plan.topic} ${plan.search}`;
  const related = [...byId.values()]
    .filter((c) => !tagged.has(c.id))
    .map((c) => ({ c, score: overlap(probe, `${c.headline} ${c.summary}`) }))
    .filter((r) => r.score >= 0.34)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  for (const { c } of related) {
    push(`${c.outlet}, ${age(c.date)}: ${c.headline}${c.summary ? `. ${c.summary}` : ""}`, c.outlet, c.url);
  }
  for (const s of search) {
    if (material.some((m) => overlap(m.text, s.headline) >= 0.7)) continue;
    push(`${s.outlet}, ${age(s.date)} (headline only): ${s.headline}`, s.outlet, "");
  }
  if (wiki) push(`Wikipedia, "${wiki.title}" (background, not news): ${wiki.extract}`, "Wikipedia", "");
  return material;
}

function cleanStory(raw, material, slot) {
  const paragraphs = (raw.paragraphs ?? [])
    .map((p) => smarten(printable(p)))
    .filter((p) => p.length > 0);
  const used = new Set(raw.sources ?? []);
  const outlets = [];
  for (const m of material) {
    if (used.has(m.n) && m.outlet && !outlets.includes(m.outlet)) outlets.push(m.outlet);
  }
  const words = paragraphs.join(" ").split(/\s+/).length;
  return {
    slot: slot.name,
    kicker: printable(raw.kicker),
    headline: titleCase(smarten(printable(raw.headline)).replace(/\.$/, "")),
    dek: smarten(printable(raw.dek)),
    paragraphs,
    words,
    sources: outlets,
  };
}

function fallbackStory(article, slot) {
  return {
    slot: slot.name,
    kicker: "From churper",
    headline: titleCase(smarten(article.title)),
    dek: smarten(article.dek),
    paragraphs: article.body.split(/\n\s*\n/).map((p) => smarten(p.trim())).filter(Boolean),
    words: article.words,
    sources: (article.sources ?? []).map((s) => s.outlet).filter((o) => o && o !== "Google News"),
  };
}

function fallbackDesk(config, payload, candidates, reason) {
  const articles = payload?.articles ?? [];
  return {
    mode: "fallback",
    reason,
    model: null,
    stories: config.desk.slots
      .map((slot, i) => (articles[i] ? fallbackStory(articles[i], slot) : null))
      .filter(Boolean),
    briefs: candidates.slice(0, config.desk.briefs).map((c) => ({
      kicker: c.outlet,
      text: smarten(truncate(c.headline, 200)),
    })),
    watch: [],
    candidates: candidates.length,
  };
}

export async function buildDesk({ config, payload, date }) {
  console.log("World Desk: reading the wires");
  const wires = await fetchFeeds(config.feeds);
  const candidates = dedupe(
    [...wires, ...churperCandidates(payload)].sort(
      (a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0),
    ),
  )
    .slice(0, MAX_CANDIDATES)
    .map((c, i) => ({ ...c, id: i + 1 }));
  console.log(`  ${wires.length} wire items, ${candidates.length} candidates after dedup`);

  if (!hasModel()) return fallbackDesk(config, payload, candidates, "OPENROUTER_API_KEY not set");

  const models = [config.desk.model, ...(config.desk.fallbackModels ?? [])];
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const elsewhere = (payload?.articles ?? []).map((a) => a.title);

  let plan;
  try {
    const { system, user } = planPrompt(config, date, candidates, elsewhere);
    const res = await callTool({ models, system, user, tool: PLAN_TOOL(config), maxTokens: 6000 });
    plan = res.value;
    console.log(`  planned with ${res.model}: ${plan.stories.map((s) => s.topic).join(" | ")}`);
  } catch (err) {
    return fallbackDesk(config, payload, candidates, `planning failed: ${err.message}`);
  }

  const written = await Promise.all(
    config.desk.slots.map(async (slot, i) => {
      const storyPlan = plan.stories[i];
      if (!storyPlan) return null;
      try {
        const material = await gatherMaterial(storyPlan, byId);
        const { system, user } = storyPrompt(config, date, slot, storyPlan, material);
        const res = await callTool({ models, system, user, tool: STORY_TOOL, maxTokens: 5000 });
        const story = cleanStory(res.value, material, slot);
        console.log(`  ${slot.name}: "${story.headline}" (${story.words} words, ${material.length} sources, ${res.model})`);
        return { story, model: res.model };
      } catch (err) {
        console.warn(`  ${slot.name} failed: ${err.message}`);
        return null;
      }
    }),
  );

  const articles = payload?.articles ?? [];
  let spare = 0;
  const stories = config.desk.slots
    .map((slot, i) => written[i]?.story ?? (articles[spare] ? fallbackStory(articles[spare++], slot) : null))
    .filter(Boolean);

  return {
    mode: written.every(Boolean) ? "model" : "partial",
    model: written.find(Boolean)?.model ?? null,
    stories,
    briefs: (plan.briefs ?? [])
      .filter((b) => byId.has(b.candidate))
      .map((b) => ({
        kicker: printable(b.kicker),
        text: smarten(printable(b.text)),
        outlet: byId.get(b.candidate).outlet,
      })),
    watch: (plan.watch ?? []).map((w) => ({ when: printable(w.when), what: smarten(printable(w.what)) })),
    candidates: candidates.length,
  };
}
