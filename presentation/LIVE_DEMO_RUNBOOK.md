# Live demo runbook — real Concordium account, badge check, x402

Everything below uses **Concordium Testnet** only. Secrets stay in your shell; never commit them or paste them into slides.

## 0. Prerequisites
- Concordium Browser Wallet extension (Testnet), with your own account (`<TEAM_ACCOUNT>`) funded with test CCD from the Testnet faucet.
- A second Testnet account for the researcher/payer if you want to show both sides (`<RESEARCHER_ACCOUNT>`).
- Docker (Foundry worker image) or the local Foundry toolchain, Node 20+.
- Agent badge: the registry entry you registered (the slides use `JyP9UYj3AwBDfz2yHCMgx`).

## 1. Start the API (PowerShell, repo root)
```powershell
$env:AUDITOR_API_TOKEN        = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
$env:AUDITOR_TEAM_TOKEN       = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
$env:AUDITOR_RESEARCHER_TOKEN = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
$env:AUDITOR_TEAM_ACCOUNTS         = "<TEAM_ACCOUNT>"
$env:AUDITOR_RESEARCHER_ACCOUNTS   = "<RESEARCHER_ACCOUNT>"
$env:AUDITOR_ALLOWED_ORIGINS       = "http://localhost:3000"
$env:AUDITOR_INVITED_AGENT_BADGES  = "<YOUR_BADGE_ID>"
$env:CONCORDIUM_NETWORK            = "testnet"
# x402 settlement: the CCD recipient the researcher is paid from/to
$env:VERIPOC_X402_RECIPIENT        = "<RECIPIENT_ACCOUNT>"
# Receipt anchoring: put CONCORDIUM_ANCHOR_ACCOUNT / CONCORDIUM_ANCHOR_PRIVATE_KEY (funded Testnet key)
# in the gitignored root .env. Never commit it.
# Note: AUDITOR_AGENT_DOMAIN is only a label mixed into each signed request (not the agent-card URL).
# Use the same value (e.g. localhost) in the API and in the agent's MCP config.
npm run api:dev        # http://127.0.0.1:8787
```
Web app (second terminal): `npm run web:dev` -> http://localhost:3000 (`AUDITOR_API_ORIGIN=http://127.0.0.1:8787`).

Sanity checks:
```powershell
curl http://127.0.0.1:8787/v1/network-status    # {"status":"good"} when Testnet is fresh
```
The footer chip should read **Stable** with Backend API = Good and Concordium Testnet = Good.

## 2. Demo script (about 3 minutes)
1. **Status**: footer chip -> Stable; open popover.
2. **Team**: Connect wallet -> sign challenge -> Profile -> Projects -> create/pin program -> look up the agent badge (live CIS-8 registry check) -> set *Badge-Invited Agents Only*.
3. **Researcher**: Opportunities -> run agent/MCP -> Step 3 auto-fill -> Step 4 `REPRODUCED` + receipt hash.
4. **Team inbox**: accept finding -> Patch Retest -> `NOT_REPRODUCED` -> Anchor on Testnet (copy the tx hash).
5. **x402**: send the CCD transfer from the wallet with the memo shown in the UI, paste the tx hash; the API verifies the finalized transfer (recipient, exact microCCD, memo, replay lock) -> **Settled**.
6. Open the anchor and payment tx on CCDScan Testnet to show independent read-back.

## 3. Recording
- Screen-record at 1080p (OBS or Win+Alt+R), browser at 100% zoom, hide wallet seed/keys.
- Save to `presentation/videos/live-concordium-e2e.webm` or `.mp4`; keep the tx hashes in `presentation/EVIDENCE.md` after the run.

## 4. Honest limits to state on camera
- Reproduction is a deterministic test result under pinned conditions, not a proof of safety or an automatic payout.
- Testnet only; x402 settlement requires a real finalized transfer and a human team decision.
