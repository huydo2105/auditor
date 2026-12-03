import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BrandMark } from "@/components/brand/brand-mark";
import { DossierDiagram, PathsDiagram } from "@/components/landing/auditor-diagrams";
import { AuditorStoryBehavior } from "@/components/landing/auditor-story-behavior";
import { HomeFaq } from "@/components/landing/home-faq";
import { WorkflowTabs } from "@/components/landing/workflow-tabs";
import styles from "@/components/landing/auditor-story.module.css";

export default function HomePage() {
  return (
    <main id="main">
      <div className={styles.story} id="auditor-story">
        <AuditorStoryBehavior />
        <section className={`site-shell ${styles.hero}`} aria-labelledby="hero-title">
          <h1 id="hero-title">Find the vulnerability.<br /><em>Verify the proof.</em></h1>
          <p>Auditor connects DeFi teams with independent security researchers.</p>
          <Link href="/get-started" className={`site-action focus-ring ${styles.heroAction}`}>
            Get started <ArrowRight size={19} aria-hidden="true" />
          </Link>
        </section>
        <section className={`site-shell story-section ${styles.chapter}`} aria-labelledby="paths-title">
          <div className={styles.chapterMarker} aria-hidden="true"><BrandMark size={24} /></div>
          <div className={styles.split} data-story-reveal>
            <div className={styles.copy}>
              <h2 id="paths-title">Two paths, one proof.</h2>
              <p>DeFi teams set the boundaries. Researchers bring their own tools. Auditor independently checks submitted proofs of concept.</p>
            </div>
            <PathsDiagram />
          </div>
        </section>

        <section className={`site-shell story-section ${styles.chapter}`} aria-labelledby="evidence-title">
          <div className={styles.chapterMarker} aria-hidden="true"><BrandMark size={24} /></div>
          <div className={`${styles.split} ${styles.reversed}`} data-story-reveal>
            <div className={styles.copy}>
              <h2 id="evidence-title">Evidence a team can act on.</h2>
              <p>See what was tested, under which conditions, and who submitted it. Keep the report private and its digest separate.</p>
            </div>
            <DossierDiagram />
          </div>
        </section>

        <section className={`site-shell story-section ${styles.chapter}`} id="how-it-works" aria-labelledby="workflow-title">
          <div className={styles.chapterMarker} aria-hidden="true"><BrandMark size={24} /></div>
          <div data-story-reveal>
            <div className={`${styles.copy} ${styles.workflowIntro}`}>
              <h2 id="workflow-title">How it works</h2>
              <p>Illustrated workflows for researchers and DeFi teams.</p>
            </div>
            <WorkflowTabs />
          </div>
        </section>
      </div>
      <HomeFaq />
    </main>
  );
}
