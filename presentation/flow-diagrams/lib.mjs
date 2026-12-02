// Shared drawing engine: one spec -> hand-drawn SVG (roughjs) + editable .excalidraw JSON.
// Every element carries a `step` so the GIF can reveal the diagram progressively later.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import rough from "roughjs/bundled/rough.esm.js";

const HERE = new URL(".", import.meta.url);
const asset = p => new URL(`assets/${p}`, HERE);
const b64 = p => readFileSync(p).toString("base64");

export const C = {
  ink: "#1e1e1e",
  muted: "#495057",
  brand: "#a84532",
  link: "#1971c2",
  red: "#e03131",
  green: "#2f9e44",
  violet: "#6741d9",
  orange: "#e8590c",
  teal: "#0c8599",
  white: "#ffffff",
};

const FONT_HAND = "Excalifont, Virgil, 'Comic Sans MS', cursive";
const FONT_MONO = "'Cascadia Code', Consolas, monospace";

// ---------- icons & logos ----------
const iconCache = new Map();
function iconInner(name) {
  if (!iconCache.has(name)) {
    const raw = readFileSync(asset(`icons/${name}.svg`), "utf8");
    const inner = raw.replace(/<!--[\s\S]*?-->/g, "").replace(/<svg[\s\S]*?>/, "").replace(/<\/svg>\s*$/, "").trim();
    iconCache.set(name, inner);
  }
  return iconCache.get(name);
}
function iconSvgFile(name, color) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconInner(name)}</svg>`;
}
export const LOGOS = {
  concordium: { file: asset("concordium-logo.svg"), w: 607, h: 76 },
  auditor: { file: new URL("../../apps/web/public/brand/auditor-mark.svg", HERE), w: 96, h: 96 },
};
const logoDataUrl = key => `data:image/svg+xml;base64,${b64(LOGOS[key].file)}`;

// ---------- diagram builder ----------
export class Diagram {
  constructor({ id, width, height, title, subtitle }) {
    Object.assign(this, { id, width, height, title, subtitle });
    this.items = [];
    this.seed = 7;
  }
  add(kind, step, props) { this.items.push({ kind, step, ...props, seed: this.seed++ }); return this; }

  lane(step, { x, y, w, h, fill, stroke, label, sublabel, icon, logo, iconColor, vertical }) {
    return this.add("lane", step, { x, y, w, h, fill, stroke, label, sublabel, icon, logo, iconColor, vertical });
  }
  // A numbered step card: icon + title + sub lines + optional link and verdict tag.
  card(step, { x, y, w, h, n, icon, iconColor = C.ink, title, sub = [], link, href, tag, tagColor,
               fill = C.white, dashed = false, accent = C.brand, logo, pills, layout }) {
    return this.add("card", step, { x, y, w, h, n, icon, iconColor, title, sub, link, href, tag, tagColor,
                                    fill, dashed, accent, logo, pills, layout });
  }
  arrow(step, { pts, label, color = C.ink, dashed = false, labelAt = 0.5, labelDx = 0, labelDy = -8, twoWay = false }) {
    return this.add("arrow", step, { pts, label, color, dashed, labelAt, labelDx, labelDy, twoWay });
  }
  text(step, { x, y, text, size = 16, color = C.ink, font = "hand", anchor = "start", weight = 400 }) {
    return this.add("text", step, { x, y, text, size, color, font, anchor, weight });
  }
  pill(step, { x, y, w, h = 26, text, color = C.violet, fill, font = "mono", size = 13 }) {
    return this.add("pill", step, { x, y, w, h, text, color, fill, font, size });
  }
  logo(step, { x, y, w, key }) { return this.add("logo", step, { x, y, w, key }); }
  frame(step, { x, y, w, h, color, label, icon }) { return this.add("frame", step, { x, y, w, h, color, label, icon }); }
  get maxStep() { return Math.max(...this.items.map(i => i.step)); }
}

// ---------- SVG rendering ----------
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function roundedRectPath(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  return `M${x + r} ${y} L${x + w - r} ${y} Q${x + w} ${y} ${x + w} ${y + r} L${x + w} ${y + h - r} Q${x + w} ${y + h} ${x + w - r} ${y + h} L${x + r} ${y + h} Q${x} ${y + h} ${x} ${y + h - r} L${x} ${y + r} Q${x} ${y} ${x + r} ${y} Z`;
}

function roughPaths(gen, drawable) {
  return gen.toPaths(drawable).map(p =>
    `<path d="${p.d}" stroke="${p.stroke}" stroke-width="${p.strokeWidth}" fill="${p.fill || "none"}"${p.stroke !== "none" && drawable.options.strokeLineDash ? ` stroke-dasharray="${drawable.options.strokeLineDash.join(" ")}"` : ""} stroke-linecap="round" stroke-linejoin="round"/>`
  ).join("");
}

function textBlock({ x, y, lines, size, color, font, anchor = "middle", lh = 1.22, weight = 400 }) {
  const fam = font === "mono" ? FONT_MONO : font === "sans" ? "'Segoe UI', Inter, sans-serif" : FONT_HAND;
  const spans = lines.map((l, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : size * lh}">${esc(l)}</tspan>`).join("");
  return `<text x="${x}" y="${y}" font-family="${fam}" font-size="${size}" fill="${color}" text-anchor="${anchor}" font-weight="${weight}">${spans}</text>`;
}

