"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2, ExternalLink } from "lucide-react";
import program from "@/public/data/vault-program.json";

export function RoleJourney() {
  const [tab, setTab] = useState<"instructions" | "scope">("instructions");
  return (
    <main id="main" className="site-shell opportunity-detail">
      <Link href="/get-started" className="back-link focus-ring">
        <ArrowLeft size={16} aria-hidden="true" /> All opportunities
      </Link>
      <header className="opportunity-detail-header">
        <div className="opportunity-identity">
          <span className="opportunity-identity-mark" aria-hidden="true">V</span>
          <div>
            <h1>{program.title}</h1>
            <div className="opportunity-tags">
              <span><CheckCircle2 size={14} aria-hidden="true" /> Active bounty</span>
              <span>ERC-4626</span>
              <span>{program.reward}</span>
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
        <aside className="opportunity-detail-aside" aria-label="Program summary">
          <h2>Bounty details</h2>
          <dl>
            <div><dt>Maximum reward</dt><dd>{program.reward}</dd></div>
            <div><dt>Target</dt><dd>ERC-4626 vault</dd></div>
            <div>
              <dt>Repository</dt>
              <dd>
                <a href={program.repositoryUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all text-forest underline underline-offset-4">
                  veripoc-vulnerable-contracts <ExternalLink size={13} aria-hidden="true" />
                </a>
              </dd>
            </div>
            <div><dt>Verification</dt><dd>Isolated Foundry sandbox</dd></div>
          </dl>
          <Link className="site-action site-action-dark focus-ring" href="/programs/demo-vault">
            Start audit &amp; submit finding <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </aside>
      </div>
    </main>
  );
}
