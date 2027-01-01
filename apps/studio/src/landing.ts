// The landing page's live bridge. Its verdict comes from the same core checker as the game and the protocol.
import { loadColour } from "./draw.ts";
import { evaluate, formatLength, type Result } from "./evaluate.ts";
import { RIVER, type Design, type Level } from "./levels.ts";

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const INK = "#102f31", bridge = (x: number, y: number): Design => ({ points: [...RIVER.start.points, [x, y]], links: [...RIVER.start.links, [0, 3], [2, 3], [1, 3]] });

/** Beams and joints in decimetres, with up as negative y. */
function beams({ points, links }: Design, { percent }: Result): string {
  const line = ([a, b]: [number, number], width: number, colour: string) =>
    `<path d="M${points[a][0]} ${-points[a][1]}L${points[b][0]} ${-points[b][1]}" stroke="${colour}" stroke-width="${width}" stroke-linecap="round"/>`;
  return links.map((l) => line(l, 3.6, INK)).join("") + links.map((l, k) => line(l, 2, percent ? loadColour(percent[k]) : "#8fa5a8")).join("")
    + points.slice(0, 3).map(([x, y], i) => `<circle cx="${x}" cy="${-y}" r="1.9" fill="${i === 1 ? "#fff" : INK}" stroke="${INK}" stroke-width=".9"/>`).join("");
}

// ---- The scene. One light, from the upper right.
const scene = $<SVGSVGElement>("scene"), grip = `<g id="grip" tabindex="0" role="application" aria-label="Top joint. Use the arrow keys to move it."><circle class="halo" r="7" fill="#fff" fill-opacity=".45"/><circle r="3" fill="#e2481f" stroke="${INK}" stroke-width="1"/></g>`;
scene.innerHTML = `
<defs>
  <linearGradient id="air" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6cc0d4"/><stop offset="1" stop-color="#d6f0ec"/></linearGradient>
  <linearGradient id="river" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b9fb2"/><stop offset="1" stop-color="#1c6f83"/></linearGradient>
</defs>
<rect x="-900" y="-150" width="1900" height="195" fill="url(#air)"/><rect x="-900" y="-600" width="1900" height="451" fill="#6cc0d4"/>
<circle cx="128" cy="-58" r="11" fill="#fff6dc"/>
<path d="M-900 39V-8C-760-30-640-34-520-14S-330-36-230-22S-90-40-20-24S70-44 130-27S250-46 340-24S560-38 700-16S900-30 1000-12V39Z" fill="#a9dbe0"/>
<path d="M-900 39V4C-700-16-560-14-420 2S-250-20-150-6S-40-18 20-6S110-17 180-4S320-22 420-2S700-16 1000 2V39Z" fill="#7dbfc6"/>
<rect x="-900" y="38" width="1900" height="600" fill="url(#river)"/>
<g stroke="#8ed3dc" stroke-width=".9" stroke-linecap="round" opacity=".75"><path d="M18 45h17M52 43.500h11M66 50h20M30 54h12M12 60h9M58 60h16"/></g>
<path d="M-900 2H0L2 16Q-3 24-1 32L2 44Q-5 54-4 70V700H-900Z" fill="#1d4a49"/>
<path d="M-900 2H-14L-10 18Q-17 30-13 44Q-20 56-18 70V700H-900Z" fill="#163b3b"/>
<path d="M1000 2H100L98 16Q104 24 101 32L99 44Q106 54 104 70V700H1000Z" fill="#163b3b"/>
<path d="M100 2L98 16Q104 24 101 32L99 44L106 46Q111 32 107 22Q112 12 110 2Z" fill="#2f6a63"/>
<path d="M-900 1.500H0V5H-900ZM100 1.500H1000V5H100Z" fill="#4f9a78"/>
<g fill="#2b6b5b"><path d="M107 2L112-16L117 2ZM115 2L122-25L129 2ZM130 2L134-11L138 2ZM141 2L147-19L153 2Z"/></g>
<g id="bridge" fill="none"></g>
<g id="weight"></g>${grip}`;

