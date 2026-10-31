// HTML to PDF through headless Chromium. The page fits itself (src/fit.js)
// under print media before anything is captured, so the PDF and the PNG
// previews show the same cut.

import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

export async function printPdf(htmlPath, pdfPath, { previewPrefix } = {}) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    await page.emulateMedia({ media: "print" });
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
    await page.waitForFunction(() => window.__fitReport, null, { timeout: 30_000 });
    const report = await page.evaluate(() => window.__fitReport);

    await page.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true });

    const previews = [];
    if (previewPrefix) {
      const pages = await page.$$(".page");
      for (const [i, el] of pages.entries()) {
        const file = `${previewPrefix}-p${i + 1}.png`;
        await el.screenshot({ path: file });
        previews.push(file);
      }
    }

    const pdf = await readFile(pdfPath, "latin1");
    const pageCount = (pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    return { ...report, pageCount, previews };
  } finally {
    await browser.close();
  }
}
