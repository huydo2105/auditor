#!/usr/bin/env node
import { createApiServer } from "./server.mjs";

const port = Number(process.env.PORT ?? process.env.AUDITOR_PORT ?? 8787);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("invalid PORT/AUDITOR_PORT");
const host = process.env.AUDITOR_HOST ?? (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
const listEnv = value => (value ?? "").split(",").map(item => item.trim()).filter(Boolean);
const server = createApiServer({ token: process.env.AUDITOR_API_TOKEN,
  teamToken: process.env.AUDITOR_TEAM_TOKEN, researcherToken: process.env.AUDITOR_RESEARCHER_TOKEN,
  agentDomain: process.env.AUDITOR_AGENT_DOMAIN,
  invitedAgentBadges: listEnv(process.env.AUDITOR_INVITED_AGENT_BADGES),
  allowedOrigins: listEnv(process.env.AUDITOR_ALLOWED_ORIGINS),
  teamAccounts: listEnv(process.env.AUDITOR_TEAM_ACCOUNTS),
  invitedResearcherAccounts: listEnv(process.env.AUDITOR_RESEARCHER_ACCOUNTS),
  programStorePath: process.env.AUDITOR_PROGRAM_STORE ?? ".local/programs.json",
  stateStorePath: process.env.AUDITOR_STATE_STORE ?? ".local/state.json",
  seedPublicBounties: process.env.AUDITOR_SEED_PUBLIC_BOUNTIES !== "false",
  trustProxy: process.env.AUDITOR_TRUST_PROXY === "true" });
server.listen(port, host, () => console.log(`Auditor local API: http://${host}:${port}`));
