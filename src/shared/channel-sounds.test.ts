import assert from "node:assert/strict";
import test from "node:test";
import {
  CHANNEL_SOUND_DEFAULT_URLS, CHANNEL_SOUND_LANGUAGES, CHANNEL_SOUND_SLOTS,
  channelSoundDefaultUrl, channelSoundPublicUrl, channelSoundSlotFor,
  channelSoundSummary, channelSoundUrlFromManifest, isChannelSoundLanguage,
  isChannelSoundSlot,
} from "./channel-sounds.js";

test("channel events map to the three administrable slots", () => {
  assert.equal(channelSoundSlotFor("channelEnter", "connection"), "channel-enter");
  assert.equal(channelSoundSlotFor("channelEnter", "switch"), "channel-enter");
  assert.equal(channelSoundSlotFor("channelExit", "switch"), "channel-exit");
  assert.equal(channelSoundSlotFor("channelExit", "connection"), "channel-disconnect");
  assert.equal(channelSoundSlotFor("channelExit"), "channel-exit");
});

test("slot validation and default URLs are stable", () => {
  assert.deepEqual([...CHANNEL_SOUND_SLOTS], ["channel-enter", "channel-exit", "channel-disconnect"]);
  assert.deepEqual([...CHANNEL_SOUND_LANGUAGES], ["zh", "en"]);
  assert.equal(isChannelSoundSlot("channel-enter"), true);
  assert.equal(isChannelSoundSlot("../../etc/passwd"), false);
  assert.equal(isChannelSoundLanguage("en"), true);
  assert.equal(isChannelSoundLanguage("fr"), false);
  assert.equal(CHANNEL_SOUND_DEFAULT_URLS["channel-disconnect"], "/sounds/ts3-zh/channel-disconnect.wav");
  assert.equal(channelSoundDefaultUrl("en", "channel-exit"), "/sounds/ts3-en/channel-exit.wav");
});

test("summaries use uploaded URLs but fall back to the selected language", () => {
  const version = "b".repeat(64);
  assert.deepEqual(channelSoundSummary({ slot: "channel-enter", custom: false }, "en"), {
    slot: "channel-enter", custom: false, url: "/sounds/ts3-en/channel-enter.wav",
  });
  assert.deepEqual(channelSoundSummary({ slot: "channel-exit", custom: true, version }, "zh"), {
    slot: "channel-exit", custom: true, version, url: `/api/channel-sounds/channel-exit?v=${version}`,
  });
  assert.equal(channelSoundSummary({ slot: "channel-exit", custom: true }, "en").url, "/sounds/ts3-en/channel-exit.wav");
});

test("manifest URLs must be exact same-origin sound routes", () => {
  const version = "a".repeat(64);
  assert.equal(channelSoundPublicUrl("channel-enter", version), `/api/channel-sounds/channel-enter?v=${version}`);
  assert.equal(channelSoundUrlFromManifest("channel-enter", channelSoundPublicUrl("channel-enter", version)), channelSoundPublicUrl("channel-enter", version));
  assert.equal(channelSoundUrlFromManifest("channel-enter", "/sounds/ts3-zh/channel-enter.wav"), "/sounds/ts3-zh/channel-enter.wav");
  assert.equal(channelSoundUrlFromManifest("channel-enter", "/sounds/ts3-en/channel-enter.wav"), "/sounds/ts3-en/channel-enter.wav");
  assert.equal(channelSoundUrlFromManifest("channel-enter", "/sounds/ts3-en/channel-exit.wav"), CHANNEL_SOUND_DEFAULT_URLS["channel-enter"]);
  assert.equal(channelSoundUrlFromManifest("channel-enter", "https://evil.example/audio.wav"), CHANNEL_SOUND_DEFAULT_URLS["channel-enter"]);
  assert.equal(channelSoundUrlFromManifest("channel-enter", `/api/channel-sounds/channel-exit?v=${version}`), CHANNEL_SOUND_DEFAULT_URLS["channel-enter"]);
  assert.equal(channelSoundUrlFromManifest("channel-enter", "/api/channel-sounds/channel-enter?v=short"), CHANNEL_SOUND_DEFAULT_URLS["channel-enter"]);
});
