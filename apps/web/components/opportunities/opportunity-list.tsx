"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Bug, Globe, Search, ShieldCheck } from "lucide-react";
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

type BountyCard = {
  id: string;
  href: string;
  ariaLabel: string;
  title: string;
  subtitle: string;
  reward: string;
  rewardUnit: string;
  startedOn: string;
  searchText: string;
};

const REPO_LABEL = "github.com/huydo2105/veripoc-vulnerable-contracts";
const STALE_TEST_PROGRAM_ID = "11111111-1111-4111-8111-111111111111";

const DEFAULT_CCD_BOUNTIES: PublicProgram[] = [
  {
    id: "11111111-402c-4ccd-8001-000000000001",
    name: "Auditor Reentrancy Vault Bounty",
    chain: "evm-testnet",
    sourceUrl: "https://github.com/huydo2105/veripoc-vulnerable-contracts",
    sourceRevision: "361349bae6c0b77bcdd7f66c2504063bbdab40a4",
    verification: "foundry-docker",
    permittedTargets: ["contracts/ReentrancyVault.sol"],
    rewardCurrency: "CCD",
    rewardTiers: [{ severity: "critical", min: 10000, max: 50000 }],
  },
  {
    id: "22222222-402c-4ccd-8002-000000000002",
    name: "Auditor Flash Loan Oracle Pool Bounty",
    chain: "evm-testnet",
    sourceUrl: "https://github.com/huydo2105/veripoc-vulnerable-contracts",
    sourceRevision: "361349bae6c0b77bcdd7f66c2504063bbdab40a4",
    verification: "foundry-docker",
    permittedTargets: ["contracts/FlashLoanOraclePool.sol"],
    rewardCurrency: "CCD",
    rewardTiers: [{ severity: "critical", min: 10000, max: 50000 }],
  },
];

function formatPublicReward(item: PublicProgram): { reward: string; unit: string } {
  const max = Math.max(0, ...(item.rewardTiers ?? []).map(tier => tier.max ?? 0));
  if (!max) return { reward: "50,000 CCD", unit: "in CCD" };
  const formatted = max.toLocaleString("en-US");
  return item.rewardCurrency === "CCD"
    ? { reward: `${formatted} CCD`, unit: "in CCD" }
    : { reward: `$${formatted}`, unit: "in USDC" };
}

function repoSlug(url?: string): string {
  if (!url) return REPO_LABEL;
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
  const [apiPrograms, setApiPrograms] = useState<PublicProgram[]>([]);

  useEffect(() => {
    let active = true;
    fetch("/v1/programs/public", { cache: "no-store" })
      .then(response => (response.ok ? response.json() : null))
      .then(data => { if (active && Array.isArray(data?.programs)) setApiPrograms(data.programs); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const allBounties = useMemo<BountyCard[]>(() => {
    const merged = new Map<string, PublicProgram>();
    for (const entry of [...apiPrograms, ...DEFAULT_CCD_BOUNTIES]) {
      if (entry.id === STALE_TEST_PROGRAM_ID) continue;
      if (!merged.has(entry.id)) merged.set(entry.id, entry);
    }

    const demoCard: BountyCard = {
      id: "demo-vault",
      href: "/opportunities/demo-vault",
      ariaLabel: `Open ${program.title} details`,
      title: program.title,
      subtitle: `ERC-4626 Vault · ${REPO_LABEL}`,
      reward: program.reward,
      rewardUnit: "in CCD",
      startedOn: "Started on 6 Dec 2026",
      searchText: `${program.title} ERC-4626 Ethereum EVM ${program.repositoryUrl} ${program.reward} CCD`,
    };

    const publicCards: BountyCard[] = [...merged.values()].map(item => {
      const { reward, unit } = formatPublicReward(item);
      const repo = repoSlug(item.sourceUrl);
      const target = item.permittedTargets?.[0] ?? "Smart contracts";
      return {
        id: item.id,
        href: `/programs/${item.id}`,
        ariaLabel: `Open ${item.name} details`,
        title: item.name,
        subtitle: `${target} · ${repo}`,
        reward,
        rewardUnit: unit,
        startedOn: "Started on 6 Dec 2026",
        searchText: `${item.name} ${item.chain} ${item.sourceRevision} ${item.sourceUrl ?? ""} ${item.rewardCurrency ?? ""} ${(item.permittedTargets ?? []).join(" ")}`,
      };
    });

    return [demoCard, ...publicCards];
  }, [apiPrograms]);

  const needle = query.trim().toLowerCase();
  const visibleBounties = allBounties.filter(card => card.searchText.toLowerCase().includes(needle));
  const totalCount = allBounties.length;
  const count = visibleBounties.length;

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
          {visibleBounties.map(card => (
            <Link
              key={card.id}
              href={card.href}
              className="directory-row directory-bounty focus-ring"
              aria-label={card.ariaLabel}
            >
              <div className="directory-row-main">
                <span className="directory-mark"><BrandMark size={30} /></span>
                <div>
                  <strong>{card.title}</strong>
                  <small>{card.subtitle}</small>
                </div>
                <span className="directory-reward">
                  {card.reward}
                  <small>{card.rewardUnit}</small>
                </span>
              </div>
              <div className="directory-row-foot">
                <span className="directory-foot-item"><Bug size={14} aria-hidden="true" /> Bug Bounty</span>
                <span className="bounty-pill-live"><i className="live-dot" aria-hidden="true" /> Live</span>
                <span className="directory-foot-item"><ShieldCheck size={14} aria-hidden="true" /> Auditor-Triaged</span>
                <span className="directory-foot-item"><Globe size={14} aria-hidden="true" /> Public</span>
                <span className="directory-date">{card.startedOn}</span>
              </div>
            </Link>
          ))}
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
