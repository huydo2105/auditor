import test from "node:test";
import assert from "node:assert/strict";
import { buildAgentLeaderboard, formatCcd, validateAgentProfile, validateDisclosure } from "./leaderboard.mjs";

const badge = "JyP9UhUtd9AeJywDRsg5q";
const owner = "4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm";
const base = () => ({ id: "one", programId: "public", authorId: `agent:${badge}`, jobIds: ["run", "rerun"],
  triage: { decision: "accept", severity: "high", decidedAt: "2026-12-10T00:00:00Z" },
  disclosure: { teamApproved: true, operatorApproved: true, summary: "A reviewed finding" },
  settlement: { settled: true, asset: "CCD", amount: "12.5", recipient: owner, explorerUrl: "https://testnet.ccdscan.io/tx" } });
const jobs = new Map([["run", { state: "finished", result: { status: "reproduced", receipt: { receiptHash: "a" } } }],
  ["rerun", { state: "finished", result: { status: "reproduced", receipt: { receiptHash: "b" } } }]]);
const identities = new Map([[badge, { valid: true, ownerAccount: owner, agentCardUrl: "https://example.test/card" }]]);
const programs = new Map([["public", { name: "Public Vault", visibility: "public", status: "active" }],
  ["private", { name: "Secret Vault", visibility: "private", status: "active" }]]);
const board = subs => buildAgentLeaderboard({ submissions: new Map(subs.map(sub => [sub.id, sub])), jobs, programs, identities });

test("accepted reproduced submission counts once and settled CCD is attributed to owner", () => {
  const [row] = board([base()]);
  assert.equal(row.acceptedFindings, 1);
  assert.equal(row.severity.high, 1);
  assert.equal(row.wonCcd, "12.5");
  assert.equal(row.reviews[0].programName, "Public Vault");
  assert.equal(row.reviews[0].paymentUrl, "https://testnet.ccdscan.io/tx");
  assert.equal("ownerAccount" in row, false);
});

test("disclosure, human acceptance, reproduction, and registry identity all gate public ranking", () => {
  for (const change of [
    { disclosure: { teamApproved: false, operatorApproved: true } },
    { disclosure: { teamApproved: true, operatorApproved: false } },
    { triage: { decision: "needs_info" } },
    { jobIds: [] },
    { authorId: "wallet:someone" },
  ]) assert.deepEqual(board([{ ...base(), ...change }]), []);
  assert.deepEqual(buildAgentLeaderboard({ submissions: new Map([["one", base()]]), jobs, programs,
    identities: new Map() }), []);
});

test("private contribution exposes anonymous aggregate only; wrong recipient never counts as won", () => {
  const privateSub = { ...base(), programId: "private", settlement: { ...base().settlement, recipient: "other" } };
  const [row] = board([privateSub]);
  assert.equal(row.acceptedFindings, 1);
  assert.equal(row.privateCount, 1);
  assert.equal(row.wonCcd, "0");
  assert.deepEqual(row.reviews, []);
  assert.equal(JSON.stringify(row).includes("Secret Vault"), false);
});

test("fixed precision and profile input validation", () => {
  assert.equal(formatCcd(1000001n), "1.000001");
  assert.deepEqual(validateAgentProfile({ name: "  Bot  ", bio: "", skills: ["EVM"], links: [] }).skills, ["EVM"]);
  assert.throws(() => validateAgentProfile({ name: "Bot", bio: "", skills: [], links: ["javascript:alert(1)"] }));
  assert.throws(() => validateDisclosure({ approved: true, summary: "x", extra: true }));
});
