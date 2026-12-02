import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Lifecycle anchor chain (Issue #68).
 *
 * Every step of a finding becomes a small public commitment, registered on Concordium as
 * `RegisterData`. Each commitment carries `r` = SHA-256 of the previous commitment's exact
 * bytes, so the steps form a hash chain:
 *
 *   program:  scope v1 -> scope v2 ...
 *   finding:  (scope head) -> submission -> receipt -> triage -> retest -> ...
 *
 * Only digests and opaque ids go on-chain. Exploit code, reports, traces and rationale stay
 * private; the digest lets an authorized party prove later what was committed and when.
 */

export const LIFECYCLE_SCHEMA_VERSION = 2;
export const ANCHOR_KINDS = Object.freeze({
  scope: "scope", submission: "sub", receipt: "rcpt", triage: "triage", retest: "retest",
});
const KIND_CODES = new Set(Object.values(ANCHOR_KINDS));
const MAX_REGISTER_DATA_BYTES = 256;
const HEX_64 = /^[a-f0-9]{64}$/;
const SAFE_ID = /^[a-zA-Z0-9:_-]{3,40}$/;
const SALT_HEX = /^[a-f0-9]{64}$/;

export const sha256Hex = value => createHash("sha256").update(value).digest("hex");

/** Deterministic JSON: object keys sorted recursively, no whitespace. */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) throw new Error("non-finite number in canonical JSON");
    if (value === undefined) throw new Error("undefined in canonical JSON");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).filter(key => value[key] !== undefined).sort()
    .map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

/** Digest of everything a researcher relies on when deciding what is in scope and what it pays. */
export function scopeDigest(program) {
  return sha256Hex(canonicalJson({
    schema: "auditor-scope-v1",
    programId: program.id,
    ownerAccount: program.ownerAccount,
    name: program.name,
    sourceUrl: program.sourceUrl,
    sourceRevision: program.sourceRevision,
    chain: program.chain,
    permittedTargets: program.permittedTargets,
    rules: program.rules,
    exclusions: program.exclusions,
    rewardCurrency: program.rewardCurrency,
    rewardTiers: program.rewardTiers,
    runLimit: program.runLimit,
  }));
}

/** The exact private material a submission commits to. */
export function submissionPreimage({ programId, targetRevision, report, pocFileName, pocSource, testContract }) {
  return canonicalJson({
    schema: "auditor-submission-v1", programId, targetRevision, report, pocFileName, pocSource,
    testContract: testContract ?? null,
  });
}

/**
 * Commit-reveal: digest = SHA-256(preimage || 0x00 || salt). The random salt stops anyone
 * from brute-forcing a short report or a well-known PoC from the public digest.
 */
export function createSubmissionCommitment(material, { salt = randomBytes(32).toString("hex") } = {}) {
  if (typeof salt !== "string" || !SALT_HEX.test(salt)) throw new Error("commitment salt must be 64 lowercase hex characters");
  const preimage = submissionPreimage(material);
  return { scheme: "sha256(canonical-json || 0x00 || salt-hex)", salt, digest: commitmentDigest(preimage, salt) };
}

function commitmentDigest(preimage, salt) {
  return sha256Hex(Buffer.concat([Buffer.from(preimage, "utf8"), Buffer.from([0]), Buffer.from(salt, "utf8")]));
}

/** Reveal check: recompute the digest from the plaintext and salt. Constant-time compare. */
export function verifySubmissionCommitment(material, salt, digest) {
  if (typeof salt !== "string" || !SALT_HEX.test(salt) || typeof digest !== "string" || !HEX_64.test(digest)) return false;
  const recomputed = Buffer.from(commitmentDigest(submissionPreimage(material), salt), "hex");
  return timingSafeEqual(recomputed, Buffer.from(digest, "hex"));
}

export function triageDigest({ submissionId, decision, rationale, decidedBy, decidedAt }) {
  return sha256Hex(canonicalJson({ schema: "auditor-triage-v1", submissionId, decision, rationale, decidedBy, decidedAt }));
}

/**
 * Compact on-chain payload, e.g.
 * {"v":2,"k":"sub","p":"<program uuid>","s":"<subject id>","d":"<digest>","r":"<prev payload sha256>"}
 * Must fit Concordium's 256-byte RegisterData limit.
 */
export function buildLifecyclePayload({ kind, programId, subject, digest, prev = null }) {
  if (!KIND_CODES.has(kind)) throw new Error("unknown lifecycle anchor kind");
  if (typeof programId !== "string" || !SAFE_ID.test(programId)) throw new Error("valid programId required for anchor");
  if (typeof subject !== "string" || !SAFE_ID.test(subject)) throw new Error("valid subject id required for anchor");
  if (typeof digest !== "string" || !HEX_64.test(digest)) throw new Error("valid 64-hex digest required for anchor");
  if (prev !== null && (typeof prev !== "string" || !HEX_64.test(prev))) throw new Error("prev must be a 64-hex payload hash or null");
  const payload = { v: LIFECYCLE_SCHEMA_VERSION, k: kind, p: programId, s: subject, d: digest, ...(prev ? { r: prev } : {}) };
  const encoded = JSON.stringify(payload);
  if (Buffer.byteLength(encoded, "utf8") > MAX_REGISTER_DATA_BYTES) throw new Error("anchor payload exceeds 256-byte limit");
  return { payload, encoded, payloadSha256: sha256Hex(encoded) };
}

