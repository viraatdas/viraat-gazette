# The Viraat Gazette

A two-page morning newspaper, printed at dawn. The front page and the top of
page two are the **World Desk**: geopolitics written fresh each morning from the
wires. The rest is what [churper](https://churper.viraat.dev) curated the day
before: the timeline, Hacker News, the city, money, culture, the pulse, the
day's idea and its long reads.

```
GitHub Action, first run after midnight Pacific (asked for every 2 hours,
               because GitHub starts scheduled runs hours late)
  └─ churper's payload from S3 (categorized-tweets.json)
  └─ World Desk (src/desk.mjs)
       · 18 publisher feeds (BBC, Al Jazeera, DW, FP, The Diplomat, War on
         the Rocks, Meduza, SCMP, ...) + churper's own world beat
       · one model pass plans the edition: 3 stories, 14 briefs, what to watch
       · each story is written from material fetched for it alone: the tagged
         wires, a Google News search, related items, a Wikipedia extract
  └─ weather for the ear (Open-Meteo)
  └─ HTML → headless Chromium → two US Letter pages (src/render.mjs, src/fit.js)
  └─ GitHub release edition-YYYY-MM-DD with the PDF

The computer by the printer, 7:00am
  └─ printer/print-gazette.sh: download today's PDF, lp it
```

Every edition is a release, so the archive is
[the releases page](https://github.com/viraatdas/viraat-gazette/releases), and
today's paper is always at
`https://github.com/viraatdas/viraat-gazette/releases/download/edition-<date>/viraat-gazette-<date>.pdf`.
The repo is public, so those PDFs are too.

## printing it

On the Mac (or Linux box) the printer is set up on:

```bash
curl -fsSL https://raw.githubusercontent.com/viraatdas/viraat-gazette/main/printer/install.sh | bash
```

That prints to the system default printer, double-sided, at 7:00 every morning.
Options: `--printer <name>` (from `lpstat -p`), `--time 06:30`, `--one-sided`
for printers without duplex (two sheets), `--uninstall`. A Mac asleep at 7:00
prints when it wakes; the installer prints the `pmset` line that wakes it on
its own. Settings live in `~/.viraat-gazette/config` and the log in
`~/.viraat-gazette/print.log`.

Print today's edition right now: `bash ~/.viraat-gazette/print-gazette.sh --force`.

## tuning the World Desk

Everything editorial is in `gazette.config.json` under `desk`:

| key | what it changes |
| --- | --- |
| `beat` | what counts as the story: the planner chooses only within it |
| `prefer` | tie-breakers: regions, angles, second-order effects |
| `avoid` | what never makes the paper |
| `voice` | how the pieces read |
| `slots` | how many stories and how long; `words` is what the column holds |
| `briefs` | how many one-liners the rail is offered (the page keeps what fits) |
| `model`, `fallbackModels` | any OpenRouter model id |
| `feeds` (top level) | the wires the desk reads |

The `words` in `slots` are measured, not chosen: they are what each box on the
page holds at the current type size. Longer pieces get cut from the
penultimate paragraph back so they keep their ending. Change the layout and
re-measure: build once, then read the `words printed` lines in the log.

Without a model (no `OPENROUTER_API_KEY`, or every model failing) the desk
prints churper's own long reads in those slots instead, and says so in the
fine print.

## building locally

```bash
npm install
npx playwright install chromium
aws s3 cp s3://churper-tweets/categorized-tweets.json data/categorized-tweets.json
OPENROUTER_API_KEY=... node src/build.mjs --previews
open out/viraat-gazette-*.pdf
```

`--render-only` re-renders the saved `out/edition-<date>.json` without calling
any model, which is the loop for layout work. `--no-llm` builds the whole thing
with the fallback desk. `--date YYYY-MM-DD` names the edition.

The layout is two fixed pages and every list on them is deliberately longer
than its box. `src/fit.js` runs in the page before printing and cuts each
region back until it fits: headlines step down in size, briefs and list items
drop from the bottom of their priority order, stories lose sentences, and
anything dropped is put back if a later cut freed the room.

## secrets

| secret | for |
| --- | --- |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | read-only access to `churper-tweets/categorized-tweets.json` (IAM user `viraat-gazette-reader`) |
| `OPENROUTER_API_KEY` | the World Desk |

Fonts are vendored under `fonts/` (SIL Open Font License): UnifrakturMaguntia
for the nameplate, Newsreader for text and headlines, Libre Franklin for labels.
