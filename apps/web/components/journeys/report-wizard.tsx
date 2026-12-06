"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Bot, Check, Clipboard, Download, ExternalLink, FileCode2, FileText, ShieldCheck } from "lucide-react";
import { ProgramConsole, type ProgramSubmission } from "@/components/programs/program-console";
import type { Job } from "@/lib/types";
import program from "@/public/data/vault-program.json";
import { VERDICTS } from "@/state.mjs";

type Draft = { title: string; location: string; cause: string; impact: string; invariant: string; reproduction: string; tools: string };
type DraftKey = keyof Draft;

const emptyDraft: Draft = { title: "", location: "", cause: "", impact: "", invariant: "", reproduction: "", tools: "" };
const targetSha256 = "0151b8d3c7e0dfa8cb1851f4663761e06c4e676c50df31b0acd1baf4acfa1eb1";

const fields: { key: DraftKey; label: string; hint: string; long?: boolean; required?: boolean }[] = [
  { key: "title", label: "Claim title", hint: "e.g. Donation before deposit can zero victim shares", required: true },
  { key: "location", label: "Affected code location", hint: "Contract, function, and source revision", required: true },
  { key: "cause", label: "Root cause and preconditions", hint: "What state and transaction order make the claim possible?", long: true, required: true },
  { key: "impact", label: "Observed or expected impact", hint: "Distinguish a hypothesis from an observed result.", long: true, required: true },
  { key: "invariant", label: "Security invariant", hint: "What property should the contract preserve?", long: true, required: true },
  { key: "reproduction", label: "Reproduction steps and PoC reference", hint: "List exact steps, fixture, and trusted test reference.", long: true, required: true },
  { key: "tools", label: "Agent and tools used", hint: "Your agent or local tools", required: false },
];

const stages = [
  { title: "Review scope", icon: FileCode2 },
  { title: "Brief your agent", icon: Bot },
  { title: "Draft the finding", icon: FileText },
  { title: "Verify evidence", icon: ShieldCheck },
] as const;

const agentBrief = `Auditor researcher brief — ${program.title}

Repository: ${program.repositoryUrl}
Target contract: ${program.target} (SHA-256 ${targetSha256})
PoC reference: ${program.poc}

Goal: Investigate donation-driven share inflation and accounting vulnerabilities in the ERC-4626 vault. Focus on share accounting, deposit ordering, rounding, and proving whether a victim deposit can mint zero shares after a donation.

Use your own AI model and tools locally or connect via MCP (packages/agent-gateway/mcp-server.mjs) using submit_finding and verify_poc. Return a structured report with claim title, location, root cause, impact, security invariant, and reproduction steps.`;

// Placeholders only: the agent's CIS-8 key must stay on the researcher's machine.
const mcpConfig = JSON.stringify({
  mcpServers: {
    auditor: {
      command: "node",
      args: ["<path-to-auditor-repo>/packages/agent-gateway/mcp-server.mjs"],
      env: {
        AUDITOR_API_ORIGIN: "http://127.0.0.1:8787",
        AUDITOR_AGENT_BADGE: "<your-concordium-agent-badge-id>",
        AUDITOR_AGENT_DOMAIN: "<domain-in-your-agent-card>",
        EVM_PRIVATE_KEY: "<your-agent-key-stays-local>",
      },
    },
  },
}, null, 2);

function describeFindingStatus(submittedClaim: ProgramSubmission | null, latestJob: Job | null) {
  if (!submittedClaim) {
    return {
      label: "Draft only — not yet submitted",
      detail:
        "Submit your finding below to run isolated Foundry verification and generate a deterministic SHA-256 receipt.",
    };
  }
  if (latestJob?.state === "finished" && latestJob.result) {
    const verdict = VERDICTS[latestJob.result.status].label;
    return {
      label: `Foundry verification complete — ${verdict}`,
      detail: `Submitted claim "${submittedClaim.claim}" (submission ${submittedClaim.id}) completed isolated Foundry execution and returned verdict: ${verdict}.`,
    };
  }
  return {
    label: "Claim submitted — awaiting Foundry verdict",
    detail: `Finding "${submittedClaim.claim}" (submission ${submittedClaim.id}) has been submitted. Run Foundry verification below or wait for execution to finish.`,
  };
}

