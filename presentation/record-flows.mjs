import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, "videos");
const origin = process.env.AUDITOR_RECORD_ORIGIN ?? "http://127.0.0.1:3000";
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

async function caption(page, title, detail, milliseconds = 2700) {
  await page.evaluate(({ title, detail }) => {
    document.getElementById("auditor-record-caption")?.remove();
    const box = document.createElement("div");
    box.id = "auditor-record-caption";
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:fixed;z-index:2147483647;left:28px;right:28px;bottom:22px;max-width:780px;padding:18px 22px;background:#17242b;color:white;border:2px solid #b5d7cf;border-radius:8px;box-shadow:0 6px 20px #0005;font:18px/1.35 Arial,sans-serif;pointer-events:none";
    box.innerHTML = `<strong style="display:block;font-size:23px;margin-bottom:4px"></strong><span></span><small style="display:block;margin-top:8px;opacity:.75;font-size:13px">Auditor local UI walkthrough · 5 Dec 2026 · no wallet or live transaction</small>`;
    box.querySelector("strong").textContent = title;
    box.querySelector("span").textContent = detail;
    document.body.append(box);
  }, { title, detail });
  await page.waitForTimeout(milliseconds);
}

async function visit(page, route, title, detail, milliseconds) {
  await page.goto(new URL(route, origin).href, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.locator("h1").first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(500);
  await caption(page, title, detail, milliseconds);
}

async function record(name, steps) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    recordVideo: { dir: output, size: { width: 1280, height: 720 } },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await steps(page);
  const video = page.video();
  await page.close();
  await video.saveAs(path.join(output, name));
  await context.close();
  console.log(path.join(output, name));
}

try {
  await record("researcher-flow-2026-12-05.webm", async page => {
    await visit(page, "/", "Researcher journey", "Find an authorized program, review its scope, and prepare evidence for verification.");
    await visit(page, "/get-started", "1 · Find an opportunity", "The Demo Vault is a local practice fixture. Other listed programs are references with their own rules.");
    await page.getByText("Demo Vault Audit Program", { exact: false }).first().scrollIntoViewIfNeeded();
    await caption(page, "Demo Vault Audit Program", "This is the runnable local fixture used in the Auditor demo.", 2200);
    await visit(page, "/opportunities/demo-vault", "2 · Read the program", "Check instructions and scope before investigating a target.");
    await visit(page, "/submit-report", "3 · Prepare a finding", "The wizard covers scope, agent brief, finding draft, and verification.");
    await page.getByRole("button", { name: /Continue to agent brief/i }).click();
    await caption(page, "4 · Brief your own agent", "A researcher can use their own tools. Agent output remains a claim until Auditor verifies a PoC.");
    await page.getByRole("button", { name: /Draft a finding/i }).last().click();
    await caption(page, "5 · Draft the finding", "Describe the claim, affected code, preconditions, impact, and reproduction steps.", 2200);
    await page.getByRole("button", { name: "Skip draft" }).click();
    await caption(page, "6 · Verification is gated", "Vulnerable and patched fixture runs require authorized sign-in. No result is claimed in this clip.");
  });

  await record("defi-team-flow-2026-12-05.webm", async page => {
    await visit(page, "/", "DeFi team journey", "Define authorized scope, invite participants, and review private findings.");
    await visit(page, "/teams/new", "1 · Draft a program", "A team records the target, instructions, scope, exclusions, rewards, and agent setup.");
    await page.getByRole("navigation", { name: "Draft sections" }).getByRole("button", { name: /Scope/ }).click();
    await caption(page, "2 · Set the boundaries", "The scope and exclusions tell researchers which assets and tests are authorized.");
    await visit(page, "/opportunities/demo-vault", "3 · Shared program", "Both roles refer to the same Demo Vault scope in the local walkthrough.");
    await visit(page, "/inbox", "4 · Private inbox", "Authenticated teams review findings and receipts, make triage decisions, and retest a patch.");
    await caption(page, "Wallet sign-in required", "This capture ends at the public sign-in boundary. No team decision or payment was made.", 3200);
  });
} finally {
  await browser.close();
}
