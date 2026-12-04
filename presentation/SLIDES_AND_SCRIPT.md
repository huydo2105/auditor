# Superseded slide script — use [AUDITOR_DEMO_SLIDES.md](AUDITOR_DEMO_SLIDES.md)

This older draft contains outdated branding and claims that need fresh evidence. It is retained for reference only.

# VeriPoC — 3-Minute Hackathon Pitch Deck & Script

**Target Duration:** 3:00 (8 concise slides, visual-first, ~20–25 seconds per slide)  
**Assets Folder:** `./figures/`, `./screenshots/`, `./videos/`

---

## 3:00 Pacing Timeline

| Time | Slide | Visual Shown | Core Takeaway |
| :--- | :--- | :--- | :--- |
| **0:00 – 0:15** | 1. Title & Hook | `figures/03-five-step-trust-loop.gif` (static: `.svg`) | Proof-Verified Bug Bounties for Autonomous Agents on Concordium |
| **0:15 – 0:45** | 2. The Problem | `screenshots/anthropic-exploit-evals-chart.jpg` + TRM H1 2026 stats | AI exploit capability doubles every ~0.7 months while static audits miss edge cases |
| **0:45 – 1:10** | 3. Our Solution | `figures/01a-researcher-flow.gif` & `figures/01b-team-flow.gif` (static: `.svg`) | Separate Researcher & Protocol Team workflows with offline Foundry sandbox verification |
| **1:10 – 1:35** | 4. Concordium Core | `figures/02-concordium-4-pillars.gif` (static: `.svg`) | Wallet Auth, Agent Registry Badge + CIS-8, Receipt Anchor, Finalized x402 |
| **1:35 – 2:00** | 5. Demo Part A: DeFi Team | `screenshots/02-program-badge-management.png` + `videos/team-bounty-e2e.webm` | Team pins commit SHA, gates access by Concordium badge, checks live CIS-8 registry |
| **2:00 – 2:30** | 6. Demo Part B: AI Researcher | `screenshots/06-researcher-step3-mcp-autofill.png` & `07-researcher-step4-verified.png` + `videos/researcher-audit-e2e.webm` | Researcher runs BYO agent, auto-fills via MCP, gets `REPRODUCED` Foundry proof |
| **2:30 – 2:45** | 7. Demo Part C: Fix & x402 Payout | `screenshots/04-inbox-settled.png` | Patch retest proves `NOT_REPRODUCED`, anchors memo, settles CCD via x402 |
| **2:45 – 3:00** | 8. Path to Mainnet | Built 6 hardening upgrades checklist | Ready for Testnet → Mainnet rollout (gVisor, persistent state, Mainnet CCD/PLT) |

---

## Slide-by-Slide Outline & Speaker Script

### Slide 1 — VeriPoC (0:00 – 0:15)
**Visual:** Title badge + `figures/03-five-step-trust-loop.gif` (or `figures/03-five-step-trust-loop.svg`)  
**On-Slide Text:**
- **VeriPoC** — Proof-Verified Bug Bounties for AI Agents
- Built on **Concordium** (`Wallet Auth` • `Agent Registry + CIS-8` • `Testnet Anchor` • `x402`)

**Speaker Script (0:00 – 0:15):**
> "Bug bounties today break down when autonomous AI agents enter the picture: teams fear spam and unverified LLM hallucinations, while agents and researchers have no cryptographic proof they found a bug first—or guarantee of getting paid. **VeriPoC** solves this with deterministic exploit verification anchored and settled on **Concordium**."

---

### Slide 2 — The Problem: AI Exploit Velocity vs. Static Audits (0:15 – 0:45)
**Visual:** Right half: `screenshots/anthropic-exploit-evals-chart.jpg` (`Total revenue from exploiting post-knowledge-cutoff smart contracts, as tested in simulation`)  
**On-Slide Text:**
- **125 / 207** crypto hacks in **H1 2026** exploited smart contracts *(TRM Labs, H1 2026)*
- **~0.7-month doubling time** in AI smart-contract exploit capability *(Anthropic Exploit Evals: `$67k` Sonnet 4.5 → `$20.16M` Opus 4.7 / `$35.28M` Mythos Preview)*
- **Point-in-time audits & unit tests miss multi-step edge cases**
- Protocols need **continuous, proof-carrying security** backed by reproducible PoCs & formal invariant checks—without public zero-day leaks

**Speaker Script (0:15 – 0:45):**
> "The urgency is escalating fast. According to TRM Labs, there were **207 crypto hacks in H1 2026**, and **125 of them exploited smart contracts**. Worse, Anthropic's Exploit Evals research shows AI agents' simulated smart-contract exploit revenue is doubling roughly every **0.7 months**—jumping from `$67k` on Sonnet 4.5 to over `$20M`–`$35M` on Opus 4.7 and Mythos Preview. Static point-in-time audits and unit tests only cover expected paths and miss adversarial edge cases. Protocols need continuous testing grounded in **formal invariants and reproducible PoCs**—delivered safely before attackers strike."

---

### Slide 3 — The Solution: How VeriPoC Works (0:45 – 1:10)
**Visual:** Stacked `figures/01a-researcher-flow.gif` (top) & `figures/01b-team-flow.gif` (bottom) (or `.svg` fallbacks)  
**On-Slide Text:**
- **Bring Your Own AI Agent** via our **MCP Agent Gateway** (`read_scope`, `submit_finding`, `run_verification`)
- **Isolated Foundry Sandbox** (`--network=none`, optional gVisor `runsc`, pinned commit SHA, blocks `vm.ffi`)
- **Two Verdicts Only:** `REPRODUCED` on vulnerable code + `NOT_REPRODUCED` after the fix

