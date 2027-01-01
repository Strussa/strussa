import type { Point } from "@strussa/core";
import { canRecord, recordClip } from "./clip.ts";
import { addBeam, addPoint, decode, encode, linkBetween, movePoint, pointAt, removeBeam, removePoint, snap, tidy, type Change } from "./design.ts";
import { drawReplay, drawScene, fitView, type Scene, type View } from "./draw.ts";
import { advice, evaluate, formatLength, type Result } from "./evaluate.ts";
import { findFix, type Fix } from "./hint.ts";
import { levelById, LEVELS, loadKn, RIVER, type Design, type Level } from "./levels.ts";
import { breakingShare, createReplay, STEP, type Replay } from "./replay.ts";

type Tool = "beam" | "move" | "delete";
const $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const stage = $<HTMLCanvasElement>("stage"), c = stage.getContext("2d")!;

// Saved on this device only. Storage can be blocked, in which case nothing is remembered.
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* not remembered */ } };
const LAST = "strussa:level:v1", keyOf = (kind: "draft" | "best", lv: Level) => `strussa:${kind}:v1${lv === RIVER ? "" : `:${lv.id}`}`;
const load = (kind: "draft" | "best", lv: Level): Design | null => { const d = decode(read(keyOf(kind, lv)) ?? ""); return d?.level === lv ? d.design : null; };
/** Saved bests are re-checked, never trusted. */
const bestOf = (lv: Level) => { const d = load("best", lv), r = d && evaluate(lv, d); return r?.code === "OK" ? r.length : Infinity; };

let level = levelById(read(LAST)) ?? LEVELS[0];
let history: Design[] = [load("draft", level) ?? level.start], at = 0, best = bestOf(level);
let preview: Design | null = null;                                    // a move that has not been let go yet
let result = evaluate(level, history[0]);
let tool: Tool = "beam", selected = -1, hover = -1, draft: Scene["draft"] = null, fix: Fix | null = null;
/** Off until the program is on devnet, so nobody meets a contest that is not open. */
const CONTEST = import.meta.env.VITE_CONTEST === "on";
/** The raised structure this drawing started from, recorded as its parent if the player enters it. */
let parent: { address: string; designId: string } | null = null;
/** Dotted beams to trace. On by default until the first challenge is done. */
let guiding = level === LEVELS[0] && best === Infinity;
/** Building the example on screen, one beam at a time. */
let demo: { beams: number; grown: number } | null = null;
/** A load test being played, and the design it is for. */
let replay: Replay | null = null, played: { design: Design; result: Result; example: boolean } | null = null;
let width = 0, height = 0, view: View = { scale: 1, x: 0, y: 0 }, zoomed = false;
const design = () => preview ?? history[at];
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Example beams the player has not drawn yet, in order. */
function guide(): { ends: [Point, Point]; why: string }[] {
  if (!guiding) return [];
  const d = design(), { example, start, why } = level;
  return example.links.slice(start.links.length).flatMap(([a, b], k) => {
    const ends: [Point, Point] = [example.points[a], example.points[b]], [i, j] = ends.map((p) => pointAt(d, p));
    return i >= 0 && j >= 0 && linkBetween(d, i, j) >= 0 ? [] : [{ ends, why: why[k] }];
  });
}

// ---- Drawing and page state

let queued = false;
function refresh() {
  if (queued || !width) return;                                      // nothing to paint until the canvas has a size
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if (replay && played) drawReplay(c, level, view, width, height, replay, played.result);
    else if (demo) {
      const { points, links } = level.example, shown = tidy(level, { points, links: links.slice(0, level.start.links.length + demo.beams) });
      drawScene(c, level, view, width, height, { design: shown, result: { ...result, percent: null, loose: [] }, selected: -1, hover: -1, draft: null, guide: [], fix: null, grown: demo.grown });
    } else drawScene(c, level, view, width, height, { design: design(), result, selected, hover, draft, guide: guide().map((g) => g.ends), fix, grown: 1 });
    stage.dataset.view = `${view.scale},${view.x},${view.y}`;
  });
}

