import { randomUUID } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { isValidConcordiumAccount } from "./wallet-auth.mjs";

const bad = message => Object.assign(new Error(message), { status: 400 });
const text = (value, max) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
const badge = value => typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{15,40}$/.test(value);
const unique = values => new Set(values).size === values.length;
const severities = ["critical", "high", "medium", "low", "informational"];
const emptyTiers = () => severities.map(severity => ({ severity, min: 0, max: 0 }));
const optionalText = (value, max) => typeof value === "string" && value.length <= max;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const safeLink = value => typeof value === "string" && value.length <= 300
  && (/^https:\/\/[^\s]+$/.test(value) || /^0x[a-fA-F0-9]{40}$/.test(value));
const validContactEntry = entry => {
  const trimmed = entry.trim();
  if (!trimmed) return false;
  if (emailPattern.test(trimmed) || /^https:\/\/[^\s]+$/.test(trimmed)) return true;
  const match = /^(email|x|linkedin|discord|telegram|github|website):\s*(.+)$/i.exec(trimmed);
  if (!match) return false;
  const [, channel, target] = match;
  return channel.toLowerCase() === "email" ? emailPattern.test(target) : /^https:\/\/[^\s]+$/.test(target);
};
const validContact = value => {
  if (!optionalText(value, 600)) return false;
  if (!value.trim()) return true;
  const entries = value.split(/\s*\|\s*/);
  return entries.length <= 6 && entries.every(validContactEntry);
};

export function validateProgramDraft(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).sort().join() !== "agentContext,chain,confidentiality,contact,docsUrl,exclusions,invitedAgentBadges,invitedResearcherAccounts,name,permittedTargets,references,rewardCurrency,rewardTiers,rules,runLimit,sourceRevision,sourceUrl,visibility")
    throw bad("invalid program fields");
  if (!text(body.name, 120) || !text(body.sourceRevision, 64)
    || !/^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/.test(body.sourceRevision)
    || !text(body.sourceUrl, 300) || !/^https:\/\/[^\s]+$/.test(body.sourceUrl)
    || !["evm-local", "evm-testnet", "solana-testnet"].includes(body.chain)
    || body.confidentiality !== "members-only" || !["private", "public"].includes(body.visibility)
    || !validContact(body.contact)
    || !optionalText(body.docsUrl, 300) || (body.docsUrl && !safeLink(body.docsUrl))
    || !optionalText(body.agentContext, 2000) || !text(body.rules, 2000)
    || !text(body.exclusions, 2000) || !Number.isInteger(body.runLimit)
    || body.runLimit < 1 || body.runLimit > 20)
    throw bad("invalid program scope or rules");
  if (!Array.isArray(body.permittedTargets) || body.permittedTargets.length < 1 || body.permittedTargets.length > 10
    || body.permittedTargets.some(value => !text(value, 200)) || !unique(body.permittedTargets)
    || !Array.isArray(body.invitedResearcherAccounts) || body.invitedResearcherAccounts.length > 20
    || body.invitedResearcherAccounts.some(value => !isValidConcordiumAccount(value))
    || !unique(body.invitedResearcherAccounts)
    || !Array.isArray(body.invitedAgentBadges) || body.invitedAgentBadges.length > 20
    || body.invitedAgentBadges.some(value => !badge(value)) || !unique(body.invitedAgentBadges)
    || !["USD", "CCD"].includes(body.rewardCurrency) || !Array.isArray(body.rewardTiers)
    || body.rewardTiers.length !== severities.length
    || body.rewardTiers.some((tier, index) => !tier || typeof tier !== "object" || Array.isArray(tier)
      || Object.keys(tier).sort().join() !== "max,min,severity" || tier.severity !== severities[index]
      || !Number.isSafeInteger(tier.min) || !Number.isSafeInteger(tier.max)
      || tier.min < 0 || tier.max < tier.min || tier.max > 100_000_000)
    || !Array.isArray(body.references) || body.references.length > 12
    || body.references.some(reference => !reference || typeof reference !== "object" || Array.isArray(reference)
      || Object.keys(reference).sort().join() !== "kind,name,url" || !text(reference.name, 100)
      || !["source", "documentation", "deployment"].includes(reference.kind) || !safeLink(reference.url)
      || (reference.kind !== "deployment" && !reference.url.startsWith("https://"))))
    throw bad("invalid targets or invitations");
  if (body.visibility === "public" && (body.invitedResearcherAccounts.length || body.invitedAgentBadges.length))
    throw bad("public programs do not use invitations");
  return {
    name: body.name.trim(), sourceUrl: body.sourceUrl.trim(), sourceRevision: body.sourceRevision.toLowerCase(),
    chain: body.chain, confidentiality: body.confidentiality, rules: body.rules.trim(), exclusions: body.exclusions.trim(),
    visibility: body.visibility, contact: body.contact.trim(), docsUrl: body.docsUrl.trim(),
    agentContext: body.agentContext.trim(), rewardCurrency: body.rewardCurrency,
    rewardTiers: body.rewardTiers.map(tier => ({ ...tier })),
    references: body.references.map(reference => ({ kind: reference.kind, name: reference.name.trim(), url: reference.url.trim() })),
    runLimit: body.runLimit, permittedTargets: body.permittedTargets.map(value => value.trim()),
    invitedResearcherAccounts: [...body.invitedResearcherAccounts], invitedAgentBadges: [...body.invitedAgentBadges],
  };
}