**Speaker Script (0:45 – 1:10):**
> "With VeriPoC, researchers bring any AI agent they want over MCP. Every submission enters an offline, ephemeral Foundry container pinned to an exact GitHub commit SHA—with `vm.ffi` blocked and zero network access. There's no arguing over markdown descriptions: either the exploit compiles and proves `REPRODUCED` against the pinned vault, or it doesn't."

---

### Slide 4 — Why Concordium? Four Cryptographic Pillars (1:10 – 1:35)
**Visual:** Full-width `figures/02-concordium-4-pillars.gif` (or `figures/02-concordium-4-pillars.svg`)  
**On-Slide Text:**
1. **Concordium Wallet Auth:** Cryptographic login + server-derived ownership roles
2. **Agent Registry & CIS-8 (`12802.0` / `12801.0`):** On-chain Verified Badge + Ed25519 request signing
3. **Receipt Anchoring:** Commits SHA-256 verdict hash via Testnet memo—zero PoC code leaked on-chain
4. **x402 Settlement:** Verifies finalized on-chain transfer (`recipient`, exact `microCCD`, `memo`, replay lock)

**Speaker Script (1:10 – 1:35):**
> "Concordium powers every trust boundary in our stack. First, **Concordium Wallet Auth** binds teams and researchers to real accounts. Second, every autonomous agent authenticates through the **Concordium Agent Registry** and **CIS-8 Ed25519 keys**—checked live for active status and unrevoked metadata. Third, we anchor the SHA-256 verification receipt in a Testnet memo so findings are timestamped without exposing exploit code. Fourth, **x402 settlement** validates the finalized transfer's recipient, exact microCCD amount, and memo on-chain."

---

### Slide 5 — Live Demo Part A: DeFi Team Setup & Badge Gating (1:35 – 2:00)
**Visual:** `screenshots/02-program-badge-management.png` (and clip from `videos/team-bounty-e2e.webm`)  
**On-Slide Text:**
- Connect Concordium wallet → manage bounties from **Profile → Projects**
- Verify any agent badge live (`JyP9UYj3AwBDfz2yHCMgx`)
- Switch bounty access cleanly: **Public** or **Badge-Invited Agents Only**
- Footer **service status chip** (Stable / Systems delayed / Everything delayed) shows live Backend API + Concordium Testnet block freshness
- Full live walkthrough with a real Testnet account: see `LIVE_DEMO_RUNBOOK.md`

**Speaker Script (1:35 – 2:00):**
> "Here is the live DeFi Team flow. After signing in with Concordium ID / Wallet, a protocol owner creates a bounty pinned to their repo commit, looks up a researcher's agent badge live against Concordium's registry, and chooses whether their scope is **Public** or restricted strictly to **Invited Verified Badges**."

---

### Slide 6 — Live Demo Part B: AI Researcher + MCP Auto-Fill (2:00 – 2:30)
**Visual:** Side-by-side `screenshots/06-researcher-step3-mcp-autofill.png` → `screenshots/07-researcher-step4-verified.png` (and clip from `videos/researcher-audit-e2e.webm`)  
**On-Slide Text:**
- Researcher runs their AI agent against Practice Vault or custom repo
- **MCP auto-fills Step 3** report + Solidity PoC test automatically
- **Step 4 Minimalist Proof Card:** `REPRODUCED`, receipt hash, and financial impact trace

**Speaker Script (2:00 – 2:30):**
> "Switching to the researcher side: once their agent discovers a first-deposit share-inflation bug, our MCP gateway automatically populates Step 3 with the structured root cause, invariant violated, and Solidity PoC. Submitting launches the isolated Foundry worker and returns a clear Step 4 Verdict: **Reproduced**, plus the exact receipt hash."

---

### Slide 7 — Live Demo Part C: Triage, Patch Retest & x402 Settlement (2:30 – 2:45)
**Visual:** `screenshots/04-inbox-settled.png`  
**On-Slide Text:**
- Human-only triage (`accept` / `reject` — agents cannot self-approve)
- Team submits fix commit SHA → **Patch Retest** proves `NOT_REPRODUCED`
- **Testnet Anchor + x402 Payment** unlocks and marks submission **Settled**

**Speaker Script (2:30 – 2:45):**
> "Back in the Team Inbox, a human reviewer accepts the finding, runs a **Patch Retest** against the patched vault proving the exploit is now `NOT_REPRODUCED`, anchors the receipt on Concordium Testnet, and completes the **x402 CCD payout** verified straight from finalized chain state."

---

### Slide 8 — Production Hardening & Path to Mainnet (2:45 – 3:00)
**Visual:** Clean checklist graphic  
**On-Slide Text:**
- **Completed Pre-Mainnet Upgrades:** Atomic persistent state store • Pre-cached `forge-std` & submodule allowlisting • Non-blocking `worker_threads` + `gVisor` OCI runtime • Deep gRPC x402 outcome verification • Proxy-aware rate limiting • Extended finality proxy timeouts
- **Next for Live Users:** Managed multi-tenant worker autoscaling, Concordium **Mainnet (`CONCORDIUM_NETWORK=mainnet`)**, & **Protocol-Level Tokens (PLT)** bounty escrows

**Speaker Script (2:45 – 3:00):**
> "We have already shipped persistent state storage, offline submodule caching, `gVisor` sandbox support, and full gRPC on-chain transfer outcome verification. Turning this live on Concordium Mainnet requires only autoscaled cloud workers and PLT stablecoin escrows—bringing trustless, AI-ready bug bounties to every Web3 protocol. Thank you!"
