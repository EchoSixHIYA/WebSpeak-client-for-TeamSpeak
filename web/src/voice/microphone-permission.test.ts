import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  classifyMicrophonePermissionFailure,
  detectMicrophoneGuidanceTarget,
  isMicrophonePermissionError,
  queryMicrophonePermission,
  requestMicrophonePermission,
  shouldRecoverMicrophoneWithWebRtc,
  watchMicrophonePermission,
} from "./microphone-permission.ts";

const originals = new Map<string, PropertyDescriptor | undefined>();

function setGlobal(name: string, value: unknown): void {
  if (!originals.has(name)) originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

afterEach(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as Record<string, unknown>)[name];
  }
  originals.clear();
});

const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

class FakePermissionStatus extends EventTarget {
  constructor(public state: string) {
    super();
  }
  emit(): void {
    this.dispatchEvent(new Event("change"));
  }
}

test("queryMicrophonePermission degrades to unsupported without the Permissions API", async () => {
  setGlobal("navigator", {});
  assert.equal(await queryMicrophonePermission(), "unsupported");

  setGlobal("navigator", { permissions: {} });
  assert.equal(await queryMicrophonePermission(), "unsupported");

  setGlobal("navigator", { permissions: { query: () => { throw new TypeError("microphone is not a valid permission name"); } } });
  assert.equal(await queryMicrophonePermission(), "unsupported");
});

test("queryMicrophonePermission maps permission states", async () => {
  for (const [state, expected] of [["granted", "granted"], ["denied", "denied"], ["prompt", "prompt"], ["weird", "unknown"]]) {
    setGlobal("navigator", { permissions: { query: async () => ({ state }) } });
    assert.equal(await queryMicrophonePermission(), expected);
  }
  let queried: unknown;
  setGlobal("navigator", { permissions: { query: async (descriptor: unknown) => { queried = descriptor; return { state: "prompt" }; } } });
  await queryMicrophonePermission();
  assert.deepEqual(queried, { name: "microphone" });
});

test("classifyMicrophonePermissionFailure tells dismissed, blocked, system and policy apart", () => {
  const dismissed = new DOMException("Permission dismissed", "NotAllowedError");
  assert.equal(classifyMicrophonePermissionFailure(dismissed, "prompt"), "dismissed");
  assert.equal(classifyMicrophonePermissionFailure(dismissed, "unknown"), "dismissed");
  assert.equal(classifyMicrophonePermissionFailure(dismissed, "unsupported"), "dismissed");
  assert.equal(classifyMicrophonePermissionFailure(dismissed, "denied"), "blocked");

  const denied = new DOMException("Permission denied", "NotAllowedError");
  assert.equal(classifyMicrophonePermissionFailure(denied, "denied"), "blocked");
  assert.equal(classifyMicrophonePermissionFailure(denied, "prompt"), "dismissed");
  assert.equal(classifyMicrophonePermissionFailure(denied, "unknown"), "dismissed");
  assert.equal(classifyMicrophonePermissionFailure(denied, "unsupported"), "dismissed");

  const system = new DOMException("Permission denied by system", "NotAllowedError");
  assert.equal(classifyMicrophonePermissionFailure(system, "denied"), "system");

  const security = new DOMException("The operation is insecure", "SecurityError");
  assert.equal(classifyMicrophonePermissionFailure(security, "prompt"), "policy");

  setGlobal("document", { permissionsPolicy: { allowsFeature: (feature: string) => feature !== "microphone" } });
  assert.equal(classifyMicrophonePermissionFailure(denied, "prompt"), "policy");
  setGlobal("document", { featurePolicy: { allowsFeature: () => false } });
  assert.equal(classifyMicrophonePermissionFailure(denied, "prompt"), "policy");

  // Device and occupancy failures are not permission failures.
  for (const name of ["NotFoundError", "NotReadableError", "OverconstrainedError", "AbortError", "NotSupportedError"]) {
    assert.equal(classifyMicrophonePermissionFailure(new DOMException("device", name), "denied"), null, name);
  }
  assert.equal(classifyMicrophonePermissionFailure(new Error("boom"), "granted"), null);
  assert.equal(classifyMicrophonePermissionFailure(null, "granted"), null);
});

test("isMicrophonePermissionError covers the legacy names browsers raise", () => {
  for (const name of ["NotAllowedError", "PermissionDeniedError", "PermissionDismissedError", "Permission_Dismissed", "SecurityError"]) {
    assert.equal(isMicrophonePermissionError(new DOMException("x", name)), true, name);
  }
  assert.equal(isMicrophonePermissionError(new DOMException("x", "NotFoundError")), false);
  assert.equal(isMicrophonePermissionError(new TypeError("x")), false);
  assert.equal(isMicrophonePermissionError(undefined), false);
});

