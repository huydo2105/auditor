"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import styles from "./auditor-story.module.css";

const workflows = [
  {
    id: "researcher",
    label: "Researcher flow",
    description: "Read the authorized scope, bring your own agent, submit a claim and PoC, then inspect private evidence.",
  },
  {
    id: "team",
    label: "DeFi team flow",
    description: "Authorize a program, invite researchers, review private evidence, and retest the patch.",
  },
] as const;

export function WorkflowTabs() {
  const uid = useId();
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const [active, setActive] = useState(0);

  function selectByKeyboard(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "Home" ? 0
      : event.key === "End" ? workflows.length - 1
        : event.key === "ArrowRight" ? (index + 1) % workflows.length
          : event.key === "ArrowLeft" ? (index - 1 + workflows.length) % workflows.length
            : -1;
    if (next < 0) return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className={styles.workflows}>
      <noscript><style>{`.${styles.workflowTabList} { display: none; } .${styles.workflowPanel}[data-active] { display: block; } .${styles.workflowFallbackTitle} { display: block; }`}</style></noscript>
      <div className={styles.workflowTabList} role="tablist" aria-label="Workflow by role">
        {workflows.map((workflow, index) => (
          <button
            key={workflow.id}
            ref={(element) => { tabs.current[index] = element; }}
            id={`${uid}-tab-${workflow.id}`}
            type="button"
            role="tab"
            aria-selected={active === index}
            aria-controls={`${uid}-panel-${workflow.id}`}
            tabIndex={active === index ? 0 : -1}
            className="focus-ring"
            onClick={() => setActive(index)}
            onKeyDown={(event) => selectByKeyboard(event, index)}
          >{workflow.label}</button>
        ))}
      </div>
      {workflows.map((workflow, index) => {
        const base = `/workflows/${workflow.id}-workflow`;
        return (
          <div
            key={workflow.id}
            className={`${styles.workflowPanel} focus-ring`}
            data-active={active === index}
            id={`${uid}-panel-${workflow.id}`}
            role="tabpanel"
            aria-labelledby={`${uid}-tab-${workflow.id}`}
            tabIndex={0}
          >
            <h3 className={styles.workflowFallbackTitle}>{workflow.label}</h3>
            <picture key={active === index ? "active" : "inactive"}>
              <source media="(prefers-reduced-motion: reduce) and (max-width: 640px)" srcSet={`${base}-mobile.png`} />
              <source media="(prefers-reduced-motion: reduce)" srcSet={`${base}.png`} />
              <source media="(max-width: 640px)" srcSet={`${base}-mobile.gif`} />
              {/* A native picture keeps animation and reduced-motion source selection with JavaScript disabled. */}
              <img src={`${base}.gif`} width={960} height={540} loading="lazy" decoding="async" alt={`Illustrated ${workflow.label.toLowerCase()}. ${workflow.description}`} />
            </picture>
            <p>{workflow.description}</p>
          </div>
        );
      })}
    </div>
  );
}
