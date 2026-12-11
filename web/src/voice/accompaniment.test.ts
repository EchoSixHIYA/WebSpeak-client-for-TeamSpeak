import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createAccompaniment } from "./accompaniment.js";

class FakeTrack {
  readyState: "live" | "ended" = "live";
  stopped = 0;
  addEventListener() {}
  removeEventListener() {}
  stop() { this.stopped++; this.readyState = "ended"; }
  async applyConstraints() {}
}

class FakeStream {
  videoTracks: FakeTrack[] = [];
  audioTrack: FakeTrack = new FakeTrack();
  getVideoTracks() { return this.videoTracks; }
  getAudioTracks() { return [this.audioTrack]; }
  getTracks() { return [this.audioTrack]; }
}

interface Target {
  setAccompaniment(stream: MediaStream | null): void;
}

interface Fixture {
  api: ReturnType<typeof createAccompaniment>;
  target: Target;
  stream: FakeStream;
  activeCalls: boolean[];
  errorCalls: string[];
  targetCalls: (MediaStream | null)[];
}

const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

afterEach(() => {
  if (savedNavigator === undefined) delete (globalThis as Record<string, unknown>).navigator;
  else Object.defineProperty(globalThis, "navigator", savedNavigator);
});

function makeFixture(): Fixture {
  const stream = new FakeStream();
  const targetCalls: (MediaStream | null)[] = [];
  const target: Target = {
    setAccompaniment: (next) => targetCalls.push(next),
  };
  const activeCalls: boolean[] = [];
  const errorCalls: string[] = [];
  let targetRef: Target | null = target;
  const api = createAccompaniment({
    isSupported: () => true,
    getTarget: () => targetRef,
    onActive: (active) => activeCalls.push(active),
    onError: (code) => errorCalls.push(code),
  });
  return {
    api,
    target,
    stream,
    activeCalls,
    errorCalls,
    targetCalls,
    setTarget: (next: Target | null) => { targetRef = next; },
  } as Fixture & { setTarget: (next: Target | null) => void };
}

async function startActive(fixture: Fixture & { setTarget: (next: Target | null) => void }): Promise<void> {
  const stream = new FakeStream();
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    writable: true,
    value: {
      mediaDevices: {
        getDisplayMedia: async () => stream,
        getSupportedConstraints: () => ({}),
      },
    },
  });
  fixture.stream = stream;
  await fixture.api.start();
}

test("setMixing false detaches and true reattaches the active capture through the target", async () => {
  const fixture = makeFixture();
  await startActive(fixture);

  assert.equal(fixture.api.setMixing(false), true);
  assert.deepEqual(fixture.targetCalls.at(-1), null);
  assert.equal(fixture.api.setMixing(true), true);
  assert.equal(fixture.targetCalls.at(-1), fixture.stream as unknown as MediaStream);
  // onActive is owned by start/stop; mixing must not toggle it.
  assert.deepEqual(fixture.activeCalls, [true]);
});

test("setMixing with no active capture is a no-op returning false", () => {
  const fixture = makeFixture();
  assert.equal(fixture.api.setMixing(false), false);
  assert.equal(fixture.api.setMixing(true), false);
  assert.deepEqual(fixture.targetCalls, []);
});

test("setMixing with a missing target returns false without touching the graph", async () => {
  const fixture = makeFixture();
  await startActive(fixture);
  fixture.setTarget(null);
  assert.equal(fixture.api.setMixing(false), false);
  assert.equal(fixture.api.setMixing(true), false);
  assert.deepEqual(fixture.targetCalls, [fixture.stream as unknown as MediaStream]);
});

test("native input rejecting accompaniment via NotSupportedError returns false without throwing", async () => {
  const fixture = makeFixture();
  await startActive(fixture);
  const rejectingTarget: Target = {
    setAccompaniment: () => { throw new DOMException("Not supported", "NotSupportedError"); },
  };
  fixture.setTarget(rejectingTarget);
  assert.equal(fixture.api.setMixing(false), false);
  assert.equal(fixture.api.setMixing(true), false);
  assert.deepEqual(fixture.activeCalls, [true]);
});

test("other target failures still propagate instead of being swallowed", async () => {
  const fixture = makeFixture();
  await startActive(fixture);
  const boom = new Error("target unavailable");
  fixture.setTarget({ setAccompaniment: () => { throw boom; } });
  assert.throws(() => fixture.api.setMixing(false), boom);
});

test("stopped capture cannot be reattached by a later setMixing call", async () => {
  const fixture = makeFixture();
  await startActive(fixture);
  const previousStream = fixture.stream;
  fixture.api.stop();
  assert.equal(fixture.api.setMixing(true), false);
  assert.equal(fixture.api.setMixing(false), false);
  // The last target detachment stayed null; the old stream was not reattached.
  assert.equal(fixture.targetCalls.at(-1), null);
  assert.notEqual(fixture.targetCalls.at(-1), previousStream as unknown as MediaStream);
});

test("setMixing never reports an active state on its own", async () => {
  const fixture = makeFixture();
  await startActive(fixture);
  fixture.api.setMixing(false);
  fixture.api.setMixing(true);
  fixture.api.setMixing(false);
  assert.deepEqual(fixture.activeCalls, [true]);
});
