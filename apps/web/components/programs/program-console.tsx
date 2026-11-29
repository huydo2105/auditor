"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ensureWalletSession } from "@/lib/wallet-session";
import { EvidencePanel } from "@/components/verification/evidence-panel";
import {
  FixtureSelectorSection,
  fixtures,
  LiveVerificationSection,
  requestVerificationApi,
  RunComparisonAside,
} from "@/components/verification/verification-panels";
import type { Fixture, Job, JobState } from "@/lib/types";
import { parseAcceptance, parseJob } from "@/state.mjs";

export type Program = {
  id: string;
  name: string;
  target: string;
  targetSha256: string;
  oracle: string;
  allowedFixtures: string[];
  rules: string[];
  runLimit: number;
  runsUsed: number;
  authorization: string;
};

export type ProgramSubmission = {
  id: string;
  programId?: string;
  claim: string;
  authorId: string;
  targetSha256?: string;
  report?: {
    title: string;
    location: string;
    rootCause: string;
    impact: string;
    invariant: string;
    reproduction: string;
    tools?: string;
  };
  jobIds: string[];
};

type Actor = { id: string; role: string };

export type DraftReportInput = {
  title: string;
  location: string;
  cause: string;
  impact: string;
  invariant: string;
  reproduction: string;
  tools: string;
};

export type ProgramConsoleProps = {
  onSubmissionChange?: (submission: ProgramSubmission | null) => void;
  onJobChange?: (job: Job | null) => void;
  draftReport?: DraftReportInput;
};

const PROGRAM_BASE = "/v1/programs/demo-vault";