const handle = $<SVGGElement>("grip"), load = $<HTMLInputElement>("load");
let top: [number, number] = [50, 30];

function show() {
  const kN = Number(load.value), level: Level = { ...RIVER, challenge: { ...RIVER.challenge, loads: [[50, 0, 0, -kN * 1000]] } };
  const design = bridge(...top), r = evaluate(level, design), ok = r.code === "OK", size = 7 + kN * .32;
  $("bridge").innerHTML = beams(design, r);
  $("weight").innerHTML = `<path d="M50 2V9" stroke="${INK}" stroke-width="1"/><rect x="${50 - size / 2}" y="9" width="${size}" height="${size}" rx="1" fill="#e2481f" stroke="${INK}" stroke-width=".9"/>
    <path d="M${50 - size / 2 + .5} 9.500h${size * .3}v${size - 1}h${-size * .3}z" fill="#b93612"/><text x="50" y="${9 + size * .64}" text-anchor="middle" font-size="${size * .38}" font-weight="700" fill="#fff">${kN / 10} t</text>`;
  handle.setAttribute("transform", `translate(${top[0]} ${-top[1]})`);
  const busiest = r.percent ? r.percent[r.busiest] : 0;
  $("verdict").textContent = ok ? "It holds" : r.code === "BUCKLING" ? "It falls: a beam bends" : r.code === "STRENGTH" ? "It falls: a beam snaps" : "It falls";
  $("verdict").className = ok ? "" : "bad";
  $("used").textContent = formatLength(r.length);
  $("busy").textContent = r.percent ? `${ok ? Math.min(100, Math.round(busiest)) : Math.max(101, Math.round(busiest))}%` : "None";
  $("load-text").textContent = `${kN / 10} tonne${kN === 10 ? "" : "s"}`;
  // An ID belongs to the design, not to the verdict, so it is shown only for one that passes, as the protocol does.
  $("design-id").textContent = r.id ?? "No ID yet. That bridge falls.";
}
const move = (x: number, y: number) => { top = [Math.max(15, Math.min(85, Math.round(x))), Math.max(5, Math.min(48, Math.round(y)))]; show(); };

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
show();

/** Puts the bridge beside the words on a wide screen, and under them on a narrow one. */
function frame() {
  const w = scene.clientWidth, h = scene.clientHeight, wide = w > 820, panel = document.querySelector<HTMLElement>(".panel")!;
  const span = wide ? Math.min(w * .46, 760) : w * .78, scale = span / 100, middle = wide ? w * .7 : w / 2;
  const deck = wide ? h * .6 : h - panel.offsetHeight - 24 * scale - 20;
  scene.setAttribute("viewBox", `${50 - middle / scale} ${-deck / scale} ${w / scale} ${h / scale}`);
}
new ResizeObserver(frame).observe(scene);

// ---- Three generations of one bridge
const family = [30, 25, 20].map((height) => { const d = bridge(50, height); return { d, r: evaluate(RIVER, d) }; });
$("family").innerHTML = family.map(({ d, r }, i) => {
  const saved = i ? family[i - 1].r.length - r.length : 0;
  return `<figure><svg viewBox="-6 -36 112 50" role="img" aria-label="A bridge ${d.points[3][1] / 10} metres tall"><path d="M-6 2H0V14H-6ZM100 2H106V14H100Z" fill="#1d4a49"/><g fill="none">${beams(d, r)}</g><circle cx="50" cy="${-d.points[3][1]}" r="1.9" fill="#fff" stroke="${INK}" stroke-width=".9"/></svg>
  <figcaption><strong>${formatLength(r.length)}</strong>${i ? `${formatLength(saved)} lighter than its parent` : "The first design"}</figcaption></figure>`;
}).join("");
