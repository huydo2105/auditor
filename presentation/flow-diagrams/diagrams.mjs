// Column layout: lanes are side-by-side columns (You | Auditor | Concordium), handoffs flow
// left→right, steps progress top→bottom. Step 0 = canvas/lanes; steps 1..9 reveal in order.
import { Diagram, C } from "./lib.mjs";

const W = 1500, H = 1504;
const LW = 460, CWD = 400;
const LANE_X = { you: 30, aud: 520, ccd: 1010 };
const cardX = lane => LANE_X[lane] + 30;
const RIGHT = lane => cardX(lane) + CWD;          // right edge of a card in that lane
const ROW0 = 228, RP = 116, CH = 96;
const ry = r => ROW0 + (r - 1) * RP + (r >= 9 ? 36 : 0);   // top of row r (gap before the x402 block)
const mid = r => ry(r) + CH / 2;
const LANE_Y = 130, LANE_H = 1298;

const card = (lane, r, p) => ({ layout: "h", x: cardX(lane), y: ry(r), w: CWD, h: CH, ...p });
// horizontal arrow between two lanes on row r (works left→right or right→left)
const across = (from, to, r, dy = 0) => {
  const ltr = LANE_X[from] < LANE_X[to];
  return ltr ? [[RIGHT(from) + 4, mid(r) + dy], [cardX(to) - 6, mid(r) + dy]]
             : [[cardX(from) - 4, mid(r) + dy], [RIGHT(to) + 6, mid(r) + dy]];
};
// vertical arrow within a lane from row a to row b
const down = (lane, a, b, dx = 0) => [[cardX(lane) + CWD / 2 + dx, ry(a) + CH + 3], [cardX(lane) + CWD / 2 + dx, ry(b) - 4]];

function canvas(d, { title, subtitle, you, footer }) {
  d.text(0, { x: 36, y: 66, text: title, size: 44 });
  d.text(0, { x: 38, y: 102, text: subtitle, size: 19, color: C.muted });
  d.lane(0, { vertical: true, x: LANE_X.you, y: LANE_Y, w: LW, h: LANE_H, ...you });
  d.lane(0, { vertical: true, x: LANE_X.aud, y: LANE_Y, w: LW, h: LANE_H, fill: "#fff9db", stroke: "#fcc419", logo: "auditor", label: "Auditor", sublabel: "neutral verifier: runs the PoC, keeps evidence private" });
  d.lane(0, { vertical: true, x: LANE_X.ccd, y: LANE_Y, w: LW, h: LANE_H, fill: "#e6fcf5", stroke: "#38d9a9", logo: "concordium", label: "Testnet", sublabel: "public ledger: hashes only, never exploit details" });
  d.text(0, { x: W / 2, y: 1472, text: footer, size: 17, color: C.muted, anchor: "middle" });
}
const x402Frame = (d, label) =>
  d.frame(9, { x: 18, y: ry(9) - 28, w: W - 36, h: 2 * RP + 40, color: C.orange, label, icon: "coins" });

