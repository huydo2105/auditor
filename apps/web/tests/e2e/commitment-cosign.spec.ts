import { generateKeyPairSync } from "node:crypto";
import { expect, test, type BrowserContext } from "@playwright/test";
import { AccountAddress, buildBasicAccountSigner, signMessage } from "@concordium/web-sdk";
import { createApiServer } from "../../../api/server.mjs";

test.use({ viewport: { width: 1280, height: 900 } });

const REPO = "https://github.com/huydo2105/veripoc-vulnerable-contracts";
const COMMIT = "361349bae6c0b77bcdd7f66c2504063bbdab40a4";
const COSIGN_TX = "f4c7054dee5ceacf21294296746ef3957d3afa432edc3633e05fd6e9de24a99e";
const POC = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "forge-std/Test.sol";
contract ReentrancyVaultTest is Test { function testExploit() public {} }
`;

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

async function login(apiOrigin: string, pageOrigin: string, who: ReturnType<typeof makeWalletIdentity>) {
  const challenge = await (await fetch(`${apiOrigin}/v1/auth/concordium/challenge`, { method: "POST",
    headers: { origin: pageOrigin, "content-type": "application/json" }, body: JSON.stringify({ account: who.account }) })).json();
  const verified = await fetch(`${apiOrigin}/v1/auth/concordium/verify`, { method: "POST",
    headers: { origin: pageOrigin, "content-type": "application/json" },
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

test("researcher co-signs their submission commitment from the Concordium wallet; the team sees it (Issue #71)", async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const pageOrigin = new URL(baseURL ?? "http://127.0.0.1:3100").origin;
  const team = makeWalletIdentity(0x91);
  const researcher = makeWalletIdentity(0x92);
  let subPayload = "";
  let walletSent = "";
  const server = createApiServer({
    token: "e2e-cosign-operator-token-thirty-two-chars-0001",
    teamAccounts: [team.account],
    allowedOrigins: [pageOrigin],
    lookupAccountInfo: async (account: string) => (account === team.account ? team.accountInfo : account === researcher.account ? researcher.accountInfo : null),
    anchorService: {
      isConfigured: () => true,
      anchorReceipt: async () => ({ anchored: false }),
      // Platform anchoring of lifecycle steps (mocked; real Testnet evidence is in the PR).
      anchorRegisterData: async (encoded: string) => {
        if (JSON.parse(encoded).k === "sub") subPayload = encoded;
        return { anchored: true, txHash: "e".repeat(64), explorerUrl: "https://testnet.ccdscan.io/", anchoredAt: new Date().toISOString() };
      },
      // Testnet read-back of the researcher's own transaction: returns exactly what the wallet registered.
      readRegisteredData: async (txHash: string) => (txHash === COSIGN_TX && walletSent
        ? { txHash, finalized: true, sender: researcher.account, data: walletSent, blockHash: "b".repeat(64) }
        : { txHash, finalized: false, data: null, sender: null }),
    },
  } as unknown as Parameters<typeof createApiServer>[0]);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const apiOrigin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const teamCreds = await login(apiOrigin, pageOrigin, team);
    const created = await (await fetch(`${apiOrigin}/v1/programs`, { method: "POST",
      headers: { origin: pageOrigin, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json" },
      body: JSON.stringify({ name: "Reentrancy Vault", sourceUrl: REPO, sourceRevision: COMMIT, chain: "evm-testnet", confidentiality: "members-only",
        visibility: "private", contact: "", docsUrl: "", agentContext: "", rewardCurrency: "USD",
        rewardTiers: ["critical", "high", "medium", "low", "informational"].map(severity => ({ severity, min: 0, max: 0 })), references: [],
        permittedTargets: ["contracts/ReentrancyVault.sol"], rules: "Offline Foundry tests only.", exclusions: "Nothing else.", runLimit: 2,
        invitedResearcherAccounts: [researcher.account], invitedAgentBadges: [] }) })).json();
    const researcherCreds = await login(apiOrigin, pageOrigin, researcher);
    const submitted = await fetch(`${apiOrigin}/v1/programs/${created.program.id}/submissions`, { method: "POST",
      headers: { origin: pageOrigin, cookie: researcherCreds.cookie, "x-auditor-csrf": researcherCreds.csrf, "content-type": "application/json", "idempotency-key": "e2e-cosign-1" },
      body: JSON.stringify({ targetRevision: COMMIT, pocFileName: "ReentrancyVaultTest.t.sol", pocSource: POC, report: {
        title: "Reentrancy drain in withdraw", location: "contracts/ReentrancyVault.sol#withdraw", rootCause: "External call before state update.",
        impact: "Attacker drains vault ETH.", invariant: "Vault ETH >= sum of balances.", reproduction: "forge test --match-contract ReentrancyVaultTest" } }) });
    expect(submitted.status).toBe(201);
    await expect.poll(() => subPayload).not.toBe("");

    // Researcher's browser: wallet signs RegisterData with the exact commitment bytes.
    const context = await browser.newContext();
    await context.addCookies([{ name: researcherCreds.cookie.split("=")[0], value: researcherCreds.cookie.split("=")[1], url: pageOrigin, httpOnly: true, sameSite: "Lax" }]);
    await forwardApi(context, pageOrigin, apiOrigin);
    const page = await context.newPage();
    await page.exposeFunction("__walletRegisterData", (hex: string) => { walletSent = Buffer.from(hex, "hex").toString("utf8"); return COSIGN_TX; });
    await page.addInitScript((account: string) => {
      (window as unknown as Record<string, unknown>).concordium = {
        requestAccounts: async () => [account],
        sendTransaction: async (_account: string, type: number, payload: { data: { data: Uint8Array } }) => {
          if (type !== 21) throw new Error(`unexpected transaction type ${type}`);
          const hex = Array.from(new Uint8Array(payload.data.data)).map(byte => byte.toString(16).padStart(2, "0")).join("");
          return (window as unknown as { __walletRegisterData: (h: string) => Promise<string> }).__walletRegisterData(hex);
        },
      };
    }, researcher.account);
    await page.goto("/inbox");
    await page.getByRole("button", { name: /Reentrancy drain in withdraw/ }).first().click();
    const panel = page.getByTestId("commitment-cosign");
    await expect(panel.getByRole("button", { name: "Co-sign commitment with my Concordium wallet" })).toBeVisible();
    await panel.screenshot({ path: testInfo.outputPath("01-researcher-before-cosign.png") });
    await panel.getByRole("button", { name: "Co-sign commitment with my Concordium wallet" }).click();
    await expect(panel.getByText(/Co-signed by researcher wallet/)).toBeVisible({ timeout: 15_000 });
    expect(walletSent).toBe(subPayload);
    await page.locator(".inbox-detail, main").first().screenshot({ path: testInfo.outputPath("02-researcher-cosigned.png") });
    await context.close();

    // Team's browser: sees the co-signature, and has no co-sign button of its own.
    const teamContext = await browser.newContext();
    await teamContext.addCookies([{ name: teamCreds.cookie.split("=")[0], value: teamCreds.cookie.split("=")[1], url: pageOrigin, httpOnly: true, sameSite: "Lax" }]);
    await forwardApi(teamContext, pageOrigin, apiOrigin);
    const teamPage = await teamContext.newPage();
    await teamPage.goto("/inbox");
    await expect(teamPage.getByRole("button", { name: /Researcher co-signed the submission commitment/ })).toBeVisible();
    await teamPage.getByRole("button", { name: /Reentrancy drain in withdraw/ }).first().click();
    await expect(teamPage.getByTestId("commitment-cosign").getByText(/Co-signed by researcher wallet/)).toBeVisible();
    await expect(teamPage.getByRole("button", { name: /Co-sign commitment/ })).toHaveCount(0);
    await teamPage.screenshot({ path: testInfo.outputPath("03-team-inbox-sees-cosign.png") });
    await teamContext.close();
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