test("watchMicrophonePermission reports transitions from change, focus and visibility", async () => {
  const status = new FakePermissionStatus("prompt");
  let queries = 0;
  setGlobal("navigator", { permissions: { query: async () => { queries++; return status; } } });
  const windowTarget = new EventTarget();
  const documentTarget = Object.assign(new EventTarget(), { visibilityState: "visible" });
  setGlobal("window", windowTarget);
  setGlobal("document", documentTarget);

  const seen: string[] = [];
  const stop = watchMicrophonePermission(state => seen.push(state));
  await flush();
  assert.deepEqual(seen, ["prompt"]);
  assert.equal(queries, 1);

  status.state = "granted";
  status.emit();
  await flush();
  assert.deepEqual(seen, ["prompt", "granted"]);

  // A change event without an actual state transition is not reported again.
  status.emit();
  await flush();
  assert.deepEqual(seen, ["prompt", "granted"]);

  // Focus re-queries in browsers where the change event is missing.
  status.state = "denied";
  windowTarget.dispatchEvent(new Event("focus"));
  await flush();
  assert.deepEqual(seen, ["prompt", "granted", "denied"]);

  // A hidden document does not trigger a refresh.
  documentTarget.visibilityState = "hidden";
  status.state = "prompt";
  documentTarget.dispatchEvent(new Event("visibilitychange"));
  await flush();
  assert.deepEqual(seen, ["prompt", "granted", "denied"]);

  documentTarget.visibilityState = "visible";
  documentTarget.dispatchEvent(new Event("visibilitychange"));
  await flush();
  assert.deepEqual(seen, ["prompt", "granted", "denied", "prompt"]);

  stop();
  stop();
  status.state = "granted";
  status.emit();
  windowTarget.dispatchEvent(new Event("focus"));
  await flush();
  assert.deepEqual(seen, ["prompt", "granted", "denied", "prompt"]);
});

test("watchMicrophonePermission reports unsupported without the Permissions API", async () => {
  setGlobal("navigator", {});
  const seen: string[] = [];
  const stop = watchMicrophonePermission(state => seen.push(state));
  await flush();
  assert.deepEqual(seen, ["unsupported"]);
  stop();
});

test("watchMicrophonePermission reports unsupported when the permission name is rejected", async () => {
  setGlobal("navigator", { permissions: { query: () => Promise.reject(new TypeError("unsupported permission")) } });
  const seen: string[] = [];
  const stop = watchMicrophonePermission(state => seen.push(state));
  await flush();
  assert.deepEqual(seen, ["unsupported"]);
  stop();
});

test("requestMicrophonePermission calls getUserMedia synchronously and stops the probe tracks", async () => {
  const tracks = [{ stopped: 0, stop() { this.stopped++; } }, { stopped: 0, stop() { this.stopped++; } }];
  let calls = 0;
  setGlobal("navigator", {
    mediaDevices: {
      getUserMedia(constraints: unknown) {
        calls++;
        assert.deepEqual(constraints, { audio: true });
        return Promise.resolve({ getTracks: () => tracks });
      },
    },
  });
  const pending = requestMicrophonePermission();
  assert.equal(calls, 1, "getUserMedia must run synchronously before the first await");
  await pending;
  assert.deepEqual(tracks.map(track => track.stopped), [1, 1]);
});

test("requestMicrophonePermission propagates failures and reports missing mediaDevices", async () => {
  const dismissed = new DOMException("Permission dismissed", "NotAllowedError");
  setGlobal("navigator", { mediaDevices: { getUserMedia: () => Promise.reject(dismissed) } });
  await assert.rejects(requestMicrophonePermission(), error => error === dismissed);

  setGlobal("navigator", {});
  await assert.rejects(requestMicrophonePermission(), (error: DOMException) => error.name === "NotSupportedError");
});

test("detectMicrophoneGuidanceTarget maps user agents to setup instructions", () => {
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0" }, "chromium"],
    [{ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36" }, "chromium"],
    [{ userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0" }, "firefox"],
    [{ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", maxTouchPoints: 0 }, "safari"],
    [{ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", maxTouchPoints: 5 }, "ios"],
    [{ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/158.0.0.0 Mobile/15E148 Safari/604.1" }, "ios"],
    [{ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36" }, "chromium"],
    [{ userAgent: "CustomClient/1.0" }, "other"],
    [{}, "other"],
  ];
  for (const [navigatorShape, expected] of cases) {
    setGlobal("navigator", navigatorShape);
    assert.equal(detectMicrophoneGuidanceTarget(), expected, String(navigatorShape.userAgent));
  }
});

test("shouldRecoverMicrophoneWithWebRtc never restarts a failed WebRTC session", () => {
  const ready = { webRtcAvailable: true, webRtcFailed: false, peerConnectionSupported: true, socketOpen: true };
  assert.equal(shouldRecoverMicrophoneWithWebRtc(ready), true);
  assert.equal(shouldRecoverMicrophoneWithWebRtc({ ...ready, webRtcFailed: true }), false, "compatibility fallback stays on capture recovery");
  assert.equal(shouldRecoverMicrophoneWithWebRtc({ ...ready, webRtcAvailable: false }), false);
  assert.equal(shouldRecoverMicrophoneWithWebRtc({ ...ready, peerConnectionSupported: false }), false);
  assert.equal(shouldRecoverMicrophoneWithWebRtc({ ...ready, socketOpen: false }), false);
});
