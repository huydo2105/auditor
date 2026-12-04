import { expect, test } from "@playwright/test";

test.setTimeout(60_000);

test("landing diagrams show Concordium attribution and conditional x402 settlement", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1, name: /Find the vulnerability.*Verify the proof/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "Get started" })).toHaveAttribute("href", "/get-started");
  const paths = page.getByRole("img", { name: /registered Concordium agent identity/ });
  const dossier = page.getByRole("img", { name: /example private report dossier/i });
  for (const diagram of [paths, dossier]) {
    const logo = diagram.locator("img");
    await expect(logo).toHaveAttribute("src", "/brand/concordium-logo.svg");
    await expect.poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
  await expect(dossier.getByText("Concordium agent badge", { exact: true })).toBeVisible();
  await expect(dossier.getByText("x402 payment reward", { exact: true })).toBeVisible();
  await expect(dossier.getByText("Human-approved settlement where configured")).toBeVisible();
  await expect(page.getByRole("link", { name: /Explore the workflow|Open PoC verifier|I want to audit|I have a smart contract to audit/i })).toHaveCount(0);
});

test("landing Get started opens opportunities", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "Get started" }).click();
  await expect(page).toHaveURL(/\/get-started$/);
  await expect(page.getByRole("heading", { name: /opportunities/i }).first()).toBeVisible();
});

for (const width of [1440, 390, 320]) {
  test(`workflow tabs show the existing figures at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 840 });
    const posts: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") posts.push(request.url());
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const tabs = page.getByRole("tablist", { name: "Workflow by role" });
    const researcher = tabs.getByRole("tab", { name: "Researcher flow" });
    const team = tabs.getByRole("tab", { name: "DeFi team flow" });
    const suffix = ".png";
    await expect(researcher).toHaveAttribute("aria-selected", "true");
    const researcherImage = page.getByRole("tabpanel", { name: "Researcher flow" }).getByRole("img");
    await researcherImage.scrollIntoViewIfNeeded();
    await expect(page.locator("#how-it-works [data-story-reveal]")).toHaveClass(/revealed/);
    await researcherImage.evaluate((image: HTMLImageElement) => image.decode());
    await expect.poll(() => researcherImage.evaluate((image: HTMLImageElement, ending) => image.currentSrc.endsWith(ending), `researcher-workflow${suffix}`)).toBe(true);
    await expect.poll(() => researcherImage.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await researcher.focus();
    await researcher.press("ArrowRight");
    await expect(team).toBeFocused();
    await expect(team).toHaveAttribute("aria-selected", "true");
    await expect(researcherImage).toBeHidden();
    const teamImage = page.getByRole("tabpanel", { name: "DeFi team flow" }).getByRole("img");
    await teamImage.evaluate((image: HTMLImageElement) => image.decode());
    await expect.poll(() => teamImage.evaluate((image: HTMLImageElement, ending) => image.currentSrc.endsWith(ending), `team-workflow${suffix}`)).toBe(true);
    await expect.poll(() => teamImage.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await researcher.click();
    await expect(researcher).toHaveAttribute("aria-selected", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    for (const diagram of await page.locator("[data-diagram]").all()) {
      expect(await diagram.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);
    }
    expect(posts).toEqual([]);
  });
}

test("both current workflow figures remain visible without JavaScript", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false, reducedMotion: "reduce" });
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Researcher flow" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "DeFi team flow" })).toBeVisible();
    await expect(page.locator('[role="tabpanel"] img').filter({ visible: true })).toHaveCount(2);
  } finally {
    await page.close();
  }
});

test("landing diagrams start their step GIFs when scrolled into view", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  for (const name of ["paths", "dossier"] as const) {
    const plate = page.locator(`[data-diagram="${name}"]`);
    await plate.scrollIntoViewIfNeeded();
    const image = plate.locator("picture img");
    await expect(image).toHaveAttribute("src", `/landing/${name}-steps.gif`);
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  }
});
