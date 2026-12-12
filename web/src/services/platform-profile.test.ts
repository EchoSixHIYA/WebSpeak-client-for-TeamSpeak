import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  readPlatformSignals,
  resolvePlatform,
  type PlatformSignals,
} from "./platform-profile.js";

// Fixed user-agent strings aligned with IMPLEMENTATION_CONTRACT.md §3.
const DESKTOP_WIN_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const DESKTOP_LINUX_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const DESKTOP_LINUX_I686_UA =
  "Mozilla/5.0 (X11; Linux i686) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const DESKTOP_CROS_UA =
  "Mozilla/5.0 (X11; CrOS x86_64 17000.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const IPAD_OS13_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const HARMONY_UA =
  "Mozilla/5.0 (Phone; HarmonyOS 4.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";
const OPENHARMONY_UA =
  "Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";

const base: PlatformSignals = {
  userAgent: DESKTOP_WIN_UA,
  platform: "Win32",
  maxTouchPoints: 0,
  locationHost: "gateway.example",
  capacitorNative: null,
  publicConfigMobile: null,
  userAgentDataMobile: null,
};

function signals(overrides: Partial<PlatformSignals>): PlatformSignals {
  return { ...base, ...overrides };
}

// §3 row 1: shell signals take priority over UA text.
test("shell gateway host 127.0.0.1:3040 resolves to shell before the UA text", () => {
  assert.equal(resolvePlatform(signals({ locationHost: "127.0.0.1:3040" })), "shell");
  // A mobile UA cannot override the shell host marker.
  assert.equal(
    resolvePlatform(signals({ locationHost: "127.0.0.1:3040", userAgent: ANDROID_UA })),
    "shell",
  );
});

test("127.0.0.1 without the 3040 port is not a shell gateway", () => {
  assert.notEqual(resolvePlatform(signals({ locationHost: "127.0.0.1" })), "shell");
  assert.notEqual(resolvePlatform(signals({ locationHost: "127.0.0.1:8080" })), "shell");
});

test("shell host is recognized even when carried in a full URL", () => {
  assert.equal(resolvePlatform(signals({ locationHost: "http://127.0.0.1:3040/voice" })), "shell");
});

test("Capacitor native, public mobile flag and webview UA marker all resolve to shell", () => {
  assert.equal(resolvePlatform(signals({ capacitorNative: true })), "shell");
  assert.equal(resolvePlatform(signals({ publicConfigMobile: true })), "shell");
  assert.equal(resolvePlatform(signals({ userAgent: "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.0.0 Mobile Safari/537.36" })), "shell");
});

