import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Worker } from "node:worker_threads";
import { DEMO_PROGRAM } from "./program.mjs";
import { createApiServer, resolveClientIp } from "./server.mjs";
import { ACTIVE_CONCORDIUM_NETWORK } from "./x402.mjs";

const REPORT = {
  title: "First-deposit inflation drains second depositor",
  location: "FixtureVault.sol#L18-L33",
  rootCause: "Share rounding uses live balance without virtual offset.",
  impact: "Subsequent depositors receive zero shares.",
  invariant: "Positive assets deposit must mint non-zero shares.",
  reproduction: "Deposit 1 wei, donate, then second deposit receives 0 shares.",
};

const FAKE_RECEIPT = {
  receiptVersion: 1,
  programId: "demo-vault",
  kind: "verify",
  status: "reproduced",
  input: { sourceSha256: DEMO_PROGRAM.workerInputSha256 },
  receiptHash: "a".repeat(64),
};

async function waitForJob(url, jobId, token) {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${url}/v1/programs/demo-vault/jobs/${jobId}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (data.state === "finished") return data;
    await new Promise(r => setTimeout(r, 15));
  }
  throw new Error(`job ${jobId} did not finish`);
}

const TOKENS = {
  token: "api-token-0123456789abcdef0123456789",
  teamToken: "team-secret-0123456789abcdef01234567",
  researcherToken: "researcher-secret-0123456789abcdef01",
};

async function start(options) {
  const srv = createApiServer(options);
  await new Promise(resolvePromise => srv.listen(0, "127.0.0.1", resolvePromise));
  const { port } = srv.address();
  return { server: srv, url: `http://127.0.0.1:${port}` };
}

test("state-store persists submissions, jobs, triage, anchor, and settled txHashes across restarts", async t => {
  const dir = mkdtempSync(join(tmpdir(), "veripoc-state-"));
  const stateStorePath = join(dir, "state.json");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const common = {
    ...TOKENS,
    stateStorePath,
    execute: async (_kind, payload) => ({
      status: payload.fixture === "patched" ? "not_reproduced" : "reproduced",
      reason: "mock-exec",
      exitCode: payload.fixture === "patched" ? 1 : 0,
      receipt: {
        ...FAKE_RECEIPT,
        status: payload.fixture === "patched" ? "not_reproduced" : "reproduced",
        receiptHash: (payload.fixture === "patched" ? "b" : "a").repeat(64),
      },
    }),
    anchorService: {
      isConfigured: () => true,
      anchorReceipt: async payload => ({
        anchored: true,
        network: "concordium-testnet",
        txHash: "c".repeat(64),
        receiptSha256: payload.receiptSha256,
      }),
    },
    verifyPaymentOnChain: async txHash => ({ verified: true, txHash }),
  };

  const s1 = await start(common);
  const subKey = "persist-sub-0001";
  let sub;
  try {
    const subRes = await fetch(`${s1.url}/v1/programs/demo-vault/submissions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TOKENS.researcherToken}`,
        "content-type": "application/json",
        "idempotency-key": subKey,
      },
      body: JSON.stringify({
        claim: "donation-share-inflation",
        targetSha256: DEMO_PROGRAM.targetSha256,
        report: REPORT,
      }),
    });
    assert.equal(subRes.status, 201);
    sub = await subRes.json();

    const vulnRes = await fetch(`${s1.url}/v1/programs/demo-vault/submissions/${sub.id}/jobs`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TOKENS.researcherToken}`,
        "content-type": "application/json",
        "idempotency-key": "persist-vuln-0001",
      },
      body: JSON.stringify({ artifactFormat: "repo-fixture-v1", fixture: "vulnerable" }),
    });
    assert.equal(vulnRes.status, 202);
    const vulnJob = await vulnRes.json();

    const retestRes = await fetch(`${s1.url}/v1/programs/demo-vault/submissions/${sub.id}/patch-retest`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TOKENS.teamToken}`,
        "idempotency-key": "persist-patch-0001",
      },
    });
    assert.equal(retestRes.status, 202);
    const retestJob = await retestRes.json();
    await waitForJob(s1.url, vulnJob.id, TOKENS.teamToken);
    await waitForJob(s1.url, retestJob.id, TOKENS.teamToken);

    const triageRes = await fetch(`${s1.url}/v1/programs/demo-vault/submissions/${sub.id}/triage`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TOKENS.teamToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ decision: "accept", rationale: "confirmed" }),
    });
    assert.equal(triageRes.status, 200);

    const anchorRes = await fetch(`${s1.url}/v1/programs/demo-vault/jobs/${vulnJob.id}/anchor`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TOKENS.teamToken}`,
        "idempotency-key": "persist-anchor-0001",
      },
    });
    assert.equal(anchorRes.status, 201);

    const settleTermsRes = await fetch(`${s1.url}/v1/programs/demo-vault/submissions/${sub.id}/settle`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TOKENS.teamToken}`,
        "content-type": "application/json",
        "idempotency-key": "persist-settle-0001",
      },
      body: JSON.stringify({
        amount: "25.00",
        recipient: "4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm",
      }),
    });
    assert.equal(settleTermsRes.status, 402);

    const txHash = "d".repeat(64);
    const xPayment = Buffer.from(JSON.stringify({
      txHash,
      network: ACTIVE_CONCORDIUM_NETWORK,
      amount: "25.00",
      recipient: "4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm",
    })).toString("base64");
    const settledRes = await fetch(`${s1.url}/v1/programs/demo-vault/submissions/${sub.id}/settle`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TOKENS.teamToken}`,
        "content-type": "application/json",
        "idempotency-key": "persist-settle-0001",
        "x-payment": xPayment,
      },
      body: JSON.stringify({
        amount: "25.00",
        recipient: "4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm",
      }),
    });
    assert.equal(settledRes.status, 200);
  } finally {
    s1.server.close();
  }

  // Boot a second server instance pointing at the same state file.
  const s2 = await start(common);
  t.after(() => s2.server.close());

  const inboxRes = await fetch(`${s2.url}/v1/inbox`, {
    headers: { authorization: `Bearer ${TOKENS.teamToken}` },
  });
  assert.equal(inboxRes.status, 200);
  const inbox = await inboxRes.json();
  assert.equal(inbox.submissions.length, 1);
  assert.equal(inbox.submissions[0].id, sub.id);
  assert.equal(inbox.submissions[0].triage.decision, "accept");
  assert.equal(inbox.submissions[0].settlement.txHash, "d".repeat(64));

  // Idempotency key replay must return original submission after restart.
  const replaySubRes = await fetch(`${s2.url}/v1/programs/demo-vault/submissions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKENS.researcherToken}`,
      "content-type": "application/json",
      "idempotency-key": subKey,
    },
    body: JSON.stringify({
      claim: "donation-share-inflation",
      targetSha256: DEMO_PROGRAM.targetSha256,
      report: REPORT,
    }),
  });
  assert.equal(replaySubRes.status, 201);
  assert.equal((await replaySubRes.json()).id, sub.id);

  // Replaying the same settlement txHash under a new submission must be rejected after restart.
  const sub2Res = await fetch(`${s2.url}/v1/programs/demo-vault/submissions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKENS.researcherToken}`,
      "content-type": "application/json",
      "idempotency-key": "persist-sub-0002",
    },
    body: JSON.stringify({
      claim: "donation-share-inflation",
      targetSha256: DEMO_PROGRAM.targetSha256,
      report: REPORT,
    }),
  });
  const sub2 = await sub2Res.json();
  const v2 = await fetch(`${s2.url}/v1/programs/demo-vault/submissions/${sub2.id}/jobs`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKENS.researcherToken}`,
      "content-type": "application/json",
      "idempotency-key": "persist-vuln-0002",
    },
    body: JSON.stringify({ artifactFormat: "repo-fixture-v1", fixture: "vulnerable" }),
  });
  assert.equal(v2.status, 202);
  const v2Job = await v2.json();
  const p2 = await fetch(`${s2.url}/v1/programs/demo-vault/submissions/${sub2.id}/patch-retest`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKENS.teamToken}`,
      "idempotency-key": "persist-patch-0002",
    },
  });
  assert.equal(p2.status, 202);
  const p2Job = await p2.json();
  await waitForJob(s2.url, v2Job.id, TOKENS.teamToken);
  await waitForJob(s2.url, p2Job.id, TOKENS.teamToken);

  const reusedPayment = Buffer.from(JSON.stringify({
    txHash: "d".repeat(64),
    network: ACTIVE_CONCORDIUM_NETWORK,
    amount: "25.00",
    recipient: "4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm",
  })).toString("base64");
  const dupSettleRes = await fetch(`${s2.url}/v1/programs/demo-vault/submissions/${sub2.id}/settle`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKENS.teamToken}`,
      "content-type": "application/json",
      "idempotency-key": "persist-settle-0002",
      "x-payment": reusedPayment,
    },
    body: JSON.stringify({
      amount: "25.00",
      recipient: "4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm",
    }),
  });
  assert.equal(dupSettleRes.status, 409);
  assert.match((await dupSettleRes.json()).error, /already used/i);
});

