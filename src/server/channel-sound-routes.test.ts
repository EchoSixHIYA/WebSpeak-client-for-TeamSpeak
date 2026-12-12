import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:net";
import { createWebServer } from "./server.js";
import { ChannelSoundStore } from "../admin/channel-sound-store.js";
import { JoinTicketStore } from "./join-ticket.js";
import type { AdminService } from "../admin/admin-service.js";
import type { Logger } from "../logger.js";

const logger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return this; } };

function wav(seconds = 1, sampleRate = 8000): Buffer {
  const dataSize = Math.round(seconds * sampleRate) * 2;
  const bytes = Buffer.alloc(44 + dataSize);
  bytes.write("RIFF", 0, "latin1"); bytes.writeUInt32LE(36 + dataSize, 4); bytes.write("WAVE", 8, "latin1");
  bytes.write("fmt ", 12, "latin1"); bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(sampleRate, 24); bytes.writeUInt32LE(sampleRate * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36, "latin1"); bytes.writeUInt32LE(dataSize, 40);
  return bytes;
}

async function availablePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  await new Promise<void>(resolve => server.close(() => resolve()));
  return address.port;
}

test("public channel sound routes expose the selected language and safe caching", async (t: TestContext) => {
  const directory = await mkdtemp(path.join(tmpdir(), "webspeak-sound-routes-"));
  const port = await availablePort(), origin = `http://127.0.0.1:${port}`;
  const store = new ChannelSoundStore(path.join(directory, "sounds"));
  const service = {
    getPublicConfig: () => ({ target: "", accessMode: "fixed" }),
    isInitialized: () => true,
    createWorkspaceInvite: async () => ({}),
  } as unknown as AdminService;
  const gateway = createWebServer({
    port, logger, adminService: service, channelSoundStore: store,
    voiceBridgeOptions: { joinTickets: new JoinTicketStore(), trustedProxies: ["127.0.0.1"] },
  });
  await gateway.start();
  t.after(async () => { await gateway.stop(); await rm(directory, { recursive: true, force: true }); });

  const empty = await fetch(`${origin}/api/channel-sounds`);
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get("cache-control"), "no-store");
  assert.deepEqual(await empty.json(), {
    defaultLanguage: "zh",
    sounds: {
      "channel-enter": { url: "/sounds/ts3-zh/channel-enter.wav" },
      "channel-exit": { url: "/sounds/ts3-zh/channel-exit.wav" },
      "channel-disconnect": { url: "/sounds/ts3-zh/channel-disconnect.wav" },
    },
  });

  await store.setDefaultLanguage("en");
  const english = await (await fetch(`${origin}/api/channel-sounds`)).json() as {
    defaultLanguage: string; sounds: Record<string, { url: string }>;
  };
  assert.equal(english.defaultLanguage, "en");
  assert.equal(english.sounds["channel-exit"].url, "/sounds/ts3-en/channel-exit.wav");

  assert.equal((await fetch(`${origin}/api/channel-sounds/channel-enter`)).status, 404);
  assert.equal((await fetch(`${origin}/api/channel-sounds/%2e%2e%2f%2e%2e%2fetc%2fpasswd`)).status, 404);

  const saved = await store.save("channel-enter", wav(1), "enter.wav");
  assert.ok(saved.version);
  const manifest = await (await fetch(`${origin}/api/channel-sounds`)).json() as {
    defaultLanguage: string; sounds: Record<string, { url: string }>;
  };
  assert.deepEqual(manifest, {
    defaultLanguage: "en",
    sounds: {
      "channel-enter": { url: `/api/channel-sounds/channel-enter?v=${saved.version}` },
      "channel-exit": { url: "/sounds/ts3-en/channel-exit.wav" },
      "channel-disconnect": { url: "/sounds/ts3-en/channel-disconnect.wav" },
    },
  });

  const audio = await fetch(`${origin}${manifest.sounds["channel-enter"].url}`);
  assert.equal(audio.status, 200);
  assert.equal(audio.headers.get("content-type"), "audio/wav");
  assert.equal(audio.headers.get("x-content-type-options"), "nosniff");
  assert.match(audio.headers.get("cache-control") ?? "", /immutable/);
  assert.equal((await audio.arrayBuffer()).byteLength, wav(1).length);

  const range = await fetch(`${origin}/api/channel-sounds/channel-enter`, { headers: { range: "bytes=0-9" } });
  assert.equal(range.status, 206);
  assert.match(range.headers.get("content-range") ?? "", /^bytes 0-9\//);
  assert.equal((await range.arrayBuffer()).byteLength, 10);

  assert.equal((await fetch(`${origin}/api/admin/sounds`)).status, 401);
});
