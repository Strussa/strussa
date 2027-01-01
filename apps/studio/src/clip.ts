// Records the load test as a short video, entirely in the browser.
import { drawCaption, drawReplay, fitView } from "./draw.ts";
import { formatLength, type Result } from "./evaluate.ts";
import type { Design, Level } from "./levels.ts";
import { createReplay, STEP } from "./replay.ts";

const TYPES = ["video/mp4;codecs=avc1.42E01F", "video/mp4", "video/webm;codecs=vp9", "video/webm"];   // mp4 first: chat apps prefer it
const SIZE = 720;

export const canRecord = () =>
  typeof MediaRecorder !== "undefined" && "captureStream" in HTMLCanvasElement.prototype && TYPES.some((t) => MediaRecorder.isTypeSupported(t));

export async function recordClip(lv: Level, design: Design, result: Result): Promise<File> {
  const canvas = document.createElement("canvas"), type = TYPES.find((t) => MediaRecorder.isTypeSupported(t))!;
  canvas.width = canvas.height = SIZE;
  const c = canvas.getContext("2d")!, view = fitView(lv, SIZE, SIZE), replay = createReplay(lv, design, result);
  const paint = () => { drawReplay(c, lv, view, SIZE, SIZE, replay, result); drawCaption(c, lv, SIZE, SIZE, replay, formatLength(result.length)); };
  paint();
  const stream = canvas.captureStream(30), recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 3_000_000 });
  const parts: Blob[] = [];
  recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const stopped = new Promise<void>((resolve, reject) => { recorder.onstop = () => resolve(); recorder.onerror = () => reject(new Error("recording failed")); });
  recorder.start();
  // A timer, not requestAnimationFrame, so the clip still finishes if the player switches tabs.
  await new Promise<void>((resolve) => {
    let last = performance.now(), owed = 0, tail = 0;
    const timer = setInterval(() => {
      const now = performance.now(), passed = Math.min(0.1, (now - last) / 1000);
      last = now; owed += passed;
      for (; owed >= STEP; owed -= STEP) replay.step();
      paint();
      if (replay.done && (tail += passed) > 0.8) { clearInterval(timer); resolve(); }
    }, 1000 / 30);
  });
  recorder.stop();
  await stopped;
  stream.getTracks().forEach((t) => t.stop());
  const mp4 = type.startsWith("video/mp4");
  return new File(parts, `strussa-bridge.${mp4 ? "mp4" : "webm"}`, { type: mp4 ? "video/mp4" : "video/webm" });
}
