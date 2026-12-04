#!/usr/bin/env node
/**
 * Independently verify an Auditor lifecycle anchor chain from Concordium Testnet (Issue #68).
 * Needs no Auditor server and no secrets: it reads each transaction from a public node,
 * decodes the RegisterData bytes and checks that every step links to the previous one.
 *
 *   node scripts/verify-anchor-chain.mjs <scopeTx> <submissionTx> <receiptTx> <triageTx> <retestTx>
 *
 * Pass transactions oldest first. The first one may be a program scope commitment.
 */
import { createConcordiumAnchorService } from "../packages/core/concordium-anchor.mjs";
import { parseLifecyclePayload } from "../packages/core/lifecycle-anchor.mjs";

const txHashes = process.argv.slice(2).filter(value => !value.startsWith("--"));
if (!txHashes.length) {
  console.error("usage: node scripts/verify-anchor-chain.mjs <txHash> [<txHash> ...]   (oldest first)");
  process.exit(2);
}
const service = createConcordiumAnchorService();
let previous = null;
let ok = true;
let sender = null;
for (const [index, txHash] of txHashes.entries()) {
  const read = await service.readRegisteredData(txHash);
  const parsed = read.data ? parseLifecyclePayload(read.data) : null;
  const problems = [];
  if (!read.finalized) problems.push("not finalized");
  if (!parsed) problems.push("not an Auditor v2 lifecycle payload");
  if (parsed && index > 0 && previous && parsed.payload.r !== previous.payloadSha256) problems.push("prev hash does not link to previous step");
  if (sender && read.sender && read.sender !== sender) problems.push(`different sender ${read.sender}`);
  sender ??= read.sender;
  ok &&= problems.length === 0;
  const kind = parsed?.payload.k ?? "?";
  console.log(`${problems.length ? "FAIL" : "ok  "} #${index} ${kind.padEnd(6)} tx ${txHash.slice(0, 16)}…  digest ${parsed?.payload.d.slice(0, 16) ?? "-"}…  ${problems.join("; ")}`);
  previous = parsed;
}
console.log(ok ? `\nChain valid: ${txHashes.length} linked steps, all finalized, signed by ${sender}.` : "\nChain INVALID.");
console.log("An anchor proves these digests were committed in this order by this account. It does not prove the finding is correct.");
process.exit(ok ? 0 : 1);
