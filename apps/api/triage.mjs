const DECISIONS = new Set(["accept", "reject", "needs_info"]);
const CONFIDENCES = new Set(["low", "medium", "high"]);
const bad = message => Object.assign(new Error(message), { status: 400 });

export function validateAdvisoryNote(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw bad("valid advisory note object required");
  const allowed = new Set(["summary", "suggestedDecision", "suggestedPatch", "confidence"]);
  if (Object.keys(body).some(key => !allowed.has(key))) throw bad("unexpected field in advisory note");
  if (typeof body.summary !== "string" || !body.summary.trim() || body.summary.trim().length > 1000) {
    throw bad("summary (1-1000 characters) is required");
  }
  if (!DECISIONS.has(body.suggestedDecision)) {
    throw bad("suggestedDecision must be accept, reject, or needs_info");
  }
  if (body.suggestedPatch !== undefined && (typeof body.suggestedPatch !== "string" || body.suggestedPatch.trim().length > 1500)) {
    throw bad("suggestedPatch must be a string up to 1500 characters");
  }
  if (body.confidence !== undefined && !CONFIDENCES.has(body.confidence)) {
    throw bad("confidence must be low, medium, or high");
  }
  return {
    summary: body.summary.trim(),
    suggestedDecision: body.suggestedDecision,
    ...(body.suggestedPatch?.trim() ? { suggestedPatch: body.suggestedPatch.trim() } : {}),
    confidence: body.confidence ?? "medium",
    advisory: true,
    canFinalize: false,
  };
}

export function validateTriageDecision(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw bad("valid triage decision object required");
  const keys = Object.keys(body).sort().join();
  if (keys !== "decision,rationale" && keys !== "decision,rationale,severity") throw bad("decision and rationale are required");
  if (!DECISIONS.has(body.decision)) throw bad("decision must be accept, reject, or needs_info");
  if (typeof body.rationale !== "string" || !body.rationale.trim() || body.rationale.trim().length > 1000) {
    throw bad("rationale (1-1000 characters) is required");
  }
  if (body.severity !== undefined && !["critical", "high", "medium", "low", "informational"].includes(body.severity))
    throw bad("invalid severity");
  return { decision: body.decision, rationale: body.rationale.trim(),
    ...(body.severity === undefined ? {} : { severity: body.severity }) };
}

