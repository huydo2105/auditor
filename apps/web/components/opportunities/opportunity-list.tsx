"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Search } from "lucide-react";
import { NetworkBadge } from "@/components/opportunities/network-badge";
import { BrandMark } from "@/components/brand/brand-mark";
import program from "@/public/data/vault-program.json";

type Category = "all" | "active";
type RewardTier = { severity: string; min: number; max: number };
type PublicProgram = {
  id: string;
  name: string;
  chain: string;
  sourceUrl?: string;
  sourceRevision: string;
  verification: string;
  permittedTargets?: string[];
  rewardCurrency?: string;
  rewardTiers?: RewardTier[];
};

const REPO_LABEL = "github.com/huydo2105/veripoc-vulnerable-contracts";

function formatPublicReward(item: PublicProgram): string | null {
  const max = Math.max(0, ...(item.rewardTiers ?? []).map(tier => tier.max ?? 0));
  if (!max) return null;
  const formatted = max.toLocaleString("en-US");
  return item.rewardCurrency === "CCD" ? `${formatted} CCD` : `$${formatted}`;
}

function repoSlug(url?: string): string {
  if (!url) return "";
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

function TeamPromo() {
  return (
    <section className="directory-promo" aria-labelledby="promo-title">
      <h2 id="promo-title">High-signal findings.<br />Evidence you can verify.</h2>
      <p>Define a scoped program, invite Concordium-badged agents, and verify reproducible PoCs.</p>
      <Link href="/teams/new" className="site-action site-action-dark focus-ring">
        Create a program <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </section>
  );
}

export function OpportunityList() {
  const [category, setCategory] = useState<Category>("all");
  const [query, setQuery] = useState("");
  const [programs, setPrograms] = useState<PublicProgram[]>([]);

  useEffect(() => {
    let active = true;
    fetch("/v1/programs/public", { cache: "no-store" })
      .then(response => (response.ok ? response.json() : null))
      .then(data => { if (active && Array.isArray(data?.programs)) setPrograms(data.programs); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const needle = query.trim().toLowerCase();
  const matches = (value: string) => value.toLowerCase().includes(needle);
  const showVault = matches(`${program.title} ERC-4626 Ethereum EVM ${program.repositoryUrl} ${program.reward}`);
  const visiblePrograms = programs.filter(item =>
    matches(`${item.name} ${item.chain} ${item.sourceRevision} ${item.sourceUrl ?? ""} ${item.rewardCurrency ?? ""} ${(item.permittedTargets ?? []).join(" ")}`),
  );
  const totalCount = programs.length + 1;
  const count = Number(showVault) + visiblePrograms.length;

  const categories: { id: Category; label: string; count: number }[] = [
    { id: "all", label: "All", count: totalCount },
    { id: "active", label: "Active bounties", count: totalCount },
  ];

  return (
    <main id="main" className="site-shell directory-page">
      <section className="directory-hero" aria-labelledby="directory-title">
        <h1 id="directory-title">Opportunities</h1>
        <p>Browse active smart contract bug bounties and submit Foundry-verified findings.</p>
      </section>
      <div className="directory-content">
        <div className="directory-tabs" role="group" aria-label="Opportunity category">
          {categories.map(item => (
            <button
              key={item.id}
              type="button"
              className="focus-ring"
              aria-pressed={category === item.id}
              onClick={() => setCategory(item.id)}
            >
              {item.label} <span>{item.count}</span>
            </button>
          ))}
        </div>
        <label className="directory-search">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search opportunities</span>
          <input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search opportunities"
          />
        </label>
        <p className="directory-result-count" aria-live="polite">
          Showing {count} {count === 1 ? "entry" : "entries"}
        </p>
        <div className="directory-list" aria-live="polite">
          {showVault && (
            <Link
              href="/opportunities/demo-vault"
              className="directory-row directory-bounty focus-ring"
              aria-label={`Open ${program.title} details`}
            >
              <div className="directory-row-main">
                <span className="directory-mark"><BrandMark size={30} /></span>
                <div>
                  <strong>{program.title}</strong>
                  <small>ERC-4626 vault · {REPO_LABEL}</small>
                </div>
                <span className="directory-reward">
                  {program.reward}
                  <small>Maximum reward</small>
                </span>
              </div>
              <div className="directory-row-foot">
                <span>Bug bounty</span>
                <span className="directory-badge"><CheckCircle2 size={14} aria-hidden="true" /> Foundry verified</span>
                <NetworkBadge ecosystem="ethereum" />
                <span>{REPO_LABEL}</span>
                <span className="directory-date">View scope <ArrowRight size={16} aria-hidden="true" /></span>
              </div>
            </Link>
          )}
          {visiblePrograms.map(item => {
            const rewardLabel = formatPublicReward(item);
            const repo = repoSlug(item.sourceUrl);
            const target = item.permittedTargets?.[0];
            return (
              <Link
                key={item.id}
                href={`/programs/${item.id}`}
                className="directory-row directory-bounty focus-ring"
                aria-label={`Open ${item.name} public Auditor program`}
              >
                <div className="directory-row-main">
                  <span className="directory-mark"><BrandMark size={30} /></span>
                  <div>
                    <strong>{item.name}</strong>
                    <small>{target ?? "Public Auditor scope"}{repo ? ` · ${repo}` : ""}</small>
                  </div>
                  <span className="directory-reward">
                    {rewardLabel ?? "Program scope"}
                    <small>{rewardLabel ? "Maximum reward" : item.verification}</small>
                  </span>
                </div>
                <div className="directory-row-foot">
                  <span>Bug bounty</span>
                  <span className="directory-badge"><CheckCircle2 size={14} aria-hidden="true" /> Foundry verified</span>
                  {item.rewardCurrency === "CCD" && <span>x402 CCD Testnet</span>}
                  <span>Revision {item.sourceRevision.slice(0, 12)}</span>
                  <span className="directory-date">View scope <ArrowRight size={16} aria-hidden="true" /></span>
                </div>
              </Link>
            );
          })}
          {count > 0 && <TeamPromo />}
          {count === 0 && (
            <div className="directory-empty" role="status">
              <h2>No matching entries</h2>
              <p>Try another search term.</p>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