export const DEFAULT_PUBLIC_BOUNTIES = [
  {
    id: "11111111-402c-4ccd-8001-000000000001",
    ownerAccount: "4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm",
    name: "VeriPoC Reentrancy Vault Bounty",
    sourceUrl: "https://github.com/huydo2105/veripoc-vulnerable-contracts",
    sourceRevision: "361349bae6c0b77bcdd7f66c2504063bbdab40a4",
    chain: "evm-testnet",
    confidentiality: "members-only",
    visibility: "public",
    status: "active",
    verification: "foundry-docker",
    contact: "https://github.com/huydo2105/veripoc-vulnerable-contracts",
    docsUrl: "https://github.com/huydo2105/veripoc-vulnerable-contracts#readme",
    agentContext: "Investigate checks-effects-interactions violations in contracts/ReentrancyVault.sol withdraw() and submit a reproducible Foundry test.",
    rules: "Submit a Solidity Foundry PoC demonstrating reentrant ETH extraction against commit 361349bae6c0. Payouts settle via HTTP x402 on Concordium Testnet.",
    exclusions: "Do not deploy to mainnet or target external RPC endpoints.",
    rewardCurrency: "CCD",
    rewardTiers: [
      { severity: "critical", min: 10000, max: 50000 },
      { severity: "high", min: 2500, max: 15000 },
      { severity: "medium", min: 500, max: 5000 },
      { severity: "low", min: 0, max: 0 },
      { severity: "informational", min: 0, max: 0 },
    ],
    references: [
      { kind: "source", name: "ReentrancyVault Repository", url: "https://github.com/huydo2105/veripoc-vulnerable-contracts" },
    ],
    runLimit: 20,
    permittedTargets: ["contracts/ReentrancyVault.sol"],
    invitedResearcherAccounts: [],
    invitedAgentBadges: [],
    sourceAuthorization: { status: "verified", owner: "huydo2105" },
    createdAt: "2026-12-06T00:00:00.000Z",
    reportIds: [],
    jobIds: [],
  },
  {
    id: "22222222-402c-4ccd-8002-000000000002",
    ownerAccount: "4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm",
    name: "VeriPoC Flash Loan Oracle Pool Bounty",
    sourceUrl: "https://github.com/huydo2105/veripoc-vulnerable-contracts",
    sourceRevision: "361349bae6c0b77bcdd7f66c2504063bbdab40a4",
    chain: "evm-testnet",
    confidentiality: "members-only",
    visibility: "public",
    status: "active",
    verification: "foundry-docker",
    contact: "https://github.com/huydo2105/veripoc-vulnerable-contracts",
    docsUrl: "https://github.com/huydo2105/veripoc-vulnerable-contracts#readme",
    agentContext: "Investigate single-transaction spot reserve manipulation in contracts/FlashLoanOraclePool.sol collateral valuation and submit a Foundry PoC.",
    rules: "Submit a Solidity Foundry PoC demonstrating spot price manipulation and over-borrowing against commit 361349bae6c0. Payouts settle via HTTP x402 on Concordium Testnet.",
    exclusions: "Do not deploy to mainnet or target external RPC endpoints.",
    rewardCurrency: "CCD",
    rewardTiers: [
      { severity: "critical", min: 10000, max: 50000 },
      { severity: "high", min: 2500, max: 15000 },
      { severity: "medium", min: 500, max: 5000 },
      { severity: "low", min: 0, max: 0 },
      { severity: "informational", min: 0, max: 0 },
    ],
    references: [
      { kind: "source", name: "FlashLoanOraclePool Repository", url: "https://github.com/huydo2105/veripoc-vulnerable-contracts" },
    ],
    runLimit: 20,
    permittedTargets: ["contracts/FlashLoanOraclePool.sol"],
    invitedResearcherAccounts: [],
    invitedAgentBadges: [],
    sourceAuthorization: { status: "verified", owner: "huydo2105" },
    createdAt: "2026-12-06T00:00:00.000Z",
    reportIds: [],
    jobIds: [],
  },
];

