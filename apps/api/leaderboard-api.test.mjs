import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { AccountAddress, buildBasicAccountSigner, signMessage } from "@concordium/web-sdk";
import { createApiServer } from "./server.mjs";

const badge = "JyP9UhUtd9AeJywDRsg5q";
const owner = "4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm";
const lookupAgent = async () => ({ check: { badge_valid: true, network: "testnet", token_address: badge,
  checks: { hash_matches_on_chain: true }, card_sha256: "a".repeat(64), on_chain: { owner_account: owner } },
agent: { network: "testnet", token_address: badge, status: "Active", owner_account: owner,
  metadata_hash_hex: "a".repeat(64), agent_uri: "https://example.test/card" }, binding: { status: "Active" } });

function wallet(seed) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const address = AccountAddress.fromBuffer(Buffer.alloc(32, seed));
  const publicKeyHex = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
  const privateKeyHex = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32).toString("hex");
  const info = {
    accountAddress: address,
    accountThreshold: 1,
    accountCredentials: {
      0: { value: { contents: { credentialPublicKeys: {
        keys: { 0: { verifyKey: publicKeyHex, schemeId: "Ed25519" } }, threshold: 1,
      } } } },
    },
  };
  return { account: address.address, sign: message => signMessage(address, message, buildBasicAccountSigner(privateKeyHex)), info };
}

async function login(origin, identity) {
  const headers = { origin, "content-type": "application/json" };
  const challenge = await (await fetch(`${origin}/v1/auth/concordium/challenge`, {
    method: "POST", headers, body: JSON.stringify({ account: identity.account }),
  })).json();
  const response = await fetch(`${origin}/v1/auth/concordium/verify`, {
    method: "POST", headers, body: JSON.stringify({ account: identity.account, challengeId: challenge.challengeId,
      signature: await identity.sign(challenge.message) }),
  });
  assert.equal(response.status, 200);
  return { cookie: response.headers.get("set-cookie").split(";")[0], csrf: (await response.json()).csrfToken };
}

