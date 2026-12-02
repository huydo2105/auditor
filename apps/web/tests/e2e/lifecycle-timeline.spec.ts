import { createHash, generateKeyPairSync } from "node:crypto";
import { expect, test, type BrowserContext } from "@playwright/test";
import { AccountAddress, buildBasicAccountSigner, signMessage } from "@concordium/web-sdk";
import { createApiServer } from "../../../api/server.mjs";

test.use({ viewport: { width: 1280, height: 1000 } });

const REPO = "https://github.com/huydo2105/veripoc-vulnerable-contracts";
const COMMIT = "361349bae6c0b77bcdd7f66c2504063bbdab40a4";
const POC = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "forge-std/Test.sol";
contract ReentrancyVaultTest is Test { function testExploit() public {} }
`;

function identity(byte: number) {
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

async function login(apiOrigin: string, pageOrigin: string, who: ReturnType<typeof identity>) {
  const challenge = await (await fetch(`${apiOrigin}/v1/auth/concordium/challenge`, { method: "POST",
    headers: { origin: pageOrigin, "content-type": "application/json" }, body: JSON.stringify({ account: who.account }) })).json();
  const verified = await fetch(`${apiOrigin}/v1/auth/concordium/verify`, { method: "POST", headers: { origin: pageOrigin, "content-type": "application/json" },
    body: JSON.stringify({ account: who.account, challengeId: challenge.challengeId, signature: await who.sign(challenge.message) }) });
  return { cookie: verified.headers.get("set-cookie")!.split(";")[0], csrf: (await verified.json()).csrfToken as string };
}

async function forwardApi(context: BrowserContext, pageOrigin: string, apiOrigin: string) {
  await context.route("**/v1/**", async route => {
    const request = route.request();
    const cookies = await context.cookies(pageOrigin);
    const headers: Record<string, string> = { origin: pageOrigin };
    if (cookies.length) headers.cookie = cookies.map(cookie => `${cookie.name}=${cookie.value}`).join("; ");
    for (const name of ["content-type", "x-auditor-csrf", "idempotency-key"]) { const value = request.headers()[name]; if (value) headers[name] = value; }
    const upstream = await fetch(`${apiOrigin}${new URL(request.url()).pathname}`, { method: request.method(), headers, body: request.postData() ?? undefined });
    return route.fulfill({ status: upstream.status, headers: { "content-type": "application/json" }, body: await upstream.text() });
  });
}

test("finding timeline shows each Concordium step honestly and the owner can retry a failed anchor (Issue #72)", async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const pageOrigin = new URL(baseURL ?? "http://127.0.0.1:3100").origin;
  const team = identity(0xa1);
  const researcher = identity(0xa2);
  let nodeDown = false;
  const server = createApiServer({
    token: "e2e-timeline-operator-token-thirty-two-chars-001",
    teamAccounts: [team.account],
    allowedOrigins: [pageOrigin],
    lookupAccountInfo: async (account: string) => (account === team.account ? team.accountInfo : account === researcher.account ? researcher.accountInfo : null),
    executeArbitrary: async ({ programId, submissionId, sourceUrl, sourceRevision, pocFileName, pocSource, testContract }: Record<string, string>) => ({
      status: "reproduced", reason: "exploit oracle verified", exitCode: 0, output: "[PASS]", errorOutput: "",
      receipt: { version: 1, kind: "arbitrary-poc-v1", programId, submissionId, sourceUrl, repoCommitSha: sourceRevision, testContract, pocFileName,
        pocSha256: createHash("sha256").update(pocSource).digest("hex"), status: "reproduced", receiptHash: "2".repeat(64) },
    }),
    anchorService: {
      isConfigured: () => true,
      anchorReceipt: async () => ({ anchored: false }),
      // Mocked chain: deterministic tx hash per payload; the node is "down" while the triage step is sent.
      anchorRegisterData: async (encoded: string) => {
        if (nodeDown) throw new Error("Concordium node unavailable");
        const txHash = createHash("sha256").update(`tx:${encoded}`).digest("hex");
        return { anchored: true, txHash, explorerUrl: `https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=${txHash}`, anchoredAt: new Date().toISOString() };
      },
    },
  } as unknown as Parameters<typeof createApiServer>[0]);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const apiOrigin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const teamCreds = await login(apiOrigin, pageOrigin, team);
    const teamHeaders = { origin: pageOrigin, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json" };
    const { program } = await (await fetch(`${apiOrigin}/v1/programs`, { method: "POST", headers: teamHeaders,
      body: JSON.stringify({ name: "Reentrancy Vault", sourceUrl: REPO, sourceRevision: COMMIT, chain: "evm-testnet", confidentiality: "members-only",
        visibility: "private", contact: "", docsUrl: "", agentContext: "", rewardCurrency: "USD",
        rewardTiers: ["critical", "high", "medium", "low", "informational"].map(severity => ({ severity, min: 0, max: 0 })), references: [],
        permittedTargets: ["contracts/ReentrancyVault.sol"], rules: "Offline Foundry tests only.", exclusions: "Nothing else.", runLimit: 3,
        invitedResearcherAccounts: [researcher.account], invitedAgentBadges: [] }) })).json();
    const rCreds = await login(apiOrigin, pageOrigin, researcher);
    const rHeaders = { origin: pageOrigin, cookie: rCreds.cookie, "x-auditor-csrf": rCreds.csrf, "content-type": "application/json" };
    const sub = await (await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions`, { method: "POST", headers: { ...rHeaders, "idempotency-key": "tl-sub-1" },
      body: JSON.stringify({ targetRevision: COMMIT, pocFileName: "ReentrancyVaultTest.t.sol", pocSource: POC, report: {
        title: "Reentrancy drain in withdraw", location: "contracts/ReentrancyVault.sol#withdraw", rootCause: "External call before state update.",
        impact: "Attacker drains vault ETH.", invariant: "Vault ETH >= sum of balances.", reproduction: "forge test --match-contract ReentrancyVaultTest" } }) })).json();
    await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/jobs`, { method: "POST", headers: { ...rHeaders, "idempotency-key": "tl-job-1" },
      body: JSON.stringify({ artifactFormat: "arbitrary-poc-v1", testContract: "ReentrancyVaultTest" }) });
    const anchorsOf = async () => (await (await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/anchors`, { headers: { cookie: teamCreds.cookie } })).json());
    await expect.poll(async () => (await anchorsOf()).finding.filter((entry: { status: string }) => entry.status === "anchored").length).toBe(2);
    nodeDown = true;
    await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/triage`, { method: "POST", headers: teamHeaders,
      body: JSON.stringify({ decision: "accept", rationale: "Reproduced against the pinned commit." }) });
    await expect.poll(async () => (await anchorsOf()).finding.find((entry: { kind: string }) => entry.kind === "triage")?.status).toBe("failed");
    nodeDown = false;

    const context = await browser.newContext();
    await context.addCookies([{ name: teamCreds.cookie.split("=")[0], value: teamCreds.cookie.split("=")[1], url: pageOrigin, httpOnly: true, sameSite: "Lax" }]);
    await forwardApi(context, pageOrigin, apiOrigin);
    const page = await context.newPage();
    await page.goto("/inbox");
    await page.getByRole("button", { name: /Reentrancy drain in withdraw/ }).first().click();
    const timeline = page.getByRole("list", { name: "Concordium lifecycle record" });
    await expect(timeline.locator("li")).toHaveCount(5);
    await expect(page.getByText("Every step links to the previous one")).toBeVisible();
    for (const kind of ["scope", "sub", "rcpt"]) {
      const step = timeline.locator(`li[data-kind="${kind}"]`);
      await expect(step).toContainText("Anchored on Concordium Testnet");
      await expect(step.getByRole("link", { name: /tx [0-9a-f]{10}/ })).toHaveAttribute("href", /testnet\.ccdscan\.io/);
    }
    await expect(timeline.locator('li[data-kind="rcpt"]')).toContainText("Verification receipt recorded");
    const triage = timeline.locator('li[data-kind="triage"]');
    await expect(triage).toContainText("Anchoring failed");
    await expect(triage.getByRole("link")).toHaveCount(0);
    await expect(timeline.locator('li[data-kind="retest"]')).toContainText("Not yet");
    const section = page.locator("section.lifecycle");
    await section.screenshot({ path: testInfo.outputPath("01-timeline-with-failed-step.png") });

    const retryResponse = page.waitForResponse(response => response.url().endsWith("/anchors/retry"));
    await section.getByRole("button", { name: "Retry anchoring" }).click();
    expect((await retryResponse).status()).toBe(202);
    await expect(triage).toContainText("Anchored on Concordium Testnet");
    await expect(triage.getByRole("link", { name: /tx [0-9a-f]{10}/ })).toBeVisible();
    await expect(section.getByRole("button", { name: "Retry anchoring" })).toHaveCount(0);
    await section.screenshot({ path: testInfo.outputPath("02-timeline-after-retry.png") });
    await context.close();

    // The researcher sees the same record but cannot trigger anchoring.
    const rContext = await browser.newContext();
    await rContext.addCookies([{ name: rCreds.cookie.split("=")[0], value: rCreds.cookie.split("=")[1], url: pageOrigin, httpOnly: true, sameSite: "Lax" }]);
    await forwardApi(rContext, pageOrigin, apiOrigin);
    const rPage = await rContext.newPage();
    await rPage.goto("/inbox");
    await rPage.getByRole("button", { name: /Reentrancy drain in withdraw/ }).first().click();
    await expect(rPage.getByRole("list", { name: "Concordium lifecycle record" }).locator("li")).toHaveCount(5);
    await expect(rPage.getByRole("button", { name: "Retry anchoring" })).toHaveCount(0);
    // Mobile: the timeline fits a 390px viewport without horizontal scrolling.
    await rPage.setViewportSize({ width: 390, height: 844 });
    expect(await rPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await rPage.locator("section.lifecycle").screenshot({ path: testInfo.outputPath("03-timeline-mobile.png") });
    await rContext.close();
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
