// The player's drawing and every change they can make to it. Designs are never edited in place, so undo is a list of old ones.
import type { Link, Point } from "@strussa/core";
import { LEVELS, RIVER, type Design, type Level } from "./levels.ts";

export const MAX_POINTS = 32, MAX_LINKS = 60;

export type Change = Design | string;   // a string says why the change was refused

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const snap = ({ area }: Level, x: number, y: number): Point => [
  clamp(Math.round(x), area.left, area.right) + 0, clamp(Math.round(y), area.bottom, area.top) + 0,
];
const FIXED = "That part is fixed.";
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

export function movePoint(lv: Level, d: Design, i: number, p: Point): Change {
  if (i < lv.start.points.length) return FIXED;
  const there = pointAt(d, p);
  if (there >= 0 && there !== i) return "There is already a joint there.";
  return { points: d.points.map((q, k) => (k === i ? p : q)), links: d.links };
}

function dropLoose(lv: Level, d: Design): Design {
  const used = new Set(d.links.flat()), kept = d.points.map((_, i) => i).filter((i) => i < lv.start.points.length || used.has(i));
  const index = new Map(kept.map((old, i) => [old, i]));
  return { points: kept.map((i) => d.points[i]), links: d.links.map(([a, b]): Link => [index.get(a)!, index.get(b)!]) };
}
export function removeBeam(lv: Level, d: Design, k: number): Change {
  if (k < lv.start.links.length) return FIXED;
  return dropLoose(lv, { points: d.points, links: d.links.filter((_, i) => i !== k) });
}
export function removePoint(lv: Level, d: Design, i: number): Change {
  if (i < lv.start.points.length) return FIXED;
  const links = d.links.filter((l) => !l.includes(i));
  const swap = (v: number) => (v > i ? v - 1 : v);
  return dropLoose(lv, { points: d.points.filter((_, k) => k !== i), links: links.map(([a, b]): Link => [swap(a), swap(b)]) });
}

/** Joints that no beam uses are leftovers of drawing, not part of the bridge. */
export const tidy = dropLoose;

/**
 * Text for the end of a shared address, in base64url: version, counts, points (int16), links.
 * Version 1 is always the river bridge, so early links keep working. Version 2 adds the challenge number after the version.
 */
export function encode(lv: Level, design: Design): string {
  const d = dropLoose(lv, design), head = lv === RIVER ? [1] : [2, lv.number];
  const view = new DataView(new ArrayBuffer(head.length + 2 + d.points.length * 4 + d.links.length * 2));
  let o = 0;
  for (const v of [...head, d.points.length, d.links.length]) view.setUint8(o++, v);
  for (const v of d.points.flat()) { view.setInt16(o, v, true); o += 2; }
  for (const v of d.links.flat()) view.setUint8(o++, v);
  return btoa(String.fromCharCode(...new Uint8Array(view.buffer))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** Shared links are written by strangers, so anything unexpected returns null. */
export function decode(text: string): { level: Level; design: Design } | null {
  if (text.length > 400 || !/^[\w-]+$/.test(text)) return null;
  let all: Uint8Array;
  try { all = Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)); } catch { return null; }
  const level = all[0] === 1 ? RIVER : all[0] === 2 ? LEVELS.find((l) => l !== RIVER && l.number === all[1]) : undefined;
  if (!level) return null;
  const bytes = all.slice(all[0]), [n, m] = bytes;                    // the version is also the number of bytes before the counts
  if (n > MAX_POINTS || m > MAX_LINKS || bytes.length !== 2 + n * 4 + m * 2) return null;
  const view = new DataView(bytes.buffer), points: Point[] = [], links: Link[] = [], { area, start } = level;
  for (let i = 0; i < n; i++) points.push([view.getInt16(2 + i * 4, true), view.getInt16(4 + i * 4, true)]);
  for (let k = 0; k < m; k++) links.push([bytes[2 + n * 4 + k * 2], bytes[3 + n * 4 + k * 2]]);
  const inside = ([x, y]: Point) => x >= area.left && x <= area.right && y >= area.bottom && y <= area.top;
  if (!points.every(inside) || new Set(points.map(String)).size !== n) return null;
  if (links.some(([a, b]) => a === b || a >= n || b >= n)) return null;
  if (new Set(links.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`)).size !== m) return null;
  const starts = (have: number[][], want: number[][]) => want.every((w, i) => String(have[i]) === String(w));
  return starts(points, start.points) && starts(links, start.links) ? { level, design: { points, links } } : null;
}
