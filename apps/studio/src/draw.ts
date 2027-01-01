// Everything that appears on the canvas. The studio and the replay clip share this code.
import type { Point } from "@strussa/core";
import type { Result } from "./evaluate.ts";
import type { Fix } from "./hint.ts";
import { loadKn, type Design, type Level } from "./levels.ts";
import type { Replay } from "./replay.ts";

export type View = { scale: number; x: number; y: number };          // screen = x + worldX * scale, y - worldY * scale
type Ctx = CanvasRenderingContext2D;
const INK = "#163a3a", HINT = "#b65a10", FONT = '"Avenir Next", "Segoe UI", Roboto, system-ui, sans-serif';
const WATER = -52;

export function fitView(lv: Level, width: number, height: number): View {
  const { left, right, bottom, top } = lv.view, scale = Math.min(width / (right - left), height / (top - bottom));
  return { scale, x: width / 2 - ((left + right) / 2) * scale, y: height / 2 + ((bottom + top) / 2) * scale };
}

const STOPS: [number, number[]][] = [[0, [62, 128, 143]], [55, [74, 148, 104]], [80, [222, 160, 32]], [100, [204, 58, 40]]];
export function loadColour(percent: number): string {
  const at = Math.max(0, Math.min(100, percent)), i = Math.max(1, STOPS.findIndex(([p]) => p >= at));
  const [[p0, c0], [p1, c1]] = [STOPS[i - 1], STOPS[i]], t = (at - p0) / (p1 - p0);
  return `rgb(${c0.map((c, k) => Math.round(c + (c1[k] - c) * t)).join()})`;
}

const waterAt = (lv: Level) => Math.max(WATER, lv.view.bottom + 6);

