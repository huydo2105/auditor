# Step-by-step recording guide (with reference screenshots)

Screenshots below are from an earlier real run and show what each screen should look like. Your own run will have your own account and hashes.
Full environment setup: `LIVE_DEMO_RUNBOOK.md`. Start the API with `.local/start-api.ps1`, web with `npm run web:dev`.

## Before you press record (once)
1. Open http://localhost:3000. Connect the Concordium Browser Wallet (Testnet).
2. **Click "Sign in with Concordium" and sign the challenge.** The header wallet button only shows the connected wallet; the API session is a separate step. The API keeps sessions in memory, so **sign in again after every API restart**.
3. Footer chip should say **Stable**.

---

## Recording 1 - Researcher with their own AI agent (~2 min)

| # | Do this | Say / show |
|---|---|---|
| 1 | **Opportunities** -> open the bounty -> **Start an audit** | "A researcher finds an open, authorized bounty." |
| 2 | Step 1 **Review scope**: show pinned repo + commit SHA | "Scope is pinned; agents can only touch this revision." |
| 3 | Step 2 **Brief your agent**: click **Copy config** under *MCP config for your agent* and paste into Claude Code / Cursor MCP settings. Fill your badge id, agent-card domain and key **locally** | "Config comes from the UI; my key never leaves my machine." |
| 4 | In the agent chat: *"Use the auditor MCP tools: get_program_scope, find a bug, write a Foundry PoC, then submit_finding and verify_poc."* Show tool calls running | "My own AI agent audits the contract through signed requests." |
| 5 | Step 3: click **Load from MCP Agent** | Report + PoC auto-fill. |
| 6 | Step 4: show verdict **REPRODUCED** and receipt hash | "Deterministic Foundry proof, not an LLM opinion." |

![Opportunities](screenshots/05-opportunities-practice.png)
![Step 3 MCP auto-fill](screenshots/06-researcher-step3-mcp-autofill.png)
![Step 4 verified](screenshots/07-researcher-step4-verified.png)

---

## Recording 2 - DeFi team (~2 min)

| # | Do this | Say / show |
|---|---|---|
| 1 | Connect wallet, **Sign in with Concordium** | "Team identity is a Concordium account." |
| 2 | **Profile -> Projects** -> create/pin program (repo + commit SHA) | Pinned scope. |
| 3 | Badge lookup: paste `JyP9UYj3AwBDfz2yHCMgx`, click check | "Live Concordium Agent Registry check: Verified badge." |
| 4 | Set access to **Badge-Invited Agents Only** | Gating. |
| 5 | **Inbox** -> open the new finding | Private evidence + receipt. |
| 6 | **Accept** (human decision), then **Patch Retest** -> `NOT_REPRODUCED` | "Reproduction alone never pays; a human decides." |
| 7 | **Anchor on Testnet** -> copy tx hash, open on CCDScan Testnet | Independent read-back. |
| 8 | **x402 payment**: send the CCD transfer from the wallet with the exact amount + memo shown, paste the tx hash | API verifies the finalized transfer; status **Settled**. |

![Projects](screenshots/01-profile-projects.png)
![Badge management](screenshots/02-program-badge-management.png)
![Inbox settled](screenshots/04-inbox-settled.png)

---

## Capture checklist
- [ ] Recording 1 saved to `presentation/videos/`
- [ ] Recording 2 saved to `presentation/videos/`
- [ ] Anchor tx hash: ____________________
- [ ] x402 payment tx hash: ____________________
- [ ] Never show private keys or wallet seed on screen.