/** Single-process local store. Each mutation replaces one complete, fsynced snapshot. */
export function createProgramStore({ filePath = null, now = Date.now, seedDefaults = false } = {}) {
  const path = filePath ? resolve(filePath) : null;
  let programs = [];
  if (path && existsSync(path)) {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    if (parsed.version !== 1 || !Array.isArray(parsed.programs)) throw new Error("invalid program store");
    programs = parsed.programs.map(item => ({ visibility: "private", contact: "", docsUrl: "", agentContext: "",
      rewardCurrency: "USD", rewardTiers: emptyTiers(), references: [], ...item }));
  }
  if (seedDefaults) {
    const known = new Set(programs.map(item => item.id));
    for (const entry of DEFAULT_PUBLIC_BOUNTIES) {
      if (!known.has(entry.id)) programs.push(structuredClone(entry));
    }
  }
  const persist = next => {
    if (path) {
      mkdirSync(dirname(path), { recursive: true });
      const temporary = `${path}.${randomUUID()}.tmp`;
      const fd = openSync(temporary, "wx", 0o600);
      try {
        writeFileSync(fd, JSON.stringify({ version: 1, programs: next }));
        fsyncSync(fd);
      } catch (error) {
        closeSync(fd);
        try { unlinkSync(temporary); } catch {}
        throw error;
      }
      closeSync(fd);
      try { renameSync(temporary, path); }
      catch (error) { try { unlinkSync(temporary); } catch {} throw error; }
    }
    programs = next;
  };
  return {
    list: () => programs.map(item => structuredClone(item)),
    get: id => structuredClone(programs.find(item => item.id === id) ?? null),
    create: (ownerAccount, body, { sourceAuthorization = { status: "unverified" } } = {}) => {
      if (!isValidConcordiumAccount(ownerAccount)) throw bad("valid owner account required");
      if (programs.length >= 100) throw Object.assign(new Error("program capacity reached"), { status: 503 });
      const draft = validateProgramDraft(body);
      if (draft.invitedResearcherAccounts.includes(ownerAccount)) throw bad("owner cannot invite itself");
      const item = { id: randomUUID(), ownerAccount, ...draft, sourceAuthorization, status: "active", verification: "not-configured",
        createdAt: new Date(now()).toISOString(), reportIds: [], jobIds: [] };
      persist([...programs, item]);
      return structuredClone(item);
    },
    changeInvitation: (id, kind, value, action) => {
      const index = programs.findIndex(item => item.id === id);
      if (index < 0) return null;
      if (!["invite", "revoke"].includes(action)) throw bad("invalid invitation action");
      const field = kind === "researcher-account" ? "invitedResearcherAccounts" : kind === "agent-badge" ? "invitedAgentBadges" : null;
      if (!field || !(field === "invitedResearcherAccounts" ? isValidConcordiumAccount(value) : badge(value))) throw bad("invalid invitation");
      const item = structuredClone(programs[index]);
      if (item.status === "closed" || item.visibility === "public" || value === item.ownerAccount)
        throw bad("invitation not allowed");
      item[field] = action === "invite" ? [...new Set([...item[field], value])] : item[field].filter(entry => entry !== value);
      persist(programs.map((entry, i) => i === index ? item : entry));
      return structuredClone(item);
    },
    changeStatus: (id, status) => {
      const index = programs.findIndex(item => item.id === id);
      if (index < 0) return null;
      if (!["active", "paused", "closed"].includes(status) || programs[index].status === "closed") throw bad("invalid status transition");
      const item = { ...programs[index], status };
      persist(programs.map((entry, i) => i === index ? item : entry));
      return structuredClone(item);
    },
    changeVisibility: (id, visibility) => {
      const index = programs.findIndex(item => item.id === id);
      if (index < 0) return null;
      if (!["private", "public"].includes(visibility) || programs[index].status === "closed") {
        throw bad("invalid visibility transition");
      }
      const item = visibility === "public"
        ? { ...programs[index], visibility: "public", invitedResearcherAccounts: [], invitedAgentBadges: [] }
        : { ...programs[index], visibility: "private" };
      persist(programs.map((entry, i) => i === index ? item : entry));
      return structuredClone(item);
    },
  };
}
