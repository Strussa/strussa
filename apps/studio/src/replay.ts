// Plays back a verdict that check() already gave. Nothing here can change whether a bridge passes.
import type { Code } from "@strussa/core";
import { MIDDLE, tidy, type Design } from "./design.ts";
import type { Result } from "./evaluate.ts";

export const STEP = 1 / 120;
const DROP = 0.6, RAMP = 2, HOLD = 1.2, FALL = 2.6, GRAVITY = 98, WATER = -56;   // seconds and decimetres
const LOAD_KN = 10;

type Particle = { x: number; y: number; px: number; py: number; /** 0 is held still. */ give: number };
type Piece = { a: number; b: number; length: number; beam: number; snapped: boolean };

export type Replay = {
  time: number;
  /** Share of the full load applied so far, 0 to 1. */
  load: number;
  loadKn: number;
  state: "loading" | "falling" | "held" | "fell";
  pieces: { ax: number; ay: number; bx: number; by: number; beam: number; snapped: boolean }[];
  joints: [number, number][];
  weight: { x: number; y: number };
  done: boolean;
  step(): void;
};

/** Share of the load at which the picture shows the bridge failing. */
export function breakingShare(code: Code, percent: number[] | null): number {
  if (code === "OK") return 1;
  if ((code === "STRENGTH" || code === "BUCKLING") && percent) return Math.min(1, 100 / Math.max(...percent));
  return 0.12;                                                       // loose bridges fold almost at once
}

export function createReplay(drawing: Design, result: Result): Replay {
  const d = tidy(drawing), breaksAt = breakingShare(result.code, result.percent);
  const snaps = result.code === "STRENGTH" || result.code === "BUCKLING" ? result.busiest : -1;
  const particles: Particle[] = [], pieces: Piece[] = [];
  let weight: Particle | null = null, loosened = 0, fellAt = 0;
  // Joints come apart outwards from the middle.
  const outward = d.points.map((_, i) => i).sort((i, j) => far(i) - far(j) || i - j);
  function far(i: number) { return Math.hypot(d.points[i][0] - d.points[MIDDLE][0], d.points[i][1]); }

  const sag = (x: number) => 1.6 * replay.load * Math.max(0, (4 * x * (100 - x)) / 10_000);
  const placed = (i: number): [number, number] => [d.points[i][0], d.points[i][1] - sag(d.points[i][0])];
  const particle = (x: number, y: number, give = 1, kick = 0): number =>
    particles.push({ x, y, px: x - kick * STEP, py: y, give }) - 1;
  const piece = (a: number, b: number, beam: number, snapped = false) => {
    pieces.push({ a, b, beam, snapped, length: Math.hypot(particles[a].x - particles[b].x, particles[a].y - particles[b].y) });
  };

  function startFall() {
    fellAt = replay.time;
    replay.state = "falling";
    d.points.forEach((_, i) => particle(...placed(i), i === 0 || i === 2 ? 0 : i === MIDDLE ? 0.15 : 1));
    d.links.forEach(([a, b], k) => {
      if (k !== snaps) return piece(a, b, k);
      const [p, q] = [particles[a], particles[b]], x = (p.x + q.x) / 2, y = (p.y + q.y) / 2;
      piece(a, particle(x, y, 1, -25), k, true);
      piece(particle(x, y, 1, 25), b, k, true);
    });
    weight = particles[MIDDLE];
  }

  function loosen(joint: number) {
    const from = particles[joint];
    if (from === weight) weight = { ...from, give: 1 };
    let first = true;
    for (const p of pieces) for (const end of ["a", "b"] as const) {
      if (p[end] !== joint) continue;
      if (first) { first = false; from.give = 1; continue; }
      p[end] = particles.push({ ...from, give: 1 }) - 1;
    }
  }

  function move(p: Particle) {
    if (p.give === 0) return;
    const drag = p.y < WATER ? 0.94 : 0.9995, vx = (p.x - p.px) * drag, vy = (p.y - p.py) * drag;
    p.px = p.x; p.py = p.y;
    p.x += vx; p.y += vy - GRAVITY * STEP * STEP;
  }

  function fall() {
    const since = replay.time - fellAt;
    while (loosened < outward.length && since > 0.45 + loosened * Math.min(0.12, 0.8 / outward.length)) loosen(outward[loosened++]);
    particles.forEach(move);
    if (weight && !particles.includes(weight)) move(weight);
    for (let pass = 0; pass < 12; pass++) for (const { a, b, length } of pieces) {
      const p = particles[a], q = particles[b], dx = q.x - p.x, dy = q.y - p.y, now = Math.hypot(dx, dy) || 1, give = p.give + q.give;
      if (!give) continue;
      const pull = (now - length) / now / give;
      p.x += dx * pull * p.give; p.y += dy * pull * p.give;
      q.x -= dx * pull * q.give; q.y -= dy * pull * q.give;
    }
    if (since >= FALL) { replay.state = "fell"; replay.done = true; }
  }

  function pose() {
    if (replay.state === "loading" || replay.state === "held") {
      replay.joints = d.points.map((_, i) => placed(i));
      replay.pieces = d.links.map(([a, b], beam) => {
        const [[ax, ay], [bx, by]] = [replay.joints[a], replay.joints[b]];
        return { ax, ay, bx, by, beam, snapped: false };
      });
      const drop = Math.min(1, replay.time / DROP);
      replay.weight = { x: 50, y: replay.joints[MIDDLE][1] + 34 * (1 - drop * drop) };
      return;
    }
    replay.joints = [];
    replay.pieces = pieces.map(({ a, b, beam, snapped }) => ({ ax: particles[a].x, ay: particles[a].y, bx: particles[b].x, by: particles[b].y, beam, snapped }));
    replay.weight = { x: weight!.x, y: weight!.y };
  }

  const replay: Replay = {
    time: 0, load: 0, loadKn: 0, state: "loading", pieces: [], joints: [], weight: { x: 50, y: 34 }, done: false,
    step() {
      if (replay.done) return;
      replay.time += STEP;
      if (replay.state === "loading") {
        replay.load = Math.min(breaksAt, Math.max(0, (replay.time - DROP) / RAMP));
        replay.loadKn = replay.load * LOAD_KN;
        if (replay.load >= breaksAt) result.code === "OK" ? (replay.state = "held") : startFall();
      } else if (replay.state === "falling") fall();
      else if (replay.time >= DROP + RAMP + HOLD) replay.done = true;
      pose();
    },
  };
  pose();
  return replay;
}