export function buildInboxPayload({ submissions, jobs, actor, programsById = new Map() }) {
  const canManageSubmission = sub => {
    if (sub.programId === "demo-vault") {
      return Boolean(actor.canManageDemo ?? actor.role === "team");
    }
    const prog = programsById.get(sub.programId);
    return Boolean(prog && actor.account && prog.ownerAccount === actor.account);
  };
  const isAuthor = sub => sub.authorId === actor.id || (Boolean(actor.account) && sub.authorId === actor.account);
  const visibleSubmissions = [...submissions.values()].filter(
    item => canManageSubmission(item) || isAuthor(item),
  );
  const items = [];
  for (const sub of visibleSubmissions) {
    const program = programsById.get(sub.programId);
    const programName = sub.programId === "demo-vault" ? "Demo Vault" : (program?.name ?? sub.programId);
    const targetRef = sub.targetSha256 ?? sub.targetRevision ?? "";
    const subJobs = [...(sub.jobIds ?? []), ...(sub.patchRetestJobIds ?? [])]
      .map(id => jobs.get(id))
      .filter(Boolean);

    items.push({
      id: `finding:${sub.id}`,
      category: "new_finding",
      programId: sub.programId,
      programName,
      submissionId: sub.id,
      title: sub.report?.title ?? `Claim: ${sub.claim ?? sub.pocFileName ?? sub.id.slice(0, 8)}`,
      summary: sub.report?.impact ?? `Submitted by ${sub.authorId} against ${targetRef.slice(0, 12)}…`,
      actorId: sub.authorId,
      createdAt: sub.createdAt,
      status: sub.triage?.decision ?? "pending_review",
    });

    if (sub.researcherSignature?.verified) {
      items.push({
        id: `cosign:${sub.id}`,
        category: "status_change",
        programId: sub.programId,
        programName,
        submissionId: sub.id,
        title: "Researcher co-signed the submission commitment on Concordium",
        summary: `Tx ${sub.researcherSignature.txHash.slice(0, 16)}… from ${sub.researcherSignature.sender.slice(0, 8)}…`,
        actorId: sub.authorId,
        createdAt: sub.researcherSignature.verifiedAt,
        status: "verified",
      });
    }

    if (sub.authorId.startsWith("agent:")) {
      items.push({
        id: `badge:${sub.id}`,
        category: "badge",
        programId: sub.programId,
        programName,
        submissionId: sub.id,
        title: `Verified Concordium Agent Badge (${sub.authorId.slice(6)})`,
        summary: `CIS-8004 badge & CIS-8 key verified for submission ${sub.id.slice(0, 8)}…`,
        actorId: sub.authorId,
        createdAt: sub.createdAt,
        status: "verified",
      });
    }

    for (const note of sub.advisoryNotes ?? []) {
      items.push({
        id: `note:${note.id}`,
        category: "status_change",
        programId: sub.programId,
        programName,
        submissionId: sub.id,
        title: `Advisory agent recommendation: ${note.suggestedDecision}`,
        summary: note.summary,
        actorId: note.authorId,
        createdAt: note.createdAt,
        status: "advisory",
      });
    }

    if (sub.triage) {
      items.push({
        id: `triage:${sub.id}`,
        category: "status_change",
        programId: sub.programId,
        programName,
        submissionId: sub.id,
        title: `Team triage decision: ${sub.triage.decision}`,
        summary: sub.triage.rationale,
        actorId: sub.triage.decidedBy,
        createdAt: sub.triage.decidedAt,
        status: sub.triage.decision,
      });
    }

    if (sub.settlement?.settled) {
      items.push({
        id: `payment:${sub.settlement.txHash}`,
        category: "payment",
        programId: sub.programId,
        programName,
        submissionId: sub.id,
        title: `x402 Settlement: ${sub.settlement.amount} ${sub.settlement.asset}`,
        summary: `Tx ${sub.settlement.txHash.slice(0, 16)}… on ${sub.settlement.network}`,
        actorId: sub.settlement.payer || sub.triage?.decidedBy || "team",
        createdAt: sub.settlement.settledAt,
        status: "settled",
      });
    }

    for (const job of subJobs) {
      if (job.isPatchRetest) {
        const retestTarget = job.body.fixture ?? (job.body.sourceRevision ? job.body.sourceRevision.slice(0, 10) : "patch");
        items.push({
          id: `retest:${job.id}`,
          category: "status_change",
          programId: sub.programId,
          programName,
          submissionId: sub.id,
          jobId: job.id,
          title: `Patch retest (${retestTarget}): ${job.result?.status ?? job.state}`,
          summary: job.result?.receipt?.receiptHash
            ? `Receipt ${job.result.receipt.receiptHash.slice(0, 16)}…`
            : `Job ${job.state}`,
          actorId: job.authorId,
          createdAt: job.createdAt,
          status: job.result?.status ?? job.state,
        });
      }
    }
  }

  const enrichedSubmissions = visibleSubmissions.map(sub => {
    const program = programsById.get(sub.programId);
    const programName = sub.programId === "demo-vault" ? "Demo Vault" : (program?.name ?? sub.programId);
    const mapJob = id => {
      const j = jobs.get(id);
      if (!j) return null;
      return {
        id: j.id,
        fixture: j.body.fixture ?? null,
        testContract: j.body.testContract ?? null,
        sourceRevision: j.body.sourceRevision ?? null,
        pocFileName: j.body.pocFileName ?? null,
        state: j.state,
        isPatchRetest: Boolean(j.isPatchRetest),
        verdict: j.result?.status ?? null,
        receiptHash: j.result?.receipt?.receiptHash ?? null,
        anchor: j.anchor ?? null,
        result: j.result,
      };
    };
    return {
      ...sub,
      programName,
      canManage: canManageSubmission(sub),
      jobs: (sub.jobIds ?? []).map(mapJob).filter(Boolean),
      patchRetestJobs: (sub.patchRetestJobIds ?? []).map(mapJob).filter(Boolean),
    };
  });

  const counts = {
    all: items.length,
    new_finding: items.filter(i => i.category === "new_finding").length,
    status_change: items.filter(i => i.category === "status_change").length,
    payment: items.filter(i => i.category === "payment").length,
    badge: items.filter(i => i.category === "badge").length,
  };

  return { actor, counts, items, submissions: enrichedSubmissions };
}
