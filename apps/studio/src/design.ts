// The player's drawing and every change they can make to it. Designs are never edited in place, so undo is a list of old ones.
import type { Challenge, Link, Point } from "@strussa/core";

export type Design = { points: Point[]; links: Link[] };

export const CHALLENGE: Challenge = {
  supports: [[0, 0], [100, 0]],
  loads: [[50, 0, 0, -10_000]],
  required_links: [[0, 0, 50, 0], [50, 0, 100, 0]],
};
/** Points 0 to 2 and links 0 to 1 are the deck. They cannot be moved or deleted. */
export const FIXED_POINTS = 3, FIXED_LINKS = 2, MIDDLE = 1;
export const START: Design = { points: [[0, 0], [50, 0], [100, 0]], links: [[0, 1], [1, 2]] };
/** Where joints may be placed in the studio, in decimetres. The protocol itself allows more. */
export const AREA = { left: -30, right: 130, bottom: -50, top: 70 };
export const MAX_POINTS = 32, MAX_LINKS = 60;

export type Change = Design | string;   // a string says why the change was refused

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const snap = (x: number, y: number): Point => [
  clamp(Math.round(x), AREA.left, AREA.right) + 0, clamp(Math.round(y), AREA.bottom, AREA.top) + 0,
];
export const pointAt = (d: Design, [x, y]: Point) => d.points.findIndex((p) => p[0] === x && p[1] === y);
export const linkBetween = (d: Design, a: number, b: number) =>
  d.links.findIndex((l) => (l[0] === a && l[1] === b) || (l[0] === b && l[1] === a));

export function addPoint(d: Design, p: Point): Change {
  if (pointAt(d, p) >= 0) return "There is already a joint there.";
  if (d.points.length >= MAX_POINTS) return `A bridge can have at most ${MAX_POINTS} joints.`;
  return { points: [...d.points, p], links: d.links };
}

/** Joins point `a` to the point at `p`, creating it if needed. */
export function addBeam(d: Design, a: number, p: Point): Change {
  let b = pointAt(d, p);
  if (b === a) return "A beam needs two different joints.";
  if (b >= 0 && linkBetween(d, a, b) >= 0) return "Those joints are already connected.";
  if (d.links.length >= MAX_LINKS) return `A bridge can have at most ${MAX_LINKS} beams.`;
  let next = d;
  if (b < 0) {
    const added = addPoint(d, p);
    if (typeof added === "string") return added;
    next = added;
    b = d.points.length;
  }
  return { points: next.points, links: [...d.links, [a, b]] };
}

export function movePoint(d: Design, i: number, p: Point): Change {
  if (i < FIXED_POINTS) return "The deck is fixed.";
  const there = pointAt(d, p);
  if (there >= 0 && there !== i) return "There is already a joint there.";
  return { points: d.points.map((q, k) => (k === i ? p : q)), links: d.links };
}

function dropLoose(d: Design): Design {
  const used = new Set(d.links.flat()), kept = d.points.map((_, i) => i).filter((i) => i < FIXED_POINTS || used.has(i));
  const index = new Map(kept.map((old, i) => [old, i]));
  return { points: kept.map((i) => d.points[i]), links: d.links.map(([a, b]): Link => [index.get(a)!, index.get(b)!]) };
}
export function removeBeam(d: Design, k: number): Change {
  if (k < FIXED_LINKS) return "The deck is fixed.";
  return dropLoose({ points: d.points, links: d.links.filter((_, i) => i !== k) });
}
export function removePoint(d: Design, i: number): Change {
  if (i < FIXED_POINTS) return "The deck is fixed.";
  const links = d.links.filter((l) => !l.includes(i)), last = d.points.length - 1;
  const swap = (v: number) => (v > i ? v - 1 : v);
  return last < FIXED_POINTS ? d : dropLoose({ points: d.points.filter((_, k) => k !== i), links: links.map(([a, b]): Link => [swap(a), swap(b)]) });
}

/** Joints that no beam uses are leftovers of drawing, not part of the bridge. */
export const tidy = dropLoose;

const LINK_VERSION = 1;
/** Text for the end of a shared address: version, counts, points (int16), links, in base64url. */
export function encode(design: Design): string {
  const d = dropLoose(design), view = new DataView(new ArrayBuffer(3 + d.points.length * 4 + d.links.length * 2));
  let o = 0;
  for (const v of [LINK_VERSION, d.points.length, d.links.length]) view.setUint8(o++, v);
  for (const v of d.points.flat()) { view.setInt16(o, v, true); o += 2; }
  for (const v of d.links.flat()) view.setUint8(o++, v);
  return btoa(String.fromCharCode(...new Uint8Array(view.buffer))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** Shared links are written by strangers, so anything unexpected returns null. */
export function decode(text: string): Design | null {
  if (text.length > 400 || !/^[\w-]+$/.test(text)) return null;
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)); } catch { return null; }
  const [version, n, m] = bytes;
  if (version !== LINK_VERSION || n > MAX_POINTS || m > MAX_LINKS || bytes.length !== 3 + n * 4 + m * 2) return null;
  const view = new DataView(bytes.buffer), points: Point[] = [], links: Link[] = [];
  for (let i = 0; i < n; i++) points.push([view.getInt16(3 + i * 4, true), view.getInt16(5 + i * 4, true)]);
  for (let k = 0; k < m; k++) links.push([bytes[3 + n * 4 + k * 2], bytes[4 + n * 4 + k * 2]]);
  const inside = ([x, y]: Point) => x >= AREA.left && x <= AREA.right && y >= AREA.bottom && y <= AREA.top;
  if (!points.every(inside) || new Set(points.map(String)).size !== n) return null;
  if (links.some(([a, b]) => a === b || a >= n || b >= n)) return null;
  if (new Set(links.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`)).size !== m) return null;
  const starts = (have: number[][], want: number[][]) => want.every((w, i) => String(have[i]) === String(w));
  return starts(points, START.points) && starts(links, START.links) ? { points, links } : null;
}
