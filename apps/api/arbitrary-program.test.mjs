import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createHash } from "node:crypto";
import { AccountAddress, buildBasicAccountSigner, signMessage } from "@concordium/web-sdk";
import { privateKeyToAccount } from "viem/accounts";
import { createApiServer } from "./server.mjs";
import { createAgentGatewayClient } from "../../packages/agent-gateway/client.mjs";
import { createMcpHandler } from "../../packages/agent-gateway/mcp-server.mjs";
import { EXPLOIT_ORACLE_MARKER } from "../../workers/sandbox/arbitrary-runner.mjs";
import { verifyChain, verifySubmissionCommitment } from "../../packages/core/lifecycle-anchor.mjs";
import { createGitHubOAuth } from "./github-oauth.mjs";
import { fakeGitHub } from "./github-fake.mjs";

async function waitFor(check, { timeoutMs = 2000 } = {}) {
  const started = Date.now();
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error("timed out waiting for condition");
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

const ORIGIN = "http://127.0.0.1:3000";
const DOMAIN = "auditor.local";
const TOKEN = "arbitrary-operator-token-thirty-two-chars-00001";
const TEAM_TOKEN = "arbitrary-team-token-at-least-thirty-two-chars-02";
const RESEARCHER_TOKEN = "arbitrary-researcher-token-thirty-two-chars-003";

const TARGET_REPO = "https://github.com/huydo2105/veripoc-vulnerable-contracts";
const TARGET_COMMIT = "361349bae6c0b77bcdd7f66c2504063bbdab40a4";

const INVITED_KEY = "0x1111111111111111111111111111111111111111111111111111111111111111";
const OTHER_KEY = "0x2222222222222222222222222222222222222222222222222222222222222222";
const UNINVITED_KEY = "0x3333333333333333333333333333333333333333333333333333333333333333";

const INVITED_BADGE = "JyP9UhUtd9AeJywDRsg5q";
const OTHER_BADGE = "KxQ8ViVue8BfKzxESth6r";
const UNINVITED_BADGE = "MzS6XkXwg6DhMbzGUvj8t";

function makeWalletIdentity(byte) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pub = publicKey.export({ format: "der", type: "spki" });
  const priv = privateKey.export({ format: "der", type: "pkcs8" });
  const address = AccountAddress.fromBuffer(new Uint8Array(32).fill(byte).buffer);
  return {
    account: address.address,
    sign: message => signMessage(address, message, buildBasicAccountSigner(priv.subarray(priv.length - 32).toString("hex"))),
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

function registryFixture(badge, privateKey, ownerAccount) {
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

const owner = makeWalletIdentity(0x61);
const otherOwner = makeWalletIdentity(0x62);
const identities = new Map([
  [owner.account, owner.accountInfo],
  [otherOwner.account, otherOwner.accountInfo],
]);
const registryMap = new Map([
  [INVITED_BADGE, registryFixture(INVITED_BADGE, INVITED_KEY, owner.account)],
  [OTHER_BADGE, registryFixture(OTHER_BADGE, OTHER_KEY, owner.account)],
  [UNINVITED_BADGE, registryFixture(UNINVITED_BADGE, UNINVITED_KEY, owner.account)],
]);

const VALID_REPORT = {
  title: "Reentrancy drain in ReentrancyVault.withdraw",
  location: "contracts/ReentrancyVault.sol#withdraw",
  rootCause: "ETH external call happens before zeroing balances[msg.sender].",
  impact: "Attacker drains all vault ETH in a single transaction.",
  invariant: "Single deposit cannot withdraw more than recorded balance.",
  reproduction: "Deploy ReentrancyVaultTest attacker helper and re-enter withdraw().",
  tools: "Foundry + custom local AI agent",
};

const VALID_POC = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "forge-std/Test.sol";

contract ReentrancyVaultTest is Test {
    function testExploitReentrancy() public {
        emit log("${EXPLOIT_ORACLE_MARKER}");
        assertTrue(true);
    }
}
`;

async function loginWallet(base, identity) {
  const ch = await (await fetch(`${base}/v1/auth/concordium/challenge`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ account: identity.account }),
  })).json();
  const res = await fetch(`${base}/v1/auth/concordium/verify`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ account: identity.account, challengeId: ch.challengeId, signature: await identity.sign(ch.message) }),
  });
  assert.equal(res.status, 200);
  return { cookie: res.headers.get("set-cookie").split(";")[0], csrf: (await res.json()).csrfToken };
}

async function startArbitraryTestServer(executeArbitraryOverride, extraOptions = {}) {
  const defaultExec = async ({ programId, submissionId, sourceUrl, sourceRevision, pocFileName, pocSource, testContract }) => ({
    status: "reproduced",
    reason: "exploit oracle verified",
    exitCode: 0,
    output: `[PASS] testExploitReentrancy()\nLogs:\n  ${EXPLOIT_ORACLE_MARKER}\n`,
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
      status: "reproduced",
      reason: "exploit oracle verified",
      receiptHash: "e".repeat(64),
    },
  });

  const server = createApiServer({
    token: TOKEN,
    teamToken: TEAM_TOKEN,
    researcherToken: RESEARCHER_TOKEN,
    agentDomain: DOMAIN,
    invitedAgentBadges: [INVITED_BADGE, OTHER_BADGE],
    teamAccounts: [owner.account, otherOwner.account],
    lookupAccountInfo: async acc => identities.get(acc) ?? null,
    lookupAgent: async badge => {
      const entry = registryMap.get(badge);
      if (!entry) throw new Error("badge not found");
      return entry;
    },
    executeArbitrary: executeArbitraryOverride ?? defaultExec,
    ...extraOptions,
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return {
    apiOrigin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise(resolve => {
      server.closeAllConnections?.();
      server.close(resolve);
    }),
  };
}

async function createTeamArbitraryProgram(apiOrigin, teamCreds, overrides = {}) {
  const res = await fetch(`${apiOrigin}/v1/programs`, {
    method: "POST",
    headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json" },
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
      runLimit: 2,
      invitedResearcherAccounts: [],
      invitedAgentBadges: [INVITED_BADGE, OTHER_BADGE],
      ...overrides,
    }),
  });
  assert.equal(res.status, 201);
  return (await res.json()).program;
}

test("dynamic team program supports authorized MCP PoC submission, isolated execution, owner inspection, and quota enforcement", async () => {
  const { apiOrigin, close } = await startArbitraryTestServer();
  try {
    const teamCreds = await loginWallet(apiOrigin, owner);
    const program = await createTeamArbitraryProgram(apiOrigin, teamCreds);

    const agentClient = createAgentGatewayClient({ apiOrigin, badge: INVITED_BADGE, domain: DOMAIN, privateKey: INVITED_KEY });
    const mcp = createMcpHandler(agentClient);

    const scopeResp = await mcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_program_scope", arguments: { programId: program.id } } });
    assert.equal(scopeResp.result.isError, false);
    const scope = JSON.parse(scopeResp.result.content[0].text);
    assert.equal(scope.program.sourceRevision, TARGET_COMMIT);

    const subResp = await mcp({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "submit_finding",
        arguments: {
          programId: program.id,
          targetRevision: TARGET_COMMIT,
          pocFileName: "ReentrancyVaultTest.t.sol",
          pocSource: VALID_POC,
          report: VALID_REPORT,
        },
      },
    });
    assert.equal(subResp.result.isError, false);
    const sub = JSON.parse(subResp.result.content[0].text);
    assert.equal(sub.targetRevision, TARGET_COMMIT);
    assert.equal(sub.pocFileName, "ReentrancyVaultTest.t.sol");

    const run1Resp = await mcp({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "verify_poc",
        arguments: { programId: program.id, submissionId: sub.id, testContract: "ReentrancyVaultTest" },
      },
    });
    assert.equal(run1Resp.result.isError, false);
    const run1 = JSON.parse(run1Resp.result.content[0].text);

    await new Promise(resolve => setTimeout(resolve, 25));

    const statusResp = await mcp({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "get_job_status", arguments: { programId: program.id, jobId: run1.id } },
    });
    const status = JSON.parse(statusResp.result.content[0].text);
    assert.equal(status.state, "finished");
    assert.equal(status.result.status, "reproduced");

    const evResp = await mcp({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "get_verification_evidence", arguments: { programId: program.id, jobId: run1.id } },
    });
    assert.equal(evResp.result.isError, false);
    const ev = JSON.parse(evResp.result.content[0].text);
    assert.equal(ev.status, "reproduced");
    assert.equal(ev.receipt.repoCommitSha, TARGET_COMMIT);
    assert.match(ev.output, /VERIPOC_ASSERT_EXPLOIT: true/);

    // Owner can inspect submissions, jobs, and private evidence
    const ownerEvRes = await fetch(`${apiOrigin}/v1/programs/${program.id}/jobs/${run1.id}/evidence`, {
      headers: { cookie: teamCreds.cookie },
    });
    assert.equal(ownerEvRes.status, 200);

    // Other invited agent cannot access Agent 1's evidence or run jobs against Agent 1's submission
    const otherClient = createAgentGatewayClient({ apiOrigin, badge: OTHER_BADGE, domain: DOMAIN, privateKey: OTHER_KEY });
    assert.equal((await otherClient.getVerificationEvidence({ programId: program.id, jobId: run1.id })).status, 404);
    assert.equal((await otherClient.verifyPoc({ programId: program.id, submissionId: sub.id, testContract: "ReentrancyVaultTest" })).status, 404);

    // Run 2 succeeds, run 3 hits runLimit (2) -> 429
    const run2 = await agentClient.verifyPoc({ programId: program.id, submissionId: sub.id, testContract: "ReentrancyVaultTest" });
    assert.equal(run2.status, 202);
    const run3 = await agentClient.verifyPoc({ programId: program.id, submissionId: sub.id, testContract: "ReentrancyVaultTest" });
    assert.equal(run3.status, 429);
  } finally {
    await close();
  }
});

test("dynamic team program rejects uninvited agents, commit mismatch, path traversal, vm.ffi, and public visitor submissions", async () => {
  const { apiOrigin, close } = await startArbitraryTestServer();
  try {
    const teamCreds = await loginWallet(apiOrigin, owner);
    const privateProg = await createTeamArbitraryProgram(apiOrigin, teamCreds);
    const publicProg = await createTeamArbitraryProgram(apiOrigin, teamCreds, {
      name: "Public Program",
      visibility: "public",
      invitedResearcherAccounts: [],
      invitedAgentBadges: [],
    });

    const uninvitedClient = createAgentGatewayClient({ apiOrigin, badge: UNINVITED_BADGE, domain: DOMAIN, privateKey: UNINVITED_KEY });
    assert.equal((await uninvitedClient.getProgramScope(privateProg.id)).status, 404);
    assert.equal((await uninvitedClient.submitFinding({
      programId: privateProg.id,
      targetRevision: TARGET_COMMIT,
      pocFileName: "ReentrancyVaultTest.t.sol",
      pocSource: VALID_POC,
      report: VALID_REPORT,
    })).status, 404);

    // Public program is readable by visitor; unsigned visitors cannot submit, while any valid CIS-8004 badged agent can submit
    const pubView = await fetch(`${apiOrigin}/v1/programs/${publicProg.id}`);
    assert.equal(pubView.status, 200);
    const anonPost = await fetch(`${apiOrigin}/v1/programs/${publicProg.id}/submissions`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "anon-post-test-1" },
      body: JSON.stringify({ targetRevision: TARGET_COMMIT, pocFileName: "ReentrancyVaultTest.t.sol", pocSource: VALID_POC, report: VALID_REPORT }),
    });
    assert.equal(anonPost.status, 404);
    assert.equal((await uninvitedClient.submitFinding({
      programId: publicProg.id,
      targetRevision: TARGET_COMMIT,
      pocFileName: "ReentrancyVaultTest.t.sol",
      pocSource: VALID_POC,
      report: VALID_REPORT,
    })).status, 201);

    const agentClient = createAgentGatewayClient({ apiOrigin, badge: INVITED_BADGE, domain: DOMAIN, privateKey: INVITED_KEY });
    // Wrong commit SHA
    const badCommit = await agentClient.submitFinding({
      programId: privateProg.id,
      targetRevision: "0".repeat(40),
      pocFileName: "ReentrancyVaultTest.t.sol",
      pocSource: VALID_POC,
      report: VALID_REPORT,
    });
    assert.equal(badCommit.status, 400);

    // Path traversal pocFileName
    const badPath = await agentClient.submitFinding({
      programId: privateProg.id,
      targetRevision: TARGET_COMMIT,
      pocFileName: "../Evil.t.sol",
      pocSource: VALID_POC,
      report: VALID_REPORT,
    });
    assert.equal(badPath.status, 400);

    // Forbidden vm.ffi cheatcode
    const badCheat = await agentClient.submitFinding({
      programId: privateProg.id,
      targetRevision: TARGET_COMMIT,
      pocFileName: "Evil.t.sol",
      pocSource: VALID_POC.replace("assertTrue(true);", "vm.ffi(new string[](1));"),
      report: VALID_REPORT,
    });
    assert.equal(badCheat.status, 400);
  } finally {
    await close();
  }
});

test("unified team workflow: badge check, visibility toggle, /v1/inbox isolation, advisory note, triage, patch retest, anchor, and x402 settlement", async () => {
  const PATCHED_COMMIT = "f".repeat(40);
  const TX_HASH = "a".repeat(64);
  const sentPayloads = [];
  const txFor = encoded => createHash("sha256").update(`tx:${encoded}`).digest("hex");
  const { apiOrigin, close } = await startArbitraryTestServer(
    async ({ programId, submissionId, sourceUrl, sourceRevision, pocFileName, pocSource, testContract }) => {
      const isPatched = sourceRevision === PATCHED_COMMIT;
      return {
        status: isPatched ? "not_reproduced" : "reproduced",
        reason: isPatched ? "poc test failed or reverted" : "exploit oracle verified",
        exitCode: isPatched ? 1 : 0,
        output: isPatched ? "[FAIL] testExploitReentrancy()" : `[PASS] testExploitReentrancy()\nLogs:\n  ${EXPLOIT_ORACLE_MARKER}\n`,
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
          status: isPatched ? "not_reproduced" : "reproduced",
          receiptHash: (isPatched ? "1" : "2").repeat(64),
        },
      };
    },
    {
      anchorService: {
        isConfigured: () => true,
        anchorReceipt: async () => { throw new Error("legacy v1 receipt anchoring must not be used for lifecycle jobs"); },
        anchorRegisterData: async encoded => {
          sentPayloads.push(encoded);
          const txHash = txFor(encoded);
          return { anchored: true, mode: "concordium-testnet", txHash, anchoredAt: "2026-12-01T00:00:00.000Z",
            explorerUrl: `https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=${txHash}` };
        },
      },
      verifyPaymentOnChain: async txHash => ({ verified: txHash === TX_HASH }),
    },
  );

  try {
    const teamCreds = await loginWallet(apiOrigin, owner);
    const otherTeamCreds = await loginWallet(apiOrigin, otherOwner);
    const program = await createTeamArbitraryProgram(apiOrigin, teamCreds, { runLimit: 4 });
    const getJson = async (path, creds) => (await fetch(`${apiOrigin}${path}`, { headers: { cookie: creds.cookie } })).json();
    const scopeChain = await waitFor(async () => {
      const body = await getJson(`/v1/programs/${program.id}/anchors`, teamCreds);
      return body.scope?.[0]?.status === "anchored" ? body.scope : null;
    });
    assert.equal(scopeChain.length, 1);
    assert.equal(JSON.parse(scopeChain[0].payload).k, "scope");
    assert.equal(scopeChain[0].prev, null);
    assert.equal(scopeChain[0].txHash, txFor(scopeChain[0].payload));

    // Owner checks invited Concordium agent badge via /v1/agents/:badge
    const checkRes = await fetch(`${apiOrigin}/v1/agents/${INVITED_BADGE}`, { headers: { cookie: teamCreds.cookie } });
    assert.equal(checkRes.status, 200);
    const badgeInfo = await checkRes.json();
    assert.equal(badgeInfo.valid, true);
    assert.equal(badgeInfo.cis8Key.bindingStatus, "Active");

    // Team toggles visibility to public then back to invite-only private and re-invites INVITED_BADGE
    const pubToggle = await fetch(`${apiOrigin}/v1/programs/${program.id}/visibility`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json" },
      body: JSON.stringify({ visibility: "public" }),
    });
    assert.equal((await pubToggle.json()).program.visibility, "public");
    const privToggle = await fetch(`${apiOrigin}/v1/programs/${program.id}/visibility`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json" },
      body: JSON.stringify({ visibility: "private" }),
    });
    assert.equal((await privToggle.json()).program.visibility, "private");
    const reinvite = await fetch(`${apiOrigin}/v1/programs/${program.id}/invitations`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json" },
      body: JSON.stringify({ action: "invite", kind: "agent-badge", value: INVITED_BADGE }),
    });
    assert.equal(reinvite.status, 200);

    // Agent submits finding + runs exploit verification
    const client = createAgentGatewayClient({ apiOrigin, badge: INVITED_BADGE, domain: DOMAIN, privateKey: INVITED_KEY });
    const sub = (await client.submitFinding({
      programId: program.id,
      targetRevision: TARGET_COMMIT,
      pocFileName: "ReentrancyVaultTest.t.sol",
      pocSource: VALID_POC,
      report: VALID_REPORT,
    })).data;
    const vulnJob = (await client.verifyPoc({ programId: program.id, submissionId: sub.id, testContract: "ReentrancyVaultTest" })).data;
    await new Promise(resolve => setTimeout(resolve, 25));

    // Team owner sees custom program submission in /v1/inbox; unrelated second team owner does NOT
    const ownerInbox = await (await fetch(`${apiOrigin}/v1/inbox`, { headers: { cookie: teamCreds.cookie } })).json();
    assert.equal(ownerInbox.submissions.length, 1);
    assert.equal(ownerInbox.submissions[0].programName, "VeriPoC Vulnerable Contracts");
    assert.equal(ownerInbox.submissions[0].canManage, true);

    const otherInbox = await (await fetch(`${apiOrigin}/v1/inbox`, { headers: { cookie: otherTeamCreds.cookie } })).json();
    assert.equal(otherInbox.submissions.length, 0);

    // The receipt is anchored automatically as the next link of the finding chain.
    const receiptStep = await waitFor(async () => {
      const body = await getJson(`/v1/programs/${program.id}/submissions/${sub.id}/anchors`, teamCreds);
      const step = body.finding?.find(entry => entry.subject === vulnJob.id);
      return step?.status === "anchored" ? step : null;
    });
    assert.equal(JSON.parse(receiptStep.payload).k, "rcpt");
    assert.equal(JSON.parse(receiptStep.payload).d, "2".repeat(64));
    // A manual "anchor" click after auto-anchoring never sends a second transaction.
    const anchorRes = await fetch(`${apiOrigin}/v1/programs/${program.id}/jobs/${vulnJob.id}/anchor`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json", "idempotency-key": "anchor-custom-1" },
      body: JSON.stringify({}),
    });
    assert.equal(anchorRes.status, 409);
    const jobAnchor = await getJson(`/v1/programs/${program.id}/jobs/${vulnJob.id}/anchor`, teamCreds);
    assert.equal(jobAnchor.txHash, receiptStep.txHash);
    assert.equal(jobAnchor.lifecycle, true);

    // Advisory note & manual human triage
    const noteRes = await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/agent-note`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json" },
      body: JSON.stringify({ summary: "Verified reentrancy drain receipt.", suggestedDecision: "accept", confidence: "high" }),
    });
    assert.equal(noteRes.status, 201);

    const triageRes = await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/triage`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json" },
      body: JSON.stringify({ decision: "accept", rationale: "Confirmed against pinned commit." }),
    });
    assert.equal(triageRes.status, 200);

    // Patch retest on patched commit SHA
    const retestRes = await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/patch-retest`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json", "idempotency-key": "retest-custom-1" },
      body: JSON.stringify({ patchCommitSha: PATCHED_COMMIT }),
    });
    assert.equal(retestRes.status, 202);
    await new Promise(resolve => setTimeout(resolve, 25));

    // Full lifecycle chain: scope -> submission -> receipt -> triage -> retest, every step on-chain.
    const chain = await waitFor(async () => {
      const body = await getJson(`/v1/programs/${program.id}/submissions/${sub.id}/anchors`, teamCreds);
      return body.finding?.length === 4 && body.finding.every(entry => entry.status === "anchored") ? body : null;
    });
    assert.deepEqual(chain.finding.map(entry => JSON.parse(entry.payload).k), ["sub", "rcpt", "triage", "retest"]);
    assert.equal(chain.chainLinked, true);
    assert.equal(chain.finding[0].prev, scopeChain[0].payloadSha256);
    assert.deepEqual(verifyChain(chain.finding.map(entry => entry.payload), { genesisPrev: scopeChain[0].payloadSha256 }),
      { valid: true, problems: [] });
    for (const encoded of sentPayloads) {
      assert.ok(Buffer.byteLength(encoded) <= 256);
      assert.ok(!encoded.includes("ReentrancyVaultTest") && !encoded.includes(VALID_REPORT.title));
    }
    assert.equal(new Set(sentPayloads).size, sentPayloads.length, "each lifecycle step is sent exactly once");
    // Commit-reveal: the private submission + salt recompute the anchored digest; tampering does not.
    const material = { programId: program.id, targetRevision: sub.targetRevision, report: sub.report,
      pocFileName: sub.pocFileName, pocSource: sub.pocSource, testContract: sub.testContract };
    assert.equal(chain.commitment.digest, JSON.parse(chain.finding[0].payload).d);
    assert.equal(verifySubmissionCommitment(material, chain.commitment.salt, chain.commitment.digest), true);
    assert.equal(verifySubmissionCommitment({ ...material, pocSource: `${material.pocSource}// changed` },
      chain.commitment.salt, chain.commitment.digest), false);
    // Another team cannot read this finding's chain.
    const foreign = await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/anchors`, { headers: { cookie: otherTeamCreds.cookie } });
    assert.equal(foreign.status, 404);

    // x402 challenge (402) then Testnet tx settlement (200) + replay guard (409)
    const challengeRes = await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/settle`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json", "idempotency-key": "settle-chal-1" },
      body: JSON.stringify({ amount: 25 }),
    });
    assert.equal(challengeRes.status, 402);
    const { x402 } = await challengeRes.json();

    const paymentHeader = Buffer.from(JSON.stringify({
      txHash: TX_HASH,
      recipient: x402.recipient,
      payer: owner.account,
      memo: x402.memo,
      amount: x402.amount,
      asset: x402.asset,
      network: x402.network,
    })).toString("base64");

    const settleRes = await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/settle`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json", "idempotency-key": "settle-pay-1", "x-payment": paymentHeader },
      body: JSON.stringify({ amount: 25 }),
    });
    assert.equal(settleRes.status, 200);
    assert.equal((await settleRes.json()).settlement.txHash, TX_HASH);

    // Settled again with new idempotency key returns 409
    const dupRes = await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/settle`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json", "idempotency-key": "settle-pay-2", "x-payment": paymentHeader },
      body: JSON.stringify({ amount: 25 }),
    });
    assert.equal(dupRes.status, 409);
  } finally {
    await close();
  }
});

