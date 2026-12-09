import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  MICROPHONE_TEST_DURATION_MS,
  createMicrophoneTest,
  micTestPlaybackSource,
} from "./microphone-test.ts";
import { webClientTranslations } from "../i18n/web-client.ts";

class Track {
  readyState: "live" | "ended" = "live";
  stopped = 0;
  stop() { this.stopped++; this.readyState = "ended"; }
  clone() {
    const copy = new Track();
    copy.readyState = this.readyState;
    return copy;
  }
}

class FakeStream {
  kind?: string;
  constructor(readonly track = new Track()) {}
  getTracks() { return [this.track]; }
  getAudioTracks() { return [this.track]; }
  getVideoTracks() { return []; }
  clone() {
    const copy = new FakeStream(this.track.clone());
    copy.kind = this.kind;
    return copy;
  }
}

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static failKinds = new Set<string>();
  static emptyKinds = new Set<string>();
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/webm";
  stops = 0;
  startTimeslice: number | undefined;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((event: { error: Error }) => void) | null = null;
  constructor(readonly stream: FakeStream, _options?: unknown) {
    FakeRecorder.instances.push(this);
  }
  start(timeslice?: number) {
    const kind = (this.stream as FakeStream & { kind?: string }).kind;
    if (kind && FakeRecorder.failKinds.has(kind)) throw new Error(`${kind} recorder start failed`);
    this.startTimeslice = timeslice;
    this.state = "recording";
  }
  requestData() {}
  stop() {
    this.stops++;
    this.state = "inactive";
  }
  finish() {
    if (!FakeRecorder.emptyKinds.has((this.stream as FakeStream & { kind?: string }).kind ?? "")) {
      this.ondataavailable?.({ data: new Blob(["audio"]) });
    } else {
      this.ondataavailable?.({ data: new Blob([]) });
    }
    this.onstop?.();
  }
}

const originalRecorder = globalThis.MediaRecorder;
const originalURL = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };

afterEach(() => {
  FakeRecorder.instances = [];
  FakeRecorder.failKinds = new Set();
  FakeRecorder.emptyKinds = new Set();
  // @ts-expect-error test stub restore
  globalThis.MediaRecorder = originalRecorder;
  URL.createObjectURL = originalURL.createObjectURL;
  URL.revokeObjectURL = originalURL.revokeObjectURL;
});

function installRecorder() {
  // @ts-expect-error test stub
  globalThis.MediaRecorder = FakeRecorder;
}

test("the raw tab must not reuse the denoised URL when the original take is missing", () => {
  const missingDry = micTestPlaybackSource("dry", { processed: "blob:processed", dry: "" });
  assert.equal(missingDry.src, "");
  assert.equal(missingDry.missing, true);
  assert.equal(missingDry.missingKey, "micTestOriginalUnavailable");

  const processed = micTestPlaybackSource("processed", { processed: "blob:processed", dry: "" });
  assert.equal(processed.src, "blob:processed");
  assert.equal(processed.missing, false);
  assert.equal(processed.missingKey, "micTestDenoisedUnavailable");
});

test("the denoised tab must not reuse the original URL when the processed take is missing", () => {
  const missingProcessed = micTestPlaybackSource("processed", { processed: "", dry: "blob:dry" });
  assert.equal(missingProcessed.src, "");
  assert.equal(missingProcessed.missing, true);
  assert.equal(missingProcessed.missingKey, "micTestDenoisedUnavailable");

  const dry = micTestPlaybackSource("dry", { processed: "", dry: "blob:dry" });
  assert.equal(dry.src, "blob:dry");
  assert.equal(dry.missing, false);
});

test("both sides of one take publish playback URLs after the shared deadline", async t => {
  installRecorder();
  const created: string[] = [];
  const urls = { processed: "", dry: "" };
  let active = false;
  let stopped = 0;
  t.mock.method(URL, "createObjectURL", () => `blob:${created.push("x")}`);
  t.mock.method(URL, "revokeObjectURL", () => {});
  let deadline: (() => void) | undefined;
  t.mock.method(globalThis, "setTimeout", (callback: () => void, delay: number) => {
    assert.equal(delay, MICROPHONE_TEST_DURATION_MS);
    deadline = callback;
    return 1;
  });
  t.mock.method(globalThis, "clearTimeout", () => {});
  const dry = Object.assign(new FakeStream(), { kind: "dry" });
  const processed = Object.assign(new FakeStream(), { kind: "processed" });
  const test = createMicrophoneTest({
    prepare: async () => ({ dry, processed }),
    onActive(value) { active = value; },
    onUrl(url) { urls.processed = url; },
    onDryUrl(url) { urls.dry = url; },
    onStopped() { stopped++; },
    onError(error) { throw error; },
  });
  await test.start();
  assert.equal(FakeRecorder.instances.length, 2);
  assert.ok(FakeRecorder.instances.every(recorder => recorder.startTimeslice === 1_000));
  assert.equal(active, true);
  assert.ok(deadline);
  deadline();
  assert.equal(active, false);
  assert.equal(stopped, 0, "source teardown waits until recorders have flushed");
  assert.ok(FakeRecorder.instances.every(recorder => recorder.stops === 1));
  for (const recorder of FakeRecorder.instances) recorder.finish();
  assert.equal(stopped, 1);
  assert.equal(urls.processed, "blob:1");
  assert.equal(urls.dry, "blob:2");
  assert.equal(dry.track.readyState, "live");
  assert.equal(processed.track.readyState, "live");
});

