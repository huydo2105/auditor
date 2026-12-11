import { createServer } from "node:http";
import { timingSafeEqual, createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { DEMO_PROGRAM, fixtureRevisionMatches, publicProgram } from "./program.mjs";
import { authorizeAgentRequest, lookupConcordiumAgent, pruneExpiredNonces } from "./agent-auth.mjs";
import { checkConcordiumTestnet, createWalletAuthStore, formatClearSessionCookie, formatSessionCookie } from "./wallet-auth.mjs";
import { createProgramStore, validateProgramDraft } from "./program-store.mjs";
import { createGitHubOAuth, parseGitHubRepoUrl } from "./github-oauth.mjs";
import { createStateStore } from "./state-store.mjs";
import { generateAgentSetup, validateAgentSetupInput } from "./agent-setup.mjs";
import { buildInboxPayload, validateAdvisoryNote, validateTriageDecision } from "./triage.mjs";
import { createConcordiumAnchorService } from "../../packages/core/concordium-anchor.mjs";
import { receiptHash } from "../../packages/core/receipt.mjs";
import { ANCHOR_KINDS, createAnchorLedger, createSubmissionCommitment, findingChainKey, programChainKey,
  publicAnchorView, scopeDigest, triageDigest } from "../../packages/core/lifecycle-anchor.mjs";
import { createAnchorQueue } from "./anchor-queue.mjs";
import { buildPaymentTerms, DEFAULT_X402_CAP, verifyConcordiumTestnetTx, verifyX402Payment } from "./x402.mjs";
import { validateArbitraryInput } from "../../workers/sandbox/arbitrary-runner.mjs";
import { agentBadgeOf, buildAgentLeaderboard, isAgentBadge, validateAgentProfile, validateDisclosure } from "./leaderboard.mjs";
import { seedVerifiedTestnetAudit } from "./verified-audit-seed.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sha = value => createHash("sha256").update(value).digest("hex");
const json = (res, code, value, extraHeaders = {}) => {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
    "x-content-type-options": "nosniff", ...extraHeaders });
  res.end(JSON.stringify(value));
};
const fail = (status, message) => Object.assign(new Error(message), { status });
const programForMember = (item, account, badge) => ({ ...item,
  invitedResearcherAccounts: account ? [account] : [], invitedAgentBadges: badge ? [badge] : [] });
const publicProgramView = item => ({ id: item.id, name: item.name, ownerAccount: item.ownerAccount,
  sourceUrl: item.sourceUrl, sourceRevision: item.sourceRevision, chain: item.chain,
  visibility: "public", status: item.status, verification: item.verification,
  permittedTargets: item.permittedTargets, rules: item.rules, exclusions: item.exclusions,
  agentContext: item.agentContext, docsUrl: item.docsUrl, references: item.references,
  rewardCurrency: item.rewardCurrency, rewardTiers: item.rewardTiers, runLimit: item.runLimit,
  sourceAuthorization: publicSourceAuthorization(item.sourceAuthorization) });
function publicSourceAuthorization(auth) {
  if (!auth || auth.status !== "verified") return { status: "unverified" };
  return { status: "verified", provider: auth.provider, login: auth.login, repository: auth.repository,
    permission: auth.permission, verifiedAt: auth.verifiedAt };
}
const equalToken = (given, expected) => {
  if (typeof given !== "string" || typeof expected !== "string" || !given.startsWith("Bearer ")) return false;
  const a = Buffer.from(sha(given.slice(7)));
  const b = Buffer.from(sha(expected));
  return timingSafeEqual(a, b);
};
async function readBody(req, maxSize = 4096) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") throw fail(415, "JSON body required");
  const raw = await readRawBody(req, maxSize);
  try { return JSON.parse(raw.toString("utf8")); }
  catch { throw fail(400, "invalid JSON"); }
}
async function readRawBody(req, maxSize = 4096) {
  if (req.rawBody) return req.rawBody;
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxSize) throw fail(413, "request too large");
    chunks.push(chunk);
  }
  req.rawBody = Buffer.concat(chunks);
  return req.rawBody;
}
function validStructuredReport(report) {
  if (!report || typeof report !== "object" || Array.isArray(report)) return false;
  const required = ["title", "location", "rootCause", "impact", "invariant", "reproduction"];
  const allowed = new Set([...required, "tools"]);
  const keys = Object.keys(report);
  if (keys.some(key => !allowed.has(key))) return false;
  for (const key of required) {
    if (typeof report[key] !== "string" || !report[key].trim() || report[key].trim().length > 600) return false;
  }
  if (report.tools !== undefined && (typeof report.tools !== "string" || report.tools.trim().length > 200)) return false;
  return true;
}
function validSubmissionBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const keys = Object.keys(body).sort().join();
  if (keys !== "claim,targetSha256" && keys !== "claim,report,targetSha256") return false;
  if (body.claim !== "donation-share-inflation" || body.targetSha256 !== DEMO_PROGRAM.targetSha256) return false;
  return body.report === undefined || validStructuredReport(body.report);
}
function validBody(kind, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const keys = Object.keys(body).sort().join();
  if (kind === "scan") return keys === "artifactFormat,target" && body.artifactFormat === "repo-fixture-v1"
    && body.target === "local-vaults";
  return keys === "artifactFormat,fixture" && body.artifactFormat === "repo-fixture-v1"
    && ["vulnerable", "patched"].includes(body.fixture);
}
export function executeJob(kind, body) {
  return new Promise((resolveJob, rejectJob) => {
    const worker = new Worker(resolve(here, "job-worker.mjs"), { workerData: { kind, body },
      resourceLimits: { maxOldGenerationSizeMb: 64 } });
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) rejectJob(error); else resolveJob(value);
    };
    const timer = setTimeout(() => { worker.terminate(); finish(new Error("job deadline exceeded")); }, 150_000);
    worker.once("message", data => data.ok ? finish(null, data.value) : finish(new Error(data.error)));
    worker.once("error", error => finish(error));
    worker.once("exit", code => { if (!settled) finish(new Error(`worker exited ${code}`)); });
  });
}
const PRIVATE_PROXY_RE = /^(?:127\.|::1$|::ffff:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
export function resolveClientIp(req, trustProxy) {
  const peer = req.socket?.remoteAddress ?? "unknown";
  if (!trustProxy || !PRIVATE_PROXY_RE.test(peer)) return peer;
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded !== "string" || !forwarded.trim()) return peer;
  const first = forwarded.split(",")[0].trim();
  return isIP(first) > 0 ? first : peer;
}

