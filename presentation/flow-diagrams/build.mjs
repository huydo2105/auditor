// Usage: node build.mjs            -> out/<id>.svg, out/<id>.png, out/<id>.excalidraw
//        node build.mjs --frames   -> also out/frames/<id>/step-XX.png (one PNG per reveal step, for the GIF)
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { teamDiagram, researcherDiagram } from "./diagrams.mjs";
import { renderSvg, toExcalidraw } from "./lib.mjs";

const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");

const OUT = new URL("./out/", import.meta.url);
mkdirSync(OUT, { recursive: true });
const frames = process.argv.includes("--frames");

// Reuse an already-installed Chromium if Playwright's pinned build is missing (set CHROME_PATH to override).
const fallback = `${process.env.LOCALAPPDATA}/ms-playwright/chromium-1234/chrome-win64/chrome.exe`;
let browser;
try { browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}); }
catch { browser = await chromium.launch({ executablePath: fallback }); }
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function png(svg, file, d) {
  await page.setViewportSize({ width: d.width, height: d.height });
  await page.setContent(`<html><body style="margin:0">${svg}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: d.width, height: d.height } });
}

for (const d of [teamDiagram(), researcherDiagram()]) {
  const svg = renderSvg(d);
  writeFileSync(new URL(`${d.id}.svg`, OUT), svg);
  writeFileSync(new URL(`${d.id}.excalidraw`, OUT), JSON.stringify(toExcalidraw(d), null, 1));
  await png(svg, fileURLToPath(new URL(`${d.id}.png`, OUT)), d);
  console.log(`built ${d.id}: ${d.items.length} elements, steps 0..${d.maxStep}`);
  if (frames) {
    const dir = new URL(`frames/${d.id}/`, OUT);
    mkdirSync(dir, { recursive: true });
    for (let s = 0; s <= d.maxStep; s++) {
      await png(renderSvg(d, { uptoStep: s }), fileURLToPath(new URL(`step-${String(s).padStart(2, "0")}.png`, dir)), d);
    }
  }
}
await browser.close();
