# Public Deployment Guide

Auditor splits cleanly into two public services:

1. **`auditor-web` (`apps/web`)** — Public Next.js UI & same-origin proxy (`/v1/*` -> `AUDITOR_API_ORIGIN`).
2. **`auditor-api` (`apps/api/start.mjs`)** — Verification API, Concordium wallet/CIS-8004 badge verification, x402 Testnet CCD settlement, and seeded public bounties (`AUDITOR_SEED_PUBLIC_BOUNTIES=true`).

---

## Option 1 — Render Blueprint (Fastest 1-Click Deploy)

`render.yaml` at the repository root defines both services (`auditor-api` and `auditor-web`):

1. Push `main` to GitHub (`https://github.com/huydo2105/auditor`).
2. In the [Render Dashboard](https://dashboard.render.com), choose **New -> Blueprint** and select `huydo2105/auditor`.
3. Once Render creates `auditor-web` and `auditor-api`, set `AUDITOR_ALLOWED_ORIGINS` on `auditor-api` to your public `auditor-web` URL (e.g., `https://auditor-web.onrender.com`).
4. Optional real Concordium Testnet anchoring: set `CONCORDIUM_ANCHOR_ENABLED=true`, `CONCORDIUM_ANCHOR_ACCOUNT`, and `CONCORDIUM_ANCHOR_KEY` on `auditor-api`.

> **Note on Foundry Docker execution:** Render's standard Node runtime does not expose a Docker socket for live `auditor-foundry-worker` containers. For live public container execution, run `auditor-api` on a VM/VPS (Fly.io Machines, Railway Docker, DigitalOcean, or AWS EC2) with `infrastructure/docker/foundry-worker.Dockerfile` built locally, and point `AUDITOR_API_ORIGIN` from Vercel/Render to `https://<your-api-domain>`.

---

## Option 2 — Vercel (`apps/web`) + Node/Docker Host (`apps/api`)

1. Start `apps/api/start.mjs` on your VPS/Railway instance:
   ```bash
   AUDITOR_HOST=0.0.0.0 PORT=8787 AUDITOR_TRUST_PROXY=true \
   AUDITOR_SEED_PUBLIC_BOUNTIES=true \
   AUDITOR_ALLOWED_ORIGINS=https://your-app.vercel.app \
   AUDITOR_API_TOKEN=<32+char-secret> \
   AUDITOR_TEAM_TOKEN=<32+char-secret> \
   AUDITOR_RESEARCHER_TOKEN=<32+char-secret> \
   node apps/api/start.mjs
   ```
2. Deploy `apps/web` to Vercel (Root Directory: `apps/web`, Install Command: `cd ../.. && npm ci`, Build Command: `npm run build`) with `AUDITOR_API_ORIGIN=https://<your-api-domain>`.
