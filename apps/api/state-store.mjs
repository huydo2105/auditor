import { randomUUID } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/** Crash-safe atomic JSON state store for submissions, jobs, replay sets, and quotas. */
export function createStateStore({ filePath = null } = {}) {
  const targetPath = filePath ? resolve(filePath) : null;

  function load() {
    const empty = {
      programRuns: 0,
      dynamicProgramRuns: new Map(),
      submissions: new Map(),
      jobs: new Map(),
      idempotency: new Map(),
      usedTxHashes: new Set(),
      usedAgentNonces: new Map(),
      anchors: [],
      agentProfiles: new Map(),
    };
    if (!targetPath || !existsSync(targetPath)) return empty;
    const raw = JSON.parse(readFileSync(targetPath, "utf8"));
    if (!raw || raw.version !== 1) throw new Error("invalid state store snapshot");
    return {
      programRuns: Number.isInteger(raw.programRuns) && raw.programRuns >= 0 ? raw.programRuns : 0,
      dynamicProgramRuns: new Map(Array.isArray(raw.dynamicProgramRuns) ? raw.dynamicProgramRuns : []),
      submissions: new Map(Array.isArray(raw.submissions) ? raw.submissions : []),
      jobs: new Map(Array.isArray(raw.jobs) ? raw.jobs : []),
      idempotency: new Map(Array.isArray(raw.idempotency) ? raw.idempotency : []),
      usedTxHashes: new Set(Array.isArray(raw.usedTxHashes) ? raw.usedTxHashes : []),
      usedAgentNonces: new Map(Array.isArray(raw.usedAgentNonces) ? raw.usedAgentNonces : []),
      // Lifecycle anchor chains (Issue #68); absent in older snapshots.
      anchors: Array.isArray(raw.anchors) ? raw.anchors : [],
      agentProfiles: new Map(Array.isArray(raw.agentProfiles) ? raw.agentProfiles : []),
    };
  }

  function save({ programRuns, dynamicProgramRuns, submissions, jobs, idempotency, usedTxHashes, usedAgentNonces, anchors = [], agentProfiles = new Map() }) {
    if (!targetPath) return;
    mkdirSync(dirname(targetPath), { recursive: true });
    const snapshot = {
      version: 1,
      programRuns,
      dynamicProgramRuns: [...dynamicProgramRuns.entries()],
      submissions: [...submissions.entries()],
      jobs: [...jobs.entries()],
      idempotency: [...idempotency.entries()],
      usedTxHashes: [...usedTxHashes.values()],
      usedAgentNonces: [...usedAgentNonces.entries()],
      anchors,
      agentProfiles: [...agentProfiles.entries()],
    };
    const temporary = `${targetPath}.${randomUUID()}.tmp`;
    const fd = openSync(temporary, "wx", 0o600);
    try {
      writeFileSync(fd, JSON.stringify(snapshot));
      fsyncSync(fd);
    } catch (error) {
      closeSync(fd);
      try { unlinkSync(temporary); } catch {}
      throw error;
    }
    closeSync(fd);
    try {
      renameSync(temporary, targetPath);
    } catch (error) {
      try { unlinkSync(temporary); } catch {}
      throw error;
    }
  }

  return { load, save };
}