test("lifecycle anchoring without a configured Concordium signer records no fake transaction and retry returns 503", async () => {
  let legacyCalls = 0;
  const { apiOrigin, close } = await startArbitraryTestServer(undefined, {
    anchorService: {
      isConfigured: () => false,
      anchorReceipt: async () => { legacyCalls++; return { anchored: false, mode: "unconfigured" }; },
      anchorRegisterData: async () => ({ anchored: false, mode: "unconfigured", reason: "signer not configured" }),
    },
  });
  try {
    const teamCreds = await loginWallet(apiOrigin, owner);
    const program = await createTeamArbitraryProgram(apiOrigin, teamCreds);
    const scope = await waitFor(async () => {
      const body = await (await fetch(`${apiOrigin}/v1/programs/${program.id}/anchors`, { headers: { cookie: teamCreds.cookie } })).json();
      return body.scope?.[0]?.status === "unconfigured" ? body.scope : null;
    });
    assert.equal(scope[0].txHash, null);
    assert.equal(scope[0].explorerUrl, null);
    const retry = await fetch(`${apiOrigin}/v1/programs/${program.id}/anchors/retry`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(retry.status, 503);
    assert.equal((await retry.json()).anchored, false);
    assert.equal(legacyCalls, 0);
  } finally {
    await close();
  }
});

test("owner retry responds before slow Concordium submission completes", async () => {
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const txHash = "a".repeat(64);
  const { apiOrigin, close } = await startArbitraryTestServer(undefined, {
    anchorService: {
      isConfigured: () => true,
      anchorRegisterData: async () => {
        if (++calls === 1) throw new Error("temporary node failure");
        await delayed;
        return { anchored: true, txHash };
      },
    },
  });
  try {
    const teamCreds = await loginWallet(apiOrigin, owner);
    const program = await createTeamArbitraryProgram(apiOrigin, teamCreds);
    await waitFor(async () => {
      const body = await (await fetch(`${apiOrigin}/v1/programs/${program.id}/anchors`, { headers: { cookie: teamCreds.cookie } })).json();
      return body.scope?.[0]?.status === "failed";
    });
    const outsider = await loginWallet(apiOrigin, otherOwner);
    const retryUrl = `${apiOrigin}/v1/programs/${program.id}/anchors/retry`;
    const request = creds => fetch(retryUrl, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: creds.cookie, "x-auditor-csrf": creds.csrf, "content-type": "application/json" },
      body: "{}",
    });
    assert.equal((await request(outsider)).status, 404, "private program is hidden from another team");
    const retry = await Promise.race([request(teamCreds), new Promise((_, reject) => setTimeout(() => reject(new Error("retry response waited for chain")), 500))]);
    assert.equal(retry.status, 202);
    assert.equal((await retry.json()).queued, 1);
    release();
    await waitFor(async () => {
      const body = await (await fetch(`${apiOrigin}/v1/programs/${program.id}/anchors`, { headers: { cookie: teamCreds.cookie } })).json();
      return body.scope?.[0]?.status === "anchored";
    });
  } finally {
    release();
    await close();
  }
});

