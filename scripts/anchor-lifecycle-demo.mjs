#!/usr/bin/env node
/**
 * Anchor one complete finding lifecycle on Concordium TESTNET (Issue #68 evidence).
 *
 *   node --env-file=.env scripts/anchor-lifecycle-demo.mjs \
 *     --vulnerable-receipt <sha256> --patched-receipt <sha256> --source "<where the digests came from>" --confirm-testnet
 *
 * Uses the same library and RegisterData sender as the API. Receipt digests must come from
 * a real worker run (e.g. the CI `public-worker-anchors` artifact); this script never invents them.
 * Without --confirm-testnet it only prints the payloads it would send.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createConcordiumAnchorService } from "../packages/core/concordium-anchor.mjs";
import {
  ANCHOR_KINDS, createAnchorLedger, createSubmissionCommitment, findingChainKey, programChainKey,
  scopeDigest, sha256Hex, triageDigest, verifyChain,
} from "../packages/core/lifecycle-anchor.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const arg = name => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const vulnerable = arg("--vulnerable-receipt");
const patched = arg("--patched-receipt");
const source = arg("--source") ?? "unspecified";
const send = args.includes("--confirm-testnet");
for (const [name, value] of [["--vulnerable-receipt", vulnerable], ["--patched-receipt", patched]]) {
  if (!/^[a-f0-9]{64}$/.test(value ?? "")) throw new Error(`${name} must be a real 64-hex receipt digest`);
}

const programId = "demo-vault";
const pocPath = "test/VaultFixture.t.sol";
const pocSource = readFileSync(resolve(root, pocPath), "utf8");
const program = {
  id: programId, ownerAccount: process.env.CONCORDIUM_ANCHOR_ACCOUNT ?? "unconfigured", name: "Demo Vault Audit Program",
  sourceUrl: "https://github.com/huydo2105/auditor", sourceRevision: "fixture:VaultFixture", chain: "evm-local",
  permittedTargets: ["VulnerableVault", "PatchedVault"], rules: "Authorized synthetic ERC-4626 donation/share-inflation fixture only.",
  exclusions: "Everything outside the fixture.", rewardCurrency: "USD", rewardTiers: [], runLimit: 4,
};
const submissionId = randomUUID();
const commitment = createSubmissionCommitment({ programId, targetRevision: program.sourceRevision,
  report: { title: "ERC-4626 donation share inflation", location: "VulnerableVault.deposit" },
  pocFileName: pocPath, pocSource, testContract: "VaultFixtureTest" });
const decidedAt = new Date().toISOString();

const ledger = createAnchorLedger();
const scopeKey = programChainKey(programId);
const findingKey = findingChainKey(submissionId);
const append = (key, step) => {
  const genesis = key === findingKey ? ledger.head(scopeKey) : null;
  return ledger.append(key, { ...step, programId, prev: ledger.expectedPrev(key, genesis) }, { genesis });
};
append(scopeKey, { kind: ANCHOR_KINDS.scope, subject: "scope-1", digest: scopeDigest(program) });
append(findingKey, { kind: ANCHOR_KINDS.submission, subject: submissionId, digest: commitment.digest });
append(findingKey, { kind: ANCHOR_KINDS.receipt, subject: "fixture-vulnerable", digest: vulnerable });
append(findingKey, { kind: ANCHOR_KINDS.triage, subject: submissionId,
  digest: triageDigest({ submissionId, decision: "accept", rationale: "Demo: reproduced against pinned fixture.",
    decidedBy: program.ownerAccount, decidedAt }) });
append(findingKey, { kind: ANCHOR_KINDS.retest, subject: "fixture-patched", digest: patched });

const steps = [...ledger.list(scopeKey).map(entry => ({ key: scopeKey, entry })), ...ledger.list(findingKey).map(entry => ({ key: findingKey, entry }))];
const check = verifyChain(ledger.list(findingKey).map(entry => entry.encoded), { genesisPrev: ledger.head(scopeKey) });
if (!check.valid) throw new Error(`local chain invalid: ${check.problems.join("; ")}`);

const service = createConcordiumAnchorService();
if (send && !service.isConfigured()) throw new Error("CONCORDIUM_ANCHOR_ACCOUNT / CONCORDIUM_ANCHOR_PRIVATE_KEY are not configured; nothing was sent");
const results = [];
for (const { key, entry } of steps) {
  let anchor = { anchored: false, mode: "dry-run" };
  if (send) anchor = await service.anchorRegisterData(entry.encoded);
  results.push({ chain: key.split(":")[0], kind: entry.kind, subject: entry.subject, payload: entry.encoded,
    payloadSha256: entry.payloadSha256, prev: entry.prev, txHash: anchor.txHash ?? null, explorerUrl: anchor.explorerUrl ?? null });
  console.log(`${entry.kind.padEnd(6)} ${anchor.txHash ?? "(not sent)"}  ${Buffer.byteLength(entry.encoded)} bytes`);
}

const out = { network: "concordium-testnet", generatedAt: new Date().toISOString(), receiptSource: source,
  pocFile: pocPath, pocSha256: sha256Hex(pocSource), sent: send, steps: results };
if (send) {
  mkdirSync(resolve(root, "artifacts"), { recursive: true });
  writeFileSync(resolve(root, "artifacts/lifecycle-chain.public.json"), `${JSON.stringify(out, null, 2)}\n`);
  console.log("wrote artifacts/lifecycle-chain.public.json");
  console.log(`verify: node scripts/verify-anchor-chain.mjs ${results.map(step => step.txHash).join(" ")}`);
} else {
  console.log(JSON.stringify(out, null, 2));
}