/** Embedded program-scoped Demo Vault console used inside Step 4 of the Demo Vault wizard. */
export function ProgramConsole({ onSubmissionChange, onJobChange, draftReport }: ProgramConsoleProps) {
  const [fixture, setFixture] = useState<Fixture>("vulnerable");
  const [token, setToken] = useState("");
  const [walletSession, setWalletSession] = useState<{ account: string; csrfToken: string } | null>(null);
  const [actor, setActor] = useState<Actor | null>(null);
  const [program, setProgram] = useState<Program | null>(null);
  const [submissions, setSubmissions] = useState<ProgramSubmission[]>([]);
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const [lastByFixture, setLastByFixture] = useState<Partial<Record<Fixture, string>>>({});
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const [canRetryStatus, setCanRetryStatus] = useState(false);
  const [copyLabel, setCopyLabel] = useState("Copy private evidence JSON");

  const tokenInput = useRef<HTMLInputElement>(null);
  const pendingSubmissionKey = useRef<string | null>(null);
  const pendingJobKeys = useRef<Partial<Record<Fixture, string>>>({});
  const timers = useRef<Set<number>>(new Set());
  const currentIdRef = useRef<string | null>(null);
  const mounted = useRef(false);

  const current = currentId ? jobs[currentId] ?? null : null;
  const currentFixture = current?.fixture ?? null;

  const recordJob = useCallback((job: Job, selectJob: boolean) => {
    setJobs(previous => ({ ...previous, [job.id]: job }));
    setLastByFixture(previous => ({ ...previous, [job.fixture]: job.id }));
    if (selectJob) {
      currentIdRef.current = job.id;
      setCurrentId(job.id);
      setCopyLabel("Copy private evidence JSON");
      onJobChange?.(job);
    }
  }, [onJobChange]);

  const refreshScope = useCallback(async (apiToken: string) => {
    const scope = (await requestVerificationApi(PROGRAM_BASE, apiToken)) as { program: Program; actor: Actor };
    const listing = (await requestVerificationApi(`${PROGRAM_BASE}/submissions`, apiToken)) as {
      submissions: ProgramSubmission[];
    };
    if (!mounted.current) return { scope, listing };
    setProgram(scope.program);
    setActor(scope.actor);
    setSubmissions(listing.submissions);
    const latest = listing.submissions.length ? listing.submissions[listing.submissions.length - 1] : null;
    onSubmissionChange?.(latest);
    return { scope, listing };
  }, [onSubmissionChange]);

  useEffect(() => {
    mounted.current = true;
    const activeTimers = timers.current;
    fetch("/v1/auth/me", { credentials: "same-origin", cache: "no-store" })
      .then(res => (res.ok ? res.json() : null))
      .then(async me => {
        if (!mounted.current || !me?.authenticated) return;
        setWalletSession({ account: String(me.account ?? ""), csrfToken: String(me.csrfToken ?? "") });
        try {
          const { listing } = await refreshScope("");
          if (!mounted.current) return;
          for (const id of listing.submissions.flatMap(item => item.jobIds)) {
            const data = (await requestVerificationApi(`${PROGRAM_BASE}/jobs/${id}`, "")) as {
              fixture?: Fixture;
              state?: JobState;
            };
            const expectedFixture = data.fixture && fixtures.includes(data.fixture) ? data.fixture : "vulnerable";
            const parsed = parseJob(data, id, expectedFixture) as Job;
            if (mounted.current) recordJob(parsed, true);
          }
        } catch {
          // Signed-in wallet may not have demo-vault access; leave token entry ready.
        }
      })
      .catch(() => {});
    const onSessionChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ authenticated?: boolean; account?: string; csrfToken?: string } | null>).detail;
      if (!mounted.current || !detail?.authenticated) return;
      setWalletSession({ account: String(detail.account ?? ""), csrfToken: String(detail.csrfToken ?? "") });
      void refreshScope("").catch(() => {});
    };
    window.addEventListener("auditor:session-changed", onSessionChanged);
    return () => {
      mounted.current = false;
      window.removeEventListener("auditor:session-changed", onSessionChanged);
      for (const timer of activeTimers) window.clearTimeout(timer);
      activeTimers.clear();
    };
  }, [refreshScope, recordJob]);

  function clearTimers() {
    for (const timer of timers.current) window.clearTimeout(timer);
    timers.current.clear();
  }

  function resetLoadedState() {
    clearTimers();
    pendingSubmissionKey.current = null;
    pendingJobKeys.current = {};
    currentIdRef.current = null;
    setActor(null);
    setProgram(null);
    setSubmissions([]);
    setJobs({});
    setLastByFixture({});
    setCurrentId(null);
    setMessage("");
    setStatusNote("");
    setCanRetryStatus(false);
    onSubmissionChange?.(null);
    onJobChange?.(null);
  }

  async function inspect(id: string, apiToken = token, selectJob = true) {
    try {
      const data = (await requestVerificationApi(`${PROGRAM_BASE}/jobs/${id}`, apiToken)) as {
        fixture?: Fixture;
        state?: JobState;
      };
      const expectedFixture = data.fixture && fixtures.includes(data.fixture) ? data.fixture : fixture;
      const parsed = parseJob(data, id, expectedFixture) as Job;
      if (!mounted.current) return null;
      recordJob(parsed, selectJob);
      if (currentIdRef.current === id) {
        setMessage("");
        setCanRetryStatus(false);
      }
      return parsed;
    } catch (error) {
      if (mounted.current) setMessage(error instanceof Error ? error.message : "Job unavailable");
      return null;
    }
  }

  async function poll(id: string, expectedFixture: Fixture, apiToken: string) {
    try {
      const data = await requestVerificationApi(`${PROGRAM_BASE}/jobs/${id}`, apiToken);
      const parsed = parseJob(data, id, expectedFixture) as Job;
      if (!mounted.current) return;
      recordJob(parsed, currentIdRef.current === id);
      if (currentIdRef.current === id) {
        setMessage("");
        setCanRetryStatus(false);
      }
      if (parsed.state !== "finished") {
        const timer = window.setTimeout(() => {
          timers.current.delete(timer);
          void poll(id, expectedFixture, apiToken);
        }, 750);
        timers.current.add(timer);
      } else {
        void refreshScope(apiToken).catch(() => {});
      }
    } catch (cause) {
      if (mounted.current && currentIdRef.current === id) {
        setMessage(`${cause instanceof Error ? cause.message : "Status lookup failed."} The job may still be running. Retry status lookup.`);
        setCanRetryStatus(true);
      }
    }
  }

  async function signInWithWallet() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setStatusNote("");
    try {
      const session = await ensureWalletSession();
      if (!mounted.current) return;
      setWalletSession({ account: session.account, csrfToken: session.csrfToken });
      await refreshScope("");
      if (mounted.current) setStatusNote(`Signed in via Concordium (${session.account.slice(0, 8)}…).`);
    } catch (error) {
      if (mounted.current) setMessage(error instanceof Error ? error.message : "Wallet sign-in failed.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function openProgram() {
    if (busy) return;
    const activeToken = token.trim();
    if (!activeToken && !walletSession) {
      setMessage("Enter a local program token before opening the authorized program.");
      tokenInput.current?.focus();
      return;
    }
    setBusy(true);
    setMessage("");
    setStatusNote("");
    setCanRetryStatus(false);
    clearTimers();
    try {
      const { scope, listing } = await refreshScope(activeToken);
      if (!mounted.current) return;
      const allJobIds = listing.submissions.flatMap(item => item.jobIds);
      let newestJob: Job | null = null;
      for (const id of allJobIds) {
        const loaded = await inspect(id, activeToken, true);
        if (loaded) newestJob = loaded;
      }
      if (!newestJob) {
        currentIdRef.current = null;
        setCurrentId(null);
        onJobChange?.(null);
      }
      setStatusNote(
        scope.actor.role === "team"
          ? "Opened protected program view as team owner. You can inspect submitted claims and private evidence."
          : "Opened Demo Vault program as invited researcher."
      );
    } catch (error) {
      if (mounted.current) setMessage(error instanceof Error ? error.message : "Program unavailable");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function buildStructuredReportPayload() {
    if (!draftReport) return undefined;
    const required = [
      draftReport.title,
      draftReport.location,
      draftReport.cause,
      draftReport.impact,
      draftReport.invariant,
      draftReport.reproduction,
    ];
    if (required.some(v => !v.trim())) return undefined;
    return {
      title: draftReport.title.trim(),
      location: draftReport.location.trim(),
      rootCause: draftReport.cause.trim(),
      impact: draftReport.impact.trim(),
      invariant: draftReport.invariant.trim(),
      reproduction: draftReport.reproduction.trim(),
      ...(draftReport.tools.trim() ? { tools: draftReport.tools.trim() } : {}),
    };
  }

  function writeHeaders(apiToken: string, idempotencyKey: string): Record<string, string> {
    return {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
      ...(!apiToken && walletSession?.csrfToken ? { "x-auditor-csrf": walletSession.csrfToken } : {}),
    };
  }

  async function submitClaim(apiToken: string, scopeProgram: Program) {
    const key = pendingSubmissionKey.current ?? crypto.randomUUID();
    pendingSubmissionKey.current = key;
    const report = buildStructuredReportPayload();
    const item = (await requestVerificationApi(`${PROGRAM_BASE}/submissions`, apiToken, {
      method: "POST",
      headers: writeHeaders(apiToken, key),
      body: JSON.stringify({
        claim: "donation-share-inflation",
        targetSha256: scopeProgram.targetSha256,
        ...(report ? { report } : {}),
      }),
    })) as ProgramSubmission;
    pendingSubmissionKey.current = null;
    if (mounted.current) {
      setSubmissions(previous => (previous.some(entry => entry.id === item.id) ? previous : [...previous, item]));
      onSubmissionChange?.(item);
      setStatusNote("Reviewed vault claim submitted privately to this program.");
    }
    return item;
  }

  async function runFixtureJob(submissionId: string, selectedFixture: Fixture, apiToken: string) {
    const key = pendingJobKeys.current[selectedFixture] ?? crypto.randomUUID();
    pendingJobKeys.current[selectedFixture] = key;
    const accepted = parseAcceptance(
      await requestVerificationApi(`${PROGRAM_BASE}/submissions/${submissionId}/jobs`, apiToken, {
        method: "POST",
        headers: writeHeaders(apiToken, key),
        body: JSON.stringify({ artifactFormat: "repo-fixture-v1", fixture: selectedFixture }),
      })
    ) as { id: string; state: JobState };
    delete pendingJobKeys.current[selectedFixture];

    const job: Job =
      accepted.state === "finished"
        ? (parseJob(
            await requestVerificationApi(`${PROGRAM_BASE}/jobs/${accepted.id}`, apiToken),
            accepted.id,
            selectedFixture
          ) as Job)
        : { id: accepted.id, kind: "verify", fixture: selectedFixture, state: accepted.state, result: null };

    if (!mounted.current) return;
    setSubmissions(previous =>
      previous.map(item =>
        item.id === submissionId && !item.jobIds.includes(accepted.id)
          ? { ...item, jobIds: [...item.jobIds, accepted.id] }
          : item
      )
    );
    recordJob(job, true);
    void refreshScope(apiToken).catch(() => {});
    document.getElementById("verification")?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
    if (job.state !== "finished") void poll(accepted.id, selectedFixture, apiToken);
  }

  async function submitAndVerify() {
    if (busy) return;
    const activeToken = token.trim();
    if (!activeToken && !walletSession) {
      setMessage("Enter the local API token before verifying a PoC.");
      tokenInput.current?.focus();
      return;
    }
    setBusy(true);
    setMessage("");
    setStatusNote("");
    setCanRetryStatus(false);
    try {
      const { scope, listing } = await refreshScope(activeToken);
      let targetSubmission =
        scope.actor.role === "researcher"
          ? listing.submissions.find(item => item.authorId === scope.actor.id) ?? null
          : null;
      if (!targetSubmission) {
        targetSubmission = await submitClaim(activeToken, scope.program);
      }
      await runFixtureJob(targetSubmission.id, fixture, activeToken);
    } catch (error) {
      if (mounted.current) {
        setMessage(`${error instanceof Error ? error.message : "Submission failed."} Press Submit & Verify PoC to retry.`);
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function manualSubmitClaim() {
    if (!program || busy) return;
    setBusy(true);
    setMessage("");
    setStatusNote("");
    try {
      await submitClaim(token.trim(), program);
    } catch (error) {
      if (mounted.current) setMessage(error instanceof Error ? error.message : "Submission failed");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function manualRunFixture(submissionId: string, selectedFixture: Fixture) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setCanRetryStatus(false);
    try {
      await runFixtureJob(submissionId, selectedFixture, token.trim());
    } catch (error) {
      if (mounted.current) setMessage(error instanceof Error ? error.message : "Run failed");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function copyEvidence() {
    if (current?.state !== "finished") return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(current, null, 2));
      setCopyLabel("Copied — share only with authorized reviewers");
    } catch {
      setCopyLabel("Clipboard failed — copy JSON manually");
    }
  }

  return (
    <section className="embedded-console pb-16" aria-label="Authorized Demo Vault program verification">
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_250px]">
        <div className="min-w-0 space-y-12">
          <FixtureSelectorSection
            fixture={fixture}
            onSelect={setFixture}
            title="Select fixture & run verification"
            footerNote="Offline Foundry sandbox · deterministic SHA-256 receipt"
          >
            <div className="space-y-4 border-t border-line pt-5">
              {walletSession && !token.trim() && (
                <p className="text-sm text-forest">
                  Authenticated via Concordium wallet (<code>{walletSession.account.slice(0, 8)}…</code>).
                </p>
              )}
              <div>
                <label htmlFor="program-token" className="mb-2 block text-xs font-semibold text-forest">
                  LOCAL PROGRAM TOKEN
                </label>
                <input
                  id="program-token"
                  ref={tokenInput}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={token}
                  onChange={event => {
                    setToken(event.target.value);
                    resetLoadedState();
                  }}
                  className="focus-ring w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-sm"
                  placeholder={walletSession ? "Optional if already signed in with Concordium" : "Paste your invited researcher or team token"}
                />
              </div>
              <div className="flex flex-wrap gap-3">
                {!walletSession && !token.trim() && (
                  <Button type="button" variant="outline" onClick={() => void signInWithWallet()} disabled={busy}>
                    Sign in with Concordium
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void openProgram()}
                  disabled={(!token.trim() && !walletSession) || busy}
                >
                  Open authorized program
                </Button>
                <Button type="button" onClick={() => void submitAndVerify()} disabled={busy}>
                  {busy ? "Submitting…" : "Submit & Verify PoC"}
                  <ArrowRight size={16} aria-hidden="true" />
                </Button>
              </div>
              {statusNote && (
                <p data-testid="program-status" aria-live="polite" className="text-sm font-medium text-forest">
                  {statusNote}
                </p>
              )}
              {!program && message && (
                <div data-testid="program-error" aria-live="polite" className="verification-error rounded-lg p-3 text-sm">
                  {message}
                </div>
              )}
            </div>
          </FixtureSelectorSection>

          {program && actor && (
            <section aria-label="Protected program view">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">Protected program view</h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-forest">
                  <Shield size={14} aria-hidden="true" />
                  Role: {actor.role} · {program.runsUsed} / {program.runLimit} runs
                </span>
              </div>
              <Card className="p-5">
                <p className="text-sm text-muted">
                  Signed in locally as <strong>{actor.role}</strong> (<code>{actor.id}</code>).
                </p>
                <details className="mt-3 text-sm" open={actor.role === "team"}>
                  <summary className="cursor-pointer font-medium text-forest">Program scope &amp; digest details</summary>
                  <dl className="opportunity-scope mt-3 text-sm">
                    <div><dt>Target</dt><dd>{program.target}</dd></div>
                    <div><dt>Target SHA-256</dt><dd className="mono-data">{program.targetSha256}</dd></div>
                    <div><dt>Trusted oracle</dt><dd>{program.oracle}</dd></div>
                  </dl>
                  <ul className="mt-3 list-disc pl-5 text-xs text-muted">
                    {program.rules.map(rule => (
                      <li key={rule}>{rule}</li>
                    ))}
                  </ul>
                </details>
                <div className="mt-4 border-t border-line pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h4 className="text-base font-semibold">Private submissions</h4>
                    {actor.role === "researcher" && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void manualSubmitClaim()}
                      >
                        Submit reviewed vault claim
                      </Button>
                    )}
                  </div>
                  {submissions.length === 0 ? (
                    <p className="mt-2 text-sm text-muted">No submissions yet.</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {submissions.map(item => (
                        <article key={item.id} className="rounded-lg border border-line bg-page p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h5 className="text-sm font-semibold">{item.report?.title ?? item.claim}</h5>
                            <span className="mono-data text-xs text-muted">{item.claim} · {item.authorId}</span>
                          </div>
                          {actor.role === "researcher" && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              {program.allowedFixtures.map(allowed => (
                                <Button
                                  key={allowed}
                                  type="button"
                                  variant="outline"
                                  disabled={busy}
                                  onClick={() => void manualRunFixture(item.id, allowed as Fixture)}
                                >
                                  Run {allowed} fixture
                                </Button>
                              ))}
                            </div>
                          )}
                          {item.jobIds.length > 0 && (
                            <ul className="mt-2 flex flex-wrap gap-3 border-t border-line pt-2">
                              {item.jobIds.map(id => (
                                <li key={id}>
                                  <button
                                    type="button"
                                    className="focus-ring text-left text-xs font-medium text-forest underline underline-offset-4"
                                    onClick={() => void inspect(id)}
                                  >
                                    View private job {id.slice(0, 8)}…
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              </Card>
            </section>
          )}

          <LiveVerificationSection
            current={current}
            message={message}
            canRetryStatus={canRetryStatus}
            onRetry={() => {
              if (!current) return;
              setMessage("");
              void poll(current.id, current.fixture, token.trim());
            }}
          />

          <EvidencePanel job={current} fixture={currentFixture} copied={copyLabel} onCopy={() => void copyEvidence()} />
          {current?.state === "finished" && (
            <div className="flex justify-end">
              <Link href="/inbox" className="site-action site-action-dark focus-ring">
                Review in Inbox &amp; Settle via x402 <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>

        <RunComparisonAside jobs={jobs} lastByFixture={lastByFixture} />
      </div>
    </section>
  );
}