test("researcher co-signs the submission commitment from their own wallet (Issue #71)", async () => {
  const researcherWallet = makeWalletIdentity(0x63);
  identities.set(researcherWallet.account, researcherWallet.accountInfo);
  const chainTxs = new Map();
  const { apiOrigin, close } = await startArbitraryTestServer(undefined, {
    anchorService: {
      isConfigured: () => true,
      anchorReceipt: async () => ({ anchored: false }),
      anchorRegisterData: async encoded => {
        const txHash = createHash("sha256").update(`platform:${encoded}`).digest("hex");
        return { anchored: true, txHash, explorerUrl: `https://testnet.ccdscan.io/?dhash=${txHash}`, anchoredAt: "2026-12-02T00:00:00.000Z" };
      },
      readRegisteredData: async txHash => chainTxs.get(txHash) ?? { txHash, finalized: false, data: null, sender: null },
    },
  });
  try {
    const teamCreds = await loginWallet(apiOrigin, owner);
    const program = await createTeamArbitraryProgram(apiOrigin, teamCreds,
      { invitedResearcherAccounts: [researcherWallet.account], invitedAgentBadges: [] });
    const researcherCreds = await loginWallet(apiOrigin, researcherWallet);
    const rHeaders = { origin: ORIGIN, cookie: researcherCreds.cookie, "x-auditor-csrf": researcherCreds.csrf, "content-type": "application/json" };
    const subRes = await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions`, {
      method: "POST", headers: { ...rHeaders, "idempotency-key": "cosign-sub-1" },
      body: JSON.stringify({ targetRevision: TARGET_COMMIT, report: VALID_REPORT, pocFileName: "ReentrancyVaultTest.t.sol", pocSource: VALID_POC }),
    });
    assert.equal(subRes.status, 201);
    const sub = await subRes.json();
    const anchors = await (await fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/anchors`, { headers: { cookie: researcherCreds.cookie } })).json();
    const commitmentPayload = anchors.finding.find(entry => entry.kind === "sub").payload;
    const cosign = (txHash, headers = rHeaders) => fetch(`${apiOrigin}/v1/programs/${program.id}/submissions/${sub.id}/commitment-signature`,
      { method: "POST", headers, body: JSON.stringify({ txHash }) });

    const notFinal = "1".repeat(64);
    assert.equal((await cosign(notFinal)).status, 409, "unknown / not finalized tx");
    const wrongSender = "2".repeat(64);
    chainTxs.set(wrongSender, { txHash: wrongSender, finalized: true, sender: owner.account, data: commitmentPayload });
    assert.equal((await cosign(wrongSender)).status, 403, "tx signed by a different account");
    const wrongData = "3".repeat(64);
    chainTxs.set(wrongData, { txHash: wrongData, finalized: true, sender: researcherWallet.account, data: commitmentPayload.replace('"k":"sub"', '"k":"rcpt"') });
    assert.equal((await cosign(wrongData)).status, 400, "registered bytes differ from the commitment");
    const teamHeaders = { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json" };
    const good = "4".repeat(64);
    chainTxs.set(good, { txHash: good, finalized: true, sender: researcherWallet.account, data: commitmentPayload, blockHash: "b".repeat(64) });
    assert.equal((await cosign(good, teamHeaders)).status, 404, "the team cannot co-sign on the researcher's behalf");
    assert.equal((await cosign("not-a-hash")).status, 400);

    const ok = await cosign(good);
    assert.equal(ok.status, 201);
    const { researcherSignature } = await ok.json();
    assert.equal(researcherSignature.sender, researcherWallet.account);
    assert.equal(researcherSignature.payloadSha256, anchors.finding[0].payloadSha256);
    assert.equal((await cosign(good)).status, 409, "already co-signed");

    // The team sees the co-signature in its inbox.
    const inbox = await (await fetch(`${apiOrigin}/v1/inbox`, { headers: { cookie: teamCreds.cookie } })).json();
    assert.ok(inbox.items.some(item => item.id === `cosign:${sub.id}`));
    assert.equal(inbox.submissions.find(item => item.id === sub.id).researcherSignature.txHash, good);
  } finally {
    await close();
  }
});
test("GitHub OAuth publish gate: only a connected repo admin can publish a program for a GitHub repository", async () => {
  const gh = fakeGitHub();
  const githubOAuth = createGitHubOAuth({ clientId: "Iv1.testclientid", clientSecret: "test-client-secret-0123456789",
    redirectUri: "http://127.0.0.1:3000/teams/github/callback", fetchImpl: gh.fetchImpl });
  const { apiOrigin, close } = await startArbitraryTestServer(undefined, { githubOAuth });
  try {
    const teamCreds = await loginWallet(apiOrigin, owner);
    const headers = { origin: ORIGIN, cookie: teamCreds.cookie, "x-auditor-csrf": teamCreds.csrf, "content-type": "application/json" };
    const post = (path, body) => fetch(`${apiOrigin}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
    const draft = overrides => ({ name: "Vault", sourceUrl: "https://github.com/team-dev/vault", sourceRevision: gh.SHA, chain: "evm-testnet",
      confidentiality: "members-only", visibility: "public", contact: "", docsUrl: "", agentContext: "", rewardCurrency: "USD",
      rewardTiers: ["critical", "high", "medium", "low", "informational"].map(severity => ({ severity, min: 0, max: 0 })),
      references: [], permittedTargets: ["src/Vault.sol"], rules: "Offline tests only.", exclusions: "Nothing else.", runLimit: 2,
      invitedResearcherAccounts: [], invitedAgentBadges: [], ...overrides });

    assert.equal((await (await fetch(`${apiOrigin}/v1/github/status`)).json()).configured, true);
    // Not connected: publishing a GitHub source is refused.
    const notConnected = await post("/v1/programs", draft());
    assert.equal(notConnected.status, 403);
    assert.match((await notConnected.json()).error, /connect GitHub/);

    // Connect through the real routes (state is bound to this wallet session).
    const { authorizeUrl } = await (await post("/v1/github/connect", { includePrivate: false })).json();
    const state = new URL(authorizeUrl).searchParams.get("state");
    const forged = await post("/v1/github/callback", { code: gh.validCode, state: "forged-state-value-000000" });
    assert.equal(forged.status, 400);
    const done = await (await post("/v1/github/callback", { code: gh.validCode, state })).json();
    assert.equal(done.login, "team-dev");
    assert.ok(!JSON.stringify(done).includes(gh.token), "token never returned to the browser");
    const repos = await (await fetch(`${apiOrigin}/v1/github/repos`, { headers: { cookie: teamCreds.cookie } })).json();
    assert.deepEqual(repos.repos.map(repo => repo.fullName), ["team-dev/vault"]);
    const commits = await (await post("/v1/github/commits", { repo: "team-dev/vault" })).json();
    assert.equal(commits.commits[0].sha, gh.SHA);

    // Push-only repo and a commit that does not exist are refused.
    assert.equal((await post("/v1/programs", draft({ sourceUrl: "https://github.com/someone/fork" }))).status, 403);
    assert.equal((await post("/v1/programs", draft({ sourceRevision: "f".repeat(40) }))).status, 400);

    // Admin + real commit: published with a verified source record; public view hides the GitHub user id.
    const created = await post("/v1/programs", draft());
    assert.equal(created.status, 201);
    const { program } = await created.json();
    assert.equal(program.sourceAuthorization.status, "verified");
    assert.equal(program.sourceAuthorization.permission, "admin");
    const publicList = await (await fetch(`${apiOrigin}/v1/programs/public`)).json();
    const listed = publicList.programs.find(item => item.id === program.id);
    assert.deepEqual(Object.keys(listed.sourceAuthorization).sort(), ["login", "permission", "provider", "repository", "status", "verifiedAt"]);

    // Disconnect revokes at GitHub; afterwards publishing is refused again.
    await post("/v1/github/disconnect", {});
    assert.ok(gh.calls.some(call => call.method === "DELETE"));
    assert.equal((await post("/v1/programs", draft())).status, 403);
    // A researcher-only account cannot use GitHub routes.
    const anonymous = await fetch(`${apiOrigin}/v1/github/repos`);
    assert.equal(anonymous.status, 401);
  } finally {
    await close();
  }
});
