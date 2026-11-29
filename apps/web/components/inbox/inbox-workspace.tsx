"use client";

import { useState, type KeyboardEvent } from "react";
import { FileText, FolderOpen, Inbox } from "lucide-react";
import { TeamInbox } from "@/components/inbox/team-inbox";
import { ProjectTables } from "@/components/profile/project-tables";
import { FindingsTable } from "@/components/profile/findings-table";

type InboxTab = "inbox" | "projects" | "findings";

const TABS: { id: InboxTab; label: string }[] = [
  { id: "inbox", label: "Inbox" },
  { id: "projects", label: "Projects" },
  { id: "findings", label: "Findings" },
];

export function InboxWorkspace() {
  const [tab, setTab] = useState<InboxTab>("inbox");

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = TABS.findIndex(item => item.id === tab);
    const nextIndex = event.key === "Home" ? 0
      : event.key === "End" ? TABS.length - 1
      : event.key === "ArrowRight" ? (index + 1) % TABS.length
      : (index - 1 + TABS.length) % TABS.length;
    const next = TABS[nextIndex].id;
    setTab(next);
    document.getElementById(`inbox-tab-${next}`)?.focus();
  }

  return (
    <main id="main" className="site-shell inbox-page">
      <div className="projects-tabs mb-6" role="tablist" aria-label="Inbox workspace">
        {TABS.map(item => (
          <button
            key={item.id}
            id={`inbox-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`inbox-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            className="focus-ring flex items-center gap-2"
            onKeyDown={onTabKeyDown}
            onClick={() => setTab(item.id)}
          >
            {item.id === "inbox" && <Inbox size={15} aria-hidden="true" />}
            {item.id === "projects" && <FolderOpen size={15} aria-hidden="true" />}
            {item.id === "findings" && <FileText size={15} aria-hidden="true" />}
            {item.label}
          </button>
        ))}
      </div>

      <section id={`inbox-panel-${tab}`} role="tabpanel" aria-labelledby={`inbox-tab-${tab}`}>
        {tab === "inbox" && <TeamInbox embedded />}
        {tab === "projects" && <ProjectTables />}
        {tab === "findings" && <FindingsTable />}
      </section>
    </main>
  );
}
