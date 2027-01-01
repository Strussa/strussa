// Everything that appears on the canvas. The studio and the replay clip share this code.
import { AREA, FIXED_LINKS, FIXED_POINTS, MIDDLE, type Design } from "./design.ts";
import type { Result } from "./evaluate.ts";
import type { Replay } from "./replay.ts";

export type View = { scale: number; x: number; y: number };          // screen = x + worldX * scale, y - worldY * scale
type Ctx = CanvasRenderingContext2D;
const INK = "#163a3a", FONT = '"Avenir Next", "Segoe UI", Roboto, system-ui, sans-serif';
const WATER = -52;

export function fitView(width: number, height: number): View {
  const scale = Math.min(width / 128, height / 116);
  return { scale, x: width / 2 - 50 * scale, y: height / 2 + 2 * scale };
}

const STOPS: [number, number[]][] = [[0, [62, 128, 143]], [55, [74, 148, 104]], [80, [222, 160, 32]], [100, [204, 58, 40]]];
export function loadColour(percent: number): string {
  const at = Math.max(0, Math.min(100, percent)), i = Math.max(1, STOPS.findIndex(([p]) => p >= at));
  const [[p0, c0], [p1, c1]] = [STOPS[i - 1], STOPS[i]], t = (at - p0) / (p1 - p0);
  return `rgb(${c0.map((c, k) => Math.round(c + (c1[k] - c) * t)).join()})`;
}

function scenery(c: Ctx, v: View, w: number, h: number, grid: boolean) {
  const X = (x: number) => v.x + x * v.scale, Y = (y: number) => v.y - y * v.scale;
  c.fillStyle = "#dfeaed";
  c.fillRect(0, 0, w, h);
  if (grid) {
    const small = v.scale >= 7;
    for (const [gap, colour] of small ? [[1, "#d0dfe3"], [10, "#b4cbd1"]] as const : [[10, "#c4d6db"]] as const) {
      c.strokeStyle = colour; c.lineWidth = 1; c.beginPath();
      for (let x = AREA.left; x <= AREA.right; x += gap) { const s = Math.round(X(x)) + .5; c.moveTo(s, Y(AREA.top)); c.lineTo(s, Y(AREA.bottom)); }
      for (let y = AREA.bottom; y <= AREA.top; y += gap) { const s = Math.round(Y(y)) + .5; c.moveTo(X(AREA.left), s); c.lineTo(X(AREA.right), s); }
      c.stroke();
    }
  }
  c.fillStyle = "#9cc1cc";
  c.fillRect(0, Y(WATER), w, Math.max(0, h - Y(WATER)));
  c.fillStyle = "#57756d";
  for (const [edge, side] of [[0, -1], [100, 1]]) {
    const out = side < 0 ? Math.min(0, X(-30)) : Math.max(w, X(130));
    c.beginPath();
    c.moveTo(out, Y(-2)); c.lineTo(X(edge + side * 2), Y(-2)); c.lineTo(X(edge), Y(-5)); c.lineTo(X(edge + side * 3), Y(-26));
    c.lineTo(X(edge + side * 1), Y(-44)); c.lineTo(X(edge - side * 3), Y(-60)); c.lineTo(X(edge - side * 3), Math.max(h, Y(-60))); c.lineTo(out, Math.max(h, Y(-60)));
    c.fill();
  }
}

function label(c: Ctx, text: string, x: number, y: number, size: number, colour = INK) {
  c.font = `600 ${size}px ${FONT}`; c.textAlign = "center"; c.textBaseline = "middle";
  const w = c.measureText(text).width + size * .8;
  c.fillStyle = "#f6faf9";
  c.beginPath(); c.roundRect(x - w / 2, y - size * .8, w, size * 1.6, size * .4); c.fill();
  c.fillStyle = colour; c.fillText(text, x, y);
}

function line(c: Ctx, ax: number, ay: number, bx: number, by: number, width: number, colour: string) {
  c.strokeStyle = colour; c.lineWidth = width; c.lineCap = "round";
  c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
}
function dot(c: Ctx, x: number, y: number, r: number, fill: string, width: number, stroke = INK) {
  c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = fill; c.fill(); c.lineWidth = width; c.strokeStyle = stroke; c.stroke();
}

export type Scene = {
  design: Design; result: Result;
  selected: number; hover: number;
  /** A beam being drawn, from a joint to a grid point. */
  draft: { from: number; to: [number, number] } | null;
};

