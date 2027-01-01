import { canRecord, recordClip } from "./clip.ts";
import {
  addBeam, addPoint, decode, encode, FIXED_LINKS, FIXED_POINTS, movePoint, removeBeam, removePoint, snap, START, type Change, type Design,
} from "./design.ts";
import { drawReplay, drawScene, fitView, type Scene, type View } from "./draw.ts";
import { advice, evaluate, formatLength } from "./evaluate.ts";
import { breakingShare, createReplay, STEP, type Replay } from "./replay.ts";

type Tool = "beam" | "move" | "delete";
const $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const stage = $<HTMLCanvasElement>("stage"), c = stage.getContext("2d")!;

// Saved on this device only. Storage can be blocked, in which case nothing is remembered.
const load = (key: string): Design | null => { try { return decode(localStorage.getItem(key) ?? ""); } catch { return null; } };
const save = (key: string, d: Design) => { try { localStorage.setItem(key, encode(d)); } catch { /* not remembered */ } };
const DRAFT = "strussa:draft:v1", BEST = "strussa:best:v1";

let history: Design[] = [load(DRAFT) ?? START], at = 0;
let result = evaluate(history[0]), preview: Design | null = null;     // preview: a move that has not been let go yet
let tool: Tool = "beam", selected = -1, hover = -1, draft: Scene["draft"] = null, replay: Replay | null = null;
let width = 0, height = 0, view: View = { scale: 1, x: 0, y: 0 }, zoomed = false;
let best = Infinity;
const design = () => preview ?? history[at];

{ const d = load(BEST), r = d && evaluate(d); if (r?.code === "OK") best = r.length; }   // re-checked, never trusted

// ---- Drawing and page state

let queued = false;
function refresh() {
  if (queued || !width) return;                                      // nothing to paint until the canvas has a size
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if (replay) drawReplay(c, view, width, height, replay, result);
    else drawScene(c, view, width, height, { design: design(), result, selected, hover, draft });
    stage.dataset.view = `${view.scale},${view.x},${view.y}`;
  });
}

function update() {
  result = evaluate(design());
  const d = design(), busy = replay !== null, movable = tool === "move" && selected >= FIXED_POINTS && !busy;
  $("length").textContent = formatLength(result.length);
  $("best").textContent = best === Infinity ? "None yet" : formatLength(best);
  $("advice").textContent = advice(result, d.links.length);
  $("advice").hidden = busy;
  $("nudge").hidden = !movable;
  if (movable) $("where").textContent = `${(d.points[selected][0] / 10).toFixed(1)}, ${(d.points[selected][1] / 10).toFixed(1)} m`;
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-tool]")) { b.setAttribute("aria-pressed", String(b.dataset.tool === tool)); b.disabled = busy; }
  $("undo").disabled = busy || at === 0;
  $("redo").disabled = busy || at === history.length - 1;
  $("clear").disabled = busy || d.links.length === FIXED_LINKS && d.points.length === FIXED_POINTS;
  $("fit").disabled = busy || !zoomed;
  $("share").disabled = $("test").disabled = busy;
  refresh();
}

let toastTimer = 0;
function toast(text: string) {
  $("toast").textContent = text; $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { $("toast").hidden = true; }, 2600);
}

function commit(change: Change): boolean {
  preview = null;
  if (typeof change === "string") { toast(change); update(); return false; }
  history = [...history.slice(0, at + 1), change].slice(-200);
  at = history.length - 1;
  save(DRAFT, change);
  update();
  return true;
}
function travel(by: number) {
  if (replay || !history[at + by]) return;
  at += by; selected = -1; draft = null;
  save(DRAFT, history[at]);
  update();
}
function choose(t: Tool) { if (!replay) { tool = t; selected = -1; draft = null; update(); } }

// ---- Pointer input: one finger draws, two fingers zoom