function update() {
  result = evaluate(level, design());
  const d = design(), busy = replay !== null || demo !== null, movable = tool === "move" && selected >= level.start.points.length && !busy;
  const added = d.links.length - level.start.links.length, next = guide()[0];
  $("level-name").textContent = level.name;
  $("goal").textContent = level.goal;
  $("length").textContent = formatLength(result.length);
  $("best").textContent = best === Infinity ? "None yet" : formatLength(best);
  $("advice-text").textContent = demo ? level.why[demo.beams - 1] : fix ? fix.text : next ? `Draw along the dotted line. ${next.why}` : advice(result, added);
  $("advice-do").hidden = !fix || busy;
  $("advice").hidden = replay !== null;
  $("nudge").hidden = !movable;
  if (movable) $("where").textContent = `${(d.points[selected][0] / 10).toFixed(1)}, ${(d.points[selected][1] / 10).toFixed(1)} m`;
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-tool]")) { b.setAttribute("aria-pressed", String(b.dataset.tool === tool)); b.disabled = busy; }
  $("undo").disabled = busy || at === 0;
  $("redo").disabled = busy || at === history.length - 1;
  $("clear").disabled = busy || (added === 0 && d.points.length === level.start.points.length);
  $("fit").hidden = busy || !zoomed;
  $("hint").textContent = demo ? "Skip" : "Hint";
  $("hint").disabled = replay !== null;
  $("contest").hidden = level !== RIVER || !CONTEST;
  $("challenges").disabled = $("contest").disabled = $("share").disabled = $("test").disabled = busy;
  refresh();
}

let toastTimer = 0;
function toast(text: string) {
  $("toast").textContent = text; $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { $("toast").hidden = true; }, 2600);
}

function commit(change: Change): boolean {
  preview = null; fix = null;
  if (typeof change === "string") { toast(change); update(); return false; }
  history = [...history.slice(0, at + 1), change].slice(-200);
  at = history.length - 1;
  write(keyOf("draft", level), encode(level, change));
  update();
  return true;
}
function travel(by: number) {
  if (replay || demo || !history[at + by]) return;
  at += by; selected = -1; draft = null; fix = null;
  write(keyOf("draft", level), encode(level, history[at]));
  update();
}
function choose(t: Tool) { if (!replay && !demo) { tool = t; selected = -1; draft = null; update(); } }

function enter(next: Level) {
  level = next; write(LAST, level.id);
  history = [load("draft", level) ?? level.start]; at = 0; best = bestOf(level);
  guiding = level === LEVELS[0] && best === Infinity;
  parent = null;
  replay = null; played = null; demo = null; preview = null; draft = null; fix = null; selected = hover = -1; tool = "beam";
  $("outcome").hidden = true;
  view = fitView(level, width, height); zoomed = false;
  update();
}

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
  if (i >= 0) return design().points[i];
  const ends = guide()[0]?.ends.find(([px, py]) => Math.hypot(view.x + px * view.scale - x, view.y - py * view.scale - y) < reach * 1.6);
  return ends ?? snap(level, ...world(x, y));
}

const fingers = new Map<number, { x: number; y: number }>();
let press: { x: number; y: number; point: number; moved: boolean; pinched: boolean } | null = null;
const spot = (e: { clientX: number; clientY: number }) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

function zoom(by: number, x: number, y: number) {
  const fit = fitView(level, width, height).scale, scale = Math.max(fit, Math.min(fit * 8, view.scale * by)), k = scale / view.scale;
  view = { scale, x: x - (x - view.x) * k, y: y - (y - view.y) * k };
  pan(0, 0);
}
function pan(dx: number, dy: number) {
  const fit = fitView(level, width, height);
  zoomed = view.scale > fit.scale * 1.001;
  if (!zoomed) view = fit;
  else {
    const inside = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    view.x = inside(view.x + dx, width / 2 - level.area.right * view.scale, width / 2 - level.area.left * view.scale);
    view.y = inside(view.y + dy, height / 2 + level.area.bottom * view.scale, height / 2 + level.area.top * view.scale);
  }
  $("fit").hidden = !zoomed;
  refresh();
}

