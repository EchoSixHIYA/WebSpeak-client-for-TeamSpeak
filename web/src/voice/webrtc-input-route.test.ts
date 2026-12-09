import assert from "node:assert/strict";
import test from "node:test";
import { createWebRtcInputRoute } from "./webrtc-input-route.js";

function fixture() {
  const foreground = { readyState: "live", id: "processed" } as MediaStreamTrack;
  const background = { readyState: "live", id: "raw" } as MediaStreamTrack;
  const changes: boolean[] = [], replacements: string[] = [];
  let errors = 0, current = true;
  const sender = { async replaceTrack(track: MediaStreamTrack | null) { replacements.push(track!.id); } };
  const route = createWebRtcInputRoute({ sender, foreground, background, native: false,
    isCurrent: () => current, onChange: value => changes.push(value), onError: () => { errors++; } });
  return { route, sender, changes, replacements, foreground, background, retire: () => { current = false; }, errors: () => errors };
}

test("background and foreground exchange existing sender tracks without replacing the peer or capture", async () => {
  const f = fixture();
  assert.equal(await f.route.setNative(true), true);
  assert.equal(await f.route.setNative(false), true);
  assert.deepEqual(f.replacements, ["raw", "processed"]);
  assert.deepEqual(f.changes, [true, false]);
  assert.equal(f.foreground.readyState, "live");
  assert.equal(f.background.readyState, "live");
});

test("visibility changes during a pending replacement serialize to the latest route", async () => {
  const f = fixture();
  let finish!: () => void;
  f.sender.replaceTrack = track => {
    f.replacements.push(track!.id);
    return f.replacements.length === 1 ? new Promise<void>(resolve => { finish = resolve; }) : Promise.resolve();
  };
  const first = f.route.setNative(true);
  const last = f.route.setNative(false);
  assert.deepEqual(f.replacements, ["raw"]);
  finish();
  assert.equal(await first, true);
  assert.equal(await last, true);
  assert.deepEqual(f.replacements, ["raw", "processed"]);
});

test("a rejected replacement retains the current route and remains retryable", async () => {
  const f = fixture();
  let reject = true;
  f.sender.replaceTrack = async () => { if (reject) throw new Error("interrupted"); };
  assert.equal(await f.route.setNative(true), false);
  assert.equal(f.errors(), 1);
  assert.deepEqual(f.changes, []);
  reject = false;
  assert.equal(await f.route.setNative(true), true);
  assert.deepEqual(f.changes, [true]);
});

test("teardown retires queued switches and late completions cannot change a replacement call", async () => {
  const f = fixture();
  let finish!: () => void;
  f.sender.replaceTrack = track => { f.replacements.push(track!.id); return new Promise<void>(resolve => { finish = resolve; }); };
  const pending = f.route.setNative(true);
  f.route.setNative(false);
  f.route.dispose();
  finish();
  assert.equal(await pending, false);
  assert.deepEqual(f.replacements, ["raw"]);
  assert.deepEqual(f.changes, []);
  assert.equal(await f.route.setNative(true), false);
});

test("a no-op request cannot swallow an immediate background transition", async () => {
  const f = fixture();
  f.route.setNative(false);
  assert.equal(await f.route.setNative(true), true);
  assert.deepEqual(f.replacements, ["raw"]);
});

test("a failed obsolete background request does not report an error on the current foreground intent", async () => {
  const f = fixture();
  let reject!: (error: Error) => void;
  f.sender.replaceTrack = () => new Promise<void>((_resolve, fail) => { reject = fail; });
  const pending = f.route.setNative(true);
  f.route.setNative(false);
  reject(new Error("background request rejected"));
  assert.equal(await pending, true);
  assert.equal(f.errors(), 0);
});
