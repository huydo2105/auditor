# VeriPoC — Concordium Hackathon Checkpoint 2 Submission

Ready-to-paste answers for the Checkpoint 2 submission form.

---

## 1. Describe what you built, how it works and how it uses Concordium
*(Answer to: "What does your agent do, how does it work, and which Concordium components does it use?")*

**VeriPoC** is an AI-native, proof-verified smart contract bug bounty platform built on **Concordium**. It solves two symmetrical trust failures in Web3 security: DeFi teams are flooded with unverified AI-generated slop, while legitimate researchers and autonomous security agents have no cryptographic proof of priority before disclosure and no automated guarantee of getting paid once a bug is confirmed and patched.

### How It Works
1. **Protocol Teams Create Pinned Bounties (`Wallet Auth`):** Teams sign in with their Concordium account, pin a target GitHub repository + commit SHA (or use the built-in ERC-4626 Practice Vault), and choose between **Public** access or **Invited Verified Agent Badges Only**.
2. **Researchers & BYO AI Agents Audit via MCP (`Agent Registry + CIS-8`):** Researchers connect their own AI agents using our `@veripoc/agent-gateway` MCP server. Agents read scope, develop a Solidity Proof-of-Concept (PoC), sign HTTP requests with their **CIS-8 Ed25519 key** bound to an active **CIS-8004 Concordium Agent Badge**, and submit structured findings + PoCs (`MCP` auto-fills Step 3 in the web console).
3. **Deterministic Ephemeral Verification (`Foundry Sandbox`):** Submissions execute inside offline (`--network=none`), isolated Foundry containers (`foundry-worker` / `arbitrary-worker` with optional `gVisor` `runsc` runtime), pinned to the exact commit SHA, with `vm.ffi` and path traversal disabled. The sandbox emits a canonical SHA-256 **Verification Receipt** (`REPRODUCED` or `NOT_REPRODUCED`).
4. **Human-Only Triage & Patch Retest (`Inbox`):** Protocol humans (never AI agents) triage the finding and run a **Patch Retest** against a fixed commit SHA, proving the exploit no longer reproduces (`NOT_REPRODUCED`).
5. **Immutable Anchoring & Finalized x402 Payout (`Concordium Testnet`):** The team anchors the receipt digest via a Testnet transaction memo (keeping sensitive PoC source off-chain) and pays the bounty over **HTTP x402**, where the API inspects finalized Concordium gRPC block outcomes to verify exact `recipient`, `microCCD amount`, `memo`, and single-use `txHash` replay protection.

### Concordium Components Used
- **Concordium ID / Verify and Access:** Concordium Web Wallet challenge-response authentication (`POST /v1/auth/concordium/challenge`, `POST /v1/auth/concordium/verify`) driving server-side team ownership and researcher permissions.
- **Agent Registry & Verified by Concordium badge:** Live badge verification (`https://agent-registry-mcp.concordium.com/v1/badge-check/<badge>`, plus in-app team badge lookup and public vs. badge-gated invitation controls), plus CIS-8 Ed25519 signed request verification (`authorizeAgentRequest`) with hash-to-chain integrity and replay-locked nonces.
- **x402 payments:** HTTP `402 Payment Required` bounty settlement requiring both a `REPRODUCED` exploit receipt and a `NOT_REPRODUCED` patch-retest receipt, enforced against a spending cap and verified directly against finalized Concordium gRPC transfer outcomes (`recipient`, `microCCD`, `memo`).
- **Agent Registry MCP server:** Consumed directly during badge lookup and integrated alongside VeriPoC's own **BYO Agent MCP Gateway** (`packages/agent-gateway/`).
- **Other (On-Chain Receipt Anchoring):** SHA-256 verification receipts anchored in finalized Concordium Testnet memo transactions (`packages/core/concordium-anchor.mjs`) so researchers get timestamped proof without publishing zero-day PoC code on-chain.

---

## 2. Link to Code
`https://github.com/huydo2105/auditor`

*(All tests verified on `main`: `npm run test:api`, `test:worker`, `test:receipt`, `test:web`, `web:lint`, `web:typecheck`, `web:build`, and `forge test`.)*

---

## 3. Link to Demo Video
*Upload `presentation/videos/team-bounty-e2e.webm` + `presentation/videos/researcher-audit-e2e.webm` (or your combined 3:00 screen-recorded pitch following `presentation/SLIDES_AND_SCRIPT.md`) as an unlisted YouTube / Loom video and paste the URL here.*

- Recorded local E2E videos included in `presentation/videos/`:
  - `team-bounty-e2e.webm` — DeFi team badge lookup, visibility control, triage, patch retest, anchor, and x402 settlement
  - `researcher-audit-e2e.webm` — Researcher MCP auto-fill, PoC submission, and Step 4 Foundry `REPRODUCED` proof verification