export function drawScene(c: Ctx, v: View, w: number, h: number, s: Scene) {
  const X = (x: number) => v.x + x * v.scale, Y = (y: number) => v.y - y * v.scale;
  const thick = Math.max(4, Math.min(11, v.scale * 1.25)), { points, links } = s.design, { percent, busiest } = s.result;
  scenery(c, v, w, h, true);

  // Where the load will go.
  const [lx, ly] = [X(50), Y(0) + thick * 2];
  line(c, lx, ly, lx, ly + 30, 3, INK);
  c.fillStyle = INK; c.beginPath(); c.moveTo(lx - 8, ly + 26); c.lineTo(lx + 8, ly + 26); c.lineTo(lx, ly + 39); c.fill();
  label(c, "10 kN", lx, ly + 52, 13);

  links.forEach(([a, b], k) => {
    const [[ax, ay], [bx, by]] = [points[a], points[b]];
    if (k < FIXED_LINKS) line(c, X(ax), Y(ay), X(bx), Y(by), thick + 5, INK);
    line(c, X(ax), Y(ay), X(bx), Y(by), thick, percent ? loadColour(percent[k]) : "#8fa5a8");
  });
  if (s.draft) {
    const [ax, ay] = points[s.draft.from], [bx, by] = s.draft.to;
    c.setLineDash([thick * 1.5, thick * 1.8]);
    line(c, X(ax), Y(ay), X(bx), Y(by), thick * .8, INK);
    c.setLineDash([]);
    dot(c, X(bx), Y(by), thick, "#fff", 2);
    label(c, `${(Math.hypot(ax - bx, ay - by) / 10).toFixed(2)} m`, X(bx), Y(by) - 46, 15);
  }
  points.forEach(([x, y], i) => {
    const on = i === s.selected;
    if (on || i === s.hover) { c.globalAlpha = .28; dot(c, X(x), Y(y), thick + 9, "#d9822b", 0, "#d9822b"); c.globalAlpha = 1; }
    dot(c, X(x), Y(y), thick * (i < FIXED_POINTS ? 1.05 : .9), on ? "#d9822b" : i < FIXED_POINTS && i !== MIDDLE ? INK : "#fff", 2.5);
  });
  if (percent && links.length > FIXED_LINKS) {
    const [[ax, ay], [bx, by]] = links[busiest].map((i) => points[i]), p = percent[busiest];
    const shown = s.result.code !== "OK" && p > 100 ? `${Math.max(101, Math.round(p))}%` : `${Math.min(100, Math.round(p))}%`;
    label(c, shown, X((ax + bx) / 2), Y((ay + by) / 2) - thick - 12, 14, p > 100 ? "#a82a1b" : INK);
  }
}

export function drawReplay(c: Ctx, v: View, w: number, h: number, r: Replay, result: Result) {
  const X = (x: number) => v.x + x * v.scale, Y = (y: number) => v.y - y * v.scale, thick = Math.max(4, v.scale * 1.25);
  scenery(c, v, w, h, false);
  const size = 9 * v.scale, [wx, wy] = [X(r.weight.x), Y(r.weight.y)];
  c.fillStyle = "#c4702a"; c.strokeStyle = INK; c.lineWidth = Math.max(2, v.scale * .4);
  c.beginPath(); c.roundRect(wx - size / 2, wy - size - thick * .9, size, size, size * .1); c.fill(); c.stroke();
  c.fillStyle = "#fff"; c.font = `700 ${size * .42}px ${FONT}`; c.textAlign = "center"; c.textBaseline = "middle";
  c.fillText("1 t", wx, wy - size / 2 - thick * .9);

  for (const p of r.pieces) {
    const share = (result.percent?.[p.beam] ?? 0) * r.load;
    if (p.beam < FIXED_LINKS) line(c, X(p.ax), Y(p.ay), X(p.bx), Y(p.by), thick + v.scale, INK);
    line(c, X(p.ax), Y(p.ay), X(p.bx), Y(p.by), thick, p.snapped ? loadColour(100) : result.percent ? loadColour(share) : "#8fa5a8");
  }
  for (const [x, y] of r.joints) dot(c, X(x), Y(y), thick * .85, "#fff", Math.max(2, v.scale * .35));
  // Water in front of whatever has sunk, between the banks only.
  const deep = Math.max(h, Y(-60));
  c.globalAlpha = .6; c.fillStyle = "#9cc1cc"; c.beginPath();
  for (const [x, y] of [[2, Y(WATER)], [3, Y(-60)], [3, deep], [97, deep], [97, Y(-60)], [98, Y(WATER)]]) c.lineTo(X(x), y);
  c.fill(); c.globalAlpha = 1;
}

/** Words drawn into the clip, which travels without the page around it. */
export function drawCaption(c: Ctx, w: number, h: number, r: Replay, length: string) {
  const u = w / 720;
  c.fillStyle = INK; c.textBaseline = "alphabetic"; c.textAlign = "left";
  c.font = `700 ${34 * u}px ${FONT}`; c.fillText("Strussa bridge challenge", 32 * u, 58 * u);
  c.font = `500 ${25 * u}px ${FONT}`; c.fillText(`${length} of beam`, 32 * u, 94 * u);
  c.textAlign = "right"; c.font = `700 ${34 * u}px ${FONT}`; c.fillText(`${r.loadKn.toFixed(1)} kN`, w - 32 * u, 58 * u);
  if (r.state !== "loading") {
    c.textAlign = "center"; c.font = `800 ${62 * u}px ${FONT}`;
    c.fillStyle = r.state === "held" ? "#1d6b46" : "#a82a1b";
    c.fillText(r.state === "held" ? "It held" : "It fell", w / 2, 178 * u);
  }
  c.fillStyle = "#f6faf9"; c.fillRect(0, h - 46 * u, w, 46 * u);
  c.fillStyle = INK; c.textAlign = "center"; c.font = `500 ${20 * u}px ${FONT}`;
  c.fillText("A game with a simplified model. Not safe to build.", w / 2, h - 16 * u);
}
