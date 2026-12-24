import assert from "node:assert/strict";
import test from "node:test";
import { normalizeVoiceProfileSetting, resolveVoiceProfile } from "./voice-profile.js";

test("auto uses the adaptive compatibility path for both direct and Cloudflare requests", () => {
  assert.equal(normalizeVoiceProfileSetting(undefined), "auto");
  assert.equal(normalizeVoiceProfileSetting(""), "auto");
  assert.equal(normalizeVoiceProfileSetting("unknown"), "auto");
  assert.equal(resolveVoiceProfile("auto", false), "adaptive");
  assert.equal(resolveVoiceProfile("auto", true), "adaptive");
});

test("explicit profile settings override automatic selection", () => {
  assert.equal(resolveVoiceProfile("legacy", true), "legacy");
  assert.equal(resolveVoiceProfile("adaptive", false), "adaptive");
  assert.equal(normalizeVoiceProfileSetting(" LEGACY "), "legacy");
  assert.equal(normalizeVoiceProfileSetting("Adaptive"), "adaptive");
});
