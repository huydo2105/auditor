"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, BadgeCheck, Banknote, ExternalLink, Globe, Link2, ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/brand/brand-mark";
import program from "@/public/data/vault-program.json";

/** Inline GitHub octocat mark (lucide-react omits brand icons). */
function GithubMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

export function RoleJourney() {
  const [tab, setTab] = useState<"instructions" | "scope">("instructions");
  return (
    <main id="main" className="site-shell opportunity-detail">
      <Link href="/get-started" className="back-link focus-ring">
        <ArrowLeft size={16} aria-hidden="true" /> All opportunities
      </Link>
      <header className="opportunity-detail-header">
        <div className="opportunity-identity">
          <span className="opportunity-identity-mark" aria-hidden="true"><BrandMark size={36} /></span>
          <div>
            <h1>{program.title}</h1>
            <div className="opportunity-tags">
              <span className="tag-handle"><BadgeCheck size={14} aria-hidden="true" /> @auditor</span>
              <span className="tag-live"><i className="live-dot" aria-hidden="true" /> Live</span>
              <span className="tag-triaged"><ShieldCheck size={14} aria-hidden="true" /> Auditor-Triaged</span>
              <span className="tag-public"><Globe size={14} aria-hidden="true" /> Public</span>
            </div>
          </div>
        </div>
      </header>
      <div className="opportunity-detail-layout">
        <div className="opportunity-detail-main">
          <div className="opportunity-detail-nav" role="tablist" aria-label="Program information">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "instructions"}
              aria-controls="program-panel"
              onClick={() => setTab("instructions")}
            >
              Instructions
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "scope"}
              aria-controls="program-panel"
              onClick={() => setTab("scope")}
            >
              Scope
            </button>
          </div>
          <div id="program-panel" role="tabpanel" className="opportunity-copy">
            {tab === "instructions" ? (
              <>
                <h2>What we’re looking for</h2>
                <p>
                  Investigate donation-driven share inflation and accounting flaws in the ERC-4626 vault repository. Submit a structured vulnerability report with a reproducible Foundry PoC showing how an attacker can dilute or zero victim shares.
                </p>
                <h3>How researchers submit</h3>
                <ol>{program.instructions.map(item => <li key={item}>{item}</li>)}</ol>
              </>
            ) : (
              <>
                <h2>In scope</h2>
                <ul>{program.inScope.map(item => <li key={item}>{item}</li>)}</ul>
                <h3>Target repository &amp; contracts</h3>
                <dl className="opportunity-scope">
                  <div>
                    <dt>GitHub repository</dt>
                    <dd>
                      <a href={program.repositoryUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-forest underline underline-offset-4">
                        {program.repositoryUrl} <ExternalLink size={14} aria-hidden="true" />
                      </a>
                    </dd>
                  </div>
                  <div><dt>Contract</dt><dd>{program.target}</dd></div>
                  <div><dt>PoC test</dt><dd>{program.poc}</dd></div>
                  <div><dt>Environment</dt><dd>{program.environment}</dd></div>
                  <div><dt>Input</dt><dd>{program.permittedInput}</dd></div>
                </dl>
                <h3>Out of scope</h3>
                <ul>{program.outOfScope.map(item => <li key={item}>{item}</li>)}</ul>
              </>
            )}
          </div>
        </div>
        <aside className="opportunity-detail-aside bounty-summary-card" aria-label="Program summary">
          <div className="bounty-summary-icons">
            <a
              href={program.repositoryUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Target GitHub repository"
              className="focus-ring"
            >
              <GithubMark size={18} />
            </a>
            <Link href="/get-started" aria-label="All opportunities" className="focus-ring">
              <Globe size={18} aria-hidden="true" />
            </Link>
            <a
              href={program.repositoryUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open repository URL"
              className="focus-ring"
            >
              <Link2 size={18} aria-hidden="true" />
            </a>
          </div>
          <div className="bounty-summary-reward">
            <span className="bounty-summary-label">Maximum reward</span>
            <strong>{program.reward}</strong>
          </div>
          <div className="bounty-summary-tiers">
            <div className="bounty-summary-tiers-head">
              <span>Severity</span>
              <span>Max. Reward</span>
            </div>
            {program.severityTiers.map(tier => (
              <div key={tier.severity} className="bounty-summary-tier-row">
                <span className="bounty-summary-tier-name">
                  <span className={`bounty-tier-dot bounty-tier-dot-${tier.tone}`} aria-hidden="true" />
                  {tier.severity}
                </span>
                <strong>{tier.reward}</strong>
              </div>
            ))}
          </div>
          <hr className="bounty-summary-divider" />
          <div className="bounty-summary-row">
            <span className="bounty-summary-row-label">
              <Banknote size={15} aria-hidden="true" />
              Deposit required
            </span>
            <strong>{program.deposit}</strong>
          </div>
          <hr className="bounty-summary-divider" />
          <dl className="bounty-summary-meta">
            <div>
              <dt>Repository</dt>
              <dd>
                <a
                  href={program.repositoryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bounty-summary-repo focus-ring"
                >
                  veripoc-vulnerable-contracts
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              </dd>
            </div>
            <div>
              <dt>Verification</dt>
              <dd><strong>Foundry sandbox</strong></dd>
            </div>
            <div>
              <dt>Identity</dt>
              <dd><span className="bounty-summary-pill">{program.identity}</span></dd>
            </div>
          </dl>
          <hr className="bounty-summary-divider" />
          <p className="bounty-summary-note">Submit a reproducible Foundry PoC to qualify for payout.</p>
          <Link className="site-action site-action-dark focus-ring bounty-summary-cta" href="/programs/demo-vault">
            Start audit &amp; submit finding <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </aside>
      </div>
    </main>
  );
}
