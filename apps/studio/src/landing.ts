// The landing page's live bridge. Its verdict comes from the same core checker as the game and the protocol.
import { evaluate, formatLength, type Result } from "./evaluate.ts";
import { RIVER, type Design, type Level } from "./levels.ts";
import { paint, SNIPPETS } from "./snippets.ts";

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const bridge = (x: number, y: number): Design => ({ points: [...RIVER.start.points, [x, y]], links: [...RIVER.start.links, [0, 3], [2, 3], [1, 3]] });

/** Grey, teal, amber, orange as a beam nears its limit. Red is only for one that fails. */
const STOPS: [number, number[]][] = [[0, [96, 120, 128]], [50, [45, 212, 191]], [82, [251, 191, 36]], [100, [255, 138, 61]]];
function heat(percent: number): string {
  const at = Math.max(0, Math.min(100, percent)), i = Math.max(1, STOPS.findIndex(([p]) => p >= at)), [[p0, a], [p1, b]] = [STOPS[i - 1], STOPS[i]];
  return `rgb(${a.map((c, k) => Math.round(c + (b[k] - c) * ((at - p0) / (p1 - p0)))).join()})`;
}

/** Beams and joints in decimetres, with up as negative y. A beam past its limit bends if squeezed, and parts if pulled. */
function beams({ points, links }: Design, r: Result): string {
  const failed = /STRENGTH|BUCKLING/.test(r.code);
  return links.map(([a, b], k) => {
    const [[ax, ay], [bx, by]] = [points[a], points[b]], use = r.percent?.[k] ?? 0, over = failed && use > 100, colour = over ? "#ff4d4d" : r.percent ? heat(use) : "#666";
    const long = Math.hypot(bx - ax, by - ay), side = bx >= ax ? 1 : -1, bow = Math.min(14, (use - 100) / 12 + 5) * side;
    const at = (t: number) => `${ax + (bx - ax) * t} ${-(ay + (by - ay) * t)}`;
    const d = !over ? `M${at(0)}L${at(1)}` : r.squeezed[k] ? `M${at(0)}Q${(ax + bx) / 2 - ((by - ay) / long) * bow} ${-((ay + by) / 2 + ((bx - ax) / long) * bow)} ${at(1)}` : `M${at(0)}L${at(.46)}M${at(.54)}L${at(1)}`;
    return `<path d="${d}" stroke="${colour}" stroke-width="5" stroke-opacity=".16"/><path d="${d}" stroke="${colour}" stroke-width="1.5"/>`;
  }).join("") + points.slice(0, 3).map(([x, y]) => `<circle cx="${x}" cy="${-y}" r="1.5" fill="#000" stroke="#fff" stroke-width=".7"/>`).join("");
}

const scene = $<SVGSVGElement>("scene");
scene.innerHTML = `
<defs>
  <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#1c1c1c" stroke-width=".25"/></pattern>
  <pattern id="rock" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V3" stroke="#3a3a3a" stroke-width=".5"/></pattern>
</defs>
<rect x="-400" y="-300" width="900" height="600" fill="url(#grid)"/>
<g stroke="#5a5a5a" stroke-width=".4"><path d="M-400 2.500H0L2 14L-2 28L1 300H-400Z" fill="#0a0a0a"/><path d="M500 2.500H100L98 14L102 28L99 300H500Z" fill="#0a0a0a"/></g>
<path d="M-400 2.500H0L2 14L-2 28L1 300H-400ZM500 2.500H100L98 14L102 28L99 300H500Z" fill="url(#rock)"/>
<g id="bridge" fill="none" stroke-linecap="round"></g>
<g id="weight"></g>
<g id="grip" tabindex="0" role="application" aria-label="Top joint. Use the arrow keys to move it."><circle class="halo" r="6" fill="#fff" fill-opacity=".16"/><circle r="2.1" fill="#fff"/></g>`;

const handle = $<SVGGElement>("grip"), load = $<HTMLInputElement>("load"), START: [number, number] = [50, 30];
let top = START;

/** What the checker looks at, in order. Strength and buckling are one step, because it tests both on each beam in turn. */
const STEPS: [string, string[]][] = [
  ["Size and order", ["SIZE", "RANGE", "NOT_CANONICAL"]], ["Supports and load", ["MISSING_POINT", "MISSING_LINK", "FORCES"]],
  ["Strength, buckling", ["STRENGTH", "BUCKLING"]], ["Balance", ["BALANCE"]], ["Build order", ["RIGIDITY"]],
];

