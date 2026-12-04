import test from "node:test";
import assert from "node:assert/strict";
import {
  ANCHOR_KINDS, buildLifecyclePayload, canonicalJson, createAnchorLedger, createSubmissionCommitment,
  parseLifecyclePayload, scopeDigest, triageDigest, verifyChain, verifySubmissionCommitment,
} from "./lifecycle-anchor.mjs";
import { decodeRegisteredData } from "./concordium-anchor.mjs";
import { createAnchorQueue } from "../../apps/api/anchor-queue.mjs";

const PROGRAM = "0b8f7c7e-1d2a-4c51-9a63-2f3d4e5f6a7b";
const SUB = "5c1e2d3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const JOB = "7d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a";
const hex = ch => ch.repeat(64);

test("canonical JSON is key-order independent and rejects ambiguous values", () => {
  assert.equal(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] }), canonicalJson({ a: [2, { c: 4, d: 3 }], b: 1 }));
  assert.throws(() => canonicalJson({ a: Number.NaN }), /non-finite/);
});

test("lifecycle payloads stay under the 256-byte RegisterData limit for every kind", () => {
  for (const kind of Object.values(ANCHOR_KINDS)) {
    const { encoded } = buildLifecyclePayload({ kind, programId: PROGRAM, subject: SUB, digest: hex("a"), prev: hex("b") });
    assert.ok(Buffer.byteLength(encoded) <= 256, `${kind} payload is ${Buffer.byteLength(encoded)} bytes`);
    assert.equal(parseLifecyclePayload(encoded).encoded, encoded);
  }
});

test("lifecycle payload rejects unknown kinds, plaintext digests, bad prev and oversize ids", () => {
  const base = { kind: "sub", programId: PROGRAM, subject: SUB, digest: hex("a") };
  assert.throws(() => buildLifecyclePayload({ ...base, kind: "exploit" }), /unknown lifecycle anchor kind/);
  assert.throws(() => buildLifecyclePayload({ ...base, digest: "function testExploit() public {}" }), /64-hex digest/);
  assert.throws(() => buildLifecyclePayload({ ...base, prev: "not-a-hash" }), /prev must be/);
  assert.throws(() => buildLifecyclePayload({ ...base, subject: "x".repeat(41) }), /subject id/);
  assert.equal(parseLifecyclePayload('{"v":2,"k":"sub","p":"x"}'), null);
  // Non-canonical spacing is rejected so one commitment has exactly one byte representation.
  const { encoded } = buildLifecyclePayload(base);
  assert.equal(parseLifecyclePayload(encoded.replace(",", ", ")), null);
});

test("commit-reveal: same material + salt verifies, any change or wrong salt fails", () => {
  const material = { programId: PROGRAM, targetRevision: "a".repeat(40), report: { title: "Reentrancy" },
    pocFileName: "Exploit.t.sol", pocSource: "contract ExploitTest {}", testContract: "ExploitTest" };
  const commitment = createSubmissionCommitment(material);
  assert.match(commitment.salt, /^[a-f0-9]{64}$/);
  assert.equal(verifySubmissionCommitment(material, commitment.salt, commitment.digest), true);
  assert.equal(verifySubmissionCommitment({ ...material, pocSource: "contract Other {}" }, commitment.salt, commitment.digest), false);
  assert.equal(verifySubmissionCommitment(material, hex("0"), commitment.digest), false);
  assert.notEqual(createSubmissionCommitment(material).digest, commitment.digest, "fresh salt hides identical submissions");
  assert.throws(() => createSubmissionCommitment(material, { salt: "short" }), /salt/);
});

test("scope and triage digests change when committed fields change", () => {
  const program = { id: PROGRAM, ownerAccount: "acct", name: "Vault", sourceUrl: "https://github.com/a/b",
    sourceRevision: "a".repeat(40), chain: "evm-local", permittedTargets: ["src/Vault.sol"], rules: "r", exclusions: "e",
    rewardCurrency: "USD", rewardTiers: [{ severity: "critical", min: 1, max: 2 }], runLimit: 3 };
  assert.notEqual(scopeDigest(program), scopeDigest({ ...program, rewardTiers: [{ severity: "critical", min: 0, max: 2 }] }));
  const triage = { submissionId: SUB, decision: "accept", rationale: "ok", decidedBy: "acct", decidedAt: "2026-12-01T00:00:00.000Z" };
  assert.notEqual(triageDigest(triage), triageDigest({ ...triage, decision: "reject" }));
});

