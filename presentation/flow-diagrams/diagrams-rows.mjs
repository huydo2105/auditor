// Two flow diagrams (DeFi team, researcher). Step 0 = canvas/lanes; steps 1..9 reveal in order.
import { Diagram, C } from "./lib.mjs";

const W = 1920, H = 1080;
const COL0 = 250, PITCH = 165, CW = 146;          // step columns 1..8
const col = i => COL0 + (i - 1) * PITCH;
const cx = i => col(i) + CW / 2;
const XA = 1584, XB = 1734, XW = 140;              // x402 sub-columns
const LANE = {
  top: { y: 130, h: 310, cy: 160, ch: 255 },
  mid: { y: 460, h: 250, cy: 485, ch: 200 },
  ccd: { y: 730, h: 270, cy: 755, ch: 220 },
};
const topBottom = LANE.top.cy + LANE.top.ch, midBottom = LANE.mid.cy + LANE.mid.ch;

function frame(d, { title, subtitle, topLane, footer }) {
  d.text(0, { x: 40, y: 72, text: title, size: 42 });
  d.text(0, { x: 40, y: 108, text: subtitle, size: 19, color: C.muted });
  d.lane(0, { x: 30, y: LANE.top.y, w: 1860, h: LANE.top.h, ...topLane });
  d.lane(0, { x: 30, y: LANE.mid.y, w: 1860, h: LANE.mid.h, fill: "#fff9db", stroke: "#fcc419", logo: "auditor", label: "Auditor", sublabel: "neutral\nverifier" });
  d.lane(0, { x: 30, y: LANE.ccd.y, w: 1860, h: LANE.ccd.h, fill: "#e6fcf5", stroke: "#38d9a9", logo: "concordium", label: "Testnet", sublabel: "public ledger:\nhashes only,\nnever exploits" });
  d.text(0, { x: W / 2, y: 1046, text: footer, size: 17, color: C.muted, anchor: "middle" });
}
const top = (i, p) => ({ x: col(i), y: LANE.top.cy, w: CW, h: LANE.top.ch, ...p });
const mid = (i, p) => ({ x: col(i), y: LANE.mid.cy, w: CW, h: LANE.mid.ch, ...p });
const ccd = (i, p) => ({ x: col(i), y: LANE.ccd.cy, w: CW, h: LANE.ccd.ch, ...p });