// §3 row 2: mobile UA keywords (case-insensitive).
const mobileUaCases = [
  ["Android", ANDROID_UA],
  ["iPhone", IPHONE_UA],
  ["iPad", "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"],
  ["iPod", "Mozilla/5.0 (iPod touch; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"],
  ["CriOS", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) CriOS/158.0.0.0 Mobile/15E148 Safari/604.1"],
  ["FxiOS", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) FxiOS/130.0 Mobile/15E148 Safari/604.1"],
  ["EdgiOS", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) EdgiOS/158.0 Mobile/15E148 Safari/604.1"],
  ["Mobile", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36"],
  ["HarmonyOS", HARMONY_UA],
  ["OpenHarmony", OPENHARMONY_UA],
] as const;
for (const [label, userAgent] of mobileUaCases) {
  test(`mobile UA keyword ${label} resolves to mobile`, () => {
    assert.equal(resolvePlatform(signals({ userAgent, platform: null, maxTouchPoints: null })), "mobile");
  });
}

test("HarmonyOS and OpenHarmony system UAs resolve to mobile", () => {
  assert.equal(resolvePlatform(signals({ userAgent: HARMONY_UA, platform: null, maxTouchPoints: null })), "mobile");
  assert.equal(resolvePlatform(signals({ userAgent: OPENHARMONY_UA, platform: null, maxTouchPoints: null })), "mobile");
});

// §3 row 3: iPadOS 13+ desktop station fingerprint.
test("iPad desktop station fingerprint (MacIntel + touch points) resolves to mobile", () => {
  assert.equal(
    resolvePlatform(signals({ userAgent: IPAD_OS13_UA, platform: "MacIntel", maxTouchPoints: 5 })),
    "mobile",
  );
  assert.equal(
    resolvePlatform(signals({ userAgent: IPAD_OS13_UA, platform: "MacIntel", maxTouchPoints: 1 })),
    "mobile",
  );
});

// §3 row 4: other mobile fingerprints.
test("userAgentData.mobile and reported mobile platforms resolve to mobile", () => {
  assert.equal(resolvePlatform(signals({ userAgentDataMobile: true })), "mobile");
  for (const platform of ["iPhone", "iPad", "Android", "Linux armv7l", "Linux aarch64"] as const) {
    assert.equal(resolvePlatform(signals({ platform, userAgent: DESKTOP_WIN_UA })), "mobile", platform);
  }
});

// §3 row 5: explicit desktop UA.
for (const userAgent of [DESKTOP_WIN_UA, DESKTOP_LINUX_UA, DESKTOP_LINUX_I686_UA, DESKTOP_CROS_UA] as const) {
  test(`explicit desktop UA ${userAgent.slice(0, 24)} resolves to desktop`, () => {
    assert.equal(resolvePlatform(signals({ userAgent, platform: "Win32" })), "desktop");
  });
}

// §3 row 6: fallback — any missing field or unknown shape falls back to mobile.
test("missing or unknown signals fall back to mobile", () => {
  assert.equal(resolvePlatform({}), "mobile");
  assert.equal(
    resolvePlatform({ userAgent: null, platform: null, maxTouchPoints: null, locationHost: null, capacitorNative: null, publicConfigMobile: null, userAgentDataMobile: null }),
    "mobile",
  );
  // A generic UA without a desktop fingerprint and no platform signal is not proven desktop.
  assert.equal(resolvePlatform(signals({ userAgent: "Mozilla/5.0 (WebKit) Unknown/1.0", platform: null, maxTouchPoints: null })), "mobile");
});

// §3 prohibition: touch points alone must never make a desktop a mobile.
test("maxTouchPoints on a Windows desktop UA cannot override the desktop verdict", () => {
  assert.equal(resolvePlatform(signals({ maxTouchPoints: 5, userAgent: DESKTOP_WIN_UA })), "desktop");
});

test("a touch-capable Linux desktop UA is still desktop rather than mobile", () => {
  assert.equal(resolvePlatform(signals({ maxTouchPoints: 5, userAgent: DESKTOP_LINUX_UA })), "desktop");
});

// readPlatformSignals maps navigator / location globals without throwing in Node.
const savedGlobals: Record<string, unknown> = {};
afterEach(() => {
  for (const name of Object.keys(savedGlobals)) {
    const descriptor = savedGlobals[name];
    if (descriptor === undefined) delete (globalThis as Record<string, unknown>)[name];
    else Object.defineProperty(globalThis, name, descriptor as PropertyDescriptor);
  }
  for (const name of Object.keys(savedGlobals)) delete savedGlobals[name];
});

function stubGlobals(values: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(values)) {
    if (!(name in savedGlobals)) {
      savedGlobals[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    }
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
}

test("readPlatformSignals reads navigator and location fields", () => {
  stubGlobals({
    navigator: {
      userAgent: DESKTOP_WIN_UA,
      platform: "Win32",
      maxTouchPoints: 0,
      userAgentData: { mobile: false },
    },
    location: { host: "127.0.0.1:3040" },
  });
  const signals = readPlatformSignals();
  assert.equal(signals.userAgent, DESKTOP_WIN_UA);
  assert.equal(signals.platform, "Win32");
  assert.equal(signals.maxTouchPoints, 0);
  assert.equal(signals.userAgentDataMobile, false);
  assert.equal(signals.locationHost, "127.0.0.1:3040");
  assert.equal(signals.capacitorNative, null);
  assert.equal(signals.publicConfigMobile, null);
});

test("readPlatformSignals survives missing navigator and location globals", () => {
  stubGlobals({ navigator: undefined, location: undefined });
  const signals = readPlatformSignals();
  assert.deepEqual(
    {
      userAgent: signals.userAgent,
      platform: signals.platform,
      maxTouchPoints: signals.maxTouchPoints,
      locationHost: signals.locationHost,
      userAgentDataMobile: signals.userAgentDataMobile,
      capacitorNative: signals.capacitorNative,
    },
    { userAgent: null, platform: null, maxTouchPoints: null, locationHost: null, userAgentDataMobile: null, capacitorNative: null },
  );
});

// The server's mobile flag has no browser global; it must be injected by the caller
// and must never flip an otherwise-unknown device to desktop.
test("publicConfigMobile override reaches resolvePlatform as a shell signal", () => {
  stubGlobals({ navigator: { userAgent: DESKTOP_WIN_UA, platform: "Win32", maxTouchPoints: 0 }, location: { host: "example.com" } });
  assert.equal(readPlatformSignals().publicConfigMobile, null);
  assert.equal(resolvePlatform(readPlatformSignals()), "desktop");
  assert.equal(resolvePlatform(readPlatformSignals({ publicConfigMobile: true })), "shell");
  assert.equal(resolvePlatform(readPlatformSignals({ publicConfigMobile: null })), "desktop");
  assert.equal(resolvePlatform(readPlatformSignals({ publicConfigMobile: false })), "desktop");
});

test("a non-boolean publicConfigMobile override is ignored rather than trusted", () => {
  stubGlobals({ navigator: { userAgent: "Mozilla/5.0 (WebKit) Unknown/1.0", platform: null, maxTouchPoints: null }, location: { host: "example.com" } });
  const signals = readPlatformSignals({ publicConfigMobile: "yes" as unknown as boolean });
  assert.equal(signals.publicConfigMobile, null);
  assert.equal(resolvePlatform(signals), "mobile");
});
