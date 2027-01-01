// Plays back a verdict that check() already gave. Nothing here can change whether a design passes.
import type { Code } from "@strussa/core";
import { tidy } from "./design.ts";
import type { Result } from "./evaluate.ts";
import { loadKn, type Design, type Level } from "./levels.ts";

export const STEP = 1 / 120;
const DROP = 0.6, RAMP = 2, HOLD = 1.2, PAUSE = 1.5, FALL = 2.6, GRAVITY = 98, WATER = -56;   // seconds and decimetres

type Particle = { x: number; y: number; px: number; py: number; /** 0 is held still. */ give: number };
type Piece = { a: number; b: number; length: number; beam: number; snapped: boolean };

export type Replay = {
  time: number;
  /** Share of the full load applied so far, 0 to 1. */
  load: number;
  loadKn: number;
  /** "breaking" is a pause on the moment of failure, so the player can see what gave way. */
  state: "loading" | "breaking" | "falling" | "held" | "fell";
  /** The beam that gives way, or -1. */
  culprit: number;
  pieces: { ax: number; ay: number; bx: number; by: number; beam: number; snapped: boolean; /** How far the middle bends, in decimetres. */ bow: number }[];
  joints: [number, number][];
  weights: { x: number; y: number }[];
  done: boolean;
  step(): void;
};

/** Share of the load at which the picture shows the design failing. */
export function breakingShare(code: Code, percent: number[] | null): number {
  if (code === "OK") return 1;
  if ((code === "STRENGTH" || code === "BUCKLING") && percent) return Math.min(1, 100 / Math.max(...percent));
  return 0.12;                                                       // loose designs fold almost at once
}

