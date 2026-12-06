import { createHash, generateKeyPairSync } from "node:crypto";
import { expect, test } from "@playwright/test";
import { AccountAddress, buildBasicAccountSigner, signMessage } from "@concordium/web-sdk";
import { privateKeyToAccount } from "viem/accounts";
import { createApiServer } from "../../../api/server.mjs";
import { DEMO_PROGRAM } from "../../../api/program.mjs";
import { createAgentGatewayClient } from "../../../../packages/agent-gateway/client.mjs";
import { createMcpHandler } from "../../../../packages/agent-gateway/mcp-server.mjs";
import { EXPLOIT_ORACLE_MARKER } from "../../../../workers/sandbox/arbitrary-runner.mjs";

test.use({
  viewport: { width: 1280, height: 800 },
});

const TARGET_REPO = "https://github.com/huydo2105/veripoc-vulnerable-contracts";
const TARGET_COMMIT = "361349bae6c0b77bcdd7f66c2504063bbdab40a4";
const PATCH_COMMIT = "f".repeat(40);
const ANCHOR_TX = "c".repeat(64);
const PAYMENT_TX = "a".repeat(64);
const DOMAIN = "auditor.local";
const INVITED_BADGE = "JyP9UhUtd9AeJywDRsg5q";
const INVITED_KEY = "0x1111111111111111111111111111111111111111111111111111111111111111";

function makeWalletIdentity(byte: number) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pub = publicKey.export({ format: "der", type: "spki" });
  const priv = privateKey.export({ format: "der", type: "pkcs8" });
  const address = AccountAddress.fromBuffer(new Uint8Array(32).fill(byte).buffer);
  return {
    account: address.address,
    sign: (message: string) =>
      signMessage(address, message, buildBasicAccountSigner(priv.subarray(priv.length - 32).toString("hex"))),
    accountInfo: {
      accountAddress: address,
      accountThreshold: 1,
      accountCredentials: {
        0: {
          value: {
            contents: {
              credentialPublicKeys: {
                keys: { 0: { verifyKey: pub.subarray(pub.length - 32).toString("hex"), schemeId: "Ed25519" } },
                threshold: 1,
              },
            },
          },
        },
      },
    },
  };
}

function registryFixture(badge: string, privateKey: `0x${string}`, ownerAccount: string) {
  const pubHex = privateKeyToAccount(privateKey).publicKey.slice(2);
  const cardHash = "a".repeat(64);
  return {
    check: {
      badge_valid: true,
      network: "testnet",
      token_address: badge,
      card_sha256: cardHash,
      checks: { hash_matches_on_chain: true },
      expected: { chain: "ccd:4221332d34e1694168c2a0c0b3fd0f27", contracts: { cis8004: "12802,0", cis8: "12801,0" } },
      on_chain: { status: "Active", agent_uri: "https://auditor.example/.well-known/agent-card.json", owner_account: ownerAccount, metadata_hash_hex: cardHash },
    },
    agent: {
      network: "testnet",
      token_address: badge,
      status: "Active",
      agent_uri: "https://auditor.example/.well-known/agent-card.json",
      owner_account: ownerAccount,
      metadata_hash_hex: cardHash,
      external_reference: {
        kind: "Cis8",
        contract_address: { index: 12801, subindex: 0 },
        key: { key_type: "secp256k1-uncompressed", namespace: "eip155:8453", public_key_hex: pubHex },
      },
    },
    binding: { status: "Active", owner: ownerAccount },
  };
}

