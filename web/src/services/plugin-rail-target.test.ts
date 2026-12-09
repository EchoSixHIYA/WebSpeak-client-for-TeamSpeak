import assert from "node:assert/strict";
import test from "node:test";
import { resolvePluginRailTarget } from "./plugin-rail-target.js";

function mount(connected: boolean): HTMLElement {
  return { isConnected: connected } as HTMLElement;
}

test("prefers a connected skin rail mount over the default host rail", () => {
  const skin = mount(true);
  const fallback = mount(true);
  assert.equal(resolvePluginRailTarget(skin, fallback), skin);
});

test("falls back to the official default rail while it stays mounted", () => {
  const fallback = mount(true);
  assert.equal(resolvePluginRailTarget(null, fallback), fallback);
  assert.equal(resolvePluginRailTarget(undefined, fallback), fallback);
});

test("returns null when neither mount is connected", () => {
  assert.equal(resolvePluginRailTarget(mount(false), mount(false)), null);
  assert.equal(resolvePluginRailTarget(null, null), null);
});

test("ignores a disconnected skin rail and still uses the default host rail", () => {
  const fallback = mount(true);
  assert.equal(resolvePluginRailTarget(mount(false), fallback), fallback);
});