export function createReplay(lv: Level, drawing: Design, result: Result): Replay {
  const d = tidy(lv, drawing), breaksAt = breakingShare(result.code, result.percent), full = loadKn(lv);
  const culprit = result.code === "STRENGTH" || result.code === "BUCKLING" ? result.busiest : -1;
  const find = ([x, y]: readonly number[]) => d.points.findIndex((p) => p[0] === x && p[1] === y);
  const supports = lv.challenge.supports.map(find), loaded = lv.challenge.loads.map(find);
  const floor = lv.scene === "ground" ? 0 : -Infinity, wind = lv.challenge.loads.some(([, , fx]) => fx > 0) ? 25 : 0;
  const particles: Particle[] = [], pieces: Piece[] = [];
  let weights: Particle[] = [], loosened = 0, brokeAt = 0, fellAt = 0;
  // Joints come apart outwards from the load.
  const far = (i: number) => Math.hypot(d.points[i][0] - d.points[loaded[0]][0], d.points[i][1] - d.points[loaded[0]][1]);
  const outward = d.points.map((_, i) => i).sort((i, j) => far(i) - far(j) || i - j);

  const placed = (i: number): [number, number] => {
    const [x, y] = d.points[i], [dx, dy] = lv.lean(x, y);
    return [x + dx * replay.load, y + dy * replay.load];
  };
  const particle = (x: number, y: number, give = 1, kick = 0): number =>
    particles.push({ x, y, px: x - kick * STEP, py: y, give }) - 1;
  const piece = (a: number, b: number, beam: number, snapped = false) => {
    pieces.push({ a, b, beam, snapped, length: Math.hypot(particles[a].x - particles[b].x, particles[a].y - particles[b].y) });
  };

  function startFall() {
    fellAt = replay.time;
    replay.state = "falling";
    d.points.forEach((_, i) => particle(...placed(i), supports.includes(i) ? 0 : loaded.includes(i) ? 0.15 : 1));
    d.links.forEach(([a, b], k) => {
      if (k !== culprit) return piece(a, b, k);
      const [p, q] = [particles[a], particles[b]], x = (p.x + q.x) / 2, y = (p.y + q.y) / 2;
      piece(a, particle(x, y, 1, -25), k, true);
      piece(particle(x, y, 1, 25), b, k, true);
    });
    weights = loaded.map((i) => particles[i]);
  }

  function loosen(joint: number) {
    const from = particles[joint], stays = lv.scene !== "gap" && supports.includes(joint);   // walls and ground keep their own beam
    weights = weights.map((w) => (w === from ? { ...from, give: 1 } : w));
    let first = true;
    for (const p of pieces) for (const end of ["a", "b"] as const) {
      if (p[end] !== joint) continue;
      if (first) { first = false; if (!stays) from.give = 1; continue; }
      p[end] = particles.push({ ...from, give: 1 }) - 1;
    }
  }

  function move(p: Particle) {
    if (p.give === 0) return;
    const drag = p.y < WATER ? 0.94 : 0.9995, vx = (p.x - p.px) * drag, vy = (p.y - p.py) * drag;
    p.px = p.x; p.py = p.y;
    p.x += vx + wind * STEP * STEP; p.y += vy - GRAVITY * STEP * STEP;
    if (p.y < floor) { p.y = p.py = floor; p.px = p.x - vx * 0.6; }
  }

  function fall() {
    const since = replay.time - fellAt;
    while (loosened < outward.length && since > 0.45 + loosened * Math.min(0.12, 0.8 / outward.length)) loosen(outward[loosened++]);
    particles.forEach(move);
    for (const w of weights) if (!particles.includes(w)) move(w);
    for (let pass = 0; pass < 12; pass++) for (const { a, b, length } of pieces) {
      const p = particles[a], q = particles[b], dx = q.x - p.x, dy = q.y - p.y, now = Math.hypot(dx, dy) || 1, give = p.give + q.give;
      if (!give) continue;
      const pull = (now - length) / now / give;
      p.x += dx * pull * p.give; p.y = Math.max(floor, p.y + dy * pull * p.give);
      q.x -= dx * pull * q.give; q.y = Math.max(floor, q.y - dy * pull * q.give);
    }
    if (since >= FALL) { replay.state = "fell"; replay.done = true; }
  }

  function pose() {
    if (replay.state === "falling" || replay.state === "fell") {
      replay.joints = [];
      replay.pieces = pieces.map(({ a, b, beam, snapped }) => ({ ax: particles[a].x, ay: particles[a].y, bx: particles[b].x, by: particles[b].y, beam, snapped, bow: 0 }));
      replay.weights = weights.map(({ x, y }) => ({ x, y }));
      return;
    }
    const breaking = replay.state === "breaking" ? Math.min(1, (replay.time - brokeAt) / 0.5) : 0;
    replay.joints = d.points.map((_, i) => placed(i));
    replay.pieces = d.links.map(([a, b], beam) => {
      const [[ax, ay], [bx, by]] = [replay.joints[a], replay.joints[b]], length = Math.hypot(ax - bx, ay - by);
      const use = result.squeezed[beam] ? ((result.percent?.[beam] ?? 0) * replay.load) / 100 : 0;
      return { ax, ay, bx, by, beam, snapped: false, bow: length * (0.035 * Math.min(1, use) ** 3 + (beam === culprit && use ? 0.11 * breaking : 0)) };
    });
    const drop = Math.min(1, replay.time / DROP), away = (lv.scene === "wall" ? -30 : 34) * (1 - drop * drop);
    replay.weights = loaded.map((i) => ({ x: replay.joints[i][0], y: replay.joints[i][1] + away }));
  }

  const replay: Replay = {
    time: 0, load: 0, loadKn: 0, state: "loading", culprit, pieces: [], joints: [], weights: [], done: false,
    step() {
      if (replay.done) return;
      replay.time += STEP;
      if (replay.state === "loading") {
        replay.load = Math.min(breaksAt, Math.max(0, (replay.time - DROP) / RAMP));
        replay.loadKn = replay.load * full;
        if (replay.load >= breaksAt) { brokeAt = replay.time; replay.state = result.code === "OK" ? "held" : "breaking"; }
      } else if (replay.state === "breaking") { if (replay.time - brokeAt >= PAUSE) startFall(); }
      else if (replay.state === "falling") fall();
      else if (replay.time - brokeAt >= HOLD) replay.done = true;
      pose();
    },
  };
  pose();
  return replay;
}