test("full custom bounty workflow: team badge & visibility controls, MCP PoC audit, Profile Findings, Inbox triage, Testnet anchor, and x402 settlement", async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const pageOrigin = new URL(baseURL ?? "http://127.0.0.1:3100").origin;
  const team = makeWalletIdentity(0x71);
  const researcher = makeWalletIdentity(0x72);
  const badgeRegistry = new Map([[INVITED_BADGE, registryFixture(INVITED_BADGE, INVITED_KEY, team.account)]]);
  const server = createApiServer({
    token: "e2e-custom-operator-token-thirty-two-chars-001",
    teamToken: "e2e-custom-team-token-at-least-thirty-two-chars-02",
    researcherToken: "e2e-custom-researcher-token-thirty-two-chars-003",
    agentDomain: DOMAIN,
    invitedAgentBadges: [INVITED_BADGE],
    teamAccounts: [team.account],
    invitedResearcherAccounts: [researcher.account],
    allowedOrigins: [pageOrigin, "http://127.0.0.1:3100", "http://localhost:3100", "http://127.0.0.1:3000", "http://localhost:3000"],
    lookupAccountInfo: async (acc: string) =>
      acc === team.account ? team.accountInfo : acc === researcher.account ? researcher.accountInfo : null,
    lookupAgent: async (badge: string) => {
      const entry = badgeRegistry.get(badge);
      if (!entry) throw new Error("badge not found");
      return entry;
    },
    execute: async (_kind: string, body: { fixture: string }) => ({
      status: body.fixture === "vulnerable" ? "reproduced" : "not_reproduced",
      reason: body.fixture === "vulnerable" ? "trusted invariant passed" : "patched vault resisted exploit",
      exitCode: 0,
      receipt: {
        receiptHash: (body.fixture === "vulnerable" ? "b" : "c").repeat(64),
        input: { sourceSha256: DEMO_PROGRAM.workerInputSha256 },
      },
      financialEvidence: body.fixture === "vulnerable"
        ? { attackerBefore: "100", attackerAfter: "201", victimShares: "0" }
        : { attackerBefore: "100", attackerAfter: "100", victimShares: "200" },
    }),
    executeArbitrary: async ({
      programId,
      submissionId,
      sourceUrl,
      sourceRevision,
      pocFileName,
      pocSource,
      testContract,
    }: {
      programId: string;
      submissionId: string;
      sourceUrl: string;
      sourceRevision: string;
      pocFileName: string;
      pocSource: string;
      testContract: string;
    }) => {
      const patched = sourceRevision === PATCH_COMMIT;
      return {
        status: patched ? "not_reproduced" : "reproduced",
        reason: patched ? "poc test failed or reverted" : "exploit oracle verified",
        exitCode: patched ? 1 : 0,
        output: patched ? "[FAIL] testExploitReentrancy()" : `[PASS] testExploitReentrancy()\nLogs:\n  ${EXPLOIT_ORACLE_MARKER}\n`,
        errorOutput: "",
        imageId: `sha256:${"d".repeat(64)}`,
        receipt: {
          version: 1,
          kind: "arbitrary-poc-v1",
          programId,
          submissionId,
          sourceUrl,
          repoCommitSha: sourceRevision,
          testContract,
          pocFileName,
          pocSha256: createHash("sha256").update(pocSource).digest("hex"),
          status: patched ? "not_reproduced" : "reproduced",
          receiptHash: (patched ? "1" : "2").repeat(64),
        },
      };
    },
    anchorService: {
      isConfigured: () => true,
      // Lifecycle anchoring (#68): every step is sent as RegisterData; mocked here, real on Testnet in the demo.
      anchorRegisterData: async () => ({ anchored: true, mode: "concordium-testnet", txHash: ANCHOR_TX,
        anchoredAt: "2026-11-29T00:00:00.000Z", explorerUrl: `https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=${ANCHOR_TX}` }),
      anchorReceipt: async ({ receiptSha256 }: { receiptSha256: string }) => ({
        anchored: true,
        txHash: ANCHOR_TX,
        network: "ccd:4221332d34e1694168c2a0c0b3fd0f27",
        receiptSha256,
        anchoredAt: "2026-11-29T00:00:00.000Z",
        explorerUrl: `https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=${ANCHOR_TX}`,
      }),
    },
    verifyPaymentOnChain: async (txHash: string) => ({ verified: txHash === PAYMENT_TX }),
  } as unknown as Parameters<typeof createApiServer>[0]);

  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const apiOrigin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  try {
    // Seed a custom program owned by the Concordium team account & execute an MCP researcher audit against it
    const ch = await (await fetch(`${apiOrigin}/v1/auth/concordium/challenge`, {
      method: "POST",
      headers: { origin: pageOrigin, "content-type": "application/json" },
      body: JSON.stringify({ account: team.account }),
    })).json();
    const verifyRes = await fetch(`${apiOrigin}/v1/auth/concordium/verify`, {
      method: "POST",
      headers: { origin: pageOrigin, "content-type": "application/json" },
      body: JSON.stringify({ account: team.account, challengeId: ch.challengeId, signature: await team.sign(ch.message) }),
    });
    const cookie = verifyRes.headers.get("set-cookie")!.split(";")[0];
    const { csrfToken } = await verifyRes.json();

    const createdRes = await fetch(`${apiOrigin}/v1/programs`, {
      method: "POST",
      headers: { origin: pageOrigin, cookie, "x-auditor-csrf": csrfToken, "content-type": "application/json" },
      body: JSON.stringify({
        name: "VeriPoC Vulnerable Contracts",
        sourceUrl: TARGET_REPO,
        sourceRevision: TARGET_COMMIT,
        chain: "evm-testnet",
        confidentiality: "members-only",
        visibility: "private",
        contact: "security@example.org",
        docsUrl: "",
        agentContext: "Run offline Foundry tests against contracts/.",
        rewardCurrency: "USD",
        rewardTiers: ["critical", "high", "medium", "low", "informational"].map(severity => ({ severity, min: 0, max: 0 })),
        references: [],
        permittedTargets: ["contracts/ReentrancyVault.sol"],
        rules: "Offline Foundry tests only against pinned commit.",
        exclusions: "Do not target external networks.",
        runLimit: 4,
        invitedResearcherAccounts: [],
        invitedAgentBadges: [INVITED_BADGE],
      }),
    });
    const { program } = await createdRes.json();

    const agentClient = (createAgentGatewayClient as (opts: Record<string, unknown>) => ReturnType<typeof createAgentGatewayClient>)({
      apiOrigin,
      badge: INVITED_BADGE,
      domain: DOMAIN,
      privateKey: INVITED_KEY,
    });
    const mcp = createMcpHandler(agentClient);
    const subResp = await mcp({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "submit_finding",
        arguments: {
          programId: program.id,
          targetRevision: TARGET_COMMIT,
          pocFileName: "ReentrancyVaultTest.t.sol",
          pocSource: `// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\ncontract ReentrancyVaultTest {\n  function testExploit() public {\n    emit log("${EXPLOIT_ORACLE_MARKER}");\n  }\n}\n`,
          report: {
            title: "Reentrancy drain in ReentrancyVault.withdraw",
            location: "contracts/ReentrancyVault.sol#withdraw",
            rootCause: "ETH transfer executes before zeroing depositor balance.",
            impact: "Attacker drains all vault ETH in one call.",
            invariant: "Depositor cannot withdraw more than recorded balance.",
            reproduction: "Re-enter withdraw() inside receive() fallback.",
            tools: "Foundry + BYO MCP AI Agent",
          },
        },
      },
    }) as { result: { content: { text: string }[] } };
    const submission = JSON.parse(subResp.result.content[0].text);
    await mcp({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "verify_poc", arguments: { programId: program.id, submissionId: submission.id, testContract: "ReentrancyVaultTest" } },
    });
    await new Promise(resolve => setTimeout(resolve, 40));

    // Launch browser with Ed25519 Concordium signer & live /v1 proxy to the local API server
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 800 },
      ...(process.env.AUDITOR_RECORD_VIDEO === "1"
        ? { recordVideo: { dir: testInfo.outputPath("video"), size: { width: 1280, height: 800 } } }
        : {}),
    });
    await context.addCookies([{ name: cookie.split("=")[0], value: cookie.split("=")[1], url: pageOrigin, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage();
    await page.exposeFunction("__e2eSignConcordium", async (message: string) => team.sign(message));
    await page.addInitScript((account: string) => {
      (window as unknown as Record<string, unknown>).concordium = {
        requestAccounts: async () => [account],
        connect: async () => account,
        signMessage: async (_account: string, msg: string) =>
          (window as unknown as { __e2eSignConcordium: (m: string) => Promise<unknown> }).__e2eSignConcordium(msg),
      };
    }, team.account);

    await context.route("**/v1/**", async route => {
      const req = route.request();
      const url = new URL(req.url());
      const cookies = await context.cookies(pageOrigin);
      const cookieHeader = cookies.map(c => `${c.name}=${c.value}`).join("; ");
      const headers: Record<string, string> = {};
      if (cookieHeader) headers.cookie = cookieHeader;
      for (const name of ["authorization", "content-type", "idempotency-key", "origin", "x-auditor-csrf", "x-payment"]) {
        const value = req.headers()[name];
        if (value) headers[name] = value;
      }
      if (!headers.origin) headers.origin = pageOrigin;
      const upstream = await fetch(`${apiOrigin}${url.pathname}`, {
        method: req.method(),
        headers,
        body: req.postData() ?? undefined,
      });
      const outHeaders: Record<string, string> = { "content-type": "application/json; charset=utf-8" };
      const setCookie = upstream.headers.get("set-cookie");
      if (setCookie) outHeaders["set-cookie"] = setCookie;
      const payReq = upstream.headers.get("x-payment-required");
      if (payReq) outHeaders["x-payment-required"] = payReq;
      return route.fulfill({ status: upstream.status, headers: outHeaders, body: await upstream.text() });
    });

    // 1. DeFi team signs in on /profile/projects and opens their custom bounty
    await page.goto("/profile/projects");
    await expect(page.getByRole("link", { name: "VeriPoC Vulnerable Contracts", exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("01-profile-projects.png"), fullPage: true });
    await page.getByRole("link", { name: "VeriPoC Vulnerable Contracts", exact: true }).click();

    // 2. Manage bounty: check CIS-8004 badge, test public visibility toggle & back to invite-only
    await expect(page.getByText(program.id)).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Check badge" }).click();
    await expect(page.getByText(/Valid CIS-8004/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("02-program-badge-management.png"), fullPage: true });

    await page.getByRole("button", { name: /Set program public/ }).click();
    await expect(page.getByText(/public scope/)).toBeVisible();
    await page.getByRole("button", { name: /Set program invite-only/ }).click();
    await expect(page.getByText(/private scope/)).toBeVisible();

    // 3. Open Profile -> Findings and see custom program finding in the table
    await page.goto("/profile/findings");
    await expect(page.getByRole("link", { name: "Reentrancy drain in ReentrancyVault.withdraw", exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("03-profile-findings.png"), fullPage: true });
    await page.getByRole("link", { name: "Reentrancy drain in ReentrancyVault.withdraw", exact: true }).click();

    // 4. Team Inbox: inspect badge & auto-anchored exploit receipt, post note, accept triage, run patch commit retest, and settle via x402
    await expect(page.getByText(new RegExp(`agent:${INVITED_BADGE}`)).first()).toBeVisible();
    // The receipt was anchored automatically as part of the lifecycle chain; no manual click or second tx.
    await expect(page.getByRole("link", { name: new RegExp(ANCHOR_TX.slice(0, 12)) })).toBeVisible();

    await page.getByLabel("Team agent advisory summary").fill("Foundry reproduced drain cleanly against pinned commit.");
    await page.getByRole("button", { name: "Post advisory note" }).click();
    await expect(page.getByText("Foundry reproduced drain cleanly against pinned commit.").first()).toBeVisible();

    await page.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(page.getByText("Decision: accept", { exact: true })).toBeVisible();

    await page.getByLabel("Patch commit SHA").fill(PATCH_COMMIT);
    await page.getByRole("button", { name: "Run patch commit retest" }).click();
    await expect(page.getByText(new RegExp(`Patch retest \\(${PATCH_COMMIT.slice(0, 12)}\\) → not_reproduced`)).first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: "Request x402 settlement" }).click();
    await expect(page.getByText(/402 Challenge: 25 CCD/)).toBeVisible();
    await page.getByLabel("Testnet payment txHash").fill(PAYMENT_TX);
    await page.getByRole("button", { name: /Verify & Settle X-PAYMENT/ }).click();
    await expect(page.getByText(/Settled 25 CCD/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("04-inbox-settled.png"), fullPage: true });

    await context.close();
  } finally {
    await new Promise<void>(resolve => {
      (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
      server.close(() => resolve());
    });
  }
});

test("researcher perspective: 3-tab Opportunities, Step 3 MCP autofill, and minimalist Step 4 Concordium verification", async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(60_000);
  const pageOrigin = new URL(baseURL ?? "http://127.0.0.1:3100").origin;
  const researcher = makeWalletIdentity(0x72);
  const server = createApiServer({
    token: "e2e-researcher-operator-token-32-chars-00001",
    teamToken: "e2e-researcher-team-token-at-least-32-chars-02",
    researcherToken: "e2e-researcher-token-at-least-32-chars-00003",
    invitedResearcherAccounts: [researcher.account],
    allowedOrigins: [pageOrigin, "http://127.0.0.1:3100", "http://localhost:3100", "http://127.0.0.1:3000", "http://localhost:3000"],
    lookupAccountInfo: async (acc: string) => (acc === researcher.account ? researcher.accountInfo : null),
    execute: async (_kind: string, body: { fixture: string }) => ({
      status: body.fixture === "vulnerable" ? "reproduced" : "not_reproduced",
      reason: body.fixture === "vulnerable" ? "trusted invariant passed" : "patched vault resisted exploit",
      exitCode: 0,
      receipt: {
        receiptHash: (body.fixture === "vulnerable" ? "b" : "c").repeat(64),
        input: { sourceSha256: DEMO_PROGRAM.workerInputSha256 },
      },
      financialEvidence: body.fixture === "vulnerable"
        ? { attackerBefore: "100", attackerAfter: "201", victimShares: "0" }
        : { attackerBefore: "100", attackerAfter: "100", victimShares: "200" },
    }),
  } as unknown as Parameters<typeof createApiServer>[0]);

  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const apiOrigin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  try {
    // Seed an AI agent (MCP) finding submission so Step 3 auto-loads it
    const rCh = await (await fetch(`${apiOrigin}/v1/auth/concordium/challenge`, {
      method: "POST",
      headers: { origin: pageOrigin, "content-type": "application/json" },
      body: JSON.stringify({ account: researcher.account }),
    })).json();
    const rVerifyRes = await fetch(`${apiOrigin}/v1/auth/concordium/verify`, {
      method: "POST",
      headers: { origin: pageOrigin, "content-type": "application/json" },
      body: JSON.stringify({ account: researcher.account, challengeId: rCh.challengeId, signature: await researcher.sign(rCh.message) }),
    });
    const rCookie = rVerifyRes.headers.get("set-cookie")!.split(";")[0];
    const rCsrf = (await rVerifyRes.json()).csrfToken;

    await fetch(`${apiOrigin}/v1/programs/demo-vault/submissions`, {
      method: "POST",
      headers: {
        origin: pageOrigin,
        cookie: rCookie,
        "x-auditor-csrf": rCsrf,
        "content-type": "application/json",
        "idempotency-key": "demo-mcp-autofill-1",
      },
      body: JSON.stringify({
        claim: "donation-share-inflation",
        targetSha256: DEMO_PROGRAM.targetSha256,
        report: {
          title: "First-depositor share inflation zeros victim shares",
          location: "contracts/evm/FixtureVault.sol#previewDeposit",
          rootCause: "Share ratio uses raw token balance instead of virtual shares.",
          impact: "Attacker steals victim's subsequent deposit via donation inflation.",
          invariant: "A non-zero honest deposit must always receive positive shares.",
          reproduction: "Donate to VulnerableVault before victim calls deposit(200).",
          tools: "BYO MCP AI Agent + Foundry",
        },
      }),
    });

    const rContext = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 800 },
      ...(process.env.AUDITOR_RECORD_VIDEO === "1"
        ? { recordVideo: { dir: testInfo.outputPath("researcher-video"), size: { width: 1280, height: 800 } } }
        : {}),
    });
    const rPage = await rContext.newPage();
    await rPage.exposeFunction("__e2eSignResearcher", async (message: string) => researcher.sign(message));
    await rPage.addInitScript((account: string) => {
      (window as unknown as Record<string, unknown>).concordium = {
        requestAccounts: async () => [account],
        connect: async () => account,
        signMessage: async (_account: string, msg: string) =>
          (window as unknown as { __e2eSignResearcher: (m: string) => Promise<unknown> }).__e2eSignResearcher(msg),
      };
    }, researcher.account);
    await rContext.route("**/v1/**", async route => {
      const req = route.request();
      const url = new URL(req.url());
      const cookies = await rContext.cookies(pageOrigin);
      const cookieHeader = cookies.map(c => `${c.name}=${c.value}`).join("; ");
      const headers: Record<string, string> = {};
      if (cookieHeader) headers.cookie = cookieHeader;
      for (const name of ["authorization", "content-type", "idempotency-key", "origin", "x-auditor-csrf", "x-payment"]) {
        const value = req.headers()[name];
        if (value) headers[name] = value;
      }
      if (!headers.origin) headers.origin = pageOrigin;
      const upstream = await fetch(`${apiOrigin}${url.pathname}`, {
        method: req.method(),
        headers,
        body: req.postData() ?? undefined,
      });
      const outHeaders: Record<string, string> = { "content-type": "application/json; charset=utf-8" };
      const setCookie = upstream.headers.get("set-cookie");
      if (setCookie) outHeaders["set-cookie"] = setCookie;
      return route.fulfill({ status: upstream.status, headers: outHeaders, body: await upstream.text() });
    });

    await rPage.goto("/get-started");
    const catButtons = rPage.getByRole("group", { name: "Opportunity category" }).getByRole("button");
    await expect(catButtons).toHaveCount(2);
    await rPage.getByRole("group", { name: "Opportunity category" }).getByRole("button", { name: /Active bounties/ }).click();
    await expect(rPage.getByRole("link", { name: "Open VeriPoC Vault Bug Bounty details" })).toBeVisible();
    await rPage.screenshot({ path: testInfo.outputPath("05-opportunities-practice.png"), fullPage: true });

    await rPage.getByRole("link", { name: "Open VeriPoC Vault Bug Bounty details" }).click();
    await rPage.getByRole("link", { name: "Start audit & submit finding" }).click();
    await rPage.getByRole("button", { name: /Verify evidence/ }).click();
    await rPage.getByRole("button", { name: "Sign in with Concordium" }).click();
    await expect(rPage.getByTestId("program-status").getByText(/Signed in via Concordium/)).toBeVisible();

    await rPage.getByRole("button", { name: /Draft the finding/ }).click();
    await rPage.getByRole("button", { name: "Load from MCP Agent" }).click();
    await expect(rPage.getByLabel("Claim title")).toHaveValue("First-depositor share inflation zeros victim shares");
    await rPage.screenshot({ path: testInfo.outputPath("06-researcher-step3-mcp-autofill.png"), fullPage: true });

    await rPage.getByRole("button", { name: "Review and verify" }).click();
    await rPage.getByRole("button", { name: /Submit & Verify PoC/ }).click();
    await expect(rPage.getByTestId("finding-status")).toContainText("Reproduced", { timeout: 10_000 });
    await expect(rPage.locator("#evidence")).toContainText("b".repeat(64));
    await rPage.screenshot({ path: testInfo.outputPath("07-researcher-step4-verified.png"), fullPage: true });

    await rContext.close();
  } finally {
    await new Promise<void>(resolve => {
      (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
      server.close(() => resolve());
    });
  }
});
