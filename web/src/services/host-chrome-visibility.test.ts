import assert from "node:assert/strict";
import test from "node:test";
import { parseSkinChromeDocument } from "../../../src/shared/skin-chrome.js";
import {
  activeHostSlot,
  isMobileRecoveryMenuReachable,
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

test("built-in skins never automatically show the floating recovery entry", () => {
  const builtIn = {
    connected: true,
    thirdPartyAllowed: true,
    builtInSkin: true,
    skinNeedsRecovery: true,
    launcherHiddenByConfig: true,
    launcherReachable: false,
  };
  assert.equal(shouldShowRecovery(builtIn), false);
  assert.equal(shouldShowRecovery({ ...builtIn, skinNeedsRecovery: false, launcherHiddenByConfig: false }), false);
});

test("normal mobile More menu replaces the floating recovery box, without removing fallback", () => {
  const mobile = { connected: true, thirdPartyAllowed: true, skinNeedsRecovery: true,
    launcherHiddenByConfig: true, launcherReachable: false, mobileRecoveryMenuReachable: true };
  assert.equal(shouldShowRecovery(mobile), false, "reachable More menu offers reset and library");
  assert.equal(shouldShowRecovery({ ...mobile, mobileRecoveryMenuReachable: false }), true,
    "a missing, covered or inaccessible More menu must restore the trusted escape hatch");
  assert.equal(shouldShowRecovery({ ...mobile, mobileRecoveryMenuReachable: undefined }), true,
    "desktop or replacement skin surfaces retain their original recovery behavior");
});

test("the mobile menu is checked for visibility and real hit targets before recovery is suppressed", () => {
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const style = { display: "flex", visibility: "visible", opacity: "1", pointerEvents: "auto", clipPath: "none", clip: "auto" };
  function button(top: number) {
    return { disabled: false, shown: true, covered: false, closest: () => null,
      checkVisibility() { return this.shown; },
      getBoundingClientRect: () => ({ width: 100, height: 44, left: 20, top, right: 120, bottom: top + 44 }),
      contains(hit: unknown) { return hit === this; }, style };
  }
  const more = button(600), skin = button(260);
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: {
      innerWidth: 390, innerHeight: 700, getComputedStyle: () => style,
    } });
    Object.defineProperty(globalThis, "document", { configurable: true, value: {
      querySelector: (selector: string) => selector.includes("data-ws-mobile-more") ? more : skin,
      elementFromPoint: (_x: number, y: number) => { const target = y > 500 ? more : skin; return target.covered ? {} : target; },
    } });
    assert.equal(isMobileRecoveryMenuReachable(false), true);
    assert.equal(isMobileRecoveryMenuReachable(true), true);
    skin.shown = false;
    assert.equal(isMobileRecoveryMenuReachable(false), true, "the skin trigger only mounts on More");
    assert.equal(isMobileRecoveryMenuReachable(true), false, "More itself is not enough when its menu is hidden");
    skin.shown = true;
    more.covered = true;
    assert.equal(isMobileRecoveryMenuReachable(false), false, "a covered navigation item cannot suppress the trusted fallback");
    more.covered = false;
    more.disabled = true;
    assert.equal(isMobileRecoveryMenuReachable(false), false);
  } finally {
    if (oldDocument) Object.defineProperty(globalThis, "document", oldDocument); else Reflect.deleteProperty(globalThis, "document");
    if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow); else Reflect.deleteProperty(globalThis, "window");
  }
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