function iconAt(name, cx, cy, size, color) {
  const s = size / 24;
  return `<g transform="translate(${cx - size / 2} ${cy - size / 2}) scale(${s})" fill="none" stroke="${color}" stroke-width="${2 / Math.max(s, 1) * 1.15}" stroke-linecap="round" stroke-linejoin="round">${iconInner(name)}</g>`;
}

const oneLine = t => String(t).split("\n").join(" ");

// Column-lane header: [logo|icon] Label   / sublabel underneath.
function laneHeader(it) {
  const lx = it.x + 24, ty = it.y + 46;
  let s = "", tx = lx;
  if (it.logo === "concordium") {
    const w = 172, h = w * LOGOS.concordium.h / LOGOS.concordium.w;
    s += `<image href="${logoDataUrl("concordium")}" x="${lx}" y="${ty - h + 1}" width="${w}" height="${h}"/>`;
    tx = lx + w + 12;
  } else if (it.logo === "auditor") {
    s += `<image href="${logoDataUrl("auditor")}" x="${lx}" y="${ty - 30}" width="38" height="38"/>`;
    tx = lx + 48;
  } else if (it.icon) {
    s += iconAt(it.icon, lx + 17, ty - 10, 32, it.iconColor || C.ink);
    tx = lx + 46;
  }
  s += textBlock({ x: tx, y: ty, lines: [oneLine(it.label)], size: 28, color: C.ink, font: "hand", anchor: "start" });
  if (it.sublabel) s += textBlock({ x: lx, y: ty + 28, lines: [oneLine(it.sublabel)], size: 16, color: C.muted, font: "hand", anchor: "start" });
  return s;
}

