/** Capture the actual landing diagrams as staged GIFs. Run with the web dev server on port 3000. */
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { fileURLToPath } from "node:url";

const output = new URL("../apps/web/public/landing/", import.meta.url);
const workflowOutput = new URL("../apps/web/public/workflows/", import.meta.url);
const evidenceOutput = new URL("../docs/evidence/pr-88/", import.meta.url);
for (const name of ["researcher", "team"]) {
  const gif = fileURLToPath(new URL(`${name}-workflow.gif`, workflowOutput));
  const poster = fileURLToPath(new URL(`${name}-workflow.png`, workflowOutput));
  await sharp(gif, { page: 205 }).png().toFile(poster);
}
const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce", deviceScaleFactor: 1, javaScriptEnabled: false });
    await page.goto(process.env.AUDITOR_WEB_ORIGIN ?? "http://127.0.0.1:3000/", { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.locator('[data-diagram="dossier"]').waitFor();
    await page.evaluate(() => document.fonts.ready);

    for (const name of ["paths", "dossier"]) {
      const plate = page.locator(`[data-diagram="${name}"]`);
      await plate.scrollIntoViewIfNeeded();
      const lastStep = name === "paths" ? 5 : 7;
      const frames = [];
      const delays = [];

      async function frame(step, opacity, delay) {
        await plate.locator("[data-plate-step]").evaluateAll((elements, state) => {
          for (const element of elements) {
            const number = Number(element.getAttribute("data-plate-step"));
            element.style.opacity = number < state.step ? "1" : number === state.step ? String(state.opacity) : "0";
          }
        }, { step, opacity });
        frames.push(await plate.screenshot({ animations: "disabled" }));
        delays.push(delay);
      }

      await frame(0, 0, 500);
      for (let step = 1; step <= lastStep; step++) {
        await frame(step, 0.5, 120);
        await frame(step, 1, step === lastStep ? 2400 : 800);
      }
      const suffix = width === 390 ? "-mobile" : "";
      const gif = fileURLToPath(new URL(`${name}-steps${suffix}.gif`, output));
      const png = fileURLToPath(new URL(`${name}-steps${suffix}.png`, output));
      const result = await sharp(frames, { join: { animated: true } })
        .gif({ delay: delays, loop: 0, colours: 128, dither: 0, effort: 8 })
        .toFile(gif);
      await sharp(frames.at(-1)).png().toFile(png);
      console.log(`${name}${suffix}: ${result.width}x${result.pageHeight}, ${result.pages} frames, ${result.size} bytes`);
      await plate.locator("[data-plate-step]").evaluateAll(elements => elements.forEach(element => { element.style.opacity = ""; }));
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    const screenshot = await page.screenshot({ animations: "disabled" });
    await sharp(screenshot).webp({ quality: 86 }).toFile(fileURLToPath(new URL(`08-landing-${width}.webp`, evidenceOutput)));
    await page.evaluate(() => {
      const title = document.getElementById("workflow-title");
      if (title) window.scrollTo(0, title.getBoundingClientRect().top + window.scrollY - 110);
    });
    const workflowScreenshot = await page.screenshot({ animations: "disabled" });
    await sharp(workflowScreenshot).webp({ quality: 86 }).toFile(fileURLToPath(new URL(`09-workflows-${width}.webp`, evidenceOutput)));
    await page.close();
  }
} finally {
  await browser.close();
}