const world = (x: number, y: number): [number, number] => [(x - view.x) / view.scale, (view.y - y) / view.scale];
function nearestPoint(x: number, y: number, reach: number): number {
  let found = -1;
  design().points.forEach(([px, py], i) => {
    const gap = Math.hypot(view.x + px * view.scale - x, view.y - py * view.scale - y);
    if (gap < reach) { reach = gap; found = i; }
  });
  return found;
}
function nearestBeam(x: number, y: number, reach: number): number {
  let found = -1;
  const d = design();
  d.links.forEach(([a, b], k) => {
    const [ax, ay, bx, by] = [...d.points[a], ...d.points[b]].map((v, i) => (i % 2 ? view.y - v * view.scale : view.x + v * view.scale));
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    const gap = Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y);
    if (gap < reach) { reach = gap; found = k; }
  });
  return found;
}
const reachOf = (e: PointerEvent) => (e.pointerType === "mouse" ? 14 : 26);
/** The joint under the pointer if there is one, otherwise the nearest grid point. */
function target(x: number, y: number, reach: number): [number, number] {
  const i = nearestPoint(x, y, reach);
  return i >= 0 ? design().points[i] : snap(...world(x, y));
}

const fingers = new Map<number, { x: number; y: number }>();
let press: { x: number; y: number; point: number; moved: boolean; pinched: boolean } | null = null;
const spot = (e: { clientX: number; clientY: number }) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

function zoom(by: number, x: number, y: number) {
  const fit = fitView(width, height).scale, scale = Math.max(fit, Math.min(fit * 8, view.scale * by)), k = scale / view.scale;
  view = { scale, x: x - (x - view.x) * k, y: y - (y - view.y) * k };
  pan(0, 0);
}
function pan(dx: number, dy: number) {
  const fit = fitView(width, height);
  zoomed = view.scale > fit.scale * 1.001;
  if (!zoomed) view = fit;
  else {
    const inside = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    view.x = inside(view.x + dx, width / 2 - 130 * view.scale, width / 2 + 30 * view.scale);
    view.y = inside(view.y + dy, height / 2 - 50 * view.scale, height / 2 + 70 * view.scale);
  }
  $("fit").disabled = !zoomed;
  refresh();
}

stage.addEventListener("pointerdown", (e) => {
  if (replay || (e.pointerType === "mouse" && e.button !== 0)) return;
  stage.setPointerCapture(e.pointerId);
  const p = spot(e);
  fingers.set(e.pointerId, p);
  if (fingers.size > 1) { if (press) press.pinched = true; preview = null; draft = null; hover = -1; update(); return; }
  press = { ...p, point: nearestPoint(p.x, p.y, reachOf(e)), moved: false, pinched: false };
  if (tool === "move") { selected = press.point; update(); }
});

stage.addEventListener("pointermove", (e) => {
  if (replay) return;
  const p = spot(e), before = fingers.get(e.pointerId), reach = reachOf(e);
  if (!before || !press) {
    if (e.pointerType !== "mouse") return;
    hover = nearestPoint(p.x, p.y, reach);
    draft = tool === "beam" && selected >= 0 ? { from: selected, to: target(p.x, p.y, reach) } : null;
    return refresh();
  }
  if (fingers.size === 2) {
    const other = [...fingers].find(([id]) => id !== e.pointerId)![1], gap = (q: { x: number; y: number }) => Math.hypot(q.x - other.x, q.y - other.y) || 1;
    zoom(gap(p) / gap(before), (p.x + other.x) / 2, (p.y + other.y) / 2);
    pan((p.x - before.x) / 2, (p.y - before.y) / 2);
    fingers.set(e.pointerId, p);
    return;
  }
  fingers.set(e.pointerId, p);
  if (press.pinched) return;
  if (!press.moved && Math.hypot(p.x - press.x, p.y - press.y) < (e.pointerType === "mouse" ? 4 : 9)) return;
  press.moved = true;
  if (press.point < 0 || tool === "delete") return pan(p.x - before.x, p.y - before.y);
  if (tool === "beam") { selected = press.point; draft = { from: press.point, to: target(p.x, p.y, reach) }; return refresh(); }
  if (press.point < FIXED_POINTS) return;
  const moved = movePoint(history[at], press.point, snap(...world(p.x, p.y)));
  if (typeof moved !== "string") { preview = moved; update(); }
});