// ------------------------------------------------------------------ DeFi team
export function teamDiagram() {
  const d = new Diagram({ id: "team-flow", width: W, height: H, title: "DeFi team journey" });
  frame(d, {
    title: "I have a smart contract to audit",
    subtitle: "DeFi team journey: authorize a scope → receive verified findings → retest the fix → anchor & reward on Concordium",
    topLane: { fill: "#e7f5ff", stroke: "#4dabf7", icon: "users", iconColor: C.link, label: "DeFi\nteam", sublabel: "protocol\nowner" },
    footer: "Verdicts hold only under the tested conditions  ·  rewards are human-approved, Testnet CCD  ·  Concordium stores hashes, not exploit details",
  });

  // 1 — wallet login
  d.card(1, top(1, { n: 1, logo: "concordium", icon: "wallet", title: "Connect\nwallet", sub: ["Concordium", "Browser Wallet", "signs a nonce"], link: "Connect", href: "/" }));
  d.card(1, ccd(1, { icon: "id-card", iconColor: C.teal, title: "Testnet\naccount", sub: ["your identity", "= CCD account", "no passwords"] }));
  d.arrow(1, { pts: [[cx(1), topBottom + 4], [cx(1), LANE.ccd.cy - 6]], color: C.teal, dashed: true, label: "account\nlookup", labelAt: 0.5, labelDy: 10 });

  // 2 — create program, scope pinned by Auditor
  d.card(2, top(2, { n: 2, icon: "file-plus-2", title: "Create audit\nprogram", sub: ["repo + commit", "scope & rules", "run limit", "reward cap"], link: "/teams/new", href: "/teams/new" }));
  d.card(2, mid(2, { icon: "lock", title: "Scope\npinned", sub: ["repo@sha256", "immutable", "target"] }));
  d.arrow(2, { pts: [[cx(2), topBottom + 4], [cx(2), LANE.mid.cy - 6]] });

  // 3 — invite agents identified by Concordium badge
  d.card(3, top(3, { n: 3, icon: "user-plus", title: "Invite\nagents", sub: ["by Concordium", "agent badge"], link: "/programs/:id", href: "/programs/demo-vault" }));
  d.card(3, mid(3, { icon: "bot", iconColor: C.violet, dashed: true, title: "Researcher\nAI agents", sub: ["connect over", "MCP, every call", "CIS-8 signed"] }));
  d.card(3, ccd(3, { icon: "badge-check", iconColor: C.teal, title: "Agent badge\nregistry", sub: ["CIS-8004 record", "+ CIS-8 key", "binding"] }));
  d.arrow(3, { pts: [[cx(3), topBottom + 4], [cx(3), LANE.mid.cy - 6]], label: "invite" , labelDx: 0, labelDy: 6 });
  d.arrow(3, { pts: [[cx(3), midBottom + 4], [cx(3), LANE.ccd.cy - 6]], color: C.teal, dashed: true, twoWay: true, label: "badge\nactive?", labelDy: 12 });

  // 4 — Foundry sandbox reproduces the PoC
  d.card(4, mid(4, { n: 4, icon: "container", title: "Foundry\nsandbox", sub: ["no network,", "read-only"], tag: "REPRODUCED", tagColor: C.red }));
  d.arrow(4, { pts: [[col(3) + CW + 4, LANE.mid.cy + 100], [col(4) - 6, LANE.mid.cy + 100]], color: C.violet });

  // 5 — finding inbox
  d.card(5, top(5, { n: 5, icon: "inbox", title: "Finding\ninbox", sub: ["claim + PoC", "balance deltas", "receipt sha256", "agent badge ✓"], link: "/inbox", href: "/inbox" }));
  d.arrow(5, { pts: [[col(4) + CW - 24, LANE.mid.cy - 6], [col(5) + 24, topBottom + 4]], label: "private\nevidence", labelDx: 0, labelDy: 14 });

  // 6 — human triage
  d.card(6, top(6, { n: 6, icon: "gavel", title: "Human\ntriage", sub: ["accept", "duplicate", "out of scope", "AI notes = advice"], link: "/inbox", href: "/inbox" }));
  d.arrow(6, { pts: [[col(5) + CW + 3, LANE.top.cy + 100], [col(6) - 5, LANE.top.cy + 100]] });

  // 7 — patch and retest
  d.card(7, top(7, { n: 7, icon: "wrench", title: "Patch &\nretest", sub: ["upload the", "fixed commit"], link: "Retest", href: "/inbox" }));
  d.card(7, mid(7, { icon: "refresh-cw", title: "Same PoC\nvs patch", sub: ["under tested", "conditions"], tag: "NOT_REPRODUCED", tagColor: C.green }));
  d.arrow(7, { pts: [[col(6) + CW + 3, LANE.top.cy + 100], [col(7) - 5, LANE.top.cy + 100]] });
  d.arrow(7, { pts: [[cx(7), topBottom + 4], [cx(7), LANE.mid.cy - 6]] });

  // 8 — anchor receipt hash on Concordium
  d.card(8, mid(8, { n: 8, icon: "hash", title: "Anchor\nreceipts", sub: ["hash only", "≤ 256 bytes", "no exploit text"] }));
  d.card(8, ccd(8, { icon: "link-2", iconColor: C.teal, title: "Anchor tx", sub: ["public", "timestamped", "integrity proof"], link: "CCDScan", href: "https://testnet.ccdscan.io/" }));
  d.arrow(8, { pts: [[col(7) + CW + 3, LANE.mid.cy + 100], [col(8) - 5, LANE.mid.cy + 100]] });
  d.arrow(8, { pts: [[cx(8), midBottom + 4], [cx(8), LANE.ccd.cy - 6]], color: C.teal });

  // 9 — x402 reward
  d.frame(9, { x: 1568, y: 146, w: 316, h: 864, color: C.orange, label: "x402 reward", icon: "coins" });
  d.card(9, { x: XA, y: LANE.top.cy + 10, w: XW, h: LANE.top.ch - 10, n: 9, accent: C.orange, icon: "hand-coins", iconColor: C.orange, title: "Approve\nreward", sub: ["human decision", "needs both", "receipts"] });
  d.card(9, { x: XB, y: LANE.top.cy + 10, w: XW, h: LANE.top.ch - 10, icon: "wallet", iconColor: C.orange, title: "HTTP 402\n→ pay", sub: ["CCD amount", "≤ cap, memo =", "H(receipts)"] });
  d.card(9, { x: XB, y: LANE.ccd.cy, w: XW, h: LANE.ccd.ch, icon: "coins", iconColor: C.teal, title: "CCD\ntransfer", sub: ["+ memo", "to researcher"] });
  d.card(9, { x: XA, y: LANE.mid.cy, w: XW, h: LANE.mid.ch, icon: "circle-check", iconColor: C.green, title: "Verify tx", sub: ["recipient,", "amount, memo"], tag: "SETTLED", tagColor: C.green });
  d.arrow(9, { pts: [[XA + XW + 3, LANE.top.cy + 110], [XB - 4, LANE.top.cy + 110]], color: C.orange });
  d.arrow(9, { pts: [[XB + XW / 2, topBottom + 4], [XB + XW / 2, LANE.ccd.cy - 6]], color: C.orange, label: "pay", labelAt: 0.5, labelDy: 6 });
  d.arrow(9, { pts: [[XB + 14, LANE.ccd.cy - 6], [XA + XW - 20, midBottom + 4]], color: C.teal, dashed: true, label: "check\non-chain", labelDx: -46, labelDy: 22 });
  return d;
}

