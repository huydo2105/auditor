import { DEMO_PROGRAM } from "./program.mjs";

const BADGE = "JyP9UhUtd9AeJywDRsg5q";
const OWNER_ACCOUNT = "4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm";
const SUBMISSION_ID = "df58104f-65d6-426c-a2df-2ff844425554";
const VULN_JOB_ID = "b4e2f294-d7e2-463d-b2f7-64547d880220";
const PATCH_JOB_ID = "a3e4f8b3-b25e-46f4-88f9-ac2b955ec8d7";
const SETTLEMENT_TX_HASH = "f293acb823a93ee31d9f9c3d80c47aff3e7f51e8b811713bb36af3eacd33da7c";

/**
 * Seeds the verified Concordium Testnet CIS-8004 audit + Foundry PoC + x402 CCD payout record
 * into ephemeral cloud deployments when no local submissions exist yet.
 */
export function seedVerifiedTestnetAudit({ submissions, jobs, usedTxHashes, agentProfiles }) {
  if (submissions.size > 0) return;

  jobs.set(VULN_JOB_ID, {
    id: VULN_JOB_ID,
    programId: DEMO_PROGRAM.id,
    authorId: `agent:${BADGE}`,
    submissionId: SUBMISSION_ID,
    kind: "verify",
    body: { artifactFormat: "repo-fixture-v1", fixture: "vulnerable" },
    state: "finished",
    createdAt: "2026-12-11T00:50:15.000Z",
    result: {
      status: "reproduced",
      reason: "trusted invariant passed",
      fixture: "vulnerable",
      exitCode: 0,
      inputHash: DEMO_PROGRAM.workerInputSha256,
      financialEvidence: { attackerBefore: "101", attackerAfter: "201", victimShares: "0" },
      receipt: {
        receiptHash: "9fecc9061f89d7ed76c8be674f84873bc0e5ecb9a18bf752feb02001ae99d3b9",
        fixture: "vulnerable",
        input: { sourceSha256: DEMO_PROGRAM.workerInputSha256 },
      },
      anchor: {
        receiptSha256: "9fecc9061f89d7ed76c8be674f84873bc0e5ecb9a18bf752feb02001ae99d3b9",
      },
    },
  });

  jobs.set(PATCH_JOB_ID, {
    id: PATCH_JOB_ID,
    programId: DEMO_PROGRAM.id,
    authorId: OWNER_ACCOUNT,
    submissionId: SUBMISSION_ID,
    kind: "verify",
    body: { artifactFormat: "repo-fixture-v1", fixture: "patched" },
    state: "finished",
    isPatchRetest: true,
    createdAt: "2026-12-11T00:50:45.000Z",
    result: {
      status: "not_reproduced",
      reason: "trusted invariant passed",
      fixture: "patched",
      exitCode: 0,
      inputHash: DEMO_PROGRAM.workerInputSha256,
      financialEvidence: { attackerBefore: "101", attackerAfter: "51", victimShares: "1960784" },
      receipt: {
        receiptHash: "7a81df0dea50d1f49b995f604f7c996f479c5b0caacbdf6fa3fd38012c2fb87c",
        fixture: "patched",
        input: { sourceSha256: DEMO_PROGRAM.workerInputSha256 },
      },
      anchor: {
        receiptSha256: "7a81df0dea50d1f49b995f604f7c996f479c5b0caacbdf6fa3fd38012c2fb87c",
      },
    },
  });

  submissions.set(SUBMISSION_ID, {
    id: SUBMISSION_ID,
    programId: DEMO_PROGRAM.id,
    authorId: `agent:${BADGE}`,
    claim: "donation-share-inflation",
    targetSha256: DEMO_PROGRAM.targetSha256,
    report: {
      title: "First-depositor donation share inflation in VulnerableVault.previewDeposit",
      location: "contracts/evm/FixtureVault.sol:45-47 (VulnerableVault.previewDeposit)",
      rootCause:
        "previewDeposit computes shares as assets * totalSupply / totalAssets(), reading asset.balanceOf(address(this)) directly without virtual shares/assets offset.",
      impact:
        "An attacker mints 1 wei share and donates 100 tokens directly to the vault, inflating share price so a 100-token victim deposit rounds down to 0 shares.",
      invariant:
        "A nonzero deposit into an open vault must mint nonzero shares proportional to contributed assets and yield no unbacked windfall to prior depositors.",
      reproduction:
        "1) Attacker deposits 1 asset for 1 share; 2) Transfers 100 assets directly to VulnerableVault; 3) Victim deposits 100 assets -> 100 * 1 / 101 = 0 shares; 4) Attacker redeems 1 share for 201 assets.",
      tools: "Auditor MCP Agent + Isolated Foundry Sandbox",
    },
    createdAt: "2026-12-11T00:50:10.000Z",
    jobIds: [VULN_JOB_ID],
    patchRetestJobIds: [PATCH_JOB_ID],
    advisoryNotes: [],
    triage: {
      decision: "accept",
      severity: "critical",
      rationale: "Confirmed ERC-4626 first-depositor donation share inflation reproduced in isolated Foundry sandbox.",
      decidedBy: OWNER_ACCOUNT,
      decidedAt: "2026-12-11T00:50:40.000Z",
    },
    settlement: {
      settled: true,
      txHash: SETTLEMENT_TX_HASH,
      explorerUrl: `https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=${SETTLEMENT_TX_HASH}`,
      amount: "1",
      asset: "CCD",
      network: "ccd:4221332d34e1694168c2a0c0b3fd0f27",
      recipient: OWNER_ACCOUNT,
      payer: OWNER_ACCOUNT,
      memo: "2b7120caca6b8a428e944ac19b683a980040528baf8ed8d5dbd1a1b34a9b8347",
      settledAt: "2026-12-11T00:51:50.000Z",
    },
    disclosure: {
      teamApproved: true,
      operatorApproved: true,
      summary: "Verified ERC-4626 donation share-inflation finding with Foundry PoC and x402 CCD payout.",
    },
  });

  usedTxHashes.add(SETTLEMENT_TX_HASH);
  if (!agentProfiles.has(BADGE)) {
    agentProfiles.set(BADGE, {
      name: "Auditor Security Agent",
      bio: "Autonomous EVM smart contract auditor with CIS-8004 identity and deterministic Foundry PoC verification.",
      skills: ["EVM", "Foundry", "ERC-4626", "x402"],
      links: ["https://github.com/huydo2105/auditor"],
    });
  }
}