/** Parse and validate a payload read back from chain. Returns null when it is not a lifecycle anchor. */
export function parseLifecyclePayload(encoded) {
  let payload;
  try { payload = JSON.parse(encoded); } catch { return null; }
  if (!payload || payload.v !== LIFECYCLE_SCHEMA_VERSION) return null;
  try {
    const rebuilt = buildLifecyclePayload({ kind: payload.k, programId: payload.p, subject: payload.s, digest: payload.d, prev: payload.r ?? null });
    return rebuilt.encoded === encoded ? rebuilt : null;
  } catch { return null; }
}

/**
 * Check that a list of on-chain payload strings (oldest first) forms one unbroken chain.
 * `genesisPrev` is the expected `r` of the first element (null for a program's first scope).
 */
export function verifyChain(encodedPayloads, { genesisPrev = undefined } = {}) {
  const problems = [];
  let previous = null;
  encodedPayloads.forEach((encoded, index) => {
    const parsed = parseLifecyclePayload(encoded);
    if (!parsed) { problems.push(`#${index}: not a canonical v2 lifecycle payload`); previous = null; return; }
    const prev = parsed.payload.r ?? null;
    if (index === 0) {
      if (genesisPrev !== undefined && prev !== genesisPrev) problems.push("#0: does not link to the expected scope commitment");
    } else if (previous && prev !== previous.payloadSha256) {
      problems.push(`#${index}: prev hash does not match #${index - 1}`);
    }
    previous = parsed;
  });
  return { valid: problems.length === 0, problems };
}

const conflict = message => Object.assign(new Error(message), { status: 409 });

/**
 * In-memory ledger of lifecycle chains, persisted by the caller via `toJSON()`.
 * Chains are append-only: a step is never overwritten, only followed by a newer step.
 */
export function createAnchorLedger(initial = [], { now = Date.now } = {}) {
  const chains = new Map(initial.map(([key, entries]) => [key, entries.map(entry => ({ ...entry }))]));

  const head = key => {
    const entries = chains.get(key);
    return entries?.length ? entries[entries.length - 1].payloadSha256 : null;
  };
  /** The `prev` a new step must carry: the chain head, or `genesis` for an empty chain. */
  const expectedPrev = (key, genesis = null) => head(key) ?? genesis;

  function append(key, { kind, programId, subject, digest, prev }, { genesis = null } = {}) {
    const entries = chains.get(key) ?? [];
    const expected = entries.length ? entries[entries.length - 1].payloadSha256 : genesis;
    if ((prev ?? null) !== (expected ?? null)) throw conflict("prev hash does not match the chain head");
    if (entries.some(entry => entry.kind === kind && entry.subject === subject && entry.digest === digest)) {
      throw conflict("this lifecycle step is already anchored");
    }
    const built = buildLifecyclePayload({ kind, programId, subject, digest, prev: prev ?? null });
    const entry = {
      kind, programId, subject, digest, prev: prev ?? null,
      encoded: built.encoded, payloadSha256: built.payloadSha256,
      status: "pending", txHash: null, explorerUrl: null, reason: null,
      createdAt: new Date(now()).toISOString(), anchoredAt: null,
    };
    chains.set(key, [...entries, entry]);
    return { ...entry };
  }

  function update(key, payloadSha256, patch) {
    const entry = chains.get(key)?.find(item => item.payloadSha256 === payloadSha256);
    if (!entry) return null;
    const allowed = ["status", "txHash", "explorerUrl", "reason", "anchoredAt"];
    for (const field of allowed) if (field in patch) entry[field] = patch[field];
    return { ...entry };
  }

  return {
    head, expectedPrev, append, update,
    list: key => (chains.get(key) ?? []).map(entry => ({ ...entry })),
    find: (key, predicate) => {
      const found = (chains.get(key) ?? []).find(predicate);
      return found ? { ...found } : null;
    },
    keys: () => [...chains.keys()],
    toJSON: () => [...chains.entries()].map(([key, entries]) => [key, entries.map(entry => ({ ...entry }))]),
  };
}

export const programChainKey = programId => `program:${programId}`;
export const findingChainKey = submissionId => `finding:${submissionId}`;

/** Public, non-secret view of an entry (everything in it is already public on-chain or derivable). */
export function publicAnchorView(entry) {
  return {
    kind: entry.kind, subject: entry.subject, digest: entry.digest, prev: entry.prev,
    payload: entry.encoded, payloadSha256: entry.payloadSha256, status: entry.status,
    txHash: entry.txHash, explorerUrl: entry.explorerUrl, reason: entry.reason,
    createdAt: entry.createdAt, anchoredAt: entry.anchoredAt,
  };
}