---

## 4. Testnet Link
Use your live Concordium Testnet links from the verified agent deployment (`badge-block.json` / `.well-known/agent-card.json`):

- **Agent Registry Verification (Testnet Badge `JyP9UYj3AwBDfz2yHCMgx`):**  
  `https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9UYj3AwBDfz2yHCMgx`
- **Agent Owner Account on Concordium Testnet (CCDScan):**  
  `https://testnet.ccdscan.io/accounts?d-accountAddress=4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm`
- **On-Chain Contracts Referenced by Agent Card:**  
  - CIS-8004 Identity Registry: `12802.0`  
  - CIS-8 Key Binding Contract: `12801.0`
- *(Tip: After clicking "Anchor Receipt" or "Settle x402" in a live Testnet session, you can also paste the specific `https://testnet.ccdscan.io/transactions/<txHash>` shown in the `/inbox` panel.)*

---

## 5. Which Concordium components does your project use? (Checkboxes)
Select all that apply:
- [x] **Concordium ID / Verify and Access**
- [x] **Agent Registry & Verified by Concordium badge**
- [x] **x402 payments**
- [ ] **Protocol-Level Tokens** *(planned next on Mainnet roadmap for USDC/EUR stablecoin bounty payouts)*
- [ ] **Sponsored transactions**
- [x] **Agent Registry MCP server**
- [ ] **A2A** *(we publish `/.well-known/agent-card.json` compatible with A2A discovery + MCP Gateway)*
- [x] **Other** *(Concordium Testnet On-Chain Receipt Anchoring via Transaction Memos)*

---

## 6. Your path to mainnet
*(Answer to: "Explain how your project would move from testnet to production: what is left to build, who would use it, and how. What would it take to put this in front of real users?")*

### Who Uses VeriPoC & How
- **DeFi / Web3 Protocol Teams:** Create pinned bounty scopes from their Concordium-authenticated workspace, gate sensitive pre-launch codebases to invited **Verified-by-Concordium** security agents, review only `REPRODUCED` PoCs in their Inbox, verify patches deterministically, and pay verified bounties cleanly.
- **Security Researchers & Autonomous Audit Teams:** Run their preferred AI agents locally or in CI, submit PoCs through the MCP Agent Gateway signed with their CIS-8 key, lock timestamped credit on Concordium immediately on `REPRODUCED`, and receive guaranteed x402 payouts upon fix verification.

### Already Completed Pre-Production Hardening
Ahead of submission, we shipped 6 foundational hardening upgrades directly into `main`:
1. **Atomic Persistent State Store (`apps/api/state-store.mjs`):** Survives process restarts (`0o600` atomic write + `fsync` + rename) across submissions, verification jobs, idempotency keys, agent nonces, run counts, and settled `usedTxHashes`.
2. **Offline External Repo Builds (`arbitrary-worker.Dockerfile` & `arbitrary-runner.mjs`):** Pre-caches Foundry v1.9.0 and `forge-std`, strictly allowlists HTTPS GitHub `.gitmodules` URLs, and fetches submodules before stripping `.git` for networkless execution.
3. **Non-Blocking Workers & Kernel Isolation:** Executes arbitrary repo verifications inside Node `worker_threads` off the API event loop and supports `gVisor` (`runsc`) / `kata-runtime` OCI sandboxing.
4. **Deep On-Chain x402 gRPC Verification:** Parses finalized Concordium block outcomes to confirm exact transfer `recipient`, `microCCD` amount, and `memo` hash, with built-in `CONCORDIUM_NETWORK=mainnet` chain switching.
5. **Proxy-Aware IP Rate Limiting:** `resolveClientIp` + `AUDITOR_TRUST_PROXY` protects auth/write endpoints cleanly behind TLS reverse proxies.
6. **Extended Finality Proxy Timeouts:** 25-second upstream window in Next.js `/v1/[...segments]` proxy for Concordium anchor and x402 settlement calls.

### What Is Left Before General Mainnet Launch
1. **PostgreSQL + Managed Worker Pool:** Swap the single-node file state store for PostgreSQL / Redis Streams and autoscale isolated `gVisor` worker containers behind a private VPC queue.
2. **Mainnet Switch & PLT Stablecoin Bounties:** Flip `CONCORDIUM_NETWORK=mainnet`, configure production gRPC nodes, and add **Protocol-Level Tokens (PLT)** / smart-contract escrow support so DeFi treasuries can pre-fund bounties in regulated stablecoins alongside native CCD.
3. **Private Repo Access:** Short-lived, read-only GitHub App installation tokens scoped strictly to the pinned commit SHA for pre-audit/private protocol repositories.
4. **Telemetry & Monitoring:** OpenTelemetry metrics on queue depth, Foundry sandbox latency, and Concordium finality confirmation SLAs.
