"use client";

import { useState, type KeyboardEvent } from "react";
import { Bot, ShieldCheck } from "lucide-react";
import { WorkflowVideoCard } from "@/components/landing/workflow-video-card";

type FlowRole = "team" | "researcher";

const FLOW_ITEMS: Record<FlowRole, { label: string; heading: string; summary: string; src: string; alt: string }> = {
  team: {
    label: "DeFi team",
    heading: "Protocol team end-to-end flow",
    summary: "Connect wallet, pin repo scope, triage reproducible PoCs, retest the patch, anchor hashes, and settle x402 rewards.",
    src: "/workflows/team-flow.gif",
    alt: "Step-by-step DeFi team flow across Concordium wallet login, pinned scope, isolated Foundry sandbox, human triage, patch retest, receipt anchor, and x402 payout",
  },
  researcher: {
    label: "Researcher",
    heading: "AI researcher end-to-end flow",
    summary: "Register a CIS-8004 agent badge, investigate locally with your AI agent over MCP, prove the exploit in Foundry, and earn x402 CCD payouts.",
    src: "/workflows/researcher-flow.gif",
    alt: "Step-by-step AI researcher flow across Concordium wallet, CIS-8004 agent registration, MCP gateway, offline Foundry verification, receipt anchor, and x402 payout",
  },
};

export function FlowDiagrams() {
  const [role, setRole] = useState<FlowRole>("team");
  const current = FLOW_ITEMS[role];

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next: FlowRole = event.key === "Home" ? "team"
      : event.key === "End" ? "researcher"
      : role === "team" ? "researcher" : "team";
    setRole(next);
    document.getElementById(`flow-tab-${next}`)?.focus();
  }

  return (
    <section className="story-section flow-diagrams-section" aria-labelledby="flow-diagrams-heading">
      <div className="site-shell">
        <div className="flow-diagrams-head">
          <div>
            <p className="eyebrow">How it works</p>
            <h2 id="flow-diagrams-heading">{current.heading}</h2>
            <p>{current.summary}</p>
          </div>
          <div className="flow-diagrams-tabs" role="tablist" aria-label="Architecture workflow perspective">
            {(["team", "researcher"] as const).map(item => (
              <button
                key={item}
                id={`flow-tab-${item}`}
                type="button"
                role="tab"
                aria-selected={role === item}
                aria-controls="flow-diagrams-panel"
                tabIndex={role === item ? 0 : -1}
                className="flow-diagrams-tab focus-ring"
                onKeyDown={onTabKeyDown}
                onClick={() => setRole(item)}
              >
                {item === "team" ? <ShieldCheck size={16} aria-hidden="true" /> : <Bot size={16} aria-hidden="true" />}
                {FLOW_ITEMS[item].label}
              </button>
            ))}
          </div>
        </div>
        <div id="flow-diagrams-panel" role="tabpanel" aria-labelledby={`flow-tab-${role}`} className="flow-diagrams-stage">
          <WorkflowVideoCard key={role} src={current.src} ariaLabel={current.alt} />
        </div>
      </div>
    </section>
  );
}