test("ledger enforces prev = chain head and rejects re-anchoring the same step", () => {
  const ledger = createAnchorLedger();
  const scope = ledger.append(`program:${PROGRAM}`, { kind: "scope", programId: PROGRAM, subject: "scope-1", digest: hex("1"), prev: null });
  const genesis = scope.payloadSha256;
  const key = `finding:${SUB}`;
  assert.throws(() => ledger.append(key, { kind: "sub", programId: PROGRAM, subject: SUB, digest: hex("2"), prev: hex("9") }, { genesis }),
    error => error.status === 409 && /prev hash/.test(error.message));
  const sub = ledger.append(key, { kind: "sub", programId: PROGRAM, subject: SUB, digest: hex("2"), prev: genesis }, { genesis });
  assert.throws(() => ledger.append(key, { kind: "rcpt", programId: PROGRAM, subject: JOB, digest: hex("3"), prev: genesis }),
    /prev hash/, "skipping a link is rejected");
  const rcpt = ledger.append(key, { kind: "rcpt", programId: PROGRAM, subject: JOB, digest: hex("3"), prev: sub.payloadSha256 });
  assert.throws(() => ledger.append(key, { kind: "rcpt", programId: PROGRAM, subject: JOB, digest: hex("3"), prev: rcpt.payloadSha256 }),
    error => error.status === 409 && /already anchored/.test(error.message));
  assert.deepEqual(verifyChain(ledger.list(key).map(entry => entry.encoded), { genesisPrev: genesis }), { valid: true, problems: [] });
  const restored = createAnchorLedger(JSON.parse(JSON.stringify(ledger.toJSON())));
  assert.equal(restored.head(key), rcpt.payloadSha256);
});

test("verifyChain detects a reordered or foreign link", () => {
  const ledger = createAnchorLedger();
  const key = `finding:${SUB}`;
  const a = ledger.append(key, { kind: "sub", programId: PROGRAM, subject: SUB, digest: hex("2"), prev: null });
  const b = ledger.append(key, { kind: "rcpt", programId: PROGRAM, subject: JOB, digest: hex("3"), prev: a.payloadSha256 });
  const c = ledger.append(key, { kind: "triage", programId: PROGRAM, subject: SUB, digest: hex("4"), prev: b.payloadSha256 });
  assert.equal(verifyChain([a.encoded, c.encoded, b.encoded]).valid, false);
  assert.equal(verifyChain([a.encoded, b.encoded], { genesisPrev: hex("f") }).valid, false);
});

test("anchor queue records real tx hashes, never fakes one when unconfigured, and is retryable", async () => {
  const ledger = createAnchorLedger();
  const key = `program:${PROGRAM}`;
  const entry = ledger.append(key, { kind: "scope", programId: PROGRAM, subject: "scope-1", digest: hex("1"), prev: null });
  let configured = false;
  let sends = 0;
  const service = {
    anchorRegisterData: async () => {
      if (!configured) return { anchored: false, mode: "unconfigured", reason: "no signer" };
      sends++;
      return { anchored: true, txHash: hex("c"), explorerUrl: "https://testnet.ccdscan.io/x", anchoredAt: "2026-12-01T00:00:00.000Z" };
    },
  };
  const queue = createAnchorQueue({ ledger, anchorService: service });
  const unconfigured = await queue.enqueue(key, entry.payloadSha256);
  assert.equal(unconfigured.status, "unconfigured");
  assert.equal(unconfigured.txHash, null);
  configured = true;
  const anchored = await queue.retry(key, entry.payloadSha256);
  assert.equal(anchored.status, "anchored");
  assert.equal(anchored.txHash, hex("c"));
  await queue.retry(key, entry.payloadSha256);
  await queue.enqueue(key, entry.payloadSha256);
  assert.equal(sends, 1, "an anchored step is never sent twice");
});

test("anchor queue marks node errors as failed and keeps a malformed tx hash out of the ledger", async () => {
  const ledger = createAnchorLedger();
  const key = `program:${PROGRAM}`;
  const one = ledger.append(key, { kind: "scope", programId: PROGRAM, subject: "scope-1", digest: hex("1"), prev: null });
  const two = ledger.append(key, { kind: "scope", programId: PROGRAM, subject: "scope-2", digest: hex("2"), prev: one.payloadSha256 });
  const queue = createAnchorQueue({ ledger, anchorService: { anchorRegisterData: async encoded => {
    if (encoded === one.encoded) throw new Error("node unavailable");
    return { anchored: true, txHash: "not-a-hash" };
  } } });
  assert.equal((await queue.enqueue(key, one.payloadSha256)).status, "failed");
  const bogus = await queue.enqueue(key, two.payloadSha256);
  assert.notEqual(bogus.status, "anchored");
  assert.equal(bogus.txHash, null);
});

test("registered data decoding strips the DataBlob length prefix", () => {
  const payload = '{"v":2}';
  const prefixed = Buffer.concat([Buffer.from([0, payload.length]), Buffer.from(payload)]).toString("hex");
  assert.equal(decodeRegisteredData(prefixed), payload);
  assert.equal(decodeRegisteredData(Buffer.from(payload).toString("hex")), payload);
});