// ------------------------------------------------------------------ DeFi team
export function teamDiagram() {
  const d = new Diagram({ id: "team-flow", width: W, height: H, title: "DeFi team journey" });
  canvas(d, {
    title: "I have a smart contract to audit",
    subtitle: "Authorize a scope → receive verified findings → retest the fix → anchor & reward on Concordium",
    you: { fill: "#e7f5ff", stroke: "#4dabf7", icon: "users", iconColor: C.link, label: "DeFi team", sublabel: "protocol owner: sets scope, triages, pays" },
    footer: "Verdicts hold only under the tested conditions  ·  rewards are human-approved, Testnet CCD  ·  Concordium stores hashes, not exploit details",
  });

  // 1 — wallet login
  d.card(1, card("you", 1, { n: 1, logo: "concordium", icon: "wallet", title: "Connect wallet", sub: ["Concordium Browser Wallet", "signs a login nonce"], link: "Connect", href: "/" }));
  d.arrow(1, { pts: across("you", "ccd", 1), color: C.teal, dashed: true, label: "account lookup", labelDy: -6 });
  d.card(1, card("ccd", 1, { icon: "id-card", iconColor: C.teal, title: "Testnet account", sub: ["your identity = CCD account", "no passwords"] }));

  // 2 — create program; Auditor pins the scope
  d.card(2, card("you", 2, { n: 2, icon: "file-plus-2", title: "Create audit program", sub: ["repo + commit, scope & rules", "run limit, reward cap"], link: "/teams/new", href: "/teams/new" }));
  d.arrow(2, { pts: across("you", "aud", 2) });
  d.card(2, card("aud", 2, { icon: "lock", title: "Scope pinned", sub: ["repo@sha256", "immutable target"] }));

  // 3 — invite agents identified by their Concordium badge
  d.card(3, card("you", 3, { n: 3, icon: "user-plus", title: "Invite agents", sub: ["by Concordium agent badge"], link: "/programs/:id", href: "/programs/demo-vault" }));
  d.arrow(3, { pts: across("you", "aud", 3), label: "invite", labelDy: -6 });
  d.card(3, card("aud", 3, { dashed: true, icon: "bot", iconColor: C.violet, title: "Researcher AI agents", sub: ["connect over MCP", "every call CIS-8 signed"] }));
  d.arrow(3, { pts: across("aud", "ccd", 3), color: C.teal, dashed: true, twoWay: true, label: "badge\nactive?", labelDy: -6 });
  d.card(3, card("ccd", 3, { icon: "badge-check", iconColor: C.teal, title: "Agent badge registry", sub: ["CIS-8004 record", "+ CIS-8 key binding"] }));

  // 4 — Foundry sandbox reproduces the submitted PoC
  d.arrow(4, { pts: down("aud", 3, 4), color: C.violet });
  d.card(4, card("aud", 4, { n: 4, icon: "container", title: "Foundry sandbox", sub: ["no network, read-only", "pinned target"], tag: "REPRODUCED", tagColor: C.red }));

  // 5 — finding inbox with private evidence
  d.arrow(5, { pts: [[cardX("aud") - 4, mid(4)], [RIGHT("you") + 34, mid(4)], [RIGHT("you") + 34, mid(5)], [RIGHT("you") + 6, mid(5)]], label: "private\nevidence", labelAt: 0.5, labelDy: 18 });
  d.card(5, card("you", 5, { n: 5, icon: "inbox", title: "Finding inbox", sub: ["claim + PoC, balance deltas", "receipt sha256, agent badge ✓"], link: "/inbox", href: "/inbox" }));

  // 6 — human triage
  d.arrow(6, { pts: down("you", 5, 6) });
  d.card(6, card("you", 6, { n: 6, icon: "gavel", title: "Human triage", sub: ["accept · duplicate · out of scope", "AI notes are advice only"], link: "/inbox", href: "/inbox" }));

  // 7 — patch and retest the same PoC
  d.arrow(7, { pts: down("you", 6, 7) });
  d.card(7, card("you", 7, { n: 7, icon: "wrench", title: "Patch & retest", sub: ["upload the fixed commit"], link: "Retest", href: "/inbox" }));
  d.arrow(7, { pts: across("you", "aud", 7) });
  d.card(7, card("aud", 7, { icon: "refresh-cw", title: "Same PoC vs patch", sub: ["under tested", "conditions"], tag: "NOT_REPRODUCED", tagColor: C.green }));

  // 8 — anchor receipt hashes on Concordium
  d.arrow(8, { pts: down("aud", 7, 8) });
  d.card(8, card("aud", 8, { n: 8, icon: "hash", title: "Anchor receipts", sub: ["hash only, ≤ 256 bytes", "no exploit text"] }));
  d.arrow(8, { pts: across("aud", "ccd", 8), color: C.teal });
  d.card(8, card("ccd", 8, { icon: "link-2", iconColor: C.teal, title: "Anchor tx", sub: ["public, timestamped", "integrity proof"], link: "CCDScan", href: "https://testnet.ccdscan.io/" }));

  // 9 — x402 reward
  x402Frame(d, "x402 reward");
  d.card(9, card("you", 9, { n: 9, accent: C.orange, icon: "hand-coins", iconColor: C.orange, title: "Approve reward", sub: ["human decision", "needs both receipts"] }));
  d.arrow(9, { pts: down("you", 9, 10), color: C.orange });
  d.card(9, card("you", 10, { icon: "wallet", iconColor: C.orange, title: "HTTP 402 → pay", sub: ["CCD amount ≤ cap", "memo = H(receipts)"] }));
  d.arrow(9, { pts: across("you", "ccd", 10), color: C.orange, label: "pay CCD", labelDy: -6 });
  d.card(9, card("ccd", 10, { icon: "coins", iconColor: C.teal, title: "CCD transfer", sub: ["with memo", "to the researcher"] }));
  d.arrow(9, { pts: [[cardX("ccd") + 60, ry(10) - 4], [cardX("ccd") + 60, mid(9)], [RIGHT("aud") + 6, mid(9)]], color: C.teal, dashed: true, label: "check\non-chain", labelAt: 0.3, labelDx: 0, labelDy: 18 });
  d.card(9, card("aud", 9, { icon: "circle-check", iconColor: C.green, title: "Verify tx", sub: ["recipient, amount,", "memo on-chain"], tag: "SETTLED", tagColor: C.green }));
  return d;
}

