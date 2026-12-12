import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  ChannelSoundStore, ChannelSoundStoreError, detectChannelSound, wavDurationSeconds,
} from "./channel-sound-store.js";

function wav(seconds = 1, sampleRate = 8000): Buffer {
  const dataSize = Math.round(seconds * sampleRate) * 2;
  const bytes = Buffer.alloc(44 + dataSize);
  bytes.write("RIFF", 0, "latin1");
  bytes.writeUInt32LE(36 + dataSize, 4);
  bytes.write("WAVE", 8, "latin1");
  bytes.write("fmt ", 12, "latin1");
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); // PCM
  bytes.writeUInt16LE(1, 22); // mono
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36, "latin1");
  bytes.writeUInt32LE(dataSize, 40);
  return bytes;
}

async function directory(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "webspeak-sounds-"));
}

test("defaults are listed for every slot", async () => {
  const dir = await directory();
  try {
    const store = new ChannelSoundStore(dir);
    const sounds = await store.list();
    assert.deepEqual(sounds.map(sound => [sound.slot, sound.custom]), [
      ["channel-enter", false], ["channel-exit", false], ["channel-disconnect", false],
    ]);
    assert.equal(await store.read("channel-enter"), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("uploads, reads, replaces and resets a prompt", async () => {
  const dir = await directory();
  try {
    const store = new ChannelSoundStore(dir);
    const original = wav(0.5);
    const saved = await store.save("channel-enter", original, "../../我的提示.wav");
    assert.equal(saved.custom, true);
    assert.equal(saved.name, "我的提示.wav");
    assert.equal(saved.mime, "audio/wav");
    assert.equal(saved.size, original.length);
    assert.match(saved.version ?? "", /^[a-f0-9]{64}$/);

    const read = await store.read("channel-enter");
    assert.equal(read?.mime, "audio/wav");
    assert.deepEqual(read?.bytes, original);

    const mp3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(64, 1)]);
    const replaced = await store.save("channel-enter", mp3, "replacement.mp3");
    assert.equal(replaced.mime, "audio/mpeg");
    assert.equal((await store.read("channel-enter"))?.mime, "audio/mpeg");
    await assert.rejects(readFile(path.join(dir, "channel-enter.wav")), /ENOENT/);

    assert.equal(await store.remove("channel-enter"), true);
    assert.equal((await store.info("channel-enter")).custom, false);
    assert.equal(await store.read("channel-enter"), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("default language persists and invalid configuration falls back", async () => {
  const dir = await directory();
  try {
    const store = new ChannelSoundStore(dir);
    assert.equal(await store.defaultLanguage(), "zh");
    assert.equal(await store.setDefaultLanguage("en"), "en");
    assert.equal(await store.defaultLanguage(), "en");
    assert.equal(await new ChannelSoundStore(dir).defaultLanguage(), "en");

    await writeFile(path.join(dir, "config.json"), "{not json", "utf8");
    assert.equal(await store.defaultLanguage(), "zh");
    await assert.rejects(store.setDefaultLanguage("fr" as never),
      error => error instanceof ChannelSoundStoreError && error.code === "SOUND_LANGUAGE_INVALID");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("rejects invalid uploads before touching storage", async () => {
  const dir = await directory();
  try {
    const store = new ChannelSoundStore(dir);
    const code = (expected: string) => (error: unknown) => error instanceof ChannelSoundStoreError && error.code === expected;
    await assert.rejects(store.save("channel-enter", Buffer.alloc(0)), code("SOUND_EMPTY"));
    await assert.rejects(store.save("channel-enter", Buffer.alloc(2 * 1024 * 1024 + 1, 0)), code("SOUND_TOO_LARGE"));
    await assert.rejects(store.save("channel-enter", Buffer.from("not audio")), code("SOUND_TYPE_UNSUPPORTED"));
    await assert.rejects(store.save("channel-enter", wav(11)), code("SOUND_TOO_LONG"));
    await assert.rejects(store.save("nope" as never, wav(1)), code("SOUND_SLOT_INVALID"));
    assert.equal((await store.list()).every(sound => !sound.custom), true);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("corrupt sidecars and mismatched bytes fall back to the default", async () => {
  const dir = await directory();
  try {
    const store = new ChannelSoundStore(dir);
    const bytes = wav(0.25);
    await store.save("channel-exit", bytes, "exit.wav");
    await writeFile(path.join(dir, "channel-exit.json"), "{not json", "utf8");
    assert.equal((await store.info("channel-exit")).custom, false);
    assert.equal(await store.read("channel-exit"), null);

    // A sidecar that claims a different size must not serve a truncated file.
    await store.save("channel-exit", bytes, "exit.wav");
    const metadata = JSON.parse(await readFile(path.join(dir, "channel-exit.json"), "utf8")) as Record<string, unknown>;
    metadata.size = bytes.length + 1;
    await writeFile(path.join(dir, "channel-exit.json"), JSON.stringify(metadata), "utf8");
    assert.equal(await store.read("channel-exit"), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("detects containers and WAV duration from headers", () => {
  assert.equal(detectChannelSound(wav(1))?.mime, "audio/wav");
  assert.equal(detectChannelSound(Buffer.from("OggSxxxx"))?.mime, "audio/ogg");
  assert.equal(detectChannelSound(Buffer.from("fLaCxxxx"))?.mime, "audio/flac");
  assert.equal(detectChannelSound(Buffer.from([0xff, 0xfb, 0x90, 0x64]))?.mime, "audio/mpeg");
  assert.equal(detectChannelSound(Buffer.from("nope")), null);
  assert.equal(wavDurationSeconds(wav(2, 16000)), 2);
  assert.equal(wavDurationSeconds(Buffer.from("RIFF")), null);
});