// Horizontal card: icon | title + sub (+ pills) | logo / tag / link on the right.
function hCard(gen, it, o) {
  const { x, y, w, h } = it;
  let s = roughPaths(gen, gen.path(roundedRectPath(x, y, w, h, 16), { ...o, fill: it.fill, fillStyle: "solid", strokeLineDash: it.dashed ? [8, 7] : undefined, stroke: it.dashed ? C.muted : C.ink }));
  if (it.icon) s += iconAt(it.icon, x + 44, y + h / 2, 38, it.iconColor);
  const tx = x + 80;
  const sub = it.sub ?? [];
  const totalH = 24 + sub.length * 20 + (it.pills ? 32 : 0);
  let by = y + (h - totalH) / 2 + 20;
  if (it.title) { s += textBlock({ x: tx, y: by, lines: [oneLine(it.title)], size: 25, color: C.ink, font: "hand", anchor: "start" }); by += 24; }
  if (sub.length) { s += textBlock({ x: tx, y: by, lines: sub, size: 16.5, color: C.muted, font: "hand", anchor: "start", lh: 1.2 }); by += sub.length * 20; }
  if (it.pills) {
    let px = tx;
    for (const p of it.pills) {
      const pw = p.text.length * 7.9 + 20;
      s += roughPaths(gen, gen.path(roundedRectPath(px, by - 6, pw, 25, 12), { ...o, roughness: 0.5, stroke: p.color || C.violet, fill: p.fill || "#f3f0ff", fillStyle: "solid", strokeWidth: 1.2 }));
      s += textBlock({ x: px + pw / 2, y: by + 11, lines: [p.text], size: 13, color: p.color || C.violet, font: "mono" });
      px += pw + 8;
    }
  }
  const rx = x + w - 14;
  if (it.logo) {
    const lw = 92, lh = lw * LOGOS[it.logo].h / LOGOS[it.logo].w;
    s += `<image href="${logoDataUrl(it.logo)}" x="${rx - lw}" y="${y + h - 14 - lh}" width="${lw}" height="${lh}"/>`;
  }
  if (it.tag) {
    const tw = it.tag.length * 8.4 + 22, ty = y + h - 37;
    s += roughPaths(gen, gen.path(roundedRectPath(rx - tw, ty, tw, 25, 12), { ...o, roughness: 0.4, stroke: it.tagColor, fill: it.tagColor, fillStyle: "solid", strokeWidth: 1 }));
    s += textBlock({ x: rx - tw / 2, y: ty + 17.5, lines: [it.tag], size: 13.5, color: C.white, font: "mono", weight: 700 });
  }
  if (it.link) {
    // link "tab" straddling the top-right border of the card
    const label = `${it.link} ↗`, pw = label.length * 8 + 18;
    s += roughPaths(gen, gen.path(roundedRectPath(rx - pw, y - 13, pw, 26, 13), { ...o, roughness: 0.4, stroke: C.link, fill: "#e7f5ff", fillStyle: "solid", strokeWidth: 1.2 }));
    s += textBlock({ x: rx - pw / 2, y: y + 5, lines: [label], size: 13.5, color: C.link, font: "mono" });
  }
  if (it.n !== undefined) {
    s += roughPaths(gen, gen.circle(x + 2, y + 2, 34, { ...o, fill: it.accent, fillStyle: "solid", stroke: it.accent, roughness: 0.6 }));
    s += textBlock({ x: x + 2, y: y + 10, lines: [String(it.n)], size: 22, color: C.white, font: "hand" });
  }
  return it.href ? `<a href="${esc(it.href)}" target="_top">${s}</a>` : s;
}

