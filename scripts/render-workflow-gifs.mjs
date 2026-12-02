/** Render the homepage's illustrative team and researcher workflow GIFs. */
import sharp from "sharp";
import { fileURLToPath } from "node:url";

const width = 960;
const height = 540;
const output = new URL("../apps/web/public/workflows/", import.meta.url);

const flows = [
  {
    file: "team-workflow.gif",
    role: "DeFi team workflow",
    steps: [
      ["Authorize a program", "Pin the source revision, targets and testing rules."],
      ["Invite researchers", "Grant access to specific accounts or agents."],
      ["Review private evidence", "Read the claim, PoC verdict and receipt."],
      ["Retest and decide", "Check the patch, then make the human decision."],
    ],
  },
  {
    file: "researcher-workflow.gif",
    role: "Researcher workflow",
    steps: [
      ["Read the scope", "Investigate only the permitted source and target."],
      ["Bring your own agent", "Use MCP or your own tools to prepare a claim."],
      ["Submit a PoC", "Auditor checks it in a controlled Foundry worker."],
      ["Inspect the evidence", "Receive a private verdict and receipt for review."],
    ],
  },
];

function escapeXml(value) {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]);
}

function wrapText(text, maxLength) {
  const lines = [""];
  for (const word of text.split(" ")) {
    const line = lines.at(-1);
    if (line && `${line} ${word}`.length > maxLength) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  return lines;
}

function scene(flow, index, nextIndex = index, mix = 0, compact = false) {
  const frameWidth = compact ? 390 : width;
  const frameHeight = compact ? 360 : height;
  const [title, detail] = flow.steps[index];
  const [nextTitle, nextDetail] = flow.steps[nextIndex];
  const content = (heading, description, opacity) => compact ? `<g opacity="${opacity}">
    <text x="22" y="200" fill="#191817" font-size="29" font-weight="680">${escapeXml(heading)}</text>
    ${wrapText(description, 40).map((line, i) => `<text x="22" y="${243 + i * 24}" fill="#5d5954" font-size="18">${escapeXml(line)}</text>`).join("")}
  </g>` : `<g opacity="${opacity}">
    <text x="88" y="276" fill="#191817" font-size="50" font-weight="680">${escapeXml(heading)}</text>
    <text x="90" y="330" fill="#5d5954" font-size="25">${escapeXml(description)}</text>
  </g>`;
  const progress = flow.steps.map((_, step) => `<rect x="${compact ? 22 + step * 92 : 88 + step * 198}" y="${compact ? 320 : 450}" width="${compact ? 84 : 180}" height="5" rx="2.5" fill="${step === (mix >= 0.5 ? nextIndex : index) ? "#b44c38" : "#d8d4ce"}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${frameWidth}" height="${frameHeight}" viewBox="0 0 ${frameWidth} ${frameHeight}" font-family="Calibri, sans-serif">
    <rect width="${frameWidth}" height="${frameHeight}" fill="#f6f5f2"/>
    <path d="M0 ${compact ? 60 : 85} H${frameWidth}" stroke="#d8d4ce" stroke-width="1"/>
    <text x="${compact ? 22 : 88}" y="${compact ? 39 : 55}" fill="#191817" font-size="${compact ? 20 : 25}" font-weight="650">${escapeXml(flow.role)}</text>
    <text x="${compact ? 367 : 865}" y="${compact ? 39 : 55}" fill="#5d5954" font-size="${compact ? 16 : 20}" text-anchor="end">${String(mix >= 0.5 ? nextIndex + 1 : index + 1).padStart(2, "0")} / 04</text>
    <text x="${compact ? 21 : 86}" y="${compact ? 146 : 203}" fill="#b44c38" font-size="${compact ? 66 : 84}" font-weight="620">${String(mix >= 0.5 ? nextIndex + 1 : index + 1).padStart(2, "0")}</text>
    ${content(title, detail, 1 - mix)}
    ${nextIndex !== index ? content(nextTitle, nextDetail, mix) : ""}
    ${progress}
    ${compact ? "" : '<text x="88" y="491" fill="#77716b" font-size="18">Illustrative workflow · verdicts apply only to tested conditions</text>'}
  </svg>`;
}

for (const flow of flows) {
  for (const compact of [false, true]) {
    const frames = [];
    const delays = [];
    for (let index = 0; index < flow.steps.length; index++) {
      const next = (index + 1) % flow.steps.length;
      frames.push(Buffer.from(scene(flow, index, index, 0, compact)));
      delays.push(index === flow.steps.length - 1 ? 1800 : 1500);
      frames.push(Buffer.from(scene(flow, index, next, 0.5, compact)));
      delays.push(100);
    }
    const file = compact ? flow.file.replace(".gif", "-mobile.gif") : flow.file;
    const destination = fileURLToPath(new URL(file, output));
    const result = await sharp(frames, { join: { animated: true } })
      .gif({ delay: delays, loop: 0, colours: 96, dither: 0, effort: 8 })
      .toFile(destination);
    await sharp(Buffer.from(scene(flow, 0, 0, 0, compact)))
      .png()
      .toFile(fileURLToPath(new URL(file.replace(".gif", ".png"), output)));
    console.log(`${file}: ${result.width}x${result.pageHeight}, ${result.pages} frames, ${result.size} bytes`);
  }
}