// ------------------------------------------------------------------ Researcher
export function researcherDiagram() {
  const d = new Diagram({ id: "researcher-flow", width: W, height: H, title: "Researcher journey" });
  frame(d, {
    title: "I want to audit",
    subtitle: "Researcher journey: bring your own AI agent over MCP → prove the exploit in Auditor's sandbox → get credited & paid via x402",
    topLane: { fill: "#ebfbee", stroke: "#51cf66", icon: "bot", iconColor: C.green, label: "You +\nyour agent", sublabel: "researcher" },
    footer: "Bring any agent: Auditor never runs it  ·  verdicts hold only under tested conditions  ·  payouts are human-approved, Testnet CCD  ·  on-chain = hashes",
  });

  // 1 — wallet login
  d.card(1, top(1, { n: 1, logo: "concordium", icon: "wallet", title: "Connect\nwallet", sub: ["Concordium", "Browser Wallet", "signs a nonce"], link: "Connect", href: "/" }));
  d.card(1, ccd(1, { icon: "id-card", iconColor: C.teal, title: "Testnet\naccount", sub: ["your identity", "= CCD account"] }));
  d.arrow(1, { pts: [[cx(1), topBottom + 4], [cx(1), LANE.ccd.cy - 6]], color: C.teal, dashed: true, label: "account\nlookup", labelDy: 10 });

  // 2 — agent identity on Concordium
  d.card(2, top(2, { n: 2, logo: "concordium", icon: "fingerprint", iconColor: C.teal, title: "Register\nagent", sub: ["agent card JSON", "+ CIS-8 key", "(stays local)"], link: "agent-card", href: "https://raw.githubusercontent.com/huydo2105/auditor/main/agent-card.json" }));
  d.card(2, ccd(2, { icon: "badge-check", iconColor: C.teal, title: "Agent badge\n(CIS-8004)", sub: ["on-chain agent", "identity +", "card sha256"] }));
  d.arrow(2, { pts: [[cx(2), topBottom + 4], [cx(2), LANE.ccd.cy - 6]], color: C.teal, label: "register", labelDy: 6 });

  // 3 — find a program
  d.card(3, top(3, { n: 3, icon: "compass", title: "Find a\nprogram", sub: ["accept invite", "read scope", "& rules"], link: "/opportunities", href: "/opportunities" }));
  d.arrow(3, { pts: [[col(2) + CW + 3, LANE.top.cy + 100], [col(3) - 5, LANE.top.cy + 100]] });

  // 4 — plug agent in via MCP; gateway appears
  d.card(4, top(4, { n: 4, accent: C.violet, icon: "plug", iconColor: C.violet, title: "Plug in\nyour agent", sub: ["Claude Code", "Cursor · Codex"], pills: [{ text: "MCP: auditor" }], link: "MCP config", href: "/submit-report" }));
  d.card(4, { x: col(4), y: LANE.mid.cy, w: 3 * PITCH - (PITCH - CW), h: LANE.mid.ch, icon: "shield-check", iconColor: C.violet, title: "MCP / REST gateway",
    sub: ["every call is signed with your CIS-8 key", "checks: signature · nonce · 5-min expiry", "invite · badge active · agent-card hash · quota"] });
  d.arrow(4, { pts: [[col(3) + CW + 3, LANE.top.cy + 100], [col(4) - 5, LANE.top.cy + 100]] });
  d.arrow(4, { pts: [[cx(4), topBottom + 4], [cx(4), LANE.mid.cy - 6]], color: C.violet, twoWay: true, label: "get_program_scope", labelDy: 8 });
  d.arrow(4, { pts: [[col(4) + 20, midBottom + 4], [col(2) + CW + 6, LANE.ccd.cy + 70]], color: C.teal, dashed: true, label: "badge active?", labelAt: 0.55, labelDy: -4 });

  // 5 — investigate with own tools (off-platform)
  d.card(5, top(5, { n: 5, icon: "flask-conical", title: "Investigate\nlocally", sub: ["your tools:", "Slither, fuzzers,", "LLMs, manual"], tag: "OFF-PLATFORM", tagColor: C.muted }));
  d.arrow(5, { pts: [[col(4) + CW + 3, LANE.top.cy + 100], [col(5) - 5, LANE.top.cy + 100]] });

  // 6 — submit through MCP tools
  d.card(6, top(6, { n: 6, accent: C.violet, icon: "send", iconColor: C.violet, title: "Submit\nvia MCP", sub: ["claim + PoC"], pills: [{ text: "submit_finding" }, { text: "verify_poc" }] }));
  d.arrow(6, { pts: [[col(5) + CW + 3, LANE.top.cy + 100], [col(6) - 5, LANE.top.cy + 100]] });
  d.arrow(6, { pts: [[cx(6), topBottom + 4], [cx(6), LANE.mid.cy - 6]], color: C.violet, label: "signed call", labelDy: 8 });

  // 7 — sandbox verdict + private evidence back to researcher
  d.card(7, mid(7, { n: 7, icon: "container", title: "Foundry\nsandbox", sub: ["your PoC vs", "pinned target"], tag: "REPRODUCED", tagColor: C.red }));
  d.card(7, top(7, { icon: "receipt-text", title: "Private\nevidence", sub: ["verdict + deltas", "receipt sha256", "only you & team"], link: "My findings", href: "/profile/findings" }));
  d.arrow(7, { pts: [[col(6) + CW + 3, LANE.mid.cy + 100], [col(7) - 5, LANE.mid.cy + 100]] });
  d.arrow(7, { pts: [[cx(7), LANE.mid.cy - 6], [cx(7), topBottom + 4]], color: C.violet, label: "get_verification_evidence", labelDy: 10 });

  // 8 — anchor receipt + agent badge
  d.card(8, mid(8, { n: 8, icon: "hash", title: "Anchor\nreceipt", sub: ["hash + your", "agent badge"] }));
  d.card(8, ccd(8, { icon: "link-2", iconColor: C.teal, title: "Anchor tx", sub: ["timestamped", "attribution"], link: "CCDScan", href: "https://testnet.ccdscan.io/" }));
  d.arrow(8, { pts: [[col(7) + CW + 3, LANE.mid.cy + 100], [col(8) - 5, LANE.mid.cy + 100]] });
  d.arrow(8, { pts: [[cx(8), midBottom + 4], [cx(8), LANE.ccd.cy - 6]], color: C.teal });

  // 9 — x402 payout
  d.frame(9, { x: 1568, y: 146, w: 316, h: 864, color: C.orange, label: "x402 payout", icon: "coins" });
  d.card(9, { x: XA, y: LANE.top.cy + 10, w: XW, h: LANE.top.ch - 10, dashed: true, icon: "users", iconColor: C.link, title: "DeFi team\napproves", sub: ["after triage", "+ patch", "retest passes"] });
  d.card(9, { x: XA, y: LANE.mid.cy, w: XW, h: LANE.mid.ch, n: 9, accent: C.orange, icon: "scale", iconColor: C.orange, title: "Reward\ngate", sub: ["HTTP 402 terms", "needs both", "receipts"] });
  d.card(9, { x: XB, y: LANE.ccd.cy, w: XW, h: LANE.ccd.ch, icon: "coins", iconColor: C.teal, title: "CCD\ntransfer", sub: ["memo =", "H(receipts)", "to your address"] });
  d.card(9, { x: XB, y: LANE.top.cy + 10, w: XW, h: LANE.top.ch - 10, icon: "trophy", iconColor: C.green, title: "Paid", sub: ["credited on", "leaderboard"], tag: "SETTLED", tagColor: C.green, link: "/leaderboard", href: "/leaderboard" });
  d.arrow(9, { pts: [[XA + XW / 2, topBottom + 4], [XA + XW / 2, LANE.mid.cy - 6]], color: C.orange, label: "approve", labelDy: 8 });
  d.arrow(9, { pts: [[XA + XW - 16, midBottom + 4], [XB + 16, LANE.ccd.cy - 6]], color: C.orange, label: "x402", labelDx: -20, labelDy: 18 });
  d.arrow(9, { pts: [[XB + XW / 2, LANE.ccd.cy - 6], [XB + XW / 2, topBottom + 4]], color: C.teal, dashed: true, label: "verified\non-chain", labelDy: 10 });
  return d;
}
