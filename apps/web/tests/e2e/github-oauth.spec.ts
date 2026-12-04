import { generateKeyPairSync } from "node:crypto";
import { expect, test } from "@playwright/test";
import { AccountAddress, buildBasicAccountSigner, signMessage } from "@concordium/web-sdk";
import { createApiServer } from "../../../api/server.mjs";
import { createGitHubOAuth } from "../../../api/github-oauth.mjs";
import { fakeGitHub } from "../../../api/github-fake.mjs";

test.use({ viewport: { width: 1280, height: 900 } });

function makeWalletIdentity(byte: number) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pub = publicKey.export({ format: "der", type: "spki" });
  const priv = privateKey.export({ format: "der", type: "pkcs8" });
  const address = AccountAddress.fromBuffer(new Uint8Array(32).fill(byte).buffer);
  return {
    account: address.address,
    sign: (message: string) => signMessage(address, message, buildBasicAccountSigner(priv.subarray(priv.length - 32).toString("hex"))),
    accountInfo: { accountAddress: address, accountThreshold: 1, accountCredentials: { 0: { value: { contents: {
      credentialPublicKeys: { keys: { 0: { verifyKey: pub.subarray(pub.length - 32).toString("hex"), schemeId: "Ed25519" } }, threshold: 1 },
    } } } } },
  };
}

test("team connects GitHub, sees only repos they administer, and pins a commit (Issue #70)", async ({ browser, baseURL }, testInfo) => {
  const pageOrigin = new URL(baseURL ?? "http://127.0.0.1:3100").origin;
  test.setTimeout(120_000);
  const team = makeWalletIdentity(0x81);
  const gh = fakeGitHub();
  const githubOAuth = createGitHubOAuth({ clientId: "Iv1.e2eclientid", clientSecret: "e2e-client-secret-0123456789",
    redirectUri: `${pageOrigin}/teams/github/callback`, fetchImpl: gh.fetchImpl });
  const server = createApiServer({
    token: "e2e-github-operator-token-thirty-two-chars-001",
    teamAccounts: [team.account],
    allowedOrigins: [pageOrigin],
    lookupAccountInfo: async (account: string) => (account === team.account ? team.accountInfo : null),
    githubOAuth,
  } as unknown as Parameters<typeof createApiServer>[0]);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const apiOrigin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.exposeFunction("__e2eSign", (message: string) => team.sign(message));
    await page.addInitScript((account: string) => {
      (window as unknown as Record<string, unknown>).concordium = {
        requestAccounts: async () => [account],
        signMessage: async (_a: string, message: string) => (window as unknown as { __e2eSign: (m: string) => Promise<unknown> }).__e2eSign(message),
      };
    }, team.account);
    // Browser /v1 calls go to the in-process API (same as the production Next proxy would).
    await context.route("**/v1/**", async route => {
      const request = route.request();
      const url = new URL(request.url());
      const cookies = await context.cookies(pageOrigin);
      const headers: Record<string, string> = { origin: pageOrigin };
      if (cookies.length) headers.cookie = cookies.map(cookie => `${cookie.name}=${cookie.value}`).join("; ");
      for (const name of ["content-type", "x-auditor-csrf"]) { const value = request.headers()[name]; if (value) headers[name] = value; }
      const upstream = await fetch(`${apiOrigin}${url.pathname}`, { method: request.method(), headers, body: request.postData() ?? undefined });
      const outHeaders: Record<string, string> = { "content-type": "application/json; charset=utf-8" };
      const setCookie = upstream.headers.get("set-cookie");
      if (setCookie) outHeaders["set-cookie"] = setCookie;
      return route.fulfill({ status: upstream.status, headers: outHeaders, body: await upstream.text() });
    });
    // Stand-in for github.com: the user approves, GitHub redirects back with code + the same state.
    let authorizeUrl: URL | null = null;
    await context.route("https://github.com/login/oauth/authorize**", route => {
      authorizeUrl = new URL(route.request().url());
      const back = `${pageOrigin}/teams/github/callback?code=${gh.validCode}&state=${authorizeUrl.searchParams.get("state")}`;
      return route.fulfill({ status: 302, headers: { location: back } });
    });

    await page.goto("/teams/new");
    await page.locator("#name").fill("Vault audit");
    // Not signed in yet: the picker signs in with Concordium on demand before starting OAuth.
    await page.getByRole("navigation", { name: "Draft sections" }).getByRole("button", { name: /Scope/ }).click();
    const picker = page.getByRole("region", { name: "GitHub repository source" });
    await expect(picker.getByRole("button", { name: "Connect GitHub" })).toBeVisible();
    await picker.screenshot({ path: testInfo.outputPath("01-connect-github.png") });

    await picker.getByRole("button", { name: "Connect GitHub" }).click();
    await page.waitForURL(/\/teams\/new\?github=connected/);
    expect(authorizeUrl!.searchParams.get("scope")).toBe("read:user");
    expect(authorizeUrl!.searchParams.get("code_challenge_method")).toBe("S256");

    await expect(page.getByText("Connected as @team-dev")).toBeVisible();
    const repoSelect = page.getByRole("combobox", { name: "Repository" });
    await expect(repoSelect.locator("option")).toHaveText(["Choose a repository", "team-dev/vault · admin"]);
    await repoSelect.selectOption("team-dev/vault");
    await page.getByRole("combobox", { name: "Commit to pin" }).selectOption(gh.SHA);
    await expect(page.locator("#sourceUrl")).toHaveValue("https://github.com/team-dev/vault");
    await expect(page.locator("#sourceRevision")).toHaveValue(gh.SHA);
    await expect(page.getByRole("status").filter({ hasText: "Pinned team-dev/vault@" })).toBeVisible();
    await page.getByRole("region", { name: "GitHub repository source" }).screenshot({ path: testInfo.outputPath("02-repo-commit-pinned.png") });
    await page.screenshot({ path: testInfo.outputPath("03-scope-step.png"), fullPage: false });

    // The draft typed before the GitHub redirect survived the round trip.
    await page.getByRole("navigation", { name: "Draft sections" }).getByRole("button", { name: /Project/ }).click();
    await expect(page.locator("#name")).toHaveValue("Vault audit");
    // The OAuth token never reached the browser.
    const status = await page.evaluate(async () => (await fetch("/v1/github/status")).text());
    expect(status).not.toContain(gh.token);
    await context.close();
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
