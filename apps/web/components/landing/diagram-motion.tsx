"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./auditor-story.module.css";

export function DiagramMotion({ name }: { name: "paths" | "dossier" }) {
  const ref = useRef<HTMLPictureElement>(null);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || !window.matchMedia("(prefers-reduced-motion: no-preference)").matches) return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { threshold: 0.2 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <picture ref={ref} className={`${styles.diagramMotion} ${loaded ? styles.diagramMotionLoaded : ""}`}>
      {visible && <>
        <source media="(max-width: 760px)" srcSet={`/landing/${name}-steps-mobile.gif`} />
        {/* Animated GIF source selection needs a native picture element. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/landing/${name}-steps.gif`} alt="" onLoad={() => setLoaded(true)} />
      </>}
    </picture>
  );
}