test("public endpoints expose only approved aggregate; private route and disclosure write require wallet session", async () => {
  const dir = mkdtempSync(join(tmpdir(), "auditor-board-"));
  const file = join(dir, "state.json");
  const sub = { id: "11111111-1111-4111-8111-111111111111", programId: "demo-vault", authorId: `agent:${badge}`,
    report: { title: "Secret finding", impact: "Private exploit detail" }, pocSource: "do not leak",
    jobIds: ["run"], createdAt: "2026-12-10T00:00:00Z",
    triage: { decision: "accept", decidedAt: "2026-12-10T01:00:00Z" },
    disclosure: { teamApproved: true, operatorApproved: true, summary: "" } };
  writeFileSync(file, JSON.stringify({ version: 1, submissions: [[sub.id, sub]], jobs: [["run",
    { state: "finished", result: { status: "reproduced", receipt: { receiptHash: "b".repeat(64) } } }]] }));
  const server = createApiServer({ token: "board-api-test-token-longer-than-thirty-two", stateStorePath: file,
    lookupAgent, checkNetwork: async () => true });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const board = await fetch(`${origin}/v1/leaderboard`);
    assert.equal(board.status, 200);
    const text = await board.text();
    assert.equal(JSON.parse(text).agents[0].privateCount, 1);
    assert.equal(text.includes("Secret finding"), false);
    assert.equal(text.includes("Private exploit detail"), false);
    assert.equal(text.includes("do not leak"), false);
    const detail = await fetch(`${origin}/v1/leaderboard/agents/${badge}`);
    assert.equal(detail.status, 200);
    assert.equal((await detail.json()).agent.acceptedFindings, 1);
    assert.equal((await fetch(`${origin}/v1/leaderboard/agents/${badge}/private`)).status, 401);
    assert.equal((await fetch(`${origin}/v1/leaderboard/submissions/${sub.id}/disclosure`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ approved: false, summary: "" }),
    })).status, 401);
    const unavailable = createApiServer({ token: "board-api-test-token-longer-than-thirty-two",
      stateStorePath: file, lookupAgent: async () => { throw new Error("offline"); }, checkNetwork: async () => true });
    await new Promise(resolve => unavailable.listen(0, "127.0.0.1", resolve));
    try {
      const down = await fetch(`http://127.0.0.1:${unavailable.address().port}/v1/leaderboard`);
      assert.equal(down.status, 503);
    } finally { await new Promise(resolve => unavailable.close(resolve)); }
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("team and badge owner must approve separately; unauthorized account cannot publish or read private reviews", async () => {
  const dir = mkdtempSync(join(tmpdir(), "auditor-board-approval-"));
  const file = join(dir, "state.json");
  const team = wallet(0x41);
  const operator = wallet(0x42);
  const outsider = wallet(0x43);
  const submissionId = "22222222-2222-4222-8222-222222222222";
  writeFileSync(file, JSON.stringify({ version: 1, submissions: [[submissionId, {
    id: submissionId, programId: "demo-vault", authorId: `agent:${badge}`, jobIds: ["run"],
    triage: { decision: "accept", decidedAt: "2026-12-10T00:00:00Z" }, createdAt: "2026-12-10T00:00:00Z",
  }]], jobs: [["run", { state: "finished", result: { status: "reproduced", receipt: { receiptHash: "a" } } }]] }));
  const accounts = new Map([team, operator, outsider].map(item => [item.account, item.info]));
  const server = createApiServer({ token: "board-api-test-token-longer-than-thirty-two", stateStorePath: file,
    teamAccounts: [team.account], lookupAccountInfo: async account => accounts.get(account),
    lookupAgent: async () => { const result = await lookupAgent(); result.agent.owner_account = operator.account;
      result.check.on_chain.owner_account = operator.account; return result; }, checkNetwork: async () => true });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const path = `${origin}/v1/leaderboard/submissions/${submissionId}/disclosure`;
  const request = (session, approved, summary = "") => fetch(path, { method: "POST",
    headers: { origin, cookie: session.cookie, "x-auditor-csrf": session.csrf, "content-type": "application/json" },
    body: JSON.stringify({ approved, summary }) });
  try {
    const teamSession = await login(origin, team);
    const operatorSession = await login(origin, operator);
    const outsiderSession = await login(origin, outsider);
    assert.equal((await request(outsiderSession, true)).status, 403);
    assert.equal((await request(teamSession, true, "Anonymous team-approved contribution")).status, 200);
    assert.equal((await (await fetch(`${origin}/v1/leaderboard`)).json()).agents.length, 0);
    assert.equal((await request(operatorSession, true)).status, 200);
    const profilePath = `${origin}/v1/leaderboard/agents/${badge}/profile`;
    const profileBody = JSON.stringify({ name: "Vault Agent", bio: "Authorized reviews only", skills: ["EVM"], links: [] });
    const saveProfile = session => fetch(profilePath, { method: "POST",
      headers: { origin, cookie: session.cookie, "x-auditor-csrf": session.csrf, "content-type": "application/json" },
      body: profileBody });
    assert.equal((await saveProfile(outsiderSession)).status, 403);
    assert.equal((await saveProfile(operatorSession)).status, 200);
    const board = await (await fetch(`${origin}/v1/leaderboard`)).json();
    assert.equal(board.agents[0].acceptedFindings, 1);
    assert.equal(board.agents[0].name, "Vault Agent");
    assert.equal(board.agents[0].privateCount, 1);
    assert.equal((await fetch(`${origin}/v1/leaderboard/agents/${badge}/private`,
      { headers: { cookie: outsiderSession.cookie } })).status, 403);
    assert.equal((await fetch(`${origin}/v1/leaderboard/agents/${badge}/private`,
      { headers: { cookie: operatorSession.cookie } })).status, 200);
    assert.equal((await request(operatorSession, false)).status, 200);
    assert.equal((await (await fetch(`${origin}/v1/leaderboard`)).json()).agents.length, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("same Concordium account owning both team and badge records both disclosure approvals", async () => {
  const dir = mkdtempSync(join(tmpdir(), "auditor-board-same-owner-"));
  const file = join(dir, "state.json");
  const dual = wallet(0x51);
  const submissionId = "33333333-3333-4333-8333-333333333333";
  writeFileSync(file, JSON.stringify({ version: 1, submissions: [[submissionId, {
    id: submissionId, programId: "demo-vault", authorId: `agent:${badge}`, jobIds: ["run"],
    triage: { decision: "accept", decidedAt: "2026-12-10T00:00:00Z" }, createdAt: "2026-12-10T00:00:00Z",
  }]], jobs: [["run", { state: "finished", result: { status: "reproduced", receipt: { receiptHash: "c" } } }]] }));
  const accounts = new Map([[dual.account, dual.info]]);
  const server = createApiServer({ token: "board-api-test-token-longer-than-thirty-two", stateStorePath: file,
    teamAccounts: [dual.account], lookupAccountInfo: async account => accounts.get(account),
    lookupAgent: async () => { const result = await lookupAgent(); result.agent.owner_account = dual.account;
      result.check.on_chain.owner_account = dual.account; return result; }, checkNetwork: async () => true });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const session = await login(origin, dual);
    const res = await fetch(`${origin}/v1/leaderboard/submissions/${submissionId}/disclosure`, {
      method: "POST",
      headers: { origin, cookie: session.cookie, "x-auditor-csrf": session.csrf, "content-type": "application/json" },
      body: JSON.stringify({ approved: true, summary: "Same-owner verified disclosure" }),
    });
    assert.equal(res.status, 200);
    const { disclosure } = await res.json();
    assert.equal(disclosure.teamApproved, true);
    assert.equal(disclosure.operatorApproved, true);
    const board = await (await fetch(`${origin}/v1/leaderboard`)).json();
    assert.equal(board.agents.length, 1);
    assert.equal(board.agents[0].acceptedFindings, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("seedPublicBounties exposes verified Testnet audit and x402 payout on leaderboard while default remains empty", async () => {
  const token = "board-seed-test-token-longer-than-thirty-two";
  const emptySrv = createApiServer({ token, lookupAgent, checkNetwork: async () => true });
  const seededSrv = createApiServer({ token, seedPublicBounties: true, lookupAgent, checkNetwork: async () => true });
  await new Promise(resolve => emptySrv.listen(0, "127.0.0.1", resolve));
  await new Promise(resolve => seededSrv.listen(0, "127.0.0.1", resolve));
  try {
    const emptyBoard = await (await fetch(`http://127.0.0.1:${emptySrv.address().port}/v1/leaderboard`)).json();
    assert.equal(emptyBoard.agents.length, 0);
    const seededBoard = await (await fetch(`http://127.0.0.1:${seededSrv.address().port}/v1/leaderboard`)).json();
    assert.equal(seededBoard.agents.length, 1);
    assert.equal(seededBoard.agents[0].badge, badge);
    assert.equal(seededBoard.agents[0].acceptedFindings, 1);
    assert.equal(seededBoard.agents[0].wonCcd, "1");
    assert.equal(seededBoard.agents[0].privateCount, 1);
  } finally {
    await new Promise(resolve => emptySrv.close(resolve));
    await new Promise(resolve => seededSrv.close(resolve));
  }
});
