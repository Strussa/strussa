// The challenges. Each is data for the same core checker: supports, loads and links that must be there.
// "river" is the official bridge challenge. The others are practice, and adding one changes no protocol rule.
import type { Challenge, Link, Point } from "@strussa/core";

export type Design = { points: Point[]; links: Link[] };
type Box = { left: number; right: number; bottom: number; top: number };

export type Level = {
  id: string;
  /** Written into shared links, so it must never change. */
  number: number;
  name: string;
  goal: string;
  challenge: Challenge;
  /** What is there before the player starts. None of it can be moved or deleted. */
  start: Design;
  /** One answer that holds, with room to improve, and why each added beam is there. */
  example: Design;
  why: string[];
  lesson: string;
  /** Where joints may go, and what the screen shows. Decimetres. */
  area: Box; view: Box;
  scene: "gap" | "wall" | "ground";
  weight: string;
  /** How far a point leans at full load. For the picture only. */
  lean(x: number, y: number): Point;
};

const sag = (span: number) => (x: number): Point => [0, -1.6 * Math.max(0, (4 * x * (span - x)) / span ** 2)];
const build = (start: Design, points: Point[], links: Link[]): Design => ({ points: [...start.points, ...points], links: [...start.links, ...links] });

const footStart: Design = { points: [[0, 0], [30, 0], [60, 0]], links: [[0, 1], [1, 2]] };
const riverStart: Design = { points: [[0, 0], [50, 0], [100, 0]], links: [[0, 1], [1, 2]] };
const roadStart: Design = { points: [[0, 0], [40, 0], [80, 0], [120, 0]], links: [[0, 1], [1, 2], [2, 3]] };
const craneStart: Design = { points: [[0, 0], [0, 40], [60, 0]], links: [[0, 1]] };
const towerStart: Design = { points: [[30, 0], [70, 0], [50, 80]], links: [[0, 1]] };

export const LEVELS: Level[] = [
  {
    id: "foot", number: 1, name: "Footbridge", goal: "Cross 6 m and hold 200 kg.",
    challenge: { supports: [[0, 0], [60, 0]], loads: [[30, 0, 0, -2_000]], required_links: [[0, 0, 30, 0], [30, 0, 60, 0]] },
    start: footStart,
    example: build(footStart, [[30, 20]], [[0, 3], [2, 3], [1, 3]]),
    why: ["A sloping beam carries weight down to the bank.", "A second one leans against it, so neither can tip over.", "This upright hangs the middle of the deck from the top."],
    lesson: "The weight hangs from the top, and the two sloping beams push it out to the banks.",
    area: { left: -20, right: 80, bottom: -32, top: 50 }, view: { left: -10, right: 70, bottom: -38, top: 40 },
    scene: "gap", weight: "200 kg", lean: sag(60),
  },
  {
    id: "river", number: 2, name: "River bridge", goal: "Cross 10 m and hold 1 tonne.",
    challenge: { supports: [[0, 0], [100, 0]], loads: [[50, 0, 0, -10_000]], required_links: [[0, 0, 50, 0], [50, 0, 100, 0]] },
    start: riverStart,
    example: build(riverStart, [[50, 30]], [[0, 3], [2, 3], [1, 3]]),
    why: ["Start with a slope. Too flat and it gets squeezed harder.", "Lean a second slope against it. Too tall and the beams get long and bend.", "Hang the middle of the deck from the top."],
    lesson: "The same triangle as the footbridge, but the load is five times bigger, so the height matters.",
    area: { left: -30, right: 130, bottom: -50, top: 70 }, view: { left: -14, right: 114, bottom: -60, top: 56 },
    scene: "gap", weight: "1 t", lean: sag(100),
  },
  {
    id: "crane", number: 3, name: "Crane arm", goal: "Hold 1 tonne, 6 m out from a wall.",
    challenge: { supports: [[0, 0], [0, 40]], loads: [[60, 0, 0, -10_000]], required_links: [[0, 0, 0, 40]] },
    start: craneStart,
    example: build(craneStart, [[30, 0]], [[1, 2], [0, 3], [3, 2], [1, 3]]),
    why: ["A beam from high on the wall pulls the load up.", "A beam from low on the wall pushes it out. Stop halfway.", "Two short beams resist squeezing far better than one long one.", "Tie the halfway joint to the wall so it cannot swing."],
    lesson: "The top beam is pulled and the bottom one is squeezed. Squeezed beams need to be short.",
    area: { left: 0, right: 90, bottom: -36, top: 70 }, view: { left: -22, right: 84, bottom: -46, top: 62 },
    scene: "wall", weight: "1 t", lean: (x) => [0, -2.4 * (x / 60) ** 2],
  },
  {
    id: "tower", number: 4, name: "Windy tower", goal: "Hold an 800 kg tank 8 m up, with wind from the left.",
    challenge: { supports: [[30, 0], [70, 0]], loads: [[50, 80, 1_500, -8_000]], required_links: [[30, 0, 70, 0]] },
    start: towerStart,
    example: build(towerStart, [[40, 40], [60, 40]], [[0, 3], [3, 2], [1, 4], [4, 2], [3, 4], [1, 3]]),
    why: ["Build the left leg in two halves, because long legs bend.", "The second half reaches the tank.", "The right leg works hardest, because the wind pushes onto it.", "It goes in two halves as well.", "Tie the legs together at the middle.", "A diagonal stops the lower half from leaning over."],
    lesson: "Long legs bend, so they are split and tied in the middle. The diagonal takes the wind.",
    area: { left: 0, right: 100, bottom: 0, top: 100 }, view: { left: -4, right: 104, bottom: -14, top: 104 },
    scene: "ground", weight: "800 kg", lean: (_, y) => [1.8 * (y / 80) ** 2, 0],
  },
  {
    id: "road", number: 5, name: "Long road", goal: "Cross 12 m and hold 800 kg in two places.",
    challenge: { supports: [[0, 0], [120, 0]], loads: [[40, 0, 0, -8_000], [80, 0, 0, -8_000]], required_links: [[0, 0, 40, 0], [40, 0, 80, 0], [80, 0, 120, 0]] },
    start: roadStart,
    example: build(roadStart, [[40, 30], [80, 30]], [[0, 4], [1, 4], [4, 5], [3, 5], [2, 5], [1, 5]]),
    why: ["Slope up from the left bank to above the first load.", "Hang the first load from it.", "A level beam pushes across to the other side.", "Slope down to the right bank.", "Hang the second load.", "A diagonal stops the middle box from folding."],
    lesson: "A box with four sides can fold. One diagonal turns it into two triangles, which cannot.",
    area: { left: -20, right: 140, bottom: -50, top: 70 }, view: { left: -14, right: 134, bottom: -62, top: 60 },
    scene: "gap", weight: "800 kg", lean: sag(120),
  },
];
export const RIVER = LEVELS[1];
export const levelById = (id: string | null) => LEVELS.find((l) => l.id === id);
/** Total downward load in kilonewtons. */
export const loadKn = (lv: Level) => lv.challenge.loads.reduce((sum, [, , , fy]) => sum - fy / 1000, 0);
