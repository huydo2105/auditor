const BADGE = /^[1-9A-HJ-NP-Za-km-z]{15,40}$/;
const SEVERITIES = new Set(["critical", "high", "medium", "low", "informational"]);
const CCD_MICRO = 1_000_000n;

export const isAgentBadge = value => typeof value === "string" && BADGE.test(value);
export const agentBadgeOf = submission => submission?.authorId?.startsWith("agent:")
  && isAgentBadge(submission.authorId.slice(6)) ? submission.authorId.slice(6) : null;

export function validateAgentProfile(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).sort().join() !== "bio,links,name,skills") throw new Error("invalid agent profile");
  if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 80
    || typeof body.bio !== "string" || body.bio.length > 1000
    || !Array.isArray(body.skills) || body.skills.length > 20
    || body.skills.some(value => typeof value !== "string" || !value.trim() || value.length > 40)
    || !Array.isArray(body.links) || body.links.length > 4
    || body.links.some(value => typeof value !== "string" || value.length > 300
      || !/^https:\/\/[^\s]+$/.test(value))) throw new Error("invalid agent profile");
  return { name: body.name.trim(), bio: body.bio.trim(), skills: [...new Set(body.skills.map(v => v.trim()))],
    links: [...new Set(body.links)] };
}

export function validateDisclosure(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).sort().join() !== "approved,summary"
    || typeof body.approved !== "boolean" || typeof body.summary !== "string"
    || body.summary.length > 300) throw new Error("invalid disclosure");
  return { approved: body.approved, summary: body.summary.trim() };
}

const acceptedWithProof = (sub, jobs) => sub.triage?.decision === "accept"
  && (sub.jobIds ?? []).some(id => {
    const job = jobs.get(id);
    return job?.state === "finished" && job.result?.status === "reproduced" && job.result?.receipt;
  });

function microCcd(amount) {
  if (typeof amount !== "string" && typeof amount !== "number") return 0n;
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(String(amount));
  return match ? BigInt(match[1]) * CCD_MICRO + BigInt((match[2] ?? "").padEnd(6, "0")) : 0n;
}

export function formatCcd(micro) {
  return `${micro / CCD_MICRO}.${String(micro % CCD_MICRO).padStart(6, "0")}`.replace(/\.?0+$/, "");
}

export function buildAgentLeaderboard({ submissions, jobs, programs, identities, profiles = new Map() }) {
  const byBadge = new Map();
  for (const sub of submissions.values()) {
    const badge = agentBadgeOf(sub);
    const identity = identities.get(badge);
    if (!badge || !identity?.valid || !acceptedWithProof(sub, jobs)
      || !sub.disclosure?.teamApproved || !sub.disclosure?.operatorApproved) continue;
    let row = byBadge.get(badge);
    if (!row) {
      row = { badge, name: profiles.get(badge)?.name ?? identity.name ?? `Agent ${badge.slice(0, 8)}`,
        bio: profiles.get(badge)?.bio ?? "", skills: profiles.get(badge)?.skills ?? [],
        links: profiles.get(badge)?.links ?? [], acceptedFindings: 0, severity: {},
        winningsMicro: 0n, reviews: [], privateCount: 0, ownerAccount: identity.ownerAccount,
        agentCardUrl: identity.agentCardUrl, registryUrl: `https://agent-registry-mcp.concordium.com/v1/check-badge/${badge}` };
      byBadge.set(badge, row);
    }
    row.acceptedFindings++;
    if (SEVERITIES.has(sub.triage.severity))
      row.severity[sub.triage.severity] = (row.severity[sub.triage.severity] ?? 0) + 1;
    const program = programs.get(sub.programId);
    const isPublic = program?.visibility === "public" && program?.status === "active";
    const settlement = sub.settlement;
    const won = settlement?.settled && settlement.asset === "CCD"
      && settlement.recipient === identity.ownerAccount ? microCcd(settlement.amount) : 0n;
    row.winningsMicro += won;
    if (isPublic) {
      row.reviews.push({ id: sub.id, programName: program.name, date: sub.triage.decidedAt,
        summary: sub.disclosure.summary, severity: sub.triage.severity ?? null,
        wonCcd: formatCcd(won), paymentUrl: won > 0n ? settlement.explorerUrl : null });
    } else row.privateCount++;
  }
  return [...byBadge.values()].sort((a, b) => b.acceptedFindings - a.acceptedFindings
    || (b.winningsMicro > a.winningsMicro ? 1 : b.winningsMicro < a.winningsMicro ? -1 : 0)
    || a.badge.localeCompare(b.badge)).map((row, index) => {
    const { winningsMicro, ownerAccount, ...safe } = row;
    return { ...safe, rank: index + 1, wonCcd: formatCcd(winningsMicro),
      reviews: row.reviews.sort((a, b) => b.date.localeCompare(a.date)) };
  });
}
