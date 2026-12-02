// Renders a deterministic step-by-step animation of each diagram to PNG frames,
// then make_gif.py assembles them. Usage: node animate.mjs [team-flow|researcher-flow] [--fps 15]
//
// Choreography (per step): cards fade + rise in one after another, arrows draw along their
// path, the active step glows softly while finished steps dim a little. After step 9 the whole
// diagram returns to full strength and holds, then the cards fade out so the GIF loops onto
// the empty lanes (step 0 stays visible the whole time, so the loop seam is invisible).
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { teamDiagram, researcherDiagram } from "./diagrams.mjs";
import { renderSvg } from "./lib.mjs";

const require = createRequire(new URL("../../package.json", import.meta.url));
const { chromium } = require("playwright");

const args = process.argv.slice(2);
const fps = Number(args[args.indexOf("--fps") + 1]) || 15;
const only = args.find(a => !a.startsWith("--") && isNaN(Number(a)));
const diagrams = [teamDiagram(), researcherDiagram()].filter(d => !only || d.id === only);

const TIMING = {
  intro: 0.6,        // lanes already visible; short pause before step 1
  card: 0.42,        // fade + rise duration
  arrow: 0.5,        // path draw duration
  stagger: 0.24,     // gap between consecutive items in a step
  dwell: 1.15,       // pause after a step finishes
  finalHold: 3.2,    // everything visible at full strength
  fadeOut: 0.7,
  restBeforeLoop: 0.35,
  dim: 0.45,         // opacity of finished steps while a new step plays
};

// Runs inside the page: builds the timeline and exposes window.setT(t).
function installAnimator(T) {
  const svg = document.querySelector("svg");
  const NS = "http://www.w3.org/2000/svg";
  const defs = document.createElementNS(NS, "defs");
  svg.prepend(defs);
  const items = [...svg.querySelectorAll("g.it")].filter(g => Number(g.dataset.step) > 0);
  const ease = x => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(1 - x, 3));
  const clamp = x => Math.max(0, Math.min(1, x));

  // arrows: reveal through a mask whose thick stroke grows along the arrow path
  items.forEach((g, i) => {
    if (g.dataset.kind !== "arrow") return;
    const pts = JSON.parse(g.dataset.pts);
    const mask = document.createElementNS(NS, "mask");
    mask.id = `m${i}`;
    mask.setAttribute("maskUnits", "userSpaceOnUse");
    mask.setAttribute("x", 0); mask.setAttribute("y", 0);
    mask.setAttribute("width", svg.viewBox.baseVal.width); mask.setAttribute("height", svg.viewBox.baseVal.height);
    const p = document.createElementNS(NS, "path");
    // extend a little past both ends so arrowheads are fully covered at the end
    p.setAttribute("d", "M" + pts.map(q => q.join(" ")).join(" L"));
    p.setAttribute("stroke", "white"); p.setAttribute("fill", "none");
    p.setAttribute("stroke-width", "96"); p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round");
    mask.appendChild(p); defs.appendChild(mask);
    const len = p.getTotalLength() + 60;
    p.setAttribute("stroke-dasharray", `${len} ${len}`);
    g._maskPath = p; g._len = len;
    g.setAttribute("mask", `url(#m${i})`);
  });

  // schedule
  const steps = [...new Set(items.map(g => Number(g.dataset.step)))].sort((a, b) => a - b);
  let t = T.intro;
  const stepWindow = {};
  for (const s of steps) {
    const start = t;
    for (const g of items.filter(g => Number(g.dataset.step) === s)) {
      g._start = t;
      g._dur = g.dataset.kind === "arrow" ? T.arrow : T.card;
      t += g.dataset.kind === "arrow" ? T.arrow * 0.8 : T.stagger;
    }
    const end = Math.max(...items.filter(g => Number(g.dataset.step) === s).map(g => g._start + g._dur));
    t = end + T.dwell;
    stepWindow[s] = { start, end: t };
  }
  const allIn = t;
  const outStart = allIn + T.finalHold;
  const total = outStart + T.fadeOut + T.restBeforeLoop;

  for (const g of items) {
    g.style.transformBox = "fill-box";
    g.style.transformOrigin = "center";
  }

  window.__total = total;
  window.setT = now => {
    const fadeOut = clamp((now - outStart) / T.fadeOut);
    const finale = clamp((now - allIn) / 0.5);                       // un-dim everything at the end
    const active = steps.find(s => now >= stepWindow[s].start && now < stepWindow[s].end);
    for (const g of items) {
      const s = Number(g.dataset.step);
      const p = ease((now - g._start) / g._dur);
      // dim finished steps while another step is playing
      let dim = 1;
      if (now >= allIn) {
        dim = s < steps.at(-1) ? T.dim + (1 - T.dim) * finale : 1;   // everything back to full strength
      } else if (active !== undefined && s < active) {
        const since = s === active - 1 ? clamp((now - stepWindow[active].start) / 0.35) : 1;
        dim = 1 - (1 - T.dim) * since;
      }
      const vis = (g.dataset.kind === "arrow" ? (p > 0 ? 1 : 0) : p) * dim * (1 - ease(fadeOut));
      g.style.opacity = vis.toFixed(3);
      if (g.dataset.kind === "arrow") {
        g._maskPath.setAttribute("stroke-dashoffset", (g._len * (1 - p)).toFixed(1));
      } else {
        const rise = (1 - p) * 16, sc = 0.965 + 0.035 * p;
        g.style.transform = `translateY(${rise.toFixed(2)}px) scale(${sc.toFixed(4)})`;
      }
      // soft glow on the active step's cards
      const glow = s === active && g.dataset.kind === "card" ? clamp((now - g._start) / 0.4) * (1 - clamp((now - (stepWindow[s].end - 0.45)) / 0.45)) : 0;
      g.style.filter = glow > 0.01 ? `drop-shadow(0 0 ${(10 * glow).toFixed(1)}px rgba(250, 176, 5, ${(0.85 * glow).toFixed(2)}))` : "none";
    }
  };
}

const fallback = `${process.env.LOCALAPPDATA}/ms-playwright/chromium-1234/chrome-win64/chrome.exe`;
let browser;
try { browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}); }
catch { browser = await chromium.launch({ executablePath: fallback }); }
const page = await browser.newPage({ deviceScaleFactor: 1 });

for (const d of diagrams) {
  const dir = new URL(`./out/frames/${d.id}/`, import.meta.url);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  await page.setViewportSize({ width: d.width, height: d.height });
  await page.setContent(`<html><body style="margin:0;background:#fff">${renderSvg(d)}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(installAnimator, TIMING);
  const total = await page.evaluate(() => window.__total);
  const n = Math.ceil(total * fps);
  for (let f = 0; f < n; f++) {
    await page.evaluate(t => window.setT(t), f / fps);
    await page.screenshot({ path: fileURLToPath(new URL(`f${String(f).padStart(4, "0")}.png`, dir)), clip: { x: 0, y: 0, width: d.width, height: d.height } });
  }
  console.log(`${d.id}: ${n} frames @ ${fps}fps (${total.toFixed(1)}s)`);
}
await browser.close();
