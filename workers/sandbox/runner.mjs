import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const IMAGE = "auditor-foundry-worker:issue-5";
export const CASES = Object.freeze({
  vulnerable: { test: "testVulnerableDonationReproduces", verdict: "reproduced" },
  patched: { test: "testPatchedDonationDoesNotReproduce", verdict: "not_reproduced" }
});
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export function manifestArgs(imageId) {
  if (!/^sha256:[a-f0-9]{64}$/.test(imageId)) throw new Error("invalid image ID");
  return ["run", "--rm", "--network", "none", "--read-only", "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges", "--user", "10001:10001",
    "--entrypoint", "cat", imageId, "/workspace/input.sha256"];
}
export function runArgs(imageId, test, containerName = "auditor-fixture-00000000-0000-0000-0000-000000000000") {
  if (!/^sha256:[a-f0-9]{64}$/.test(imageId)) throw new Error("invalid image ID");
  if (!Object.values(CASES).some(item => item.test === test)) throw new Error("untrusted test name");
  if (!/^auditor-fixture-[a-f0-9-]+$/.test(containerName)) throw new Error("invalid container name");
  return ["run", "--rm", "--name", containerName, "--init", "--network", "none", "--read-only", "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges", "--pids-limit", "64", "--memory", "512m",
    "--cpus", "1", "--user", "10001:10001", "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m,mode=1777",
    "--tmpfs", "/workspace/out:rw,nosuid,size=128m,uid=10001,gid=10001,mode=0700",
    "--tmpfs", "/workspace/cache:rw,nosuid,size=32m,uid=10001,gid=10001,mode=0700",
    "--env", "FOUNDRY_OUT=/workspace/out", "--env", "FOUNDRY_CACHE_PATH=/workspace/cache",
    "--env", "FOUNDRY_FUZZ_RUNS=1", "--entrypoint", "forge", imageId,
    "test", "--offline", "--match-contract", "TrustedVaultTest", "--match-test", test, "-vvv"];
}
function clean(output) {
  return String(output ?? "").replace(/\x1b\[[0-9;]*m/g, "").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
    .slice(0, 65536);
}
export function parseFinancialEvidence(output) {
  const values = {};
  for (const [field, marker] of [["attackerBefore", "AUDITOR_ATTACKER_BEFORE"],
    ["attackerAfter", "AUDITOR_ATTACKER_AFTER"], ["victimShares", "AUDITOR_VICTIM_SHARES"]]) {
    const matches = [...String(output ?? "").matchAll(new RegExp(`^  ${marker}: (0|[1-9][0-9]*)$`, "gm"))];
    if (matches.length !== 1) return null;
    values[field] = matches[0][1];
  }
  return values;
}
export function classifyRun(caseName, result) {
  const selected = CASES[caseName];
  if (!selected) throw new Error("unknown fixture case");
  const timedOut = result.error?.code === "ETIMEDOUT";
  const aborted = result.error?.code === "ABORT_ERR";
  const output = clean(result.stdout);
  return { case: caseName, status: timedOut || aborted ? "inconclusive" : result.status === 0 ? selected.verdict : "tool_error",
    reason: timedOut ? "timeout" : aborted ? "aborted" : result.status === 0 ? "trusted invariant passed" : "foundry failed",
    exitCode: result.status, output, errorOutput: clean(result.stderr),
    financialEvidence: result.status === 0 && !timedOut && !aborted ? parseFinancialEvidence(output) : null };
}
export function runFixture(caseName, { invoke = spawnSync, timeoutMs = 30_000 } = {}) {
  if (!CASES[caseName]) throw new Error("unknown fixture case");
  const inspect = invoke("docker", ["image", "inspect", IMAGE, "--format", "{{.Id}}"],
    { cwd: root, encoding: "utf8", timeout: 5000, maxBuffer: 65536 });
  if (inspect.status !== 0) return classifyRun(caseName, inspect);
  const imageId = String(inspect.stdout).trim();
  const manifest = invoke("docker", manifestArgs(imageId),
    { cwd: root, encoding: "utf8", timeout: 5000, maxBuffer: 65536 });
  const imageInputHash = String(manifest.stdout ?? "").trim();
  if (manifest.status !== 0 || !/^[a-f0-9]{64}$/.test(imageInputHash)) {
    return { ...classifyRun(caseName, { status: 1, stderr: "image input manifest unavailable" }), imageId };
  }
  const containerName = `auditor-fixture-${randomUUID()}`;
  const result = invoke("docker", runArgs(imageId, CASES[caseName].test, containerName),
    { cwd: root, encoding: "utf8", timeout: timeoutMs, maxBuffer: 65536 });
  if (result.error?.code === "ETIMEDOUT" || result.error?.code === "ABORT_ERR") {
    const cleanup = invoke("docker", ["kill", containerName],
      { cwd: root, encoding: "utf8", timeout: 5000, maxBuffer: 65536 });
    if (cleanup.status !== 0) return { ...classifyRun(caseName, result), status: "tool_error",
      reason: "container cleanup failed", imageId, inputHash: imageInputHash };
  }
  return { ...classifyRun(caseName, result), imageId, inputHash: imageInputHash };
}