test("resolveClientIp and trustProxy isolate or ignore x-forwarded-for", async t => {
  assert.equal(resolveClientIp({ headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } }, false), "127.0.0.1");
  assert.equal(resolveClientIp({ headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } }, true), "203.0.113.9");
  assert.equal(resolveClientIp({ headers: { "x-forwarded-for": "not-an-ip" }, socket: { remoteAddress: "127.0.0.1" } }, true), "127.0.0.1");

  const untrusted = await start({ ...TOKENS, trustProxy: false });
  t.after(() => untrusted.server.close());
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${untrusted.url}/v1/auth/concordium/challenge`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${i + 1}` },
      body: JSON.stringify({ account: "invalid" }),
    });
    assert.notEqual(res.status, 429);
  }
  const blocked = await fetch(`${untrusted.url}/v1/auth/concordium/challenge`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.200" },
    body: JSON.stringify({ account: "invalid" }),
  });
  assert.equal(blocked.status, 429);

  const trusted = await start({ ...TOKENS, trustProxy: true });
  t.after(() => trusted.server.close());
  for (let i = 0; i < 30; i++) {
    await fetch(`${trusted.url}/v1/auth/concordium/challenge`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.10" },
      body: JSON.stringify({ account: "invalid" }),
    });
  }
  const otherClient = await fetch(`${trusted.url}/v1/auth/concordium/challenge`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.11" },
    body: JSON.stringify({ account: "invalid" }),
  });
  assert.notEqual(otherClient.status, 429);
});

test("job-worker executes arbitrary-verify jobs off the main event loop", async () => {
  const result = await new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./job-worker.mjs", import.meta.url), {
      workerData: {
        kind: "arbitrary-verify",
        body: {
          sourceUrl: "http://not-github.local/repo",
          sourceRevision: "0123456789abcdef0123456789abcdef01234567",
          pocFileName: "Exploit.t.sol",
          pocSource: "contract ExploitTest {}",
          testContract: "ExploitTest",
        },
      },
    });
    worker.once("message", msg => resolve(msg));
    worker.once("error", reject);
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /https:\/\/github\.com/);
});