function release(e: PointerEvent, cancelled: boolean) {
  if (!fingers.delete(e.pointerId) || !press || fingers.size) return;
  const p = spot(e), { point, moved, pinched } = press, reach = reachOf(e);
  press = null;
  if (cancelled || pinched) { preview = null; draft = null; return update(); }
  if (tool === "beam") {
    if (moved && point < 0) return update();
    const from = moved ? point : selected;
    draft = null;
    if (!moved && from < 0) {                                        // first tap: pick a joint, or place a new one
      if (point >= 0) selected = point;
      else if (commit(addPoint(history[at], snap(...world(p.x, p.y))))) selected = history[at].points.length - 1;
      return update();
    }
    if (!moved && point === from) { selected = -1; return update(); }
    const to = target(p.x, p.y, reach);
    if (moved && nearestPoint(p.x, p.y, reach) === from) { selected = -1; return update(); }
    selected = -1;
    commit(addBeam(history[at], from, to));
  } else if (tool === "move") {
    if (preview) commit(preview);
    else if (moved && point >= 0 && point < FIXED_POINTS) toast("The deck is fixed.");
    else update();
  } else if (!moved) {
    const beam = point < 0 ? nearestBeam(p.x, p.y, reach) : -1;
    if (point >= 0) commit(removePoint(history[at], point));
    else if (beam >= 0) commit(removeBeam(history[at], beam));
  }
}
stage.addEventListener("pointerup", (e) => release(e, false));
stage.addEventListener("pointercancel", (e) => release(e, true));
stage.addEventListener("pointerleave", () => { if (!press) { hover = -1; draft = null; refresh(); } });
stage.addEventListener("wheel", (e) => { e.preventDefault(); if (!replay) { const p = spot(e); zoom(Math.exp(-e.deltaY / 400), p.x, p.y); } }, { passive: false });

// ---- Buttons and keys

function nudge(dx: number, dy: number) {
  if (replay || tool !== "move" || selected < FIXED_POINTS) return;
  const [x, y] = history[at].points[selected];
  const to = snap(x + dx, y + dy);
  if (to[0] !== x || to[1] !== y) commit(movePoint(history[at], selected, to));
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-tool]")) b.onclick = () => choose(b.dataset.tool as Tool);
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-nudge]")) b.onclick = () => { const [x, y] = b.dataset.nudge!.split(",").map(Number); nudge(x, y); };
$("undo").onclick = () => travel(-1);
$("redo").onclick = () => travel(1);
$("clear").onclick = () => { selected = -1; commit(START); toast("Cleared. Undo brings it back."); };
$("fit").onclick = () => { view = fitView(width, height); pan(0, 0); };

addEventListener("keydown", (e) => {
  if ($<HTMLDialogElement>("share-box").open) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && key === "z") { e.preventDefault(); return travel(e.shiftKey ? 1 : -1); }
  if (e.ctrlKey || e.metaKey || e.altKey || replay) return;
  const arrows: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, 1], arrowdown: [0, -1] };
  if (arrows[key]) { if (selected >= 0) e.preventDefault(); nudge(...arrows[key]); }
  else if (key === "escape") { selected = -1; draft = null; update(); }
  else if ((key === "delete" || key === "backspace") && selected >= 0) { const i = selected; selected = -1; commit(removePoint(history[at], i)); }
  else if (key === "b") choose("beam"); else if (key === "m") choose("move"); else if (key === "d") choose("delete");
});

// ---- Load test

function runTest() {
  if (replay && !replay.done) return;
  selected = -1; draft = null; hover = -1;
  view = fitView(width, height); zoomed = false;
  const d = history[at], previous = best;
  replay = createReplay(d, evaluate(d));                             // the verdict is settled here, before anything moves
  $("outcome").hidden = true;
  update();
  if (result.code === "OK" && result.length < best) { best = result.length; save(BEST, d); }
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) while (!replay.done) replay.step();
  let last = performance.now(), owed = 0;
  const frame = (now: number) => {
    if (!replay) return;
    owed += Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
    for (; owed >= STEP; owed -= STEP) replay.step();
    refresh();
    if (!replay.done) return void requestAnimationFrame(frame);
    showOutcome(previous);
  };
  requestAnimationFrame(frame);
}

