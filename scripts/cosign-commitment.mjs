#!/usr/bin/env node
/**
 * Co-sign an Auditor submission commitment from a researcher-held Concordium key (Issue #71).
 * Browser users do this with the Concordium wallet in the inbox; this CLI is for agents/automation.
 *
 *   node --env-file=.env scripts/cosign-commitment.mjs --payload '<exact sub payload>' --confirm-testnet
 *
 * Signs with CONCORDIUM_RESEARCHER_ACCOUNT / CONCORDIUM_RESEARCHER_PRIVATE_KEY. Then it reads the
 * transaction back from Testnet and performs the same checks as
 * POST /v1/programs/:id/submissions/:sid/commitment-signature (finalized, sender, exact bytes).
 */
import { createConcordiumAnchorService } from "../packages/core/concordium-anchor.mjs";
import { parseLifecyclePayload } from "../packages/core/lifecycle-anchor.mjs";

const args = process.argv.slice(2);
const arg = name => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const payload = arg("--payload");
const parsed = payload ? parseLifecyclePayload(payload) : null;
if (!parsed || parsed.payload.k !== "sub") throw new Error("--payload must be the exact canonical v2 `sub` commitment payload");
const account = process.env.CONCORDIUM_RESEARCHER_ACCOUNT;
const privateKey = process.env.CONCORDIUM_RESEARCHER_PRIVATE_KEY;
const service = createConcordiumAnchorService({ account, privateKey });
if (!args.includes("--confirm-testnet")) { console.log(`dry run: would register ${Buffer.byteLength(payload)} bytes from ${account ?? "(unset)"}`); process.exit(0); }
if (!service.isConfigured()) throw new Error("CONCORDIUM_RESEARCHER_ACCOUNT / CONCORDIUM_RESEARCHER_PRIVATE_KEY are not configured; nothing was sent");

const sent = await service.anchorRegisterData(payload);
console.log(`co-sign tx  ${sent.txHash}\nexplorer    ${sent.explorerUrl}`);
const onChain = await service.readRegisteredData(sent.txHash);
const checks = {
  finalized: onChain.finalized === true,
  senderIsResearcher: onChain.sender === account,
  bytesEqualCommitment: onChain.data === payload,
};
for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
console.log(`commitment digest ${parsed.payload.d}\npayload sha256    ${parsed.payloadSha256}`);
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
