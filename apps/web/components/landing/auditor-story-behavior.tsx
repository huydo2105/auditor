"use client";

import { useEffect } from "react";
import styles from "./auditor-story.module.css";

export function AuditorStoryBehavior() {
  useEffect(() => {
    const story = document.getElementById("auditor-story");
    if (!story) return;

    const sections = Array.from(story.querySelectorAll<HTMLElement>("[data-story-reveal]"));
    const observer = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add(styles.revealed);
          observer?.unobserve(entry.target);
        }
      },
      { threshold: 0.08 },
    );
    for (const section of sections) observer?.observe(section);
    return () => observer?.disconnect();
  }, []);

  return null;
}