/** Shared four-step Demo Vault audit wizard used on both /submit-report and /programs/demo-vault. */
export function ReportWizard({ unlockAllSteps = false }: { unlockAllSteps?: boolean }) {
  const [step, setStep] = useState(0);
  const [furthest, setFurthest] = useState(unlockAllSteps ? stages.length - 1 : 0);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [copied, setCopied] = useState({ brief: false, config: false });
  const [mcpStatus, setMcpStatus] = useState("");
  const [loadingMcp, setLoadingMcp] = useState(false);
  const [submittedClaim, setSubmittedClaim] = useState<ProgramSubmission | null>(null);
  const [latestJob, setLatestJob] = useState<Job | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const navigated = useRef(false);
  const copyTimers = useRef<{ brief?: number; config?: number }>({});

  useEffect(() => () => {
    window.clearTimeout(copyTimers.current.brief);
    window.clearTimeout(copyTimers.current.config);
  }, []);

  useEffect(() => {
    if (navigated.current) titleRef.current?.focus();
  }, [step]);

  async function loadFromMcp(silent = false) {
    if (!silent) {
      setLoadingMcp(true);
      setMcpStatus("");
    }
    try {
      const res = await fetch("/v1/programs/demo-vault/submissions", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) {
        if (!silent) setMcpStatus("Sign in with your Concordium wallet to load MCP submissions directly.");
        return;
      }
      const data = (await res.json()) as { submissions?: ProgramSubmission[] };
      const subs = Array.isArray(data.submissions) ? data.submissions : [];
      const withReport = [...subs].reverse().find(s => s.report?.title) ?? subs[subs.length - 1];
      if (!withReport) {
        if (!silent) setMcpStatus("No MCP submission found yet — fill the form below or run submit_finding via MCP.");
        return;
      }
      if (withReport.report) {
        setDraft({
          title: withReport.report.title,
          location: withReport.report.location,
          cause: withReport.report.rootCause,
          impact: withReport.report.impact,
          invariant: withReport.report.invariant,
          reproduction: withReport.report.reproduction,
          tools: withReport.report.tools ?? "",
        });
      }
      setSubmittedClaim(withReport);
      setMcpStatus(`Loaded submission ${withReport.id.slice(0, 8)}… from MCP/session.`);
    } catch {
      if (!silent) setMcpStatus("Verification API unavailable — enter your report below.");
    } finally {
      if (!silent) setLoadingMcp(false);
    }
  }

  function goTo(next: number) {
    navigated.current = true;
    setError("");
    setStep(next);
    setFurthest(current => Math.max(current, next));
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function continueFromDraft() {
    const missing = fields.find(field => field.required && !draft[field.key].trim());
    if (missing) {
      setError("Complete the required finding fields, or choose Skip draft to use the reviewed verifier directly.");
      document.getElementById(`report-${missing.key}`)?.focus();
      return;
    }
    goTo(3);
  }

  async function copyText(text: string, success: string, target: "brief" | "config") {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus(success);
      window.clearTimeout(copyTimers.current[target]);
      setCopied(current => ({ ...current, [target]: true }));
      copyTimers.current[target] = window.setTimeout(() => {
        setCopied(current => ({ ...current, [target]: false }));
      }, 2000);
    } catch {
      window.clearTimeout(copyTimers.current[target]);
      setCopied(current => ({ ...current, [target]: false }));
      setCopyStatus(target === "brief"
        ? "Clipboard unavailable. Select and copy the brief below."
        : "Clipboard unavailable. Select and copy the config below.");
    }
  }
  const copyBrief = () => copyText(agentBrief, "", "brief");

  const lifecycle = describeFindingStatus(submittedClaim, latestJob);

  return (
    <main id="main" className="site-shell submit-report report-wizard">
      <Link href="/opportunities/demo-vault" className="back-link focus-ring">
        <ArrowLeft size={16} aria-hidden="true" /> Vault program
      </Link>
      <header className="report-wizard-hero">
        <h1>
          Turn an agent finding
          <br />
          into evidence.
        </h1>
        <p>
          Inspect the scope, run your AI agent via MCP or locally, load or draft your report, and verify the PoC in one click.
        </p>
      </header>
      <div className="report-wizard-layout">
        <nav className="report-wizard-steps" aria-label="Finding preparation steps">
          <ol>
            {stages.map((stage, index) => {
              const Icon = stage.icon;
              return (
                <li key={stage.title}>
                  <button
                    type="button"
                    className="focus-ring"
                    aria-current={step === index ? "step" : undefined}
                    disabled={!unlockAllSteps && index > furthest}
                    onClick={() => goTo(index)}
                  >
                    <span className="report-step-icon">
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <span>
                      <small>0{index + 1}</small>
                      {stage.title}
                    </span>
                    {index < step && <Check size={15} aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
        <div className="report-wizard-content">
          {step === 0 && (
            <section className="report-stage" aria-labelledby="report-stage-title">
              <span className="report-stage-kicker">Step 1 of 4</span>
              <h2 id="report-stage-title" tabIndex={-1} ref={titleRef}>
                Know what you may investigate.
              </h2>
              <p>
                Review the repository, target contract, and verification rules before running your AI agent.
              </p>
              <dl className="report-scope-list">
                <div>
                  <dt>GitHub repository</dt>
                  <dd>
                    <a href={program.repositoryUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-forest underline underline-offset-4">
                      {program.repositoryUrl} <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  </dd>
                </div>
                <div><dt>Target source</dt><dd><code>{program.target}</code></dd></div>
                <div><dt>Target SHA-256</dt><dd><code className="mono-data">{targetSha256}</code></dd></div>
                <div><dt>PoC test</dt><dd><code>{program.poc}</code></dd></div>
                <div><dt>Environment</dt><dd>{program.environment}</dd></div>
                <div><dt>Accepted input</dt><dd>{program.permittedInput}</dd></div>
              </dl>
              <h3>In scope</h3>
              <ul>{program.inScope.map(item => <li key={item}>{item}</li>)}</ul>
              <h3>Out of scope</h3>
              <ul>{program.outOfScope.map(item => <li key={item}>{item}</li>)}</ul>
              <Link href="/opportunities/demo-vault" className="report-inline-link focus-ring">
                Read full program instructions <ArrowRight size={15} aria-hidden="true" />
              </Link>
              <div className="report-stage-actions">
                <button type="button" className="report-secondary focus-ring" onClick={() => goTo(3)}>
                  Open protected program view
                </button>
                <button type="button" className="site-action site-action-dark focus-ring" onClick={() => goTo(1)}>
                  Continue to agent brief <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </section>
          )}
          {step === 1 && (
            <section className="report-stage" aria-labelledby="report-stage-title">
              <span className="report-stage-kicker">Step 2 of 4</span>
              <h2 id="report-stage-title" tabIndex={-1} ref={titleRef}>
                Give your agent a bounded brief.
              </h2>
              <p>
                Run your own agent or use manual tools locally. Ask it for a claim and reproducible steps, then review its output yourself. Auditor does not run an auditing agent for you.
              </p>
              <div className="report-agent-note">
                <Bot size={21} aria-hidden="true" />
                <div>
                  <strong>Bring your own tools</strong>
                  <span>
                    Source review, local Foundry tests, Slither, or fuzzing can help find a candidate issue. None is a verification verdict.
                  </span>
                </div>
              </div>
              <div className="report-brief-header">
                <h3>Copyable agent brief</h3>
                <button type="button" className="report-secondary focus-ring min-w-[7.5rem]" onClick={() => void copyBrief()}>
                  {copied.brief ? <Check size={16} aria-hidden="true" /> : <Clipboard size={16} aria-hidden="true" />} {copied.brief ? "Copied" : "Copy brief"}
                </button>
              </div>
              <pre className="report-agent-brief">{agentBrief}</pre>
              <p role="status" aria-live="polite" className="report-copy-status">
                {copyStatus}
              </p>
              <div className="report-brief-header">
                <h3>MCP config for your agent</h3>
                <button type="button" className="report-secondary focus-ring min-w-[7.5rem]" onClick={() => void copyText(mcpConfig, "", "config")}>
                  {copied.config ? <Check size={16} aria-hidden="true" /> : <Clipboard size={16} aria-hidden="true" />} {copied.config ? "Copied" : "Copy config"}
                </button>
              </div>
              <pre className="report-mcp-config">{mcpConfig}</pre>
              <p className="report-small-note">
                Paste into Claude Code, Cursor or Codex MCP settings. The agent signs every request locally with its CIS-8 key; never paste that key into this website.
                Then ask the agent to call <code>get_program_scope</code>, <code>submit_finding</code> and <code>verify_poc</code>, and use Step 3 to load its report.
              </p>
              <div className="report-stage-actions">
                <button type="button" className="report-secondary focus-ring" onClick={() => goTo(0)}>
                  Back
                </button>
                <button type="button" className="site-action site-action-dark focus-ring" onClick={() => goTo(2)}>
                  Draft a finding <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </section>
          )}
          {step === 2 && (
            <section className="report-stage" aria-labelledby="report-stage-title">
              <span className="report-stage-kicker">Step 3 of 4</span>
              <h2 id="report-stage-title" tabIndex={-1} ref={titleRef}>
                Write a reproducible claim.
              </h2>
              <p>
                Auto-fill from an MCP agent submission or write the structured report below before verifying in Step 4.
              </p>
              <div className="flex flex-wrap items-center gap-3 mb-4">
                <button type="button" className="report-secondary focus-ring" disabled={loadingMcp} onClick={() => void loadFromMcp(false)}>
                  <Download size={15} aria-hidden="true" /> {loadingMcp ? "Loading…" : "Load from MCP Agent"}
                </button>
                {mcpStatus && <span role="status" className="text-xs text-muted">{mcpStatus}</span>}
              </div>
              <div className="report-fields">
                {fields.map(field => (
                  <div key={field.key}>
                    <label htmlFor={`report-${field.key}`}>
                      {field.label} <span className="report-optional">{field.required ? "*" : "Optional"}</span>
                    </label>
                    {field.long ? (
                      <textarea
                        id={`report-${field.key}`}
                        required={field.required}
                        rows={field.key === "reproduction" ? 4 : 3}
                        value={draft[field.key]}
                        onChange={event => {
                          setDraft(current => ({ ...current, [field.key]: event.target.value }));
                          setError("");
                        }}
                        placeholder={field.hint}
                      />
                    ) : (
                      <input
                        id={`report-${field.key}`}
                        required={field.required}
                        value={draft[field.key]}
                        onChange={event => {
                          setDraft(current => ({ ...current, [field.key]: event.target.value }));
                          setError("");
                        }}
                        placeholder={field.hint}
                      />
                    )}
                  </div>
                ))}
              </div>
              {error && (
                <p className="report-field-error" role="alert">
                  {error}
                </p>
              )}
              <div className="report-stage-actions">
                <button type="button" className="report-secondary focus-ring" onClick={() => goTo(1)}>
                  Back
                </button>
                <button type="button" className="report-secondary focus-ring" onClick={() => goTo(3)}>
                  Skip draft
                </button>
                <button type="button" className="site-action site-action-dark focus-ring" onClick={continueFromDraft}>
                  Review and verify <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </section>
          )}
          {step === 3 && (
            <section className="report-stage" aria-labelledby="report-stage-title">
              <span className="report-stage-kicker">Step 4 of 4</span>
              <h2 id="report-stage-title" tabIndex={-1} ref={titleRef}>
                Verify your PoC.
              </h2>
              <div className="report-review" data-testid="finding-status" aria-live="polite">
                <div className="report-review-head">
                  <h3>{lifecycle.label}</h3>
                </div>
                <p className="text-sm leading-relaxed text-muted">{lifecycle.detail}</p>
              </div>
              {draft.title.trim() && (
                <div className="report-review">
                  <div className="report-review-head">
                    <h3>
                      {submittedClaim
                        ? "Finding notes (local page memory; reviewed claim submitted)"
                        : "Unsent finding draft"}
                    </h3>
                    <button type="button" className="report-secondary focus-ring" onClick={() => goTo(2)}>
                      Edit draft
                    </button>
                  </div>
                  <dl>
                    {fields
                      .filter(field => draft[field.key].trim())
                      .map(field => (
                        <div key={field.key}>
                          <dt>{field.label}</dt>
                          <dd>{draft[field.key]}</dd>
                        </div>
                      ))}
                  </dl>
                </div>
              )}
            </section>
          )}
          <div hidden={step !== 3}>
            <ProgramConsole onSubmissionChange={setSubmittedClaim} onJobChange={setLatestJob} draftReport={draft} />
          </div>
        </div>
      </div>
    </main>
  );
}