stage.addEventListener("pointerdown", (e) => {
  if (replay || demo || (e.pointerType === "mouse" && e.button !== 0)) return;
  stage.setPointerCapture(e.pointerId);
  const p = spot(e);
  fingers.set(e.pointerId, p);
  if (fingers.size > 1) { if (press) press.pinched = true; preview = null; draft = null; hover = -1; update(); return; }
  press = { ...p, point: nearestPoint(p.x, p.y, reachOf(e)), moved: false, pinched: false };
  if (tool === "move") { selected = press.point; update(); }
});

stage.addEventListener("pointermove", (e) => {
  if (replay || demo) return;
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
  if (press.point < level.start.points.length) return;
  const moved = movePoint(level, history[at], press.point, snap(level, ...world(p.x, p.y)));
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
      else if (commit(addPoint(history[at], snap(level, ...world(p.x, p.y))))) selected = history[at].points.length - 1;
      return update();
    }
    if (!moved && point === from) { selected = -1; return update(); }
    const to = target(p.x, p.y, reach);
    if (moved && nearestPoint(p.x, p.y, reach) === from) { selected = -1; return update(); }
    selected = -1;
    commit(addBeam(history[at], from, to));
  } else if (tool === "move") {
    if (preview) commit(preview);
    else if (moved && point >= 0 && point < level.start.points.length) toast("That part is fixed.");
    else update();
  } else if (!moved) {
    const beam = point < 0 ? nearestBeam(p.x, p.y, reach) : -1;
    if (point >= 0) commit(removePoint(level, history[at], point));
    else if (beam >= 0) commit(removeBeam(level, history[at], beam));
  }
}
stage.addEventListener("pointerup", (e) => release(e, false));
stage.addEventListener("pointercancel", (e) => release(e, true));
stage.addEventListener("pointerleave", () => { if (!press) { hover = -1; draft = null; refresh(); } });
stage.addEventListener("wheel", (e) => { e.preventDefault(); if (!replay && !demo) { const p = spot(e); zoom(Math.exp(-e.deltaY / 400), p.x, p.y); } }, { passive: false });

// ---- Buttons and keys

function nudge(dx: number, dy: number) {
  if (replay || demo || tool !== "move" || selected < level.start.points.length) return;
  const [x, y] = history[at].points[selected];
  const to = snap(level, x + dx, y + dy);
  if (to[0] !== x || to[1] !== y) commit(movePoint(level, history[at], selected, to));
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-tool]")) b.onclick = () => choose(b.dataset.tool as Tool);
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-nudge]")) b.onclick = () => { const [x, y] = b.dataset.nudge!.split(",").map(Number); nudge(x, y); };
$("undo").onclick = () => travel(-1);
$("redo").onclick = () => travel(1);
$("clear").onclick = () => { selected = -1; parent = null; commit(level.start); toast("Cleared. Undo brings it back."); };
$("fit").onclick = () => { view = fitView(level, width, height); pan(0, 0); };

addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]")) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && key === "z") { e.preventDefault(); return travel(e.shiftKey ? 1 : -1); }
  if (e.ctrlKey || e.metaKey || e.altKey || replay || demo) return;
  const arrows: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, 1], arrowdown: [0, -1] };
  if (arrows[key]) { if (selected >= 0) e.preventDefault(); nudge(...arrows[key]); }
  else if (key === "escape") { selected = -1; draft = null; fix = null; update(); }
  else if ((key === "delete" || key === "backspace") && selected >= 0) { const i = selected; selected = -1; commit(removePoint(level, history[at], i)); }
  else if (key === "b") choose("beam"); else if (key === "m") choose("move"); else if (key === "d") choose("delete");
});

// ---- Load test