function scenery(c: Ctx, lv: Level, v: View, w: number, h: number, grid: boolean) {
  const X = (x: number) => v.x + x * v.scale, Y = (y: number) => v.y - y * v.scale, { area } = lv;
  c.fillStyle = "#dfeaed";
  c.fillRect(0, 0, w, h);
  if (grid) {
    for (const [gap, colour] of v.scale >= 7 ? [[1, "#d0dfe3"], [10, "#b4cbd1"]] as const : [[10, "#c4d6db"]] as const) {
      c.strokeStyle = colour; c.lineWidth = 1; c.beginPath();
      const first = (from: number) => Math.ceil(from / gap) * gap;
      for (let x = first(area.left); x <= area.right; x += gap) { const s = Math.round(X(x)) + .5; c.moveTo(s, Y(area.top)); c.lineTo(s, Y(area.bottom)); }
      for (let y = first(area.bottom); y <= area.top; y += gap) { const s = Math.round(Y(y)) + .5; c.moveTo(X(area.left), s); c.lineTo(X(area.right), s); }
      c.stroke();
    }
  }
  const land = (points: [number, number][]) => { c.fillStyle = "#57756d"; c.beginPath(); for (const [x, y] of points) c.lineTo(x, y); c.fill(); };
  if (lv.scene === "ground") {
    const edge = [Math.min(0, X(area.left)), Math.max(w, X(area.right))], deep = Math.max(h, Y(-20));
    return land([[edge[0], Y(-1)], [edge[1], Y(-1)], [edge[1], deep], [edge[0], deep]]);
  }
  const water = waterAt(lv), deep = Math.max(h, Y(water - 8));
  c.fillStyle = "#9cc1cc";
  c.fillRect(0, Y(water), w, Math.max(0, h - Y(water)));
  if (lv.scene === "wall") {
    const out = Math.min(0, X(-60));
    return land([[out, Y(52)], [X(-3), Y(52)], [X(-1), Y(49)], [X(-1), Y(-8)], [X(-5), Y(-24)], [X(-2), deep], [out, deep]]);
  }
  const span = lv.challenge.supports[1][0];
  for (const [edge, side] of [[0, -1], [span, 1]]) {
    const out = side < 0 ? Math.min(0, X(-60)) : Math.max(w, X(span + 60));
    land([[out, Y(-2)], [X(edge + side * 2), Y(-2)], [X(edge), Y(-5)], [X(edge + side * 3), Y(water / 2)], [X(edge + side), Y(water + 8)], [X(edge - side * 3), Y(water - 8)], [X(edge - side * 3), deep], [out, deep]]);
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

function dashed(c: Ctx, ax: number, ay: number, bx: number, by: number, width: number, colour: string) {
  c.setLineDash([width * 1.6, width * 2]);
  line(c, ax, ay, bx, by, width, colour);
  c.setLineDash([]);
}
function arrow(c: Ctx, ax: number, ay: number, bx: number, by: number, colour: string) {
  const a = Math.atan2(by - ay, bx - ax), tip = (turn: number, far: number): Point => [bx + Math.cos(a + turn) * far, by + Math.sin(a + turn) * far];
  line(c, ax, ay, ...tip(Math.PI, 9), 3, colour);
  c.fillStyle = colour; c.beginPath(); c.moveTo(bx, by); c.lineTo(...tip(2.6, 15)); c.lineTo(...tip(-2.6, 15)); c.fill();
}

export type Scene = {
  design: Design; result: Result;
  selected: number; hover: number;
  /** A beam being drawn, from a joint to a grid point. */
  draft: { from: number; to: Point } | null;
  /** Dotted beams to trace. The first is the next one to draw. */
  guide: [Point, Point][];
  fix: Fix | null;
  /** How much of the last beam is drawn, 0 to 1, while showing an example. */
  grown: number;
};

export function drawScene(c: Ctx, lv: Level, v: View, w: number, h: number, s: Scene) {
  const X = (x: number) => v.x + x * v.scale, Y = (y: number) => v.y - y * v.scale;
  const thick = Math.max(4, Math.min(11, v.scale * 1.25)), { points, links } = s.design, { percent, busiest } = s.result;
  const fixedPoints = lv.start.points.length, fixedLinks = lv.start.links.length;
  scenery(c, lv, v, w, h, true);

  s.guide.forEach(([a, b], i) => {
    c.globalAlpha = i ? .35 : 1;
    dashed(c, X(a[0]), Y(a[1]), X(b[0]), Y(b[1]), thick * .8, HINT);
    for (const p of [a, b]) dot(c, X(p[0]), Y(p[1]), thick * .9, "#fff", 2.5, HINT);
    c.globalAlpha = 1;
  });
  links.forEach(([a, b], k) => {
    const [ax, ay] = points[a], t = k === links.length - 1 ? s.grown : 1, bx = ax + (points[b][0] - ax) * t, by = ay + (points[b][1] - ay) * t;
    if (k < fixedLinks) line(c, X(ax), Y(ay), X(bx), Y(by), thick + 5, INK);
    line(c, X(ax), Y(ay), X(bx), Y(by), thick, percent ? loadColour(percent[k]) : "#8fa5a8");
  });
  // Where the load will go.
  for (const [x, y, fx, fy] of lv.challenge.loads) {
    const top = Y(y) + thick * 2;
    arrow(c, X(x), top, X(x), top + 38, INK);
    label(c, `${-fy / 1000} kN`, X(x), top + 51, 13);
    if (fx) { arrow(c, X(x) - thick * 2 - 46, Y(y), X(x) - thick * 2, Y(y), INK); label(c, "Wind", X(x) - thick * 2 - 30, Y(y) - 18, 13); }
  }

  if (s.fix) {
    const [[ax, ay], [bx, by]] = [s.fix.from, s.fix.to];
    if (s.fix.kind === "beam") dashed(c, X(ax), Y(ay), X(bx), Y(by), thick, HINT);
    else {
      for (const [a, b] of links) for (const [i, j] of [[a, b], [b, a]]) {
        if (String(points[i]) === String(s.fix.from)) { c.globalAlpha = .5; dashed(c, X(bx), Y(by), X(points[j][0]), Y(points[j][1]), thick * .6, HINT); c.globalAlpha = 1; }
      }
      dot(c, X(bx), Y(by), thick * 1.1, "#fff", 3, HINT);
    }
  }
  if (s.draft) {
    const [ax, ay] = points[s.draft.from], [bx, by] = s.draft.to;
    dashed(c, X(ax), Y(ay), X(bx), Y(by), thick * .8, INK);
    dot(c, X(bx), Y(by), thick, "#fff", 2);
    label(c, `${(Math.hypot(ax - bx, ay - by) / 10).toFixed(2)} m`, X(bx), Y(by) - 46, 15);
  }
  const fixedAt = new Set(lv.challenge.supports.map(String)), drawing = links.length > fixedLinks && s.grown === 1;
  points.forEach(([x, y], i) => {
    if (s.grown < 1 && i >= fixedPoints && !links.slice(0, -1).some((l) => l.includes(i))) return;
    const on = i === s.selected;
    if (on || i === s.hover) { c.globalAlpha = .28; dot(c, X(x), Y(y), thick + 9, "#d9822b", 0, "#d9822b"); c.globalAlpha = 1; }
    dot(c, X(x), Y(y), thick * (i < fixedPoints ? 1.05 : .9), on ? "#d9822b" : fixedAt.has(`${x},${y}`) ? INK : "#fff", 2.5);
  });
  // Circle one joint that can swing. Skip this while there is a dotted line to follow.
  if (drawing && !s.guide.length && !s.fix && s.result.loose.length && !/STRENGTH|BUCKLING/.test(s.result.code)) {
    const [x, y] = s.result.loose[0];
    c.beginPath(); c.arc(X(x), Y(y), thick + 11, 0, 7); c.lineWidth = 3; c.strokeStyle = "#a82a1b"; c.stroke();
  }
  if (percent && drawing) {
    const [[ax, ay], [bx, by]] = links[busiest].map((i) => points[i]), p = percent[busiest], failing = /STRENGTH|BUCKLING/.test(s.result.code);
    const shown = failing ? Math.max(101, Math.round(p)) : Math.min(100, Math.round(p));
    label(c, `${s.result.squeezed[busiest] ? "Squeezed" : "Pulled"} ${shown}%`, X((ax + bx) / 2), Y((ay + by) / 2) - thick - 12, 14, failing ? "#a82a1b" : INK);
  }
}

export function drawReplay(c: Ctx, lv: Level, v: View, w: number, h: number, r: Replay, result: Result) {
  const X = (x: number) => v.x + x * v.scale, Y = (y: number) => v.y - y * v.scale, thick = Math.max(4, v.scale * 1.25);
  scenery(c, lv, v, w, h, false);
  for (const p of r.pieces) {
    const share = (result.percent?.[p.beam] ?? 0) * r.load, [ax, ay, bx, by] = [X(p.ax), Y(p.ay), X(p.bx), Y(p.by)], long = Math.hypot(bx - ax, by - ay) || 1;
    const culprit = r.state === "breaking" && p.beam === r.culprit;
    // Bend away from the line, always towards the top of the screen.
    const side = bx >= ax ? 1 : -1, bow = p.bow * 2 * v.scale, mx = (ax + bx) / 2 + ((by - ay) / long) * bow * side, my = (ay + by) / 2 - ((bx - ax) / long) * bow * side;
    const stroke = (width: number, colour: string) => { c.strokeStyle = colour; c.lineWidth = width; c.lineCap = "round"; c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo(mx, my, bx, by); c.stroke(); };
    if (p.beam < lv.start.links.length) stroke(thick + v.scale, INK);
    if (culprit) { c.globalAlpha = .3; stroke(thick * 3, "#cc3a28"); c.globalAlpha = 1; }
    stroke(thick, p.snapped || culprit ? loadColour(100) : result.percent ? loadColour(share) : "#8fa5a8");
  }
  const size = 9 * v.scale, hangs = lv.scene === "wall", edge = Math.max(2, v.scale * .4);
  for (const at of r.weights) {
    const [x, y] = [X(at.x), Y(at.y)], top = hangs ? y + size * .7 : y - size - thick * .9;
    if (hangs) line(c, x, y, x, top, edge, INK);
    c.fillStyle = "#c4702a"; c.strokeStyle = INK; c.lineWidth = edge;
    c.beginPath(); c.roundRect(x - size / 2, top, size, size, size * .1); c.fill(); c.stroke();
    c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "middle";
    const [amount, unit] = lv.weight.split(" ");
    c.font = `700 ${size * .36}px ${FONT}`; c.fillText(amount, x, top + size * .36);
    c.font = `600 ${size * .28}px ${FONT}`; c.fillText(unit, x, top + size * .7);
  }
  for (const [x, y] of r.joints) dot(c, X(x), Y(y), thick * .85, "#fff", Math.max(2, v.scale * .35));
  if (r.state === "breaking") {
    const text = Math.max(13, Math.min(22, v.scale * 3.6)), p = r.pieces[r.culprit];
    const say = (words: string, x: number, y: number) => {
      c.font = `600 ${text}px ${FONT}`;
      const half = c.measureText(words).width / 2 + text;
      label(c, words, Math.max(half, Math.min(w - half, x)), y, text, "#a82a1b");
    };
    if (p) say(result.squeezed[r.culprit] ? "Squeezed until it bent" : "Pulled apart", X((p.ax + p.bx) / 2), Y((p.ay + p.by) / 2) - thick * 2 - text * 1.6 - p.bow * v.scale);
    else {
      const at = result.loose[0] ?? r.joints[0];
      c.beginPath(); c.arc(X(at[0]), Y(at[1]), thick * 2.4, 0, 7); c.lineWidth = Math.max(3, v.scale * .6); c.strokeStyle = "#cc3a28"; c.stroke();
      say("This joint can swing", X(at[0]), Y(at[1]) - (hangs ? thick * 3 + text : size + thick * 2 + text));
    }
  }
  if (lv.scene === "ground") return;
  // Water in front of whatever has sunk, between the banks only.
  const water = waterAt(lv), deep = Math.max(h, Y(water - 8)), right = lv.scene === "wall" ? w : 0, span = lv.challenge.supports[1][0];
  c.globalAlpha = .6; c.fillStyle = "#9cc1cc"; c.beginPath();
  for (const [x, y] of lv.scene === "wall" ? [[X(-1), Y(water)], [X(-1), deep], [right, deep], [right, Y(water)]]
    : [[X(1), Y(water)], [X(3), Y(water - 8)], [X(3), deep], [X(span - 3), deep], [X(span - 3), Y(water - 8)], [X(span - 1), Y(water)]]) c.lineTo(x, y);
  c.fill(); c.globalAlpha = 1;
}

/** Words drawn into the clip, which travels without the page around it. */
export function drawCaption(c: Ctx, lv: Level, w: number, h: number, r: Replay, length: string) {
  const u = w / 720;
  c.fillStyle = INK; c.textBaseline = "alphabetic"; c.textAlign = "left";
  c.font = `700 ${34 * u}px ${FONT}`; c.fillText(`Strussa: ${lv.name}`, 32 * u, 58 * u);
  c.font = `500 ${25 * u}px ${FONT}`; c.fillText(`${length} of beam`, 32 * u, 94 * u);
  c.textAlign = "right"; c.font = `700 ${34 * u}px ${FONT}`; c.fillText(`${r.loadKn.toFixed(1)} of ${loadKn(lv)} kN`, w - 32 * u, 58 * u);
  if (r.state !== "loading" && r.state !== "breaking") {
    c.textAlign = "center"; c.font = `800 ${62 * u}px ${FONT}`;
    c.fillStyle = r.state === "held" ? "#1d6b46" : "#a82a1b";
    c.fillText(r.state === "held" ? "It held" : "It fell", w / 2, 178 * u);
  }
  c.fillStyle = "#f6faf9"; c.fillRect(0, h - 46 * u, w, 46 * u);
  c.fillStyle = INK; c.textAlign = "center"; c.font = `500 ${20 * u}px ${FONT}`;
  c.fillText("A game with a simplified model. Not safe to build.", w / 2, h - 16 * u);
}
