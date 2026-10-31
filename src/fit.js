// Runs inside the page, after the fonts load and before printing. Each
// [data-fit] region is a fixed box on the page; content is set longer than the
// box on purpose and cut back here until it fits, so columns end full:
//   1. [data-max-lines] headlines step down in size until they wrap short enough
//   2. [data-fit-width] text shrinks to its cell (the nameplate)
//   3. a [data-trim] body that overflows itself loses sentences
//   4. a region that still overflows drops [data-drop] items (highest first),
//      then whole [data-drop-group] sections, then trims its bodies
(function () {
  const SENTENCE = /(?<=[.!?…][”’")\]]?)\s+(?=[“‘"(\[]?[A-Z0-9])/;

  // Regions overflow downward. Multi-column bodies overflow sideways, into
  // columns past the last one, and one-line strips overflow sideways too.
  function over(el) {
    const down = el.scrollHeight - el.clientHeight > 1;
    const across = el.scrollWidth - el.clientWidth > 1;
    if (el.dataset.fit === "x") return across;
    if (el.dataset.trim) return down || across;
    return down;
  }

  function px(el, prop) {
    return parseFloat(getComputedStyle(el)[prop]);
  }

  function capLines(el) {
    const max = Number(el.dataset.maxLines);
    const min = Number(el.dataset.minSize || 10) * (96 / 72);
    let size = px(el, "fontSize");
    const lines = () => Math.round(el.getBoundingClientRect().height / px(el, "lineHeight"));
    while (lines() > max && size > min) {
      size -= 0.5;
      el.style.fontSize = `${size}px`;
    }
  }

  function fitWidth(el) {
    const cell = el.parentElement;
    let size = px(el, "fontSize");
    while (el.getBoundingClientRect().width > cell.clientWidth && size > 18) {
      size -= 0.5;
      el.style.fontSize = `${size}px`;
    }
  }

  // Text as sentences, with soft hyphens intact so hyphenation survives a trim.
  function sentences(p) {
    return p.textContent.split(SENTENCE);
  }

  function trimmable(body) {
    const ps = body.querySelectorAll("p");
    if (!ps.length) return false;
    return ps.length > 1 || sentences(ps[0]).length > 1;
  }

  // "middle" bodies were written so any paragraph but the last can be cut, so
  // they lose the end of the penultimate paragraph first and keep their close.
  // "tail" bodies are cut from the end like an ordinary column.
  function trimOnce(body) {
    const ps = [...body.querySelectorAll("p")];
    const middle = body.dataset.trimMode === "middle" && ps.length > 2;
    const p = middle ? ps[ps.length - 2] : ps[ps.length - 1];
    const parts = sentences(p);
    if (parts.length <= 1) {
      p.remove();
    } else {
      p.textContent = parts.slice(0, -1).join(" ");
    }
    body.dataset.trimmed = String(Number(body.dataset.trimmed || 0) + 1);
  }

  function fitRegion(region, report) {
    const bodies = [...region.querySelectorAll("[data-trim]")];
    const any = () => over(region) || bodies.some(over);
    const removed = [];
    const take = (el) => {
      removed.push({ el, parent: el.parentNode, next: el.nextSibling });
      el.remove();
    };
    let guard = 0;
    while (any() && guard++ < 600) {
      const self = bodies.find((b) => over(b) && trimmable(b));
      if (self) {
        trimOnce(self);
        continue;
      }
      const drops = [...region.querySelectorAll("[data-drop]")];
      if (drops.length) {
        const worst = drops.reduce((a, b) => (Number(b.dataset.drop) >= Number(a.dataset.drop) ? b : a));
        take(worst);
        report.dropped++;
        continue;
      }
      const groups = [...region.querySelectorAll("[data-drop-group]")];
      if (groups.length > 1) {
        const worst = groups.reduce((a, b) =>
          Number(b.dataset.dropGroup) >= Number(a.dataset.dropGroup) ? b : a,
        );
        worst.remove();
        report.groups++;
        continue;
      }
      const ranked = bodies
        .filter(trimmable)
        .sort((a, b) => Number(b.dataset.trim) - Number(a.dataset.trim));
      if (ranked.length) {
        trimOnce(ranked[0]);
        continue;
      }
      // A body down to one sentence that still cannot fit is better gone
      // than printed cut through the middle of a line.
      const stuck = bodies.find((b) => over(b) && b.style.display !== "none");
      if (!stuck) break;
      stuck.style.display = "none";
    }
    // Dropping a whole section can free more room than the cut needed. Put
    // items back, most important first, wherever their list survived.
    if (!any()) {
      for (const { el, parent, next } of removed.reverse()) {
        if (!parent.isConnected) continue;
        parent.insertBefore(el, next && next.parentNode === parent ? next : null);
        if (any()) el.remove();
        else report.dropped--;
      }
    }
    if (any()) report.overflowing.push(region.className);
  }

  window.fitGazette = function fitGazette() {
    const report = { dropped: 0, groups: 0, trimmed: {}, overflowing: [] };
    document.querySelectorAll("[data-fit-width]").forEach(fitWidth);
    document.querySelectorAll("[data-max-lines]").forEach(capLines);
    document.querySelectorAll("[data-fit]").forEach((region) => fitRegion(region, report));
    document.querySelectorAll("[data-trim]").forEach((b, i) => {
      const words = b.textContent.split(/\s+/).filter(Boolean).length;
      report.trimmed[`${(b.closest("article, aside")?.className || "region").split(" ").join(".")}#${i}`] = {
        sentencesCut: Number(b.dataset.trimmed || 0),
        wordsPrinted: words,
      };
    });
    return report;
  };

  // Fit on open too, so the .html preview looks like the print.
  // Faces load lazily, on first use, so fonts.ready can resolve before any of
  // them has; load every face explicitly or the fit measures fallback glyphs.
  // Then wait for a laid-out headline to have height, which is the thing the
  // fit actually measures.
  function laidOut() {
    return new Promise((resolve) => {
      const started = performance.now();
      (function poll() {
        const probe = document.querySelector(".headline, .nameplate");
        if (!probe || probe.getBoundingClientRect().height > 0 || performance.now() - started > 15000) {
          resolve();
        } else {
          requestAnimationFrame(poll);
        }
      })();
    });
  }

  Promise.all([...document.fonts].map((f) => f.load().catch(() => null)))
    .then(() => document.fonts.ready)
    .then(laidOut)
    .then(() => {
      if (!window.__gazetteFitted) {
        window.__gazetteFitted = true;
        window.__fitReport = window.fitGazette();
      }
    });
})();