function runTest(example = false) {
  if (replay && !replay.done) return;
  selected = -1; draft = null; hover = -1; fix = null; demo = null;
  view = fitView(level, width, height); zoomed = false;
  const d = example ? level.example : history[at], r = evaluate(level, d), previous = best;
  played = { design: d, result: r, example };
  const mine = replay = createReplay(level, d, r);                   // the verdict is settled here, before anything moves
  $("outcome").hidden = true;
  update();
  if (!example && r.code === "OK" && r.length < best) { best = r.length; write(keyOf("best", level), encode(level, d)); }
  if (calm()) while (!mine.done) mine.step();
  let last = performance.now(), owed = 0;
  const frame = (now: number) => {
    if (replay !== mine) return;
    owed += Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
    for (; owed >= STEP; owed -= STEP) mine.step();
    refresh();
    if (!mine.done) return void requestAnimationFrame(frame);
    showOutcome(r, example, previous);
  };
  requestAnimationFrame(frame);
}

function showOutcome(r: Result, example: boolean, previous: number) {
  const held = r.code === "OK", now = formatLength(r.length), last = level === LEVELS[LEVELS.length - 1];
  $("outcome-title").textContent = example ? "That is one way to do it" : held ? `It held, with ${now} of beam` : "It fell";
  const kn = `${(breakingShare(r.code, r.percent) * loadKn(level)).toFixed(1)} of ${loadKn(level)} kN`;
  $("outcome-text").textContent = example ? level.lesson
    : !held ? r.code === "BUCKLING" ? `At ${kn}, a beam was squeezed until it bent. Short beams resist squeezing better than long ones.`
      : r.code === "STRENGTH" ? `At ${kn}, a beam was pulled apart. Give the load another path.`
      : "A joint was free to swing, so it folded before the load was on. Triangles cannot fold."
    : previous === Infinity ? "Try the next one, or hold the same load with less beam."
      : r.length < previous ? `New best, ${formatLength(previous - r.length)} less than before.`
      : r.length === previous ? "That matches your best." : `Your best is still ${formatLength(previous)}.`;
  $("best").textContent = best === Infinity ? "None yet" : formatLength(best);
  $("next").hidden = example || !held || last;
  $("show-fix").hidden = example || held;
  $("enter").hidden = example || !held || level !== RIVER || !CONTEST;
  $("again").textContent = example ? "Now you try" : held ? "Use less beam" : "Keep building";
  $("again").classList.toggle("primary", example || (held && last));
  $("outcome-share").hidden = example;
  $("outcome").hidden = false;
  (example || (held && last) ? $("again") : held ? $("next") : $("show-fix")).focus({ preventScroll: true });
}
$("test").onclick = () => runTest();
$("watch").onclick = () => runTest(played?.example);
$("next").onclick = () => enter(LEVELS[LEVELS.indexOf(level) + 1]);
$("again").onclick = () => {
  const example = played?.example;
  replay = null; played = null; $("outcome").hidden = true;
  if (example) { guiding = true; tool = "beam"; commit(level.start); } else update();
};

// ---- Help

/** Builds the example beam by beam, saying what each one is for, then loads it. */
function showExample() {
  replay = null; played = null; fix = null; draft = null; selected = -1; $("outcome").hidden = true;
  view = fitView(level, width, height); zoomed = false;
  const mine: NonNullable<typeof demo> = demo = { beams: 1, grown: calm() ? 1 : 0 }, total = level.why.length;
  const GROW = 0.5, READ = 2.3;
  let began = performance.now();
  const frame = (now: number) => {
    if (demo !== mine) return;
    const t = (now - began) / 1000;
    if (!calm()) mine.grown = Math.max(0, Math.min(1, t / GROW));
    if (t > GROW + READ) {
      if (mine.beams === total) return runTest(true);
      mine.beams++; mine.grown = calm() ? 1 : 0; began = now;
      update();
    }
    refresh();
    requestAnimationFrame(frame);
  };
  update();
  requestAnimationFrame(frame);
}
/** One small change if that is enough, otherwise the whole example. */
function help() {
  if (demo) return runTest(true);
  const d = history[at], untouched = d.links.length === level.start.links.length;
  if (!replay && result.code === "OK") return toast("This one holds already. Run the load test.");
  const found = untouched ? null : findFix(level, d);
  if (!found) return showExample();
  replay = null; played = null; $("outcome").hidden = true; guiding = false; selected = -1; draft = null;
  fix = found;
  update();
}
$("hint").onclick = $("show-fix").onclick = help;
$("advice-do").onclick = () => { if (fix) { selected = -1; commit(fix.next); } };