// ---- Code
let open = SNIPPETS[0];
$("tabs").innerHTML = SNIPPETS.map((s) => `<button type="button" role="tab" id="tab-${s.id}" aria-controls="code" title="${s.note}">${s.file}</button>`).join("");
function code() {
  $("code").innerHTML = `<code>${paint(open.code({ joint: top, newtons: Number(load.value) * 1000 }))}</code>`;
  $("code").setAttribute("aria-labelledby", `tab-${open.id}`);
  for (const s of SNIPPETS) { const t = $(`tab-${s.id}`); t.setAttribute("aria-selected", String(s === open)); t.tabIndex = s === open ? 0 : -1; }
}
const pick = (i: number) => { open = SNIPPETS[(i + SNIPPETS.length) % SNIPPETS.length]; code(); return $(`tab-${open.id}`); };
SNIPPETS.forEach((s, i) => {
  $(`tab-${s.id}`).onclick = () => { pick(i); $("code").scrollTo(0, 0); };
  $(`tab-${s.id}`).onkeydown = (e) => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (by) pick(i + by).focus(); };
});

function show() {
  code();
  const kN = Number(load.value), level: Level = { ...RIVER, challenge: { ...RIVER.challenge, loads: [[50, 0, 0, -kN * 1000]] } }, design = bridge(...top);
  const r = evaluate(level, design);
  const ok = r.code === "OK", size = 8 + kN * .3;
  $("bridge").innerHTML = beams(design, r);
  $("weight").innerHTML = `<path d="M50 1.500V8" stroke="#fff" stroke-width=".5"/><rect x="${50 - size / 2}" y="8" width="${size}" height="${size}" rx="1.2" fill="#fff"/>
    <text x="50" y="${8 + size * .63}" text-anchor="middle" font-size="${size * .36}" font-weight="600" fill="#000">${kN / 10} t</text>`;
  handle.setAttribute("transform", `translate(${top[0]} ${-top[1]})`);
  $("verdict").textContent = ok ? "Accepted" : `Rejected: ${{ BUCKLING: "a beam bends", STRENGTH: "a beam snaps" }[r.code as string] ?? "it cannot stand"}`;
  $("verdict").className = ok ? "" : "bad";
  const stop = STEPS.findIndex(([, codes]) => codes.includes(r.code));
  $("log").innerHTML = STEPS.map(([name], i) => (stop < 0 || i < stop ? `<li>${name}<i>Passed</i></li>` : i === stop ? `<li class="no">${name}<i>Failed</i></li>` : `<li class="off">${name}<i>Not run</i></li>`)).join("");
  $("result-code").textContent = `"${r.code}"`;
  $("score").textContent = ok ? String(r.length) : "0";
  $("short-id").textContent = r.id ? `${r.id.slice(0, 8)}…${r.id.slice(-6)}` : "not recorded";
  $("load-text").textContent = `${(kN / 10).toFixed(1)} tonnes`;
  // Shown only for a design that passes, as the protocol does.
  $("design-id").textContent = r.id ?? "Not recorded. The example above is rejected.";
}
function move(x: number, y: number) {
  top = [Math.max(15, Math.min(85, Math.round(x))), Math.max(5, Math.min(45, Math.round(y)))];
  show();
}

handle.onpointerdown = (e) => { handle.setPointerCapture(e.pointerId); e.preventDefault(); handle.focus({ preventScroll: true }); };
handle.onpointermove = (e) => {
  if (!handle.hasPointerCapture(e.pointerId)) return;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(scene.getScreenCTM()!.inverse());
  move(p.x, -p.y);
};
handle.onkeydown = (e) => {
  const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, number[]>)[e.key];
  if (step) { e.preventDefault(); move(top[0] + step[0], top[1] + step[1]); }
};
load.oninput = show;
$("reset").onclick = () => { top = START; load.value = "10"; show(); };
show();

// ---- Three generations of one bridge
const family = [30, 25, 20].map((height) => { const d = bridge(50, height); return { d, r: evaluate(RIVER, d) }; });
$("family").innerHTML = family.map(({ d, r }, i) => `<figure><svg viewBox="-4 -34 108 40" role="img" aria-label="A bridge ${d.points[3][1] / 10} metres tall" fill="none" stroke-linecap="round">${beams(d, r)}<circle cx="50" cy="${-d.points[3][1]}" r="1.5" fill="#000" stroke="#fff" stroke-width=".7"/></svg>
  <figcaption><strong>${formatLength(r.length)}</strong>${i ? `${formatLength(family[i - 1].r.length - r.length)} lighter than its parent` : "The first design"}</figcaption></figure>`).join("");