export function createApiServer({ token, teamToken, researcherToken, invitedResearcherIds = DEMO_PROGRAM.invitedResearcherIds,
  invitedAgentBadges = [], agentDomain, lookupAgent = lookupConcordiumAgent,
  allowedOrigins = [], teamAccounts = [], invitedResearcherAccounts = [], lookupAccountInfo,
  secureCookies = process.env.NODE_ENV === "production",
  execute = executeJob,
  executeArbitrary = payload => executeJob("arbitrary-verify", payload),
  now = Date.now, maxJobs = 16, programStorePath = null, stateStorePath = null,
  trustProxy = process.env.AUDITOR_TRUST_PROXY === "true",
  generateSetup = generateAgentSetup, anchorService = createConcordiumAnchorService(),
  x402Cap = Number(process.env.VERIPOC_X402_CAP ?? DEFAULT_X402_CAP),
  verifyPaymentOnChain = verifyConcordiumTestnetTx, checkNetwork = checkConcordiumTestnet,
  githubOAuth = createGitHubOAuth(),
  seedPublicBounties = false,
  lifecycleAnchoring = process.env.AUDITOR_LIFECYCLE_ANCHORING !== "off" } = {}) {
  if (typeof token !== "string" || token.length < 32) throw new Error("AUDITOR_API_TOKEN must be at least 32 characters");
  const configured = [teamToken, researcherToken].filter(value => value !== undefined);
  if (configured.some(value => typeof value !== "string" || value.length < 32)
    || (configured.length && (configured.length !== 2 || new Set([token, teamToken, researcherToken]).size !== 3)))
    throw new Error("distinct AUDITOR_TEAM_TOKEN and AUDITOR_RESEARCHER_TOKEN of at least 32 characters are required together");
  if (!Array.isArray(invitedAgentBadges) || invitedAgentBadges.some(badge => typeof badge !== "string")
    || (invitedAgentBadges.length && (!agentDomain || !teamToken || !researcherToken)))
    throw new Error("signed agent access requires an explicit domain, invitation, and both program tokens");
  const walletAuth = createWalletAuthStore({ allowedOrigins, teamAccounts, invitedResearcherAccounts, lookupAccountInfo, now });
  const programStore = createProgramStore({ filePath: programStorePath, now, seedDefaults: seedPublicBounties });
  const stateStore = createStateStore({ filePath: stateStorePath });
  const initialState = stateStore.load();
  const jobs = initialState.jobs;
  const idempotency = initialState.idempotency;
  const submissions = initialState.submissions;
  const agentProfiles = initialState.agentProfiles;
  let programRuns = initialState.programRuns;
  const dynamicProgramRuns = initialState.dynamicProgramRuns;
  const buckets = new Map();
  const usedAgentNonces = initialState.usedAgentNonces;
  const usedTxHashes = initialState.usedTxHashes;
  if (seedPublicBounties) seedVerifiedTestnetAudit({ submissions, jobs, usedTxHashes, agentProfiles });
  const ledger = createAnchorLedger(initialState.anchors ?? [], { now });
  const persistState = () => stateStore.save({
    programRuns, dynamicProgramRuns, submissions, jobs, idempotency, usedTxHashes, usedAgentNonces,
    anchors: ledger.toJSON(), agentProfiles,
  });
  const agentIdentity = async badge => {
    const { check, agent, binding } = await lookupAgent(badge);
    if (check?.badge_valid !== true || check?.checks?.hash_matches_on_chain !== true
      || check?.network !== "testnet" || check?.token_address !== badge
      || agent?.network !== "testnet" || agent?.token_address !== badge
      || agent?.status !== "Active" || binding?.status !== "Active"
      || check?.on_chain?.owner_account !== agent.owner_account
      || check?.card_sha256 !== agent.metadata_hash_hex) return null;
    return { valid: true, ownerAccount: agent.owner_account, agentCardUrl: agent.agent_uri,
      name: agent.name ?? null };
  };
  const getBoard = async () => {
    const badges = [...new Set([...submissions.values()].map(agentBadgeOf).filter(Boolean))];
    const identities = new Map();
    let registryErrors = 0;
    await Promise.all(badges.map(async badge => {
      try { const identity = await agentIdentity(badge); if (identity) identities.set(badge, identity); }
      catch { registryErrors++; }
    }));
    if (registryErrors) throw fail(503, "Concordium registry unavailable");
    const programs = new Map(programStore.list().map(item => [item.id, item]));
    programs.set(DEMO_PROGRAM.id, { ...DEMO_PROGRAM, visibility: "private" });
    return buildAgentLeaderboard({ submissions, jobs, programs, identities, profiles: agentProfiles });
  };
  // Lifecycle anchor chain (Issue #68): every step of a finding is committed on Concordium.
  const anchorQueue = createAnchorQueue({
    ledger,
    anchorService,
    onChange: (_key, entry) => {
      if (entry?.status === "anchored" && (entry.kind === ANCHOR_KINDS.receipt || entry.kind === ANCHOR_KINDS.retest)) {
        const job = jobs.get(entry.subject);
        if (job && !job.anchor?.anchored) {
          job.anchor = { anchored: true, mode: "concordium-testnet", lifecycle: true, txHash: entry.txHash,
            explorerUrl: entry.explorerUrl, payload: JSON.parse(entry.encoded), payloadSha256: entry.payloadSha256,
            anchoredAt: entry.anchoredAt };
        }
      }
      persistState();
    },
  });
  const anchorSignerConfigured = () => (typeof anchorService.isConfigured === "function" ? anchorService.isConfigured() : true);
  function recordLifecycle(key, step) {
    const genesis = key.startsWith("finding:") ? ledger.head(programChainKey(step.programId)) : null;
    const entry = ledger.append(key, { ...step, prev: ledger.expectedPrev(key, genesis) }, { genesis });
    persistState();
    if (lifecycleAnchoring) anchorQueue.enqueue(key, entry.payloadSha256).catch(() => {});
    return entry;
  }
  function tryRecordLifecycle(key, step) {
    try { return recordLifecycle(key, step); } catch { return null; }
  }
  if (lifecycleAnchoring) {
    for (const key of ledger.keys()) {
      for (const entry of ledger.list(key)) if (entry.status === "pending") anchorQueue.enqueue(key, entry.payloadSha256).catch(() => {});
    }
  }
  let running = false;
  const queue = [];
  const pump = () => {
    if (running || !queue.length) return;
    running = true;
    const job = queue.shift();
    job.state = "running";
    Promise.resolve().then(() => {
      if (job.kind === "arbitrary-verify") {
        return executeArbitrary({
          programId: job.programId,
          submissionId: job.submissionId,
          sourceUrl: job.body.sourceUrl,
          sourceRevision: job.body.sourceRevision,
          pocFileName: job.body.pocFileName,
          pocSource: job.body.pocSource,
          testContract: job.body.testContract,
        });
      }
      if (job.programId && !fixtureRevisionMatches()) throw new Error("reviewed fixture revision changed before execution");
      return execute(job.kind, job.body);
    }).then(result => {
      if (job.kind === "arbitrary-verify") {
        if (result?.receipt?.repoCommitSha && result.receipt.repoCommitSha !== job.body.sourceRevision) {
          throw new Error("worker receipt commit does not match pinned program revision");
        }
      } else if (job.programId && ["reproduced", "not_reproduced"].includes(result.status)
        && result.receipt?.input?.sourceSha256 !== DEMO_PROGRAM.workerInputSha256)
        throw new Error("worker image does not match reviewed program inputs");
      job.state = "finished";
      job.result = result;
      persistState();
      if (job.kind === "arbitrary-verify" && job.submissionId && result?.receipt && programStore.get(job.programId)) {
        tryRecordLifecycle(findingChainKey(job.submissionId), {
          kind: job.isPatchRetest ? ANCHOR_KINDS.retest : ANCHOR_KINDS.receipt, programId: job.programId,
          subject: job.id, digest: result.receipt.receiptHash ?? receiptHash(result.receipt) });
      }
    }).catch(error => {
      job.state = "finished";
      job.result = { status: "tool_error", reason: String(error.message || error) };
      persistState();
    }).finally(() => { running = false; pump(); });
  };

  async function handleAnchorJob(req, res, job, programId) {
    if (job.state !== "finished" || !job.result?.receipt) {
      return json(res, 409, { error: "finished verification receipt required before anchoring" });
    }
    if (job.anchor?.anchored) return json(res, 409, { error: "job receipt already anchored" });
    const reqKey = req.headers["idempotency-key"];
    if (typeof reqKey !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(reqKey)) {
      throw fail(400, "valid Idempotency-Key required");
    }
    const digest = job.result.receipt.receiptHash ?? receiptHash(job.result.receipt);
    const anchorRes = await anchorService.anchorReceipt({
      programId,
      sessionId: `job-${job.id}`,
      receiptSha256: digest,
      agentBadge: job.authorId?.startsWith("agent:") ? job.authorId.slice(6) : undefined,
    });
    if (!anchorRes.anchored) return json(res, 503, anchorRes);
    job.anchor = anchorRes;
    persistState();
    return json(res, 201, { anchor: anchorRes, jobId: job.id });
  }

  async function handleSettleSubmission(req, res, targetSub, programId) {
    const settleKey = req.headers["idempotency-key"];
    if (typeof settleKey !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(settleKey)) {
      throw fail(400, "valid Idempotency-Key required");
    }
    const settleBody = await readBody(req);
    if (!settleBody || typeof settleBody !== "object" || Array.isArray(settleBody)) {
      throw fail(400, "settlement payload required");
    }
    const settleScopeKey = `${programId}:settle:${targetSub.id}:${settleKey}`;
    const settleFingerprint = sha(JSON.stringify([programId, targetSub.id, settleBody]));
    const priorSettle = idempotency.get(settleScopeKey);
    if (priorSettle) {
      return priorSettle.fingerprint === settleFingerprint
        ? json(res, 200, { settlement: targetSub.settlement, submission: targetSub })
        : json(res, 409, { error: "idempotency key reused for a different settlement" });
    }
    if (targetSub.settlement?.settled) throw fail(409, "submission already settled");
    const vulnJob = (targetSub.jobIds ?? []).map(id => jobs.get(id)).find(
      j => j?.state === "finished" && j.result?.status === "reproduced" && j.result?.receipt,
    );
    const patchJob = (targetSub.patchRetestJobIds ?? []).map(id => jobs.get(id)).find(
      j => j?.state === "finished" && j.result?.status === "not_reproduced" && j.result?.receipt,
    );
    if (!vulnJob || !patchJob) {
      return json(res, 409, { error: "both finished reproduced exploit receipt and not_reproduced patch retest receipt are required before settlement" });
    }
    const receiptSha256 = vulnJob.result.receipt.receiptHash ?? receiptHash(vulnJob.result.receipt);
    const patchReceiptSha256 = patchJob.result.receipt.receiptHash ?? receiptHash(patchJob.result.receipt);
    const terms = buildPaymentTerms({
      programId,
      submissionId: targetSub.id,
      amount: settleBody.amount,
      recipient: settleBody.recipient,
      receiptSha256,
      patchReceiptSha256,
      spendingCap: x402Cap,
    });
    const paymentHeader = req.headers["x-payment"];
    if (!paymentHeader) {
      return json(
        res,
        402,
        { error: "payment required", x402: terms },
        { "x-payment-required": Buffer.from(JSON.stringify(terms)).toString("base64") },
      );
    }
    const settlement = await verifyX402Payment({
      headerValue: paymentHeader,
      terms,
      usedTxHashes,
      verifyOnChain: verifyPaymentOnChain,
      now,
    });
    targetSub.settlement = settlement;
    idempotency.set(settleScopeKey, { fingerprint: settleFingerprint, id: settlement.txHash });
    persistState();
    return json(res, 200, { settlement, submission: targetSub });
  }

  return createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    res.setHeader("content-security-policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'");
    if (req.method === "GET" && path === "/.well-known/agent-card.json") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
        "x-content-type-options": "nosniff" });
      res.end(readFileSync(resolve(here, "../../.well-known/agent-card.json")));
      return;
    }
    if (!path.startsWith("/v1/")) return json(res, 404, { error: "not found" });
    if (req.method === "GET" && path === "/v1/network-status") {
      try {
        const fresh = await checkNetwork();
        return json(res, fresh ? 200 : 503, { network: "Concordium Testnet", status: fresh ? "good" : "delayed" });
      } catch {
        return json(res, 503, { network: "Concordium Testnet", status: "delayed" });
      }
    }
    if (path === "/v1/leaderboard" || path.startsWith("/v1/leaderboard/")) {
      const rateKey = `${resolveClientIp(req, trustProxy)}:leaderboard:${req.method}`;
      const previous = buckets.get(rateKey);
      const current = now();
      const bucket = !previous || current - previous.start >= 60_000 ? { start: current, count: 0 } : previous;
      bucket.count++;
      buckets.set(rateKey, bucket);
      if (bucket.count > (req.method === "GET" ? 60 : 20)) return json(res, 429, { error: "rate limit exceeded" });
      try {
        const parts = path.split("/").slice(3);
        if (req.method === "GET" && parts.length === 0) return json(res, 200, { agents: await getBoard() });
        if (parts[0] === "agents" && isAgentBadge(parts[1]) && parts.length <= 3) {
          const badge = parts[1];
          if (req.method === "GET" && parts.length === 2) {
            const identity = await agentIdentity(badge);
            if (!identity) return json(res, 404, { error: "agent not verified" });
            const row = (await getBoard()).find(item => item.badge === badge);
            return json(res, 200, { agent: row ?? { badge, rank: null,
              name: agentProfiles.get(badge)?.name ?? identity.name ?? `Agent ${badge.slice(0, 8)}`,
              bio: agentProfiles.get(badge)?.bio ?? "", skills: agentProfiles.get(badge)?.skills ?? [],
              links: agentProfiles.get(badge)?.links ?? [], acceptedFindings: 0, severity: {},
              wonCcd: "0", reviews: [], privateCount: 0, agentCardUrl: identity.agentCardUrl,
              registryUrl: `https://agent-registry-mcp.concordium.com/v1/check-badge/${badge}` } });
          }
          if (req.method === "GET" && parts[2] === "private") {
            const account = walletAuth.accountFromCookie({ cookieHeader: req.headers.cookie, method: "GET" });
            if (!account) return json(res, 401, { error: "wallet session required" });
            const identity = await agentIdentity(badge);
            if (!identity) return json(res, 404, { error: "agent not verified" });
            const reviews = [...submissions.values()].filter(sub => agentBadgeOf(sub) === badge)
              .flatMap(sub => {
                const program = sub.programId === DEMO_PROGRAM.id ? null : programStore.get(sub.programId);
                const canView = account === identity.ownerAccount || (program
                  ? program.ownerAccount === account : teamAccounts.includes(account));
                return canView ? [{ id: sub.id, programName: program?.name ?? "Demo Vault",
                  date: sub.createdAt, title: sub.report?.title ?? sub.claim ?? "Finding",
                  decision: sub.triage?.decision ?? "pending_review", severity: sub.triage?.severity ?? null,
                  disclosure: sub.disclosure ?? null, canApproveAs: account === identity.ownerAccount ? "operator" : "team" }] : [];
              });
            if (!reviews.length && account !== identity.ownerAccount) return json(res, 403, { error: "no authorized reviews" });
            return json(res, 200, { reviews, isOperator: account === identity.ownerAccount });
          }
          if (req.method === "POST" && parts[2] === "profile") {
            const account = walletAuth.accountFromCookie({ cookieHeader: req.headers.cookie, method: "POST",
              origin: req.headers.origin, csrfHeader: req.headers["x-auditor-csrf"] });
            if (!account) return json(res, 401, { error: "wallet session required" });
            const identity = await agentIdentity(badge);
            if (!identity || identity.ownerAccount !== account) return json(res, 403, { error: "agent owner required" });
            const profile = validateAgentProfile(await readBody(req));
            agentProfiles.set(badge, profile);
            persistState();
            return json(res, 200, { profile });
          }
        }
        if (req.method === "POST" && parts[0] === "submissions" && parts.length === 3
          && /^[a-f0-9-]{36}$/.test(parts[1]) && parts[2] === "disclosure") {
          const account = walletAuth.accountFromCookie({ cookieHeader: req.headers.cookie, method: "POST",
            origin: req.headers.origin, csrfHeader: req.headers["x-auditor-csrf"] });
          if (!account) return json(res, 401, { error: "wallet session required" });
          const sub = submissions.get(parts[1]);
          const badge = agentBadgeOf(sub);
          if (!badge || sub.triage?.decision !== "accept"
            || !(sub.jobIds ?? []).some(id => jobs.get(id)?.state === "finished"
              && jobs.get(id)?.result?.status === "reproduced" && jobs.get(id)?.result?.receipt))
            return json(res, 404, { error: "eligible submission not found" });
          const identity = await agentIdentity(badge);
          if (!identity) return json(res, 404, { error: "agent not verified" });
          const program = sub.programId === DEMO_PROGRAM.id ? null : programStore.get(sub.programId);
          const team = program ? program.ownerAccount === account : teamAccounts.includes(account);
          const operator = identity.ownerAccount === account;
          if (!team && !operator) return json(res, 403, { error: "disclosure approver required" });
          const update = validateDisclosure(await readBody(req));
          const disclosure = sub.disclosure ?? { teamApproved: false, operatorApproved: false, summary: "" };
          if (team) { disclosure.teamApproved = update.approved; disclosure.summary = update.summary; }
          if (operator) disclosure.operatorApproved = update.approved;
          sub.disclosure = disclosure;
          persistState();
          return json(res, 200, { disclosure });
        }
        return json(res, 404, { error: "not found" });
      } catch (error) {
        return json(res, error.status ?? (error.message?.startsWith("invalid ") ? 400 : 503),
          { error: error.status || error.message?.startsWith("invalid ") ? error.message : "registry unavailable" });
      }
    }
    const isAuth = path.startsWith("/v1/auth/");
    if (isAuth) {
      const authKey = `${resolveClientIp(req, trustProxy)}:auth:${req.method === "POST" ? "write" : "read"}`;
      const authLimit = req.method === "POST" ? 30 : 120;
      const authBucket = buckets.get(authKey);
      const authNow = now();
      const nextAuth = !authBucket || authNow - authBucket.start >= 60_000 ? { start: authNow, count: 0 } : authBucket;
      nextAuth.count++;
      buckets.set(authKey, nextAuth);
      if (nextAuth.count > authLimit) return json(res, 429, { error: "rate limit exceeded" });
      const secure = Boolean(secureCookies || req.headers["x-forwarded-proto"] === "https");
      try {
        if (req.method === "GET" && path === "/v1/auth/me") {
          return json(res, 200, walletAuth.getMe(req.headers.cookie));
        }
        if (req.method === "POST" && path === "/v1/auth/concordium/challenge") {
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).join() !== "account")
            throw fail(400, "only account is accepted");
          return json(res, 200, walletAuth.issueChallenge({ account: body.account, origin: req.headers.origin }));
        }
        if (req.method === "POST" && path === "/v1/auth/concordium/verify") {
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body)
            || Object.keys(body).sort().join() !== "account,challengeId,signature")
            throw fail(400, "challengeId, account and signature are required");
          const { sessionId, session } = await walletAuth.verifyLogin({
            challengeId: body.challengeId, account: body.account, origin: req.headers.origin, signature: body.signature,
          });
          return json(res, 200, session, { "set-cookie": formatSessionCookie(sessionId, { secure }) });
        }
        if (req.method === "POST" && path === "/v1/auth/role") {
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).join() !== "requestedRole")
            throw fail(400, "requestedRole is required");
          const session = walletAuth.setOnboardingRole({
            cookieHeader: req.headers.cookie, origin: req.headers.origin,
            csrfHeader: req.headers["x-auditor-csrf"], requestedRole: body.requestedRole,
          });
          return json(res, 200, session);
        }
        if (req.method === "POST" && path === "/v1/auth/logout") {
          const result = walletAuth.logout({
            cookieHeader: req.headers.cookie, origin: req.headers.origin, csrfHeader: req.headers["x-auditor-csrf"],
          });
          return json(res, 200, result, { "set-cookie": formatClearSessionCookie({ secure }) });
        }
        return json(res, 404, { error: "not found" });
      } catch (error) {
        return json(res, error.status ?? 500, { error: error.status ? error.message : "internal error" });
      }
    }
    if (req.method === "GET" && /^\/v1\/agents\/[1-9A-HJ-NP-Za-km-z]{15,40}$/.test(path)) {
      const authKey = `${resolveClientIp(req, trustProxy)}:agent-check:read`;
      const authNow = now();
      const prev = buckets.get(authKey);
      const nextBucket = !prev || authNow - prev.start >= 60_000 ? { start: authNow, count: 0 } : prev;
      nextBucket.count++;
      buckets.set(authKey, nextBucket);
      if (nextBucket.count > 60) return json(res, 429, { error: "rate limit exceeded" });
      const account = walletAuth.accountFromCookie({ cookieHeader: req.headers.cookie, method: "GET" });
      if (!account) return json(res, 401, { error: "wallet session required" });
      const badgeId = path.slice("/v1/agents/".length);
      try {
        const { check, agent, binding } = await lookupAgent(badgeId);
        const key = agent?.external_reference?.key;
        return json(res, 200, {
          badge: badgeId,
          valid: Boolean(check?.badge_valid && check?.checks?.hash_matches_on_chain && agent?.status === "Active" && binding?.status === "Active"),
          network: check?.network ?? agent?.network ?? "testnet",
          status: agent?.status ?? check?.on_chain?.status ?? "Unknown",
          ownerAccount: agent?.owner_account ?? check?.on_chain?.owner_account ?? null,
          agentUri: agent?.agent_uri ?? check?.on_chain?.agent_uri ?? null,
          metadataHashHex: agent?.metadata_hash_hex ?? null,
          hashMatchesOnChain: Boolean(check?.checks?.hash_matches_on_chain),
          cis8Key: key ? {
            keyType: key.key_type,
            namespace: key.namespace,
            publicKeyHex: key.public_key_hex,
            bindingStatus: binding?.status ?? null,
          } : null,
        });
      } catch {
        return json(res, 404, { error: "agent badge not found or registry unavailable" });
      }
    }
    if (path.startsWith("/v1/github/")) {
      const ghKey = `${resolveClientIp(req, trustProxy)}:github:${req.method === "POST" ? "write" : "read"}`;
      const ghNow = now();
      const ghPrevious = buckets.get(ghKey);
      const ghBucket = !ghPrevious || ghNow - ghPrevious.start >= 60_000 ? { start: ghNow, count: 0 } : ghPrevious;
      ghBucket.count++;
      buckets.set(ghKey, ghBucket);
      if (ghBucket.count > (req.method === "POST" ? 20 : 60)) return json(res, 429, { error: "rate limit exceeded" });
      try {
        const account = walletAuth.accountFromCookie({ cookieHeader: req.headers.cookie, method: req.method,
          origin: req.headers.origin, csrfHeader: req.headers["x-auditor-csrf"] });
        if (req.method === "GET" && path === "/v1/github/status") return json(res, 200, githubOAuth.status(account));
        if (!account) throw fail(401, "wallet session required");
        if (!teamAccounts.includes(account)) throw fail(403, "team account required");
        if (req.method === "POST" && path === "/v1/github/connect") {
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => k !== "includePrivate")
            || (body.includePrivate !== undefined && typeof body.includePrivate !== "boolean")) throw fail(400, "invalid connect request");
          return json(res, 200, githubOAuth.begin(account, { includePrivate: body.includePrivate === true }));
        }
        if (req.method === "POST" && path === "/v1/github/callback") {
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).sort().join() !== "code,state") {
            throw fail(400, "invalid GitHub callback");
          }
          return json(res, 200, await githubOAuth.complete(account, body));
        }
        if (req.method === "POST" && path === "/v1/github/disconnect") return json(res, 200, await githubOAuth.disconnect(account));
        if (req.method === "GET" && path === "/v1/github/repos") return json(res, 200, { repos: await githubOAuth.listAdminRepos(account) });
        if (req.method === "POST" && path === "/v1/github/commits") {
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.repo !== "string"
            || Object.keys(body).some(k => !["repo", "branch"].includes(k))) throw fail(400, "invalid commits request");
          const [owner, repo, extra] = body.repo.split("/");
          if (extra !== undefined) throw fail(400, "invalid repository");
          return json(res, 200, await githubOAuth.listCommits(account, { owner, repo, branch: body.branch }));
        }
        return json(res, 404, { error: "not found" });
      } catch (error) { return json(res, error.status ?? 500, { error: error.status ? error.message : "internal error" }); }
    }
    const programParts = path.split("/").slice(3);
    const dynamicId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
    const isDynamicProgram = path === "/v1/programs" || path === "/v1/programs/mine"
      || path === "/v1/programs/public"
      || path === "/v1/programs/agent-setup"
      || path === "/v1/programs/invited" || (path.startsWith("/v1/programs/") && dynamicId.test(programParts[0] ?? ""));
    if (isDynamicProgram) {
      const programRateKey = `${resolveClientIp(req, trustProxy)}:program:${req.method === "POST" ? "write" : "read"}`;
      const programNow = now();
      const previous = buckets.get(programRateKey);
      const bucket = !previous || programNow - previous.start >= 60_000 ? { start: programNow, count: 0 } : previous;
      bucket.count++;
      buckets.set(programRateKey, bucket);
      if (bucket.count > (req.method === "POST" ? 30 : 120)) return json(res, 429, { error: "rate limit exceeded" });
      if (req.headers.authorization) return json(res, 401, { error: "wallet session required" });
      try {
        if (path === "/v1/programs/agent-setup" && req.method === "POST") {
          if (!walletAuth.isOriginAllowed(req.headers.origin)) throw fail(403, "request origin is not allowed");
          const input = validateAgentSetupInput(await readBody(req, 12_000));
          const aiKey = `${resolveClientIp(req, trustProxy)}:agent-setup`;
          const previousAi = buckets.get(aiKey);
          const aiNow = now();
          const aiBucket = !previousAi || aiNow - previousAi.start >= 60_000
            ? { start: aiNow, count: 0 } : previousAi;
          aiBucket.count++;
          buckets.set(aiKey, aiBucket);
          if (aiBucket.count > 5) return json(res, 429, { error: "AI draft limit exceeded" });
          return json(res, 200, await generateSetup(input));
        }
        const account = walletAuth.accountFromCookie({ cookieHeader: req.headers.cookie, method: req.method,
          origin: req.headers.origin, csrfHeader: req.headers["x-auditor-csrf"] });
        if (path === "/v1/programs/mine" && req.method === "GET") {
          if (!account || !teamAccounts.includes(account)) throw fail(403, "team account required");
          return json(res, 200, { programs: programStore.list().filter(item => item.ownerAccount === account) });
        }
        if (path === "/v1/programs/invited" && req.method === "GET") {
          if (!account) throw fail(401, "wallet session required");
          return json(res, 200, { programs: programStore.list().filter(item => item.status === "active"
            && item.invitedResearcherAccounts.includes(account)).map(item => programForMember(item, account)) });
        }
        if (path === "/v1/programs/public" && req.method === "GET") {
          return json(res, 200, { programs: programStore.list().filter(item => item.visibility === "public"
            && item.status === "active").map(publicProgramView) });
        }
        if (path === "/v1/programs" && req.method === "POST") {
          if (!account || !teamAccounts.includes(account)) throw fail(403, "team account required");
          const programBody = await readBody(req, 16_384);
          validateProgramDraft(programBody);
          // Issue #70: when GitHub OAuth is configured, a GitHub source requires proven admin/maintain access.
          const sourceAuthorization = !githubOAuth.isConfigured()
            ? { status: "unverified", reason: "GitHub OAuth is not configured on this server" }
            : parseGitHubRepoUrl(programBody.sourceUrl)
              ? await githubOAuth.authorizeProgramSource(account, programBody.sourceUrl, programBody.sourceRevision)
              : { status: "unverified", reason: "non-GitHub source; repository ownership is not verified" };
          const item = programStore.create(account, programBody, { sourceAuthorization });
          const scopeEntry = tryRecordLifecycle(programChainKey(item.id), {
            kind: ANCHOR_KINDS.scope, programId: item.id, subject: "scope-1", digest: scopeDigest(item) });
          return json(res, 201, { program: item, scopeCommitment: scopeEntry ? publicAnchorView(scopeEntry) : null });
        }
        if (!dynamicId.test(programParts[0] ?? "")) return json(res, 404, { error: "not found" });
        const item = programStore.get(programParts[0]);
        if (!item) return json(res, 404, { error: "program not found" });
        const isOwner = account === item.ownerAccount;
        const isInvited = item.status === "active" && account && (item.invitedResearcherAccounts.includes(account) || item.visibility === "public");
        let agentActor = null;
        const reqBadge = req.headers["x-auditor-agent-badge"];
        const badgeAllowed = typeof reqBadge === "string" && (
          item.invitedAgentBadges.includes(reqBadge)
          || (item.visibility === "public" && /^[1-9A-HJ-NP-Za-km-z]{15,40}$/.test(reqBadge))
        );
        if (item.status === "active" && !account && (req.method === "GET" || req.method === "POST") && agentDomain && badgeAllowed) {
          const signedBody = req.method === "POST" ? await readRawBody(req, 49_152) : Buffer.alloc(0);
          try {
            pruneExpiredNonces(usedAgentNonces, now());
            agentActor = await authorizeAgentRequest({ headers: req.headers, method: req.method, path,
              body: signedBody, domain: agentDomain,
              invitedBadges: item.visibility === "public" ? [reqBadge] : item.invitedAgentBadges,
              lookup: lookupAgent, now, usedNonces: usedAgentNonces });
            persistState();
          } catch {
            agentActor = null;
          }
        }
        const isInvitedAgent = Boolean(agentActor);
        if (req.method === "GET" && programParts.length === 1 && item.visibility === "public"
          && item.status === "active" && !isOwner && !isInvited && !isInvitedAgent) {
          return json(res, 200, { program: publicProgramView(item), actor: { role: "visitor" } });
        }
        if (!isOwner && !isInvited && !isInvitedAgent) return json(res, 404, { error: "program not found" });
        const dynActor = isOwner
          ? { id: item.ownerAccount, role: "team" }
          : isInvited
            ? { id: account, role: "researcher" }
            : { id: agentActor.id, role: "researcher", badge: agentActor.badge };
        if (req.method === "GET" && programParts.length === 1)
          return json(res, 200, { program: isOwner ? item : programForMember(item, account,
            isInvitedAgent ? req.headers["x-auditor-agent-badge"] : null),
          actor: { role: dynActor.role } });
        if (req.method === "GET" && programParts.length === 2 && programParts[1] === "anchors") {
          return json(res, 200, { programId: item.id, scope: ledger.list(programChainKey(item.id)).map(publicAnchorView) });
        }
        if (req.method === "GET" && programParts.length === 4 && programParts[1] === "submissions"
          && dynamicId.test(programParts[2]) && programParts[3] === "anchors") {
          const targetSub = submissions.get(programParts[2]);
          if (!targetSub || targetSub.programId !== item.id || (!isOwner && targetSub.authorId !== dynActor.id)) {
            return json(res, 404, { error: "submission not found" });
          }
          const scope = ledger.list(programChainKey(item.id));
          const finding = ledger.list(findingChainKey(targetSub.id));
          const linked = finding.every((entry, index) => index === 0
            ? entry.prev === null || scope.some(step => step.payloadSha256 === entry.prev)
            : entry.prev === finding[index - 1].payloadSha256);
          return json(res, 200, { programId: item.id, submissionId: targetSub.id, chainLinked: linked,
            commitment: targetSub.commitment ?? null,
            scope: scope.map(publicAnchorView), finding: finding.map(publicAnchorView) });
        }
        if (req.method === "GET" && programParts.length === 2 && programParts[1] === "submissions") {
          const visible = [...submissions.values()].filter(s => s.programId === item.id && (isOwner || s.authorId === dynActor.id));
          return json(res, 200, { submissions: visible });
        }
        if (req.method === "GET" && programParts.length === 2 && programParts[1] === "jobs") {
          const visible = [...jobs.values()]
            .filter(j => j.programId === item.id && (isOwner || j.authorId === dynActor.id))
            .map(j => ({
              id: j.id,
              submissionId: j.submissionId,
              state: j.state,
              kind: j.kind,
              testContract: j.body.testContract,
              pocFileName: j.body.pocFileName,
              status: j.result?.status ?? null,
              receiptHash: j.result?.receipt?.receiptHash ?? null,
              createdAt: j.createdAt,
            }));
          return json(res, 200, { jobs: visible });
        }
        if (req.method === "GET" && programParts.length === 3 && programParts[1] === "jobs" && dynamicId.test(programParts[2])) {
          const job = jobs.get(programParts[2]);
          if (!job || job.programId !== item.id || (!isOwner && job.authorId !== dynActor.id)) {
            return json(res, 404, { error: "job not found" });
          }
            return json(res, 200, {
            id: job.id,
            programId: item.id,
            submissionId: job.submissionId,
            kind: job.kind,
            state: job.state,
            testContract: job.body.testContract,
            pocFileName: job.body.pocFileName,
            anchor: job.anchor ?? null,
            result: job.result ? {
              status: job.result.status,
              reason: job.result.reason ?? null,
              exitCode: job.result.exitCode ?? null,
              receiptHash: job.result.receipt?.receiptHash ?? null,
            } : null,
          });
        }
        if (req.method === "GET" && programParts.length === 4 && programParts[1] === "jobs"
          && dynamicId.test(programParts[2]) && programParts[3] === "anchor") {
          const job = jobs.get(programParts[2]);
          if (!job || job.programId !== item.id || (!isOwner && job.authorId !== dynActor.id)) {
            return json(res, 404, { error: "job not found" });
          }
          return json(res, 200, job.anchor ?? { anchored: false, jobId: job.id });
        }
        if (req.method === "GET" && programParts.length === 4 && programParts[1] === "jobs"
          && dynamicId.test(programParts[2]) && programParts[3] === "evidence") {
          const job = jobs.get(programParts[2]);
          if (!job || job.programId !== item.id || (!isOwner && job.authorId !== dynActor.id)) {
            return json(res, 404, { error: "job not found" });
          }
          if (job.state !== "finished") {
            return json(res, 409, { error: "job has not finished yet", state: job.state });
          }
          return json(res, 200, {
            jobId: job.id,
            programId: item.id,
            submissionId: job.submissionId,
            state: job.state,
            status: job.result?.status ?? "tool_error",
            reason: job.result?.reason ?? null,
            exitCode: job.result?.exitCode ?? null,
            output: job.result?.output ?? "",
            errorOutput: job.result?.errorOutput ?? "",
            receipt: job.result?.receipt ?? null,
          });
        }
        // Issue #71: the researcher co-signs their own submission commitment from their Concordium wallet.
        if (req.method === "POST" && programParts.length === 4 && programParts[1] === "submissions"
          && dynamicId.test(programParts[2]) && programParts[3] === "commitment-signature") {
          const targetSub = submissions.get(programParts[2]);
          if (!targetSub || targetSub.programId !== item.id || targetSub.authorId !== dynActor.id) {
            return json(res, 404, { error: "submission not found" });
          }
          if (!account || account !== targetSub.authorId) {
            throw fail(403, "only the researcher wallet that submitted this finding can co-sign it");
          }
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).join() !== "txHash"
            || typeof body.txHash !== "string" || !/^[a-fA-F0-9]{64}$/.test(body.txHash)) throw fail(400, "txHash (64 hex) is required");
          const txHash = body.txHash.toLowerCase();
          if (targetSub.researcherSignature?.verified) throw fail(409, "commitment already co-signed");
          if (usedTxHashes.has(txHash)) throw fail(409, "transaction already used");
          const commitmentEntry = ledger.find(findingChainKey(targetSub.id), entry => entry.kind === ANCHOR_KINDS.submission);
          if (!commitmentEntry) throw fail(409, "this submission has no commitment to co-sign");
          if (typeof anchorService.readRegisteredData !== "function") throw fail(503, "Concordium node access is not configured");
          let onChain;
          try { onChain = await anchorService.readRegisteredData(txHash); }
          catch (error) { throw fail(error.status === 400 ? 400 : 503, error.status === 400 ? error.message : "Concordium node is unavailable; try again"); }
          if (!onChain?.finalized) throw fail(409, "transaction is not finalized yet; try again shortly");
          if (onChain.sender !== account) throw fail(403, "transaction sender does not match your signed-in wallet");
          if (onChain.data !== commitmentEntry.encoded) throw fail(400, "registered data does not match this submission's commitment");
          usedTxHashes.add(txHash);
          targetSub.researcherSignature = { verified: true, txHash, sender: onChain.sender, blockHash: onChain.blockHash ?? null,
            payloadSha256: commitmentEntry.payloadSha256,
            explorerUrl: `https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=${txHash}`,
            verifiedAt: new Date(now()).toISOString() };
          persistState();
          return json(res, 201, { researcherSignature: targetSub.researcherSignature });
        }
        if (req.method === "POST" && (
          (programParts.length === 2 && programParts[1] === "submissions")
          || (programParts.length === 4 && programParts[1] === "submissions" && dynamicId.test(programParts[2]) && programParts[3] === "jobs")
        )) {
          if (dynActor.role !== "researcher" && !(isOwner && isInvited)) return json(res, 403, { error: "researcher role required" });
          if (item.status !== "active") throw fail(409, "program is not active");
          const requestKey = req.headers["idempotency-key"];
          if (typeof requestKey !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(requestKey)) {
            throw fail(400, "valid Idempotency-Key required");
          }
          const isSubmission = programParts.length === 2;
          const body = await readBody(req, isSubmission ? 49_152 : 4096);
          const targetSub = isSubmission ? null : submissions.get(programParts[2]);
          if (!isSubmission && (!targetSub || targetSub.programId !== item.id || targetSub.authorId !== dynActor.id)) {
            return json(res, 404, { error: "submission not found" });
          }
          const action = isSubmission ? "submission" : `run:${targetSub.id}`;
          const scopedKey = `${item.id}:${dynActor.id}:${action}:${requestKey}`;
          const fingerprint = sha(JSON.stringify([item.id, dynActor.id, action, body]));
          const prior = idempotency.get(scopedKey);
          if (prior) {
            return prior.fingerprint === fingerprint
              ? json(res, isSubmission ? 201 : 202, isSubmission ? submissions.get(prior.id) : { id: prior.id, state: jobs.get(prior.id).state })
              : json(res, 409, { error: "idempotency key reused for a different request" });
          }
          if (isSubmission) {
            if (!body || typeof body !== "object" || Array.isArray(body)) throw fail(400, "invalid submission payload");
            const allowedKeys = new Set(["targetRevision", "report", "pocFileName", "pocSource", "testContract"]);
            if (Object.keys(body).some(k => !allowedKeys.has(k))) throw fail(400, "unexpected submission fields");
            if (typeof body.targetRevision !== "string" || body.targetRevision.trim().toLowerCase() !== item.sourceRevision) {
              throw fail(400, "targetRevision must match program pinned sourceRevision");
            }
            if (!validStructuredReport(body.report)) throw fail(400, "valid structured report is required");
            const validPoc = validateArbitraryInput({
              sourceUrl: item.sourceUrl,
              sourceRevision: item.sourceRevision,
              pocFileName: body.pocFileName,
              pocSource: body.pocSource,
              testContract: body.testContract ?? "ExploitTest",
            });
            const trimmedReport = {
              title: body.report.title.trim(),
              location: body.report.location.trim(),
              rootCause: body.report.rootCause.trim(),
              impact: body.report.impact.trim(),
              invariant: body.report.invariant.trim(),
              reproduction: body.report.reproduction.trim(),
              ...(body.report.tools?.trim() ? { tools: body.report.tools.trim() } : {}),
            };
            const sub = {
              id: randomUUID(),
              programId: item.id,
              authorId: dynActor.id,
              targetRevision: item.sourceRevision,
              report: trimmedReport,
              pocFileName: validPoc.pocFileName,
              pocSource: validPoc.pocSource,
              ...(body.testContract !== undefined ? { testContract: validPoc.testContract } : {}),
              createdAt: new Date(now()).toISOString(),
              advisoryNotes: [],
              triage: null,
              jobIds: [],
              patchRetestJobIds: [],
              settlement: null,
            };
            // Commit-reveal: the public digest timestamps this exact report + PoC without revealing it.
            sub.commitment = createSubmissionCommitment({ programId: item.id, targetRevision: sub.targetRevision,
              report: sub.report, pocFileName: sub.pocFileName, pocSource: sub.pocSource, testContract: sub.testContract });
            submissions.set(sub.id, sub);
            tryRecordLifecycle(findingChainKey(sub.id), { kind: ANCHOR_KINDS.submission, programId: item.id,
              subject: sub.id, digest: sub.commitment.digest });
            idempotency.set(scopedKey, { fingerprint, id: sub.id });
            persistState();
            return json(res, 201, sub);
          }
          if (!body || typeof body !== "object" || Array.isArray(body)
            || Object.keys(body).sort().join() !== "artifactFormat,testContract"
            || body.artifactFormat !== "arbitrary-poc-v1") {
            throw fail(400, "artifactFormat 'arbitrary-poc-v1' and testContract are required");
          }
          const validRun = validateArbitraryInput({
            sourceUrl: item.sourceUrl,
            sourceRevision: item.sourceRevision,
            pocFileName: targetSub.pocFileName,
            pocSource: targetSub.pocSource,
            testContract: body.testContract,
          });
          const usedRuns = dynamicProgramRuns.get(item.id) ?? 0;
          if (usedRuns >= item.runLimit) throw fail(429, "program run limit reached");
          if (jobs.size >= maxJobs) throw fail(503, "job capacity reached; restart local server after reviewing results");
          const job = {
            id: randomUUID(),
            programId: item.id,
            authorId: dynActor.id,
            submissionId: targetSub.id,
            kind: "arbitrary-verify",
            body: {
              sourceUrl: validRun.sourceUrl,
              sourceRevision: validRun.sourceRevision,
              pocFileName: validRun.pocFileName,
              pocSource: validRun.pocSource,
              testContract: validRun.testContract,
              artifactFormat: "arbitrary-poc-v1",
            },
            state: "queued",
            result: null,
            createdAt: new Date(now()).toISOString(),
          };
          jobs.set(job.id, job);
          targetSub.jobIds.push(job.id);
          dynamicProgramRuns.set(item.id, usedRuns + 1);
          idempotency.set(scopedKey, { fingerprint, id: job.id });
          persistState();
          queue.push(job);
          pump();
          return json(res, 202, { id: job.id, state: job.state });
        }
        if (!isOwner || !account) return json(res, 403, { error: "owner account required" });
        if (req.method === "POST" && programParts.length === 3 && programParts[1] === "anchors" && programParts[2] === "retry") {
          if (!anchorSignerConfigured()) {
            return json(res, 503, { anchored: false, mode: "unconfigured",
              reason: "Concordium anchor signer is not configured; no transaction was sent" });
          }
          const keys = [programChainKey(item.id), ...[...submissions.values()]
            .filter(sub => sub.programId === item.id).map(sub => findingChainKey(sub.id))];
          const retried = keys.flatMap(key => ledger.list(key)
            .filter(entry => entry.status === "failed" || entry.status === "unconfigured")
            .map(entry => ({ key, digest: entry.payloadSha256 })));
          for (const entry of retried) void anchorQueue.retry(entry.key, entry.digest);
          return json(res, 202, { queued: retried.length });
        }
        if (req.method === "POST" && programParts.length === 2 && programParts[1] === "invitations") {
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body)
            || Object.keys(body).sort().join() !== "action,kind,value") throw fail(400, "invalid invitation fields");
          return json(res, 200, { program: programStore.changeInvitation(item.id, body.kind, body.value, body.action) });
        }
        if (req.method === "POST" && programParts.length === 2 && programParts[1] === "status") {
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body)
            || Object.keys(body).join() !== "status") throw fail(400, "invalid status fields");
          return json(res, 200, { program: programStore.changeStatus(item.id, body.status) });
        }
        if (req.method === "POST" && programParts.length === 2 && programParts[1] === "visibility") {
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body)
            || Object.keys(body).join() !== "visibility") throw fail(400, "invalid visibility fields");
          return json(res, 200, { program: programStore.changeVisibility(item.id, body.visibility) });
        }
        if (req.method === "POST" && programParts.length === 4 && programParts[1] === "jobs"
          && dynamicId.test(programParts[2]) && programParts[3] === "anchor") {
          const job = jobs.get(programParts[2]);
          if (!job || job.programId !== item.id) return json(res, 404, { error: "job not found" });
          const findingKey = job.submissionId ? findingChainKey(job.submissionId) : null;
          const lifecycleEntry = findingKey ? ledger.find(findingKey, entry => entry.subject === job.id
            && (entry.kind === ANCHOR_KINDS.receipt || entry.kind === ANCHOR_KINDS.retest)) : null;
          if (!lifecycleEntry) return await handleAnchorJob(req, res, job, item.id);
          if (lifecycleEntry.status === "anchored") return json(res, 409, { error: "job receipt already anchored" });
          const anchorKey = req.headers["idempotency-key"];
          if (typeof anchorKey !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(anchorKey)) throw fail(400, "valid Idempotency-Key required");
          if (!anchorSignerConfigured()) {
            return json(res, 503, { anchored: false, mode: "unconfigured",
              reason: "Concordium anchor signer is not configured; no transaction was sent" });
          }
          const updated = await anchorQueue.retry(findingKey, lifecycleEntry.payloadSha256);
          if (updated?.status !== "anchored") {
            return json(res, 503, { anchored: false, mode: updated?.status ?? "failed", reason: updated?.reason ?? "anchoring failed" });
          }
          return json(res, 201, { anchor: jobs.get(job.id)?.anchor ?? publicAnchorView(updated), jobId: job.id });
        }
        if (req.method === "POST" && programParts.length === 4 && programParts[1] === "submissions"
          && dynamicId.test(programParts[2])
          && ["agent-note", "triage", "patch-retest", "settle"].includes(programParts[3])) {
          const targetSub = submissions.get(programParts[2]);
          if (!targetSub || targetSub.programId !== item.id) return json(res, 404, { error: "submission not found" });
          if (programParts[3] === "agent-note") {
            const note = {
              id: randomUUID(),
              authorId: item.ownerAccount,
              createdAt: new Date(now()).toISOString(),
              ...validateAdvisoryNote(await readBody(req)),
            };
            targetSub.advisoryNotes.push(note);
            persistState();
            return json(res, 201, { note, submission: targetSub });
          }
          if (programParts[3] === "triage") {
            const decision = validateTriageDecision(await readBody(req));
            targetSub.triage = { ...decision, decidedBy: item.ownerAccount, decidedAt: new Date(now()).toISOString() };
            persistState();
            tryRecordLifecycle(findingChainKey(targetSub.id), { kind: ANCHOR_KINDS.triage, programId: item.id,
              subject: targetSub.id, digest: triageDigest({ submissionId: targetSub.id, ...targetSub.triage }) });
            return json(res, 200, { triage: targetSub.triage, submission: targetSub });
          }
          if (programParts[3] === "settle") {
            return await handleSettleSubmission(req, res, targetSub, item.id);
          }
          const retestKey = req.headers["idempotency-key"];
          if (typeof retestKey !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(retestKey)) {
            throw fail(400, "valid Idempotency-Key required");
          }
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.patchCommitSha !== "string") {
            throw fail(400, "patchCommitSha is required");
          }
          const allowedRetest = new Set(["patchCommitSha", "testContract"]);
          if (Object.keys(body).some(k => !allowedRetest.has(k))) throw fail(400, "unexpected patch retest fields");
          const fallbackContract = targetSub.testContract
            ?? targetSub.jobIds.map(id => jobs.get(id)).find(j => j?.body?.testContract)?.body?.testContract
            ?? "ExploitTest";
          const validRetest = validateArbitraryInput({
            sourceUrl: item.sourceUrl,
            sourceRevision: body.patchCommitSha,
            pocFileName: targetSub.pocFileName,
            pocSource: targetSub.pocSource,
            testContract: body.testContract ?? fallbackContract,
          });
          const scopedRetestKey = `${item.id}:${item.ownerAccount}:patch-retest:${targetSub.id}:${retestKey}`;
          const retestFingerprint = sha(JSON.stringify([item.id, item.ownerAccount, "patch-retest", targetSub.id, validRetest.sourceRevision, validRetest.testContract]));
          const priorRetest = idempotency.get(scopedRetestKey);
          if (priorRetest) {
            return priorRetest.fingerprint === retestFingerprint
              ? json(res, 202, { id: priorRetest.id, state: jobs.get(priorRetest.id).state, sourceRevision: validRetest.sourceRevision, isPatchRetest: true })
              : json(res, 409, { error: "idempotency key reused for a different request" });
          }
          const usedRuns = dynamicProgramRuns.get(item.id) ?? 0;
          if (usedRuns >= item.runLimit) throw fail(429, "program run limit reached");
          if (jobs.size >= maxJobs) throw fail(503, "job capacity reached; restart local server after reviewing results");
          const retestJob = {
            id: randomUUID(),
            programId: item.id,
            authorId: item.ownerAccount,
            submissionId: targetSub.id,
            kind: "arbitrary-verify",
            body: {
              sourceUrl: validRetest.sourceUrl,
              sourceRevision: validRetest.sourceRevision,
              pocFileName: validRetest.pocFileName,
              pocSource: validRetest.pocSource,
              testContract: validRetest.testContract,
              artifactFormat: "arbitrary-poc-v1",
            },
            state: "queued",
            result: null,
            isPatchRetest: true,
            createdAt: new Date(now()).toISOString(),
          };
          jobs.set(retestJob.id, retestJob);
          targetSub.patchRetestJobIds.push(retestJob.id);
          dynamicProgramRuns.set(item.id, usedRuns + 1);
          idempotency.set(scopedRetestKey, { fingerprint: retestFingerprint, id: retestJob.id });
          persistState();
          queue.push(retestJob);
          pump();
          return json(res, 202, { id: retestJob.id, state: retestJob.state, sourceRevision: validRetest.sourceRevision, isPatchRetest: true });
        }
        return json(res, 404, { error: "not found" });
      } catch (error) { return json(res, error.status ?? 500, { error: error.status ? error.message : "internal error" }); }
    }
    const isProgram = path.startsWith("/v1/programs/") || path === "/v1/inbox";
    let actor = equalToken(req.headers.authorization, teamToken) && teamToken ? { id: DEMO_PROGRAM.ownerId, role: "team" }
      : equalToken(req.headers.authorization, researcherToken) && researcherToken ? { id: DEMO_PROGRAM.invitedResearcherIds[0], role: "researcher" } : null;
    if (isProgram && !req.headers.authorization && invitedAgentBadges.length && req.headers["x-auditor-agent-badge"]) {
      let signedBody;
      try { signedBody = req.method === "POST" ? await readRawBody(req) : Buffer.alloc(0); }
      catch (error) { return json(res, error.status ?? 400, { error: error.message }); }
      try {
        pruneExpiredNonces(usedAgentNonces, now());
        actor = await authorizeAgentRequest({ headers: req.headers, method: req.method, path,
          body: signedBody,
          domain: agentDomain, invitedBadges: invitedAgentBadges, lookup: lookupAgent,
          now, usedNonces: usedAgentNonces });
        persistState();
      } catch { actor = null; }
    }
    if (isProgram && !actor && !req.headers.authorization && !req.headers["x-auditor-agent-badge"] && req.headers.cookie) {
      const requestedProgramId = path === "/v1/inbox" ? DEMO_PROGRAM.id : (path.split("/")[3] ?? "");
      try {
        actor = walletAuth.programActorFromCookie({
          cookieHeader: req.headers.cookie, method: req.method, origin: req.headers.origin,
          csrfHeader: req.headers["x-auditor-csrf"], programId: requestedProgramId,
        });
      } catch (error) {
        return json(res, error.status ?? 403, { error: error.message });
      }
      if (actor && path === "/v1/inbox") {
        actor = { ...actor, canManageDemo: actor.role === "team" };
      } else if (!actor) {
        const cookieSession = walletAuth.readSessionFromCookie(req.headers.cookie);
        if (cookieSession) {
          if (path === "/v1/inbox") {
            actor = {
              id: cookieSession.session.account,
              account: cookieSession.session.account,
              role: teamAccounts.includes(cookieSession.session.account) ? "team" : "researcher",
              canManageDemo: false,
              authMethod: "concordium-wallet",
            };
          } else {
            return json(res, 403, { error: "account is not authorized for this program" });
          }
        }
      }
    }
    if (isProgram ? !actor : !equalToken(req.headers.authorization, token)) return json(res, 401, { error: "unauthorized" });
    const key = `${resolveClientIp(req, trustProxy)}:${req.method === "POST" ? "write" : "read"}`;
    const limit = req.method === "POST" ? (isProgram ? 20 : 5) : 120;
    const bucket = buckets.get(key);
    const current = now();
    const next = !bucket || current - bucket.start >= 60_000 ? { start: current, count: 0 } : bucket;
    next.count++;
    buckets.set(key, next);
    if (next.count > limit) return json(res, 429, { error: "rate limit exceeded" });
    try {
      if (path === "/v1/inbox") {
        if (req.method !== "GET") return json(res, 404, { error: "not found" });
        const programsById = new Map(programStore.list().map(item => [item.id, item]));
        return json(res, 200, buildInboxPayload({ submissions, jobs, actor, programsById }));
      }
      if (isProgram) {
        const segments = path.split("/").slice(3);
        if (segments[0] !== DEMO_PROGRAM.id) return json(res, 404, { error: "program not found" });
        if (actor.role === "researcher" && !invitedResearcherIds.includes(actor.id)
          && !(actor.badge && invitedAgentBadges.includes(actor.badge))
          && actor.authMethod !== "concordium-wallet")
          return json(res, 403, { error: "not invited" });
        if (req.method === "GET" && segments.length === 1)
          return json(res, 200, { program: publicProgram(programRuns), actor });
        if (req.method === "GET" && segments.length === 2 && segments[1] === "submissions")
          return json(res, 200, { submissions: [...submissions.values()].filter(item => actor.role === "team" || item.authorId === actor.id) });
        if (req.method === "GET" && segments.length === 3 && segments[1] === "jobs") {
          const job = jobs.get(segments[2]);
          if (!job || job.programId !== DEMO_PROGRAM.id || (actor.role !== "team" && job.authorId !== actor.id))
            return json(res, 404, { error: "job not found" });
          return json(res, 200, { id: job.id, programId: job.programId, submissionId: job.submissionId,
            actorId: job.authorId, kind: job.kind, state: job.state, fixture: job.body.fixture,
            result: job.result, anchor: job.anchor ?? null });
        }
        if (req.method === "GET" && segments.length === 4 && segments[1] === "jobs" && segments[3] === "anchor") {
          const job = jobs.get(segments[2]);
          if (!job || job.programId !== DEMO_PROGRAM.id || (actor.role !== "team" && job.authorId !== actor.id))
            return json(res, 404, { error: "job not found" });
          return json(res, 200, job.anchor ?? { anchored: false, jobId: job.id });
        }
        if (req.method === "GET" && segments.length === 4 && segments[1] === "jobs" && segments[3] === "evidence") {
          const job = jobs.get(segments[2]);
          if (!job || job.programId !== DEMO_PROGRAM.id || (actor.role !== "team" && job.authorId !== actor.id))
            return json(res, 404, { error: "job not found" });
          if (job.state !== "finished" || !job.result)
            return json(res, 409, { error: "verification job has not finished yet", state: job.state });
          const submission = submissions.get(job.submissionId);
          return json(res, 200, {
            jobId: job.id,
            programId: job.programId,
            submissionId: job.submissionId,
            actorId: job.authorId,
            fixture: job.body.fixture,
            claim: submission?.claim ?? null,
            targetSha256: submission?.targetSha256 ?? DEMO_PROGRAM.targetSha256,
            verdict: job.result.status,
            evidence: job.result,
          });
        }
        if (req.method !== "POST") return json(res, 404, { error: "not found" });
        const isJobAnchor = segments.length === 4 && segments[1] === "jobs" && segments[3] === "anchor";
        if (isJobAnchor) {
          if (actor.role !== "team" || actor.badge) return json(res, 403, { error: "human team role required" });
          const job = jobs.get(segments[2]);
          if (!job || job.programId !== DEMO_PROGRAM.id) return json(res, 404, { error: "job not found" });
          return await handleAnchorJob(req, res, job, DEMO_PROGRAM.id);
        }
        const isAdvisoryNote = segments.length === 4 && segments[1] === "submissions" && segments[3] === "agent-note";
        const isTriage = segments.length === 4 && segments[1] === "submissions" && segments[3] === "triage";
        const isPatchRetest = segments.length === 4 && segments[1] === "submissions" && segments[3] === "patch-retest";
        const isSettle = segments.length === 4 && segments[1] === "submissions" && segments[3] === "settle";
        if (isAdvisoryNote || isTriage || isPatchRetest || isSettle) {
          if (actor.role !== "team") return json(res, 403, { error: "team role required" });
          const targetSub = submissions.get(segments[2]);
          if (!targetSub || targetSub.programId !== DEMO_PROGRAM.id) return json(res, 404, { error: "submission not found" });
          if (isAdvisoryNote) {
            const note = {
              id: randomUUID(),
              authorId: actor.id,
              createdAt: new Date(now()).toISOString(),
              ...validateAdvisoryNote(await readBody(req)),
            };
            targetSub.advisoryNotes.push(note);
            persistState();
            return json(res, 201, { note, submission: targetSub });
          }
          if (isTriage) {
            if (actor.badge) return json(res, 403, { error: "human team approval required; agents cannot finalize triage" });
            const decision = validateTriageDecision(await readBody(req));
            targetSub.triage = { ...decision, decidedBy: actor.id, decidedAt: new Date(now()).toISOString() };
            persistState();
            return json(res, 200, { triage: targetSub.triage, submission: targetSub });
          }
          if (isSettle) {
            if (actor.badge) return json(res, 403, { error: "human team approval required for settlement" });
            return await handleSettleSubmission(req, res, targetSub, DEMO_PROGRAM.id);
          }
          if (!fixtureRevisionMatches()) return json(res, 409, { error: "reviewed fixture revision changed" });
          const retestKey = req.headers["idempotency-key"];
          if (typeof retestKey !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(retestKey)) throw fail(400, "valid Idempotency-Key required");
          const retestBody = { artifactFormat: "repo-fixture-v1", fixture: "patched" };
          const scopedRetestKey = `${DEMO_PROGRAM.id}:${actor.id}:patch-retest:${targetSub.id}:${retestKey}`;
          const retestFingerprint = sha(JSON.stringify([DEMO_PROGRAM.id, actor.id, "patch-retest", targetSub.id, retestBody]));
          const priorRetest = idempotency.get(scopedRetestKey);
          if (priorRetest) return priorRetest.fingerprint === retestFingerprint
            ? json(res, 202, { id: priorRetest.id, state: jobs.get(priorRetest.id).state, fixture: "patched", isPatchRetest: true })
            : json(res, 409, { error: "idempotency key reused for a different request" });
          if (programRuns >= DEMO_PROGRAM.runLimit) throw fail(429, "program run limit reached");
          if (jobs.size >= maxJobs) throw fail(503, "job capacity reached; restart local server after reviewing results");
          const retestJob = {
            id: randomUUID(), programId: DEMO_PROGRAM.id, authorId: actor.id, submissionId: targetSub.id,
            kind: "verify", body: retestBody, state: "queued", result: null, isPatchRetest: true,
            createdAt: new Date(now()).toISOString(),
          };
          jobs.set(retestJob.id, retestJob);
          targetSub.patchRetestJobIds.push(retestJob.id);
          programRuns++;
          idempotency.set(scopedRetestKey, { fingerprint: retestFingerprint, id: retestJob.id });
          persistState();
          queue.push(retestJob);
          pump();
          return json(res, 202, { id: retestJob.id, state: retestJob.state, fixture: "patched", isPatchRetest: true });
        }
        if (actor.role !== "researcher" && !actor.dualRole) return json(res, 403, { error: "researcher role required" });
        if (!fixtureRevisionMatches()) return json(res, 409, { error: "reviewed fixture revision changed" });
        const requestKey = req.headers["idempotency-key"];
        if (typeof requestKey !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(requestKey)) throw fail(400, "valid Idempotency-Key required");
        const body = await readBody(req);
        const isSubmission = segments.length === 2 && segments[1] === "submissions";
        const isRun = segments.length === 4 && segments[1] === "submissions" && segments[3] === "jobs";
        if (!isSubmission && !isRun) return json(res, 404, { error: "not found" });
        const submission = isRun ? submissions.get(segments[2]) : null;
        if (isRun && (!submission || submission.programId !== DEMO_PROGRAM.id || submission.authorId !== actor.id))
          return json(res, 404, { error: "submission not found" });
        const action = isSubmission ? "submission" : `run:${submission.id}`;
        const scopedKey = `${DEMO_PROGRAM.id}:${actor.id}:${action}:${requestKey}`;
        const fingerprint = sha(JSON.stringify([DEMO_PROGRAM.id, actor.id, action, body]));
        const prior = idempotency.get(scopedKey);
        if (prior) return prior.fingerprint === fingerprint ? json(res, isSubmission ? 201 : 202,
          isSubmission ? submissions.get(prior.id) : { id: prior.id, state: jobs.get(prior.id).state })
          : json(res, 409, { error: "idempotency key reused for a different request" });
        if (isSubmission && !validSubmissionBody(body))
          throw fail(400, "only the reviewed vault claim, target revision, and valid structured report are accepted");
        if (isRun && !validBody("verify", body)) throw fail(400, "only reviewed repository fixtures are accepted");
        if (isSubmission) {
          const report = body.report ? {
            title: body.report.title.trim(),
            location: body.report.location.trim(),
            rootCause: body.report.rootCause.trim(),
            impact: body.report.impact.trim(),
            invariant: body.report.invariant.trim(),
            reproduction: body.report.reproduction.trim(),
            ...(body.report.tools?.trim() ? { tools: body.report.tools.trim() } : {}),
          } : undefined;
          const item = { id: randomUUID(), programId: DEMO_PROGRAM.id, authorId: actor.id,
            claim: body.claim, targetSha256: body.targetSha256, ...(report ? { report } : {}),
            createdAt: new Date(now()).toISOString(), advisoryNotes: [], triage: null, jobIds: [], patchRetestJobIds: [] };
          submissions.set(item.id, item);
          idempotency.set(scopedKey, { fingerprint, id: item.id });
          persistState();
          return json(res, 201, item);
        }
        if (programRuns >= DEMO_PROGRAM.runLimit) throw fail(429, "program run limit reached");
        if (jobs.size >= maxJobs) throw fail(503, "job capacity reached; restart local server after reviewing results");
        const job = { id: randomUUID(), programId: DEMO_PROGRAM.id, authorId: actor.id,
          submissionId: submission.id, kind: "verify", body, state: "queued", result: null,
          isPatchRetest: false, createdAt: new Date(now()).toISOString() };
        jobs.set(job.id, job);
        submission.jobIds.push(job.id);
        programRuns++;
        idempotency.set(scopedKey, { fingerprint, id: job.id });
        persistState();
        queue.push(job);
        pump();
        return json(res, 202, { id: job.id, state: job.state });
      }
      if (req.method === "GET" && /^\/v1\/jobs\/[a-f0-9-]{36}$/.test(path)) {
        const job = jobs.get(path.slice(9));
        return job && !job.programId ? json(res, 200, { id: job.id, kind: job.kind, state: job.state,
          fixture: job.body.fixture ?? null, result: job.result ?? null }) : json(res, 404, { error: "job not found" });
      }
      const kind = path === "/v1/scan" ? "scan" : path === "/v1/verify-poc" ? "verify" : null;
      if (req.method !== "POST" || !kind) return json(res, 404, { error: "not found" });
      const requestKey = req.headers["idempotency-key"];
      if (typeof requestKey !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(requestKey)) throw fail(400, "valid Idempotency-Key required");
      const body = await readBody(req);
      if (!validBody(kind, body)) throw fail(400, "only reviewed repository fixtures are accepted");
      const fingerprint = sha(JSON.stringify([kind, body]));
      const prior = idempotency.get(requestKey);
      if (prior) return prior.fingerprint === fingerprint ? json(res, 202, { id: prior.id, state: jobs.get(prior.id).state })
        : json(res, 409, { error: "idempotency key reused for a different request" });
      if (jobs.size >= maxJobs) throw fail(503, "job capacity reached; restart local server after reviewing results");
      const job = { id: randomUUID(), kind, body, state: "queued", result: null };
      jobs.set(job.id, job);
      idempotency.set(requestKey, { fingerprint, id: job.id });
      queue.push(job);
      pump();
      return json(res, 202, { id: job.id, state: job.state });
    } catch (error) {
      return json(res, error.status ?? 500, { error: error.status ? error.message : "internal error" });
    }
  });
}