// ---- Choosing a challenge

$("challenges").onclick = () => {
  $("levels").replaceChildren(...LEVELS.map((lv) => {
    const item = document.createElement("li"), b = document.createElement("button"), done = bestOf(lv);
    for (const [tag, text] of [["b", lv.name], ["small", lv.goal], ["i", done === Infinity ? "Not done yet" : formatLength(done)]]) b.append(Object.assign(document.createElement(tag), { textContent: text }));
    b.dataset.level = lv.id; b.setAttribute("aria-current", String(lv === level));
    b.onclick = () => { $<HTMLDialogElement>("level-box").close(); if (lv !== level) enter(lv); };
    item.append(b);
    return item;
  }));
  $<HTMLDialogElement>("level-box").showModal();
};

// ---- Sharing

let clip: File | null = null, clipUrl = "", clipOf = "";
function openShare() {
  const text = encode(level, history[at]), link = `${location.origin}${location.pathname}#d=${text}`;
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
$("send").onclick = () => send({ title: `Strussa: ${level.name}`, url: $<HTMLInputElement>("share-link").value });
$("clip-send").onclick = () => { if (clip) void send({ files: [clip], title: `Strussa: ${level.name}` }); };
let recording = false;
$("clip").onclick = async () => {
  const lv = level, d = history[at];
  recording = true; $("clip").disabled = true;
  $("share-note").textContent = "Recording. This takes a few seconds.";
  try {
    clip = await recordClip(lv, d, evaluate(lv, d));
    clipOf = encode(lv, d);
    URL.revokeObjectURL(clipUrl);
    clipUrl = URL.createObjectURL(clip);
    const a = $<HTMLAnchorElement>("clip-file");
    a.href = clipUrl; a.download = clip.name;
    if (clipOf === encode(level, history[at])) {
      a.hidden = false; $("clip").hidden = true;
      $("clip-send").hidden = !navigator.canShare?.({ files: [clip] });
      $("share-note").textContent = "Your clip is ready.";
    }
  } catch { $("share-note").textContent = "The clip could not be recorded. The link still works."; }
  recording = false; $("clip").disabled = false;
};

// ---- Contest

async function contest() {
  try {
    const { openContest } = await import("./contest.ts");
    openContest({ design: () => history[at], parent: () => parent, open: (d, from) => {
      replay = null; played = null; $("outcome").hidden = true; guiding = false; selected = -1;
      parent = from;
      commit(d);
      toast("Opened a design from the leaderboard. Improve it, and the record will credit it.");
    } });
  } catch { toast("The contest could not be loaded. Check your connection and try again."); }
}
$("contest").onclick = $("enter").onclick = () => void contest();

/** Opens a challenge (#c=river) or a shared design (#d=...). Shared designs go on top of the player's own, so Undo returns to theirs. */
function openLink() {
  const match = /^#([cd])=(.*)$/.exec(location.hash);
  if (!match) return;
  window.history.replaceState(null, "", location.pathname + location.search);
  if (match[1] === "c") { const lv = levelById(match[2]); return void (lv && enter(lv)); }
  const opened = decode(match[2]);
  if (!opened) return toast("That link is damaged, so the design could not be opened.");
  enter(opened.level); guiding = false;
  if (encode(level, opened.design) !== encode(level, history[at])) { commit(opened.design); toast("Opened a shared design. Undo returns to yours."); } else update();
}
addEventListener("hashchange", openLink);

new ResizeObserver(() => {
  const r = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  if (!r.width || !r.height) return;
  width = r.width; height = r.height;
  stage.width = Math.round(width * dpr); stage.height = Math.round(height * dpr);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  view = fitView(level, width, height); zoomed = false;
  update();
}).observe(stage);
openLink();
update();