// ------------------------------------------------------------------ Researcher
export function researcherDiagram() {
  const d = new Diagram({ id: "researcher-flow", width: W, height: H, title: "Researcher journey" });
  canvas(d, {
    title: "I want to audit",
    subtitle: "Bring your own AI agent over MCP → prove the exploit in Auditor's sandbox → get credited & paid via x402",
    you: { fill: "#ebfbee", stroke: "#51cf66", icon: "bot", iconColor: C.green, label: "You + your agent", sublabel: "researcher: any agent, any tools" },
    footer: "Bring any agent: Auditor never runs it  ·  verdicts hold only under tested conditions  ·  payouts are human-approved, Testnet CCD",
  });

  // 1 — wallet login
  d.card(1, card("you", 1, { n: 1, logo: "concordium", icon: "wallet", title: "Connect wallet", sub: ["Concordium Browser Wallet", "signs a login nonce"], link: "Connect", href: "/" }));
  d.arrow(1, { pts: across("you", "ccd", 1), color: C.teal, dashed: true, label: "account lookup", labelDy: -6 });
  d.card(1, card("ccd", 1, { icon: "id-card", iconColor: C.teal, title: "Testnet account", sub: ["your identity = CCD account"] }));

  // 2 — on-chain agent identity
  d.card(2, card("you", 2, { n: 2, logo: "concordium", icon: "fingerprint", iconColor: C.teal, title: "Register agent", sub: ["agent card JSON + CIS-8 key", "key stays local"], link: "agent-card", href: "https://raw.githubusercontent.com/huydo2105/auditor/main/agent-card.json" }));
  d.arrow(2, { pts: across("you", "ccd", 2), color: C.teal, label: "register", labelDy: -6 });
  d.card(2, card("ccd", 2, { icon: "badge-check", iconColor: C.teal, title: "Agent badge (CIS-8004)", sub: ["on-chain agent identity", "+ agent card sha256"] }));

  // 3 — find a program
  d.arrow(3, { pts: down("you", 2, 3) });
  d.card(3, card("you", 3, { n: 3, icon: "compass", title: "Find a program", sub: ["accept invite", "read scope & rules"], link: "/opportunities", href: "/opportunities" }));

  // 4 — plug the agent into Auditor's MCP gateway (gateway spans rows 4–6)
  const GW = { layout: "h", x: cardX("aud"), y: ry(4), w: CWD, h: 2 * RP + CH };
  d.arrow(4, { pts: down("you", 3, 4) });
  d.card(4, card("you", 4, { n: 4, accent: C.violet, icon: "plug", iconColor: C.violet, title: "Plug in your agent", sub: ["Claude Code · Cursor · Codex"], pills: [{ text: "MCP: auditor" }, { text: "get_program_scope" }], link: "MCP config", href: "/submit-report" }));
  d.arrow(4, { pts: across("you", "aud", 4), color: C.violet, twoWay: true, label: "scope", labelDy: -6 });
  d.card(4, { ...GW, icon: "shield-check", iconColor: C.violet, title: "MCP / REST gateway",
    sub: ["every call signed with your", "CIS-8 key, then checked:", "· signature · nonce · 5-min expiry", "· invite · badge active", "· agent-card hash · run quota"] });
  d.arrow(4, { pts: [[RIGHT("aud") + 4, mid(5)], [cardX("ccd") + 210, mid(5)], [cardX("ccd") + 210, ry(2) + CH + 4]], color: C.teal, dashed: true, label: "badge active?", labelAt: 0.5, labelDy: -6 });

  // 5 — investigate with your own tools, off-platform
  d.arrow(5, { pts: down("you", 4, 5) });
  d.card(5, card("you", 5, { n: 5, icon: "flask-conical", title: "Investigate locally", sub: ["Slither, fuzzers,", "LLMs, manual review"], tag: "OFF-PLATFORM", tagColor: C.muted }));

  // 6 — submit through the MCP tools
  d.arrow(6, { pts: down("you", 5, 6) });
  d.card(6, card("you", 6, { n: 6, accent: C.violet, icon: "send", iconColor: C.violet, title: "Submit via MCP", sub: ["claim + PoC"], pills: [{ text: "submit_finding" }, { text: "verify_poc" }] }));
  d.arrow(6, { pts: across("you", "aud", 6), color: C.violet, label: "signed", labelDy: -6 });

  // 7 — sandbox verdict; private evidence back to you
  d.arrow(7, { pts: [[cardX("aud") + CWD / 2, ry(4) + GW.h + 3], [cardX("aud") + CWD / 2, ry(7) - 4]] });
  d.card(7, card("aud", 7, { n: 7, icon: "container", title: "Foundry sandbox", sub: ["your PoC vs", "pinned target"], tag: "REPRODUCED", tagColor: C.red }));
  d.arrow(7, { pts: across("aud", "you", 7), color: C.violet, label: "private", labelDy: -6 });
  d.card(7, card("you", 7, { icon: "receipt-text", title: "Private evidence", sub: ["verdict, deltas, receipt sha256"], pills: [{ text: "get_verification_evidence" }], link: "My findings", href: "/profile/findings" }));

  // 8 — anchor receipt + agent badge on Concordium
  d.arrow(8, { pts: down("aud", 7, 8) });
  d.card(8, card("aud", 8, { n: 8, icon: "hash", title: "Anchor receipt", sub: ["receipt hash + your", "agent badge"] }));
  d.arrow(8, { pts: across("aud", "ccd", 8), color: C.teal });
  d.card(8, card("ccd", 8, { icon: "link-2", iconColor: C.teal, title: "Anchor tx", sub: ["timestamped attribution"], link: "CCDScan", href: "https://testnet.ccdscan.io/" }));

  // 9 — x402 payout
  x402Frame(d, "x402 payout");
  d.card(9, card("you", 9, { dashed: true, icon: "users", iconColor: C.link, title: "DeFi team approves", sub: ["after triage +", "patch retest passes"] }));
  d.arrow(9, { pts: across("you", "aud", 9), color: C.orange, label: "approve", labelDy: -6 });
  d.card(9, card("aud", 9, { n: 9, accent: C.orange, icon: "scale", iconColor: C.orange, title: "Reward gate", sub: ["HTTP 402 terms", "needs both receipts"] }));
  d.arrow(9, { pts: [[RIGHT("aud") + 4, mid(9)], [cardX("ccd") + 210, mid(9)], [cardX("ccd") + 210, ry(10) - 4]], color: C.orange, label: "x402", labelAt: 0.3, labelDy: -6 });
  d.card(9, card("ccd", 10, { icon: "coins", iconColor: C.teal, title: "CCD transfer", sub: ["memo = H(receipts)", "to your address"] }));
  d.arrow(9, { pts: across("ccd", "you", 10), color: C.teal, dashed: true, label: "verified on-chain", labelDy: -6 });
  d.card(9, card("you", 10, { icon: "trophy", iconColor: C.green, title: "Paid", sub: ["credited on", "the leaderboard"], tag: "SETTLED", tagColor: C.green, link: "/leaderboard", href: "/leaderboard" }));
  return d;
}
