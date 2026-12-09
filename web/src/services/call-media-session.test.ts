import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { createCallMediaSession } from "./call-media-session.js";

function fixture(t: TestContext, unsupported = false) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "MediaMetadata");
  Object.defineProperty(globalThis, "MediaMetadata", { configurable: true, value: class {
    title: string;
    constructor(init: { title: string }) { this.title = init.title; }
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "MediaMetadata", original);
    else Reflect.deleteProperty(globalThis, "MediaMetadata");
  });
  const handlers = new Map<string, (() => void) | null>();
  const events: string[] = [];
  const diagnostics: Array<{ event: string; data: Record<string, string | number | boolean | null> }> = [];
  const session = {
    metadata: null as MediaMetadata | null, playbackState: "none" as MediaSessionPlaybackState,
    setActionHandler(action: string, callback: (() => void) | null) {
      if (unsupported && action === "togglemicrophone") throw new Error("Not supported");
      handlers.set(action, callback);
    },
    setMicrophoneActive(active: boolean) { events.push(`mic:${active}`); },
  };
  const audioSession = Object.assign(new EventTarget(), { type: "auto", state: "active" });
  const controller = createCallMediaSession({ resume: () => events.push("play"), pause: () => events.push("pause"),
    toggleMicrophone: () => events.push("toggle"), hangup: () => events.push("hangup"),
    onEvent: (event, data) => diagnostics.push({ event, data }) }, { mediaSession: session as unknown as MediaSession, audioSession });
  t.after(() => controller.dispose());
  const sync = (active = true, muted = false) => controller.sync({ active, muted, microphoneReady: true, outputMuted: false, title: "Test room" });
  return { controller, handlers, events, diagnostics, session, audioSession, sync };
}

test("call media controls are opt-in, reflect mute, and restore OS state on release", t => {
  const f = fixture(t);
  f.sync(false);
  assert.equal(f.handlers.size, 0);
  f.sync();
  assert.equal(f.audioSession.type, "play-and-record");
  assert.equal(f.session.metadata?.title, "Test room");
  f.handlers.get("play")!();
  f.handlers.get("pause")!();
  f.handlers.get("togglemicrophone")!();
  f.sync(true, true);
  assert.ok(f.events.includes("mic:false"));
  f.sync(false);
  assert.equal(f.audioSession.type, "auto");
  assert.equal(f.session.metadata, null);
  assert.equal(f.session.playbackState, "none");
  assert.ok([...f.handlers.values()].every(value => value === null));
});

test("a queued OS action cannot affect a disconnected or replacement call", t => {
  const f = fixture(t);
  f.sync();
  const stale = f.handlers.get("togglemicrophone")!;
  f.sync(false);
  f.sync();
  stale();
  assert.ok(!f.events.includes("toggle"));
  f.handlers.get("togglemicrophone")!();
  assert.equal(f.events.filter(e => e === "toggle").length, 1);
});

test("partial API support leaves the other call controls functional", t => {
  const f = fixture(t, true);
  assert.doesNotThrow(() => f.sync());
  f.handlers.get("hangup")!();
  assert.ok(f.events.includes("hangup"));
  assert.equal(f.handlers.has("togglemicrophone"), false);
  assert.doesNotThrow(() => f.controller.dispose());
});

test("missing system APIs never prevent calling", () => {
  const controller = createCallMediaSession({ resume() {}, pause() {}, toggleMicrophone() {}, hangup() {} }, {});
  assert.doesNotThrow(() => controller.sync({ active: true, muted: false, microphoneReady: true, outputMuted: false, title: "Room" }));
  assert.doesNotThrow(() => controller.dispose());
});

test("the OS microphone is announced only after capture exists", t => {
  const f = fixture(t);
  f.controller.sync({ active: true, muted: false, microphoneReady: false, outputMuted: false, title: "Room" });
  assert.equal(f.audioSession.type, "play-and-record", "claim the recording category before getUserMedia");
  assert.ok(!f.events.includes("mic:true"), "a pending permission request is not active microphone capture");
  f.sync();
  assert.equal(f.events.filter(event => event === "mic:true").length, 1);
  f.sync();
  assert.equal(f.events.filter(event => event === "mic:true").length, 1, "unchanged UI updates must not repeatedly request capture activation");
});

test("async microphone updates cannot race mute and cannot outlive a released call", async t => {
  const f = fixture(t);
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const requests: boolean[] = [];
  t.mock.method(f.session, "setMicrophoneActive", (value: boolean) => {
    requests.push(value);
    return requests.length === 1 ? pending : Promise.resolve();
  });
  f.sync();
  f.sync(true, true);
  assert.deepEqual(requests, [true], "serialize capture-state requests in browser completion order");
  f.sync(false);
  finish();
  await nextTurn();
  assert.deepEqual(requests, [true], "a retired call must not invoke a late page-wide microphone mute");
  f.sync();
  await nextTurn();
  assert.deepEqual(requests, [true, true]);
  f.sync(true, true);
  await nextTurn();
  assert.deepEqual(requests, [true, true, false], "an explicit mute still reaches the browser");
});

test("rejected microphone activation is contained and can be retried after capture settles", async t => {
  const f = fixture(t);
  let requests = 0;
  t.mock.method(f.session, "setMicrophoneActive", () => ++requests === 1
    ? Promise.reject(new DOMException("Not active yet", "InvalidStateError")) : Promise.resolve());
  f.sync();
  await nextTurn();
  f.sync();
  await nextTurn();
  assert.equal(requests, 2);
});

test("audio interruptions are observable and a released call no longer claims the recording category", t => {
  const f = fixture(t);
  f.sync();
  f.audioSession.state = "interrupted";
  f.audioSession.type = "playback";
  f.audioSession.dispatchEvent(new Event("statechange"));
  assert.equal(f.audioSession.type, "play-and-record");
  assert.ok(f.diagnostics.some(event => event.event === "audio.session" && event.data.state === "interrupted"));
  f.sync(false);
  f.audioSession.dispatchEvent(new Event("statechange"));
  assert.equal(f.audioSession.type, "auto");
});

test("an ended capture is not displayed as an active OS microphone", t => {
  const f = fixture(t);
  f.sync();
  f.controller.sync({ active: true, muted: false, microphoneReady: false, outputMuted: false, title: "Room" });
  assert.deepEqual(f.events, ["mic:true", "mic:false"]);
});
