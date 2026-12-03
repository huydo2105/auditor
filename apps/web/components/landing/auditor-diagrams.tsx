import Image from "next/image";
import { BadgeCheck, Bot, Coins, FileLock2, FlaskConical, FolderLock, Hash, LockKeyhole, ScanLine } from "lucide-react";
import styles from "./auditor-story.module.css";

export const pathsAlt = "A DeFi team pins an authorized contract and scope. A researcher investigates using their own AI agent and tools, with a registered Concordium agent identity. The submitted claim and proof of concept meet the authorized scope at Auditor’s isolated verifier, which produces a private evidence receipt.";

export const dossierAlt = "An example private report dossier connects authorized scope, access-controlled disclosure, a reproducible proof-of-concept verdict, and researcher and Concordium agent identity. A pinned environment and measured result appear inside the report. The SHA-256 digest is separate. An x402 reward is optional and requires human approval.";

export function ProofJoin() {
  return (
    <svg className={styles.join} viewBox="0 0 400 50" preserveAspectRatio="none" aria-hidden="true">
      <path d="M100 0V10Q100 19 111 19H185Q200 19 200 30V50" />
      <path d="M300 0V10Q300 19 289 19H215Q200 19 200 30" />
      <path className={styles.joinProof} d="M200 25l5 5-5 5-5-5Z" />
    </svg>
  );
}

function ConcordiumWordmark() {
  return <Image src="/brand/concordium-logo.svg" alt="" width={100} height={13} className={styles.concordiumLogo} />;
}

export function PathsDiagram() {
  return (
    <figure className={`${styles.plate} ${styles.pathsPlate}`} role="img" aria-label={pathsAlt} data-diagram="paths">
      <div className={styles.plateHeader}><span>Two paths, one proof</span><span>Illustration</span></div>
      <div className={styles.plateBody}>
        <div className={styles.diagramPair}>
          <div className={styles.diagramNode}>
            <FolderLock aria-hidden="true" />
            <strong>DeFi team</strong>
            <span>Pins an authorized contract and scope</span>
          </div>
          <div className={styles.diagramNode}>
            <Bot aria-hidden="true" />
            <strong>Researcher</strong>
            <span>Investigates with their AI agent and tools</span>
            <div className={styles.identity}><BadgeCheck aria-hidden="true" /><div>Registered agent identity <ConcordiumWordmark /></div></div>
          </div>
        </div>
        <div className={styles.edgeLabels} aria-hidden="true"><span>Authorized scope</span><span>Claim + PoC</span></div>
        <ProofJoin />
        <div className={`${styles.diagramNode} ${styles.proofNode}`}>
          <FlaskConical aria-hidden="true" />
          <div><strong>Auditor’s isolated PoC verifier</strong><span>Independently checks the submitted claim</span></div>
        </div>
        <span className={styles.downLine} aria-hidden="true" />
        <div className={`${styles.diagramNode} ${styles.receiptNode}`}><FileLock2 aria-hidden="true" /><strong>Private evidence receipt</strong></div>
      </div>
    </figure>
  );
}

export function DossierDiagram() {
  return (
    <figure className={`${styles.plate} ${styles.dossierPlate}`} role="img" aria-label={dossierAlt} data-diagram="dossier">
      <div className={styles.plateHeader}><span>Evidence dossier</span><span>Fixture example</span></div>
      <div className={styles.plateBody}>
        <div className={styles.dossier}>
          <div className={styles.dossierTitle}><FileLock2 aria-hidden="true" /><strong>Private finding</strong><span className={styles.redacted} aria-label="Report details redacted" /></div>
          <div className={styles.dossierGrid}>
            <div><FolderLock aria-hidden="true" /><strong>Authorized scope</strong><span>Pinned Foundry environment</span></div>
            <div><LockKeyhole aria-hidden="true" /><strong>Controlled disclosure</strong><span>Invited participants</span></div>
            <div><ScanLine aria-hidden="true" /><strong>Reproduced</strong><span>Measured: 0 victim shares</span></div>
            <div><BadgeCheck aria-hidden="true" /><strong>Attributed identity</strong><span>Concordium agent badge</span><ConcordiumWordmark /></div>
          </div>
        </div>
        <div className={styles.digest}><Hash aria-hidden="true" /><div><strong>Separate receipt digest</strong><span>SHA-256 · report stays private</span></div></div>
        <div className={styles.reward}><Coins aria-hidden="true" /><div><strong>x402 payment reward</strong><span>Human-approved settlement where configured</span></div></div>
      </div>
    </figure>
  );
}