test("empty dry chunks leave the denoised URL and an empty original URL", async t => {
  installRecorder();
  FakeRecorder.emptyKinds.add("dry");
  const urls = { processed: "pending", dry: "pending" };
  t.mock.method(URL, "createObjectURL", () => "blob:processed-only");
  t.mock.method(URL, "revokeObjectURL", () => {});
  t.mock.method(globalThis, "setTimeout", () => 1);
  t.mock.method(globalThis, "clearTimeout", () => {});
  const test = createMicrophoneTest({
    prepare: async () => ({
      dry: Object.assign(new FakeStream(), { kind: "dry" }),
      processed: Object.assign(new FakeStream(), { kind: "processed" }),
    }),
    onActive() {},
    onUrl(url) { urls.processed = url; },
    onDryUrl(url) { urls.dry = url; },
    onStopped() {},
    onError(error) { throw error; },
  });
  await test.start();
  test.stop();
  for (const recorder of FakeRecorder.instances) recorder.finish();
  assert.equal(urls.processed, "blob:processed-only");
  assert.equal(urls.dry, "");
  const playback = micTestPlaybackSource("dry", urls);
  assert.equal(playback.missing, true);
  assert.equal(playback.src, "");
  assert.equal(micTestPlaybackSource("processed", urls).src, "blob:processed-only");
});

test("a dry start failure still records the processed side", async t => {
  installRecorder();
  FakeRecorder.failKinds.add("dry");
  const urls = { processed: "", dry: "" };
  t.mock.method(URL, "createObjectURL", () => "blob:processed-only");
  t.mock.method(URL, "revokeObjectURL", () => {});
  t.mock.method(globalThis, "setTimeout", () => 1);
  t.mock.method(globalThis, "clearTimeout", () => {});
  const test = createMicrophoneTest({
    prepare: async () => ({
      dry: Object.assign(new FakeStream(), { kind: "dry" }),
      processed: Object.assign(new FakeStream(), { kind: "processed" }),
    }),
    onActive() {},
    onUrl(url) { urls.processed = url; },
    onDryUrl(url) { urls.dry = url; },
    onStopped() {},
    onError(error) { throw error; },
  });
  await test.start();
  assert.equal(FakeRecorder.instances.length, 2);
  assert.equal(FakeRecorder.instances.filter(recorder => recorder.state === "recording").length, 1);
  test.stop();
  for (const recorder of FakeRecorder.instances) {
    if (recorder.stops) recorder.finish();
  }
  assert.equal(urls.processed, "blob:processed-only");
  assert.equal(urls.dry, "");
});

test("recording uses clones so stopping the test does not end the live tracks", async t => {
  installRecorder();
  t.mock.method(URL, "createObjectURL", () => "blob:ok");
  t.mock.method(URL, "revokeObjectURL", () => {});
  t.mock.method(globalThis, "setTimeout", () => 1);
  t.mock.method(globalThis, "clearTimeout", () => {});
  const dry = Object.assign(new FakeStream(), { kind: "dry" });
  const processed = Object.assign(new FakeStream(), { kind: "processed" });
  const test = createMicrophoneTest({
    prepare: async () => ({ dry, processed }),
    onActive() {},
    onUrl() {},
    onDryUrl() {},
    onStopped() {},
    onError(error) { throw error; },
  });
  await test.start();
  const clones = FakeRecorder.instances.map(recorder => recorder.stream);
  assert.ok(clones.every(stream => stream !== dry && stream !== processed));
  test.stop();
  for (const recorder of FakeRecorder.instances) recorder.finish();
  assert.equal(dry.track.readyState, "live");
  assert.equal(processed.track.readyState, "live");
  assert.ok(clones.every(stream => stream.track.readyState === "ended"));
});



test("a processed onstop that arrives before the dry dataavailable still keeps the original take", async t => {
  installRecorder();
  const urls = { processed: "", dry: "" };
  t.mock.method(URL, "createObjectURL", (blob: Blob) => blob.size ? `blob:${blob.size}` : "blob:empty");
  t.mock.method(URL, "revokeObjectURL", () => {});
  t.mock.method(globalThis, "setTimeout", () => 1);
  t.mock.method(globalThis, "clearTimeout", () => {});
  const test = createMicrophoneTest({
    prepare: async () => ({
      dry: Object.assign(new FakeStream(), { kind: "dry" }),
      processed: Object.assign(new FakeStream(), { kind: "processed" }),
    }),
    onActive() {},
    onUrl(url) { urls.processed = url; },
    onDryUrl(url) { urls.dry = url; },
    onStopped() {},
    onError(error) { throw error; },
  });
  await test.start();
  test.stop();
  const processed = FakeRecorder.instances.find(recorder => (recorder.stream as FakeStream & { kind?: string }).kind === "processed");
  const dry = FakeRecorder.instances.find(recorder => (recorder.stream as FakeStream & { kind?: string }).kind === "dry");
  assert.ok(processed && dry);
  processed!.ondataavailable?.({ data: new Blob(["processed-audio"]) });
  processed!.onstop?.();
  assert.equal(urls.processed, "", "must not publish until the dry recorder also stops");
  assert.equal(urls.dry, "");
  dry!.ondataavailable?.({ data: new Blob(["dry-audio"]) });
  dry!.onstop?.();
  assert.ok(urls.processed.startsWith("blob:"));
  assert.ok(urls.dry.startsWith("blob:"));
  assert.notEqual(urls.dry, "");
});

test("original and denoised unavailable copy exists in every UI language", () => {
  for (const key of ["micTestOriginalUnavailable", "micTestDenoisedUnavailable"] as const) {
    const values = (["zh", "en", "de", "ru", "ja"] as const).map(language => webClientTranslations[language][key]);
    assert.ok(values.every(value => typeof value === "string" && value.length > 0), key);
    assert.equal(new Set(values).size, 5, key);
  }
});