function renderItem(gen, it) {
  const o = { seed: it.seed, roughness: 1.1, bowing: 0.8, strokeWidth: 1.7, stroke: C.ink };
  switch (it.kind) {
    case "lane": {
      let s = roughPaths(gen, gen.path(roundedRectPath(it.x, it.y, it.w, it.h, 22), { ...o, roughness: 0.8, stroke: it.stroke, fill: it.fill, fillStyle: "solid", strokeWidth: 1.4 }));
      if (it.vertical) return s + laneHeader(it);
      const lx = it.x + 26;
      if (it.logo === "concordium") {
        const w = 150, h = w * LOGOS.concordium.h / LOGOS.concordium.w;
        s += `<image href="${logoDataUrl("concordium")}" x="${lx}" y="${it.y + 30}" width="${w}" height="${h}"/>`;
      } else if (it.logo === "auditor") {
        s += `<image href="${logoDataUrl("auditor")}" x="${lx}" y="${it.y + 22}" width="44" height="44"/>`;
      } else if (it.icon) {
        s += iconAt(it.icon, lx + 20, it.y + 44, 36, it.iconColor || C.ink);
      }
      const labelY = it.logo === "concordium" ? it.y + 82 : it.y + 100;
      if (it.label) s += textBlock({ x: lx, y: labelY, lines: it.label.split("\n"), size: 26, color: C.ink, font: "hand", anchor: "start" });
      if (it.sublabel) s += textBlock({ x: lx, y: labelY + 26 * it.label.split("\n").length + 6, lines: it.sublabel.split("\n"), size: 15, color: C.muted, font: "hand", anchor: "start" });
      return s;
    }
    case "card": {
      if (it.layout === "h") return hCard(gen, it, o);
      const { x, y, w, h } = it;
      let s = roughPaths(gen, gen.path(roundedRectPath(x, y, w, h, 16), { ...o, fill: it.fill, fillStyle: "solid", strokeLineDash: it.dashed ? [8, 7] : undefined, stroke: it.dashed ? C.muted : C.ink }));
      const cx = x + w / 2;
      let cy = y + 16;
      if (it.n !== undefined) {
        s += roughPaths(gen, gen.circle(x + 4, y + 4, 34, { ...o, fill: it.accent, fillStyle: "solid", stroke: it.accent, roughness: 0.6 }));
        s += textBlock({ x: x + 4, y: y + 12, lines: [String(it.n)], size: 22, color: C.white, font: "hand" });
      }
      if (it.logo) {
        const lw = Math.min(w - 40, 110), lh = lw * LOGOS[it.logo].h / LOGOS[it.logo].w;
        s += `<image href="${logoDataUrl(it.logo)}" x="${cx - lw / 2}" y="${cy + 2}" width="${lw}" height="${lh}"/>`;
        cy += lh + 10;
        if (it.icon) { s += iconAt(it.icon, cx, cy + 16, 30, it.iconColor); cy += 36; }
      } else if (it.icon) {
        s += iconAt(it.icon, cx, cy + 22, 40, it.iconColor);
        cy += 50;
      }
      const titleLines = it.title ? it.title.split("\n") : [];
      if (titleLines.length) {
        s += textBlock({ x: cx, y: cy + 22, lines: titleLines, size: 22, color: C.ink, font: "hand" });
        cy += 22 + (titleLines.length - 1) * 22 * 1.15 + 8;
      }
      if (it.sub.length) {
        s += textBlock({ x: cx, y: cy + 16, lines: it.sub, size: 15, color: C.muted, font: "hand", lh: 1.25 });
        cy += 16 + (it.sub.length - 1) * 15 * 1.25 + 6;
      }
      if (it.pills) {
        for (const p of it.pills) {
          const pw = w - 20;
          s += roughPaths(gen, gen.path(roundedRectPath(x + 10, cy + 6, pw, 24, 12), { ...o, roughness: 0.5, stroke: p.color || C.violet, fill: p.fill || "#f3f0ff", fillStyle: "solid", strokeWidth: 1.2 }));
          s += textBlock({ x: cx, y: cy + 23, lines: [p.text], size: 12.5, color: p.color || C.violet, font: "mono" });
          cy += 29;
        }
      }
      if (it.tag) {
        const tw = it.tag.length * 8.2 + 22;
        s += roughPaths(gen, gen.path(roundedRectPath(cx - tw / 2, y + h - (it.link ? 58 : 36), tw, 24, 12), { ...o, roughness: 0.4, stroke: it.tagColor, fill: it.tagColor, fillStyle: "solid", strokeWidth: 1 }));
        s += textBlock({ x: cx, y: y + h - (it.link ? 58 : 36) + 17, lines: [it.tag], size: 13, color: C.white, font: "mono", weight: 700 });
      }
      if (it.link) {
        s += textBlock({ x: cx, y: y + h - 14, lines: [`${it.link} ↗`], size: 13, color: C.link, font: "mono" });
      }
      return it.href ? `<a href="${esc(it.href)}" target="_top">${s}</a>` : s;
    }
    case "arrow": {
      const pts = it.pts;
      const ao = { ...o, stroke: it.color, strokeWidth: 2, roughness: 0.9, strokeLineDash: it.dashed ? [9, 8] : undefined };
      let s = roughPaths(gen, gen.linearPath(pts, ao));
      const head = (a, b) => {
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L = 15, sp = 0.45;
        const p1 = [b[0] - L * Math.cos(ang - sp), b[1] - L * Math.sin(ang - sp)];
        const p2 = [b[0] - L * Math.cos(ang + sp), b[1] - L * Math.sin(ang + sp)];
        return roughPaths(gen, gen.linearPath([p1, b, p2], { ...ao, strokeLineDash: undefined, roughness: 0.5 }));
      };
      s += head(pts[pts.length - 2], pts[pts.length - 1]);
      if (it.twoWay) s += head(pts[1], pts[0]);
      if (it.label) {
        // place label along total length
        const segs = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
        let target = segs.reduce((a, b) => a + b, 0) * it.labelAt, i = 0;
        while (i < segs.length - 1 && target > segs[i]) { target -= segs[i]; i++; }
        const t = segs[i] ? target / segs[i] : 0;
        const lx = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t + it.labelDx;
        const ly = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t + it.labelDy;
        const lines = it.label.split("\n");
        const bw = Math.max(...lines.map(l => l.length)) * 7.6 + 14, bh = lines.length * 18 + 6;
        s += `<rect x="${lx - bw / 2}" y="${ly - bh + 8}" width="${bw}" height="${bh}" rx="7" fill="#ffffff" fill-opacity="0.92"/>`;
        s += textBlock({ x: lx, y: ly - bh + 24, lines, size: 15, color: it.color, font: "hand", lh: 1.2 });
      }
      return s;
    }
    case "text":
      return textBlock({ x: it.x, y: it.y, lines: it.text.split("\n"), size: it.size, color: it.color, font: it.font, anchor: it.anchor, weight: it.weight });
    case "pill": {
      let s = roughPaths(gen, gen.path(roundedRectPath(it.x, it.y, it.w, it.h, it.h / 2), { ...o, roughness: 0.5, stroke: it.color, fill: it.fill || C.white, fillStyle: "solid", strokeWidth: 1.3 }));
      s += textBlock({ x: it.x + it.w / 2, y: it.y + it.h / 2 + it.size * 0.36, lines: [it.text], size: it.size, color: it.color, font: it.font });
      return s;
    }
    case "frame": {
      let s = roughPaths(gen, gen.path(roundedRectPath(it.x, it.y, it.w, it.h, 20), { ...o, stroke: it.color, strokeWidth: 2.2, roughness: 0.9, strokeLineDash: [12, 9] }));
      const lw = it.label.length * 10.5 + (it.icon ? 62 : 28);
      s += roughPaths(gen, gen.path(roundedRectPath(it.x + it.w / 2 - lw / 2, it.y - 18, lw, 36, 18), { ...o, stroke: it.color, fill: it.color, fillStyle: "solid", roughness: 0.5 }));
      if (it.icon) s += iconAt(it.icon, it.x + it.w / 2 - lw / 2 + 22, it.y, 20, C.white);
      s += textBlock({ x: it.x + it.w / 2 + (it.icon ? 16 : 0), y: it.y + 7, lines: [it.label], size: 20, color: C.white, font: "hand" });
      return s;
    }
    case "logo": {
      const L = LOGOS[it.key], h = it.w * L.h / L.w;
      return `<image href="${logoDataUrl(it.key)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${h}"/>`;
    }
  }
  return "";
}