function showOutcome(previous: number) {
  const held = result.code === "OK", now = formatLength(result.length);
  $("outcome-title").textContent = held ? `It held, with ${now} of beam` : "It fell";
  const kn = (breakingShare(result.code, result.percent) * 10).toFixed(1);
  $("outcome-text").textContent = !held
    ? result.code === "BUCKLING" ? `A beam bent and snapped at ${kn} of 10 kN. Shorter beams resist squeezing better.`
      : result.code === "STRENGTH" ? `A beam snapped at ${kn} of 10 kN. Give the load another path.`
      : "The joints folded before the load was on. Brace every joint with triangles."
    : previous === Infinity ? "Your first bridge. Now try to hold the load with less."
      : result.length < previous ? `New best, ${formatLength(previous - result.length)} less than before.`
      : result.length === previous ? "That matches your best." : `Your best is still ${formatLength(previous)}.`;
  $("best").textContent = best === Infinity ? "None yet" : formatLength(best);
  $("outcome").hidden = false;
  $("again").focus({ preventScroll: true });
}
$("test").onclick = runTest;
$("watch").onclick = runTest;
$("again").onclick = () => { replay = null; $("outcome").hidden = true; update(); };

// ---- Sharing

let clip: File | null = null, clipUrl = "", clipOf = "";
function openShare() {
  const d = history[at], text = encode(d), link = `${location.origin}${location.pathname}#d=${text}`;
  $<HTMLInputElement>("share-link").value = link;
  $("send").hidden = !navigator.share;
  $("share-note").textContent = "";
  if (clipOf !== text) { clip = null; $("clip-file").hidden = $("clip-send").hidden = true; }
  $("clip").hidden = clip !== null;
  $("clip").disabled = !canRecord() || recording;
  if (!canRecord()) $("share-note").textContent = "This browser cannot record clips. The link still works.";
  $<HTMLDialogElement>("share-box").showModal();
}
$("share").onclick = $("outcome-share").onclick = openShare;
$("copy").onclick = async () => {
  const input = $<HTMLInputElement>("share-link");
  try { await navigator.clipboard.writeText(input.value); $("share-note").textContent = "Link copied."; }
  catch { input.select(); $("share-note").textContent = "Copy the selected link."; }
};
const send = async (data: ShareData) => { try { await navigator.share(data); } catch (e) { if ((e as Error).name !== "AbortError") $("share-note").textContent = "Sending failed. Try copying or saving instead."; } };
$("send").onclick = () => send({ title: "Strussa bridge challenge", url: $<HTMLInputElement>("share-link").value });
$("clip-send").onclick = () => { if (clip) void send({ files: [clip], title: "Strussa bridge challenge" }); };
let recording = false;
$("clip").onclick = async () => {
  const d = history[at];
  recording = true; $("clip").disabled = true;
  $("share-note").textContent = "Recording. This takes about five seconds.";
  try {
    clip = await recordClip(d, evaluate(d));
    clipOf = encode(d);
    URL.revokeObjectURL(clipUrl);
    clipUrl = URL.createObjectURL(clip);
    const a = $<HTMLAnchorElement>("clip-file");
    a.href = clipUrl; a.download = clip.name;
    if (clipOf === encode(history[at])) {
      a.hidden = false; $("clip").hidden = true;
      $("clip-send").hidden = !navigator.canShare?.({ files: [clip] });
      $("share-note").textContent = "Your clip is ready.";
    }
  } catch { $("share-note").textContent = "The clip could not be recorded. The link still works."; }
  recording = false; $("clip").disabled = false;
};

/** Opens a shared design on top of the player's own, so Undo returns to theirs. */
function openLink() {
  const match = /^#d=(.*)$/.exec(location.hash);
  if (!match) return;
  window.history.replaceState(null, "", location.pathname + location.search);
  const d = decode(match[1]);
  if (!d) return toast("That link is damaged, so the design could not be opened.");
  replay = null; selected = -1; $("outcome").hidden = true;
  if (encode(d) !== encode(history[at])) { commit(d); toast("Opened a shared bridge. Undo returns to yours."); }
}
addEventListener("hashchange", openLink);

new ResizeObserver(() => {
  const r = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  if (!r.width || !r.height) return;
  width = r.width; height = r.height;
  stage.width = Math.round(width * dpr); stage.height = Math.round(height * dpr);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  view = fitView(width, height); zoomed = false;
  update();
}).observe(stage);
openLink();
update();
