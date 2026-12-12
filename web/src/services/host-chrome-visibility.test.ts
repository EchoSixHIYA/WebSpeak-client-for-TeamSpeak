import assert from "node:assert/strict";
import test from "node:test";
import { parseSkinChromeDocument } from "../../../src/shared/skin-chrome.js";
import {
  activeHostSlot,
  setHostChromeActiveSkin,
  setSkinHostChromeParts,
} from "./host-chrome.js";
import { isHostPartReachable, shouldShowRecovery, type HostPartVisibilitySnapshot } from "./host-chrome-visibility.js";

const snapshot = (overrides: Partial<HostPartVisibilitySnapshot> = {}): HostPartVisibilitySnapshot => ({
  display: "inline-flex",
  visibility: "visible",
  opacity: "1",
  pointerEvents: "auto",
  rect: { width: 120, height: 40, left: 600, top: 700, right: 720, bottom: 740 },
  viewport: { width: 1280, height: 800 },
  ...overrides,
});

test("a rendered, on-screen host part is reachable", () => {
  assert.equal(isHostPartReachable(snapshot()), true);
  // Partially off-screen is still usable.
  assert.equal(isHostPartReachable(snapshot({ rect: { width: 120, height: 40, left: -40, top: 700, right: 80, bottom: 740 } })), true);
});

test("CSS-only hiding makes a host part unreachable", () => {
  for (const hidden of [
    snapshot({ display: "none" }),
    snapshot({ visibility: "hidden" }),
    snapshot({ visibility: "collapse" }),
    snapshot({ opacity: "0" }),
    snapshot({ pointerEvents: "none" }),
    snapshot({ clipPath: "inset(50%)" }),
    snapshot({ clipPath: "circle(0px)" }),
    snapshot({ clip: "rect(0px, 0px, 0px, 0px)" }),
    snapshot({ rect: { width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 } }),
  ]) {
    assert.equal(isHostPartReachable(hidden), false);
  }
  // Decorative clipping that leaves a usable area does not trigger recovery.
  assert.equal(isHostPartReachable(snapshot({ clipPath: "inset(2px)" })), true);
  assert.equal(isHostPartReachable(snapshot({ clipPath: "none" })), true);
});

test("a host part moved entirely outside the viewport is unreachable", () => {
  assert.equal(isHostPartReachable(snapshot({ rect: { width: 120, height: 40, left: -9999, top: 700, right: -9879, bottom: 740 } })), false);
  assert.equal(isHostPartReachable(snapshot({ rect: { width: 120, height: 40, left: 600, top: 900, right: 720, bottom: 940 } })), false);
  assert.equal(isHostPartReachable(snapshot({ rect: { width: 120, height: 40, left: 1400, top: 700, right: 1520, bottom: 740 } })), false);
});

test("replacement layouts and declared slots keep a visible recovery entry", () => {
  const base = {
    connected: true,
    thirdPartyAllowed: true,
    skinNeedsRecovery: false,
    launcherHiddenByConfig: false,
    launcherReachable: true,
  };
  assert.equal(shouldShowRecovery(base), false);
  assert.equal(shouldShowRecovery({ ...base, skinNeedsRecovery: true }), true);
  assert.equal(shouldShowRecovery({ ...base, skinNeedsRecovery: true, connected: false }), true);
  assert.equal(shouldShowRecovery({ ...base, skinNeedsRecovery: false, launcherReachable: false, connected: false }), false);
  // Declarative hiding (chrome.json / instance setting).
  assert.equal(shouldShowRecovery({ ...base, launcherHiddenByConfig: true }), true);
  // CSS-only hiding discovered at runtime.
  assert.equal(shouldShowRecovery({ ...base, launcherReachable: false }), true);
  // Never show a recovery entry without authorization.
  assert.equal(shouldShowRecovery({ ...base, thirdPartyAllowed: false, skinNeedsRecovery: true }), false);
  assert.equal(shouldShowRecovery({ ...base, thirdPartyAllowed: false, launcherHiddenByConfig: true }), false);
});

test("toolbar and per-action recovery slots remain available across skin IDs", () => {
  const document = parseSkinChromeDocument(JSON.stringify({
    schemaVersion: 1,
    slots: {
      "host.recovery.built-in": {
        mode: "toolbar",
        anchor: ["skin.home.topbar.part-host-actions", "skin.voice.topbar.part-host-actions"],
      },
      "host.recovery.library": {
        mode: "toolbar",
        anchor: "skin.voice.topbar.part-host-library",
      },
    },
  }));
  setSkinHostChromeParts(document);
  setHostChromeActiveSkin("community.toolbar");
  try {
    assert.deepEqual(activeHostSlot("host.recovery.built-in")?.anchor, [
      "skin.home.topbar.part-host-actions",
      "skin.voice.topbar.part-host-actions",
    ]);
    assert.equal(activeHostSlot("host.recovery.built-in")?.mode, "toolbar");
    assert.equal(activeHostSlot("host.recovery.library")?.mode, "toolbar");
    assert.equal(activeHostSlot("host.recovery"), undefined);

    for (const id of ["community.kaak-voice", "community.ts3-classic-console", "community.custom"]) {
      setHostChromeActiveSkin(id);
      assert.equal(activeHostSlot("host.recovery.built-in")?.mode, "toolbar", id);
      assert.equal(activeHostSlot("host.recovery.library")?.mode, "toolbar", id);
    }
    setSkinHostChromeParts(undefined);
    assert.equal(activeHostSlot("host.recovery.built-in"), undefined);
    assert.equal(activeHostSlot("host.recovery.library"), undefined);
  } finally {
    setSkinHostChromeParts(undefined);
    setHostChromeActiveSkin(undefined);
  }
});

test("slot declarations are scoped to supported host parts", () => {
  const document = parseSkinChromeDocument(JSON.stringify({
    schemaVersion: 1,
    slots: { "host.recovery": { anchor: "voice.audio-dock" } },
  }));
  setSkinHostChromeParts(document);
  setHostChromeActiveSkin("community.demo");
  try {
    assert.deepEqual(activeHostSlot("host.recovery"), {
      anchor: "voice.audio-dock",
      align: "end",
      compact: false,
      mode: "capsule",
      appearance: "label",
    });
    // A part that is not slottable cannot be selected through chrome.json.
    assert.equal(activeHostSlot("host.permission"), undefined);
    assert.equal(activeHostSlot("host.recovery.library"), undefined);
  } finally {
    // Module-global state: never leak it into sibling tests.
    setSkinHostChromeParts(undefined);
    setHostChromeActiveSkin(undefined);
  }
});