export function renderSvg(d, { uptoStep = Infinity, embedFonts = true } = {}) {
  const gen = rough.generator();
  const fontCss = embedFonts ? `
    @font-face { font-family: Excalifont; src: url(data:font/woff2;base64,${b64(asset("Excalifont.woff2"))}) format("woff2"); }
    @font-face { font-family: Virgil; src: url(data:font/woff2;base64,${b64(asset("Virgil.woff2"))}) format("woff2"); }` : "";
  const groups = [];
  for (let step = 0; step <= Math.min(uptoStep, d.maxStep); step++) {
    // each item gets its own group + metadata so animate.mjs can reveal it independently
    const body = d.items.filter(i => i.step === step).map(i => {
      const meta = i.kind === "arrow" ? ` data-pts='${JSON.stringify(i.pts)}'` : "";
      return `<g class="it" data-kind="${i.kind}" data-step="${step}"${meta}>${renderItem(gen, i)}</g>`;
    }).join("\n");
    groups.push(`<g class="step step-${step}" data-step="${step}">${body}</g>`);
  }
  // Draw lanes first, then cards, then arrows on top within the revealed set.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d.width} ${d.height}" width="${d.width}" height="${d.height}">
<title>${esc(d.title)}</title>
<style>${fontCss}</style>
<rect width="${d.width}" height="${d.height}" fill="#ffffff"/>
${groups.join("\n")}
</svg>`;
}

// ---------- Excalidraw export ----------
let nonce = 1;
const base = (type, it, extra) => ({
  id: `${type}-${it.seed}-${nonce++}`, type, x: 0, y: 0, width: 0, height: 0, angle: 0,
  strokeColor: C.ink, backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid",
  roughness: 1, opacity: 100, groupIds: [`step-${it.step}`, `g-${it.seed}`], frameId: null, roundness: null,
  seed: it.seed, version: 1, versionNonce: nonce, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false,
  customData: { step: it.step }, ...extra,
});
const exText = (it, { x, y, text, size, color = C.ink, family = 5, align = "center", w }) => {
  const lines = text.split("\n");
  const width = w ?? Math.max(...lines.map(l => l.length)) * size * 0.52;
  return base("text", it, { x: align === "center" ? x - width / 2 : x, y, width, height: lines.length * size * 1.25, text, originalText: text,
    fontSize: size, fontFamily: family, textAlign: align, verticalAlign: "top", containerId: null, lineHeight: 1.25, autoResize: true, strokeColor: color });
};

export function toExcalidraw(d) {
  const elements = [], files = {};
  const addIcon = (it, name, color, cx, cy, size) => {
    const svg = iconSvgFile(name, color);
    const fileId = createHash("sha1").update(svg).digest("hex");
    files[fileId] = { mimeType: "image/svg+xml", id: fileId, dataURL: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, created: 1 };
    elements.push(base("image", it, { x: cx - size / 2, y: cy - size / 2, width: size, height: size, fileId, status: "saved", scale: [1, 1], strokeColor: "transparent" }));
  };
  const addLogo = (it, key, x, y, w) => {
    const raw = readFileSync(LOGOS[key].file);
    const fileId = createHash("sha1").update(raw).digest("hex");
    files[fileId] = { mimeType: "image/svg+xml", id: fileId, dataURL: logoDataUrl(key), created: 1 };
    elements.push(base("image", it, { x, y, width: w, height: w * LOGOS[key].h / LOGOS[key].w, fileId, status: "saved", scale: [1, 1], strokeColor: "transparent" }));
  };
  for (const it of d.items) {
    if (it.kind === "lane") {
      elements.push(base("rectangle", it, { x: it.x, y: it.y, width: it.w, height: it.h, strokeColor: it.stroke, backgroundColor: it.fill, roundness: { type: 3 }, strokeWidth: 1 }));
      if (it.logo) addLogo(it, it.logo, it.x + 26, it.y + 26, it.logo === "concordium" ? 150 : 44);
      else if (it.icon) addIcon(it, it.icon, it.iconColor || C.ink, it.x + 46, it.y + 44, 36);
      const ly = it.logo === "concordium" ? it.y + 62 : it.y + 78;
      elements.push(exText(it, { x: it.x + 26, y: ly, text: it.label, size: 26, align: "left" }));
      if (it.sublabel) elements.push(exText(it, { x: it.x + 26, y: ly + 34 * it.label.split("\n").length, text: it.sublabel, size: 15, color: C.muted, align: "left" }));
    } else if (it.kind === "card") {
      elements.push(base("rectangle", it, { x: it.x, y: it.y, width: it.w, height: it.h, backgroundColor: it.fill, roundness: { type: 3 },
        strokeStyle: it.dashed ? "dashed" : "solid", strokeColor: it.dashed ? C.muted : C.ink, link: it.href ?? null }));
      const cx = it.x + it.w / 2;
      let cy = it.y + 16;
      if (it.n !== undefined) {
        elements.push(base("ellipse", it, { x: it.x - 13, y: it.y - 13, width: 34, height: 34, backgroundColor: it.accent, strokeColor: it.accent }));
        elements.push(exText(it, { x: it.x + 4, y: it.y - 9, text: String(it.n), size: 22, color: C.white }));
      }
      if (it.logo) { const lw = Math.min(it.w - 40, 110); addLogo(it, it.logo, cx - lw / 2, cy + 2, lw); cy += lw * LOGOS[it.logo].h / LOGOS[it.logo].w + 10; if (it.icon) { addIcon(it, it.icon, it.iconColor, cx, cy + 16, 30); cy += 36; } }
      else if (it.icon) { addIcon(it, it.icon, it.iconColor, cx, cy + 22, 40); cy += 50; }
      const body = [it.title, it.sub.join("\n")].filter(Boolean);
      if (it.title) { elements.push(exText(it, { x: cx, y: cy + 4, text: it.title, size: 22 })); cy += it.title.split("\n").length * 26 + 6; }
      if (it.sub.length) { elements.push(exText(it, { x: cx, y: cy + 2, text: it.sub.join("\n"), size: 15, color: C.muted })); cy += it.sub.length * 19 + 6; }
      for (const p of it.pills ?? []) { elements.push(exText(it, { x: cx, y: cy + 8, text: p.text, size: 13, color: p.color || C.violet, family: 3 })); cy += 29; }
      if (it.tag) elements.push(exText(it, { x: cx, y: it.y + it.h - (it.link ? 58 : 36) + 3, text: it.tag, size: 14, color: it.tagColor, family: 3 }));
      if (it.link) { const t = exText(it, { x: cx, y: it.y + it.h - 28, text: `${it.link} ↗`, size: 13, color: C.link, family: 3 }); t.link = it.href ?? null; elements.push(t); }
      void body;
    } else if (it.kind === "arrow") {
      const [x0, y0] = it.pts[0];
      elements.push(base("arrow", it, { x: x0, y: y0, points: it.pts.map(([x, y]) => [x - x0, y - y0]), width: 1, height: 1, strokeColor: it.color,
        strokeStyle: it.dashed ? "dashed" : "solid", startArrowhead: it.twoWay ? "arrow" : null, endArrowhead: "arrow", lastCommittedPoint: null, startBinding: null, endBinding: null, elbowed: false }));
      if (it.label) {
        const mid = it.pts[Math.floor((it.pts.length - 1) * it.labelAt)];
        const nxt = it.pts[Math.min(it.pts.length - 1, Math.floor((it.pts.length - 1) * it.labelAt) + 1)];
        const lx = (mid[0] + nxt[0]) / 2 + it.labelDx, ly = (mid[1] + nxt[1]) / 2 + it.labelDy - 18;
        elements.push(exText(it, { x: lx, y: ly, text: it.label, size: 15, color: it.color }));
      }
    } else if (it.kind === "text") {
      elements.push(exText(it, { x: it.x, y: it.y - it.size, text: it.text, size: it.size, color: it.color, family: it.font === "mono" ? 3 : 5, align: it.anchor === "middle" ? "center" : "left" }));
    } else if (it.kind === "pill") {
      elements.push(base("rectangle", it, { x: it.x, y: it.y, width: it.w, height: it.h, strokeColor: it.color, backgroundColor: it.fill || C.white, roundness: { type: 3 }, strokeWidth: 1 }));
      elements.push(exText(it, { x: it.x + it.w / 2, y: it.y + 4, text: it.text, size: it.size, color: it.color, family: it.font === "mono" ? 3 : 5 }));
    } else if (it.kind === "frame") {
      elements.push(base("rectangle", it, { x: it.x, y: it.y, width: it.w, height: it.h, strokeColor: it.color, strokeStyle: "dashed", roundness: { type: 3 } }));
      elements.push(exText(it, { x: it.x + it.w / 2, y: it.y - 14, text: it.label, size: 20, color: it.color }));
    } else if (it.kind === "logo") {
      addLogo(it, it.key, it.x, it.y, it.w);
    }
  }
  return { type: "excalidraw", version: 2, source: "auditor/presentation/flow-diagrams", elements, appState: { viewBackgroundColor: "#ffffff", gridSize: null }, files };
}
