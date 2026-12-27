import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { WebSocketServer } from "ws";
import { ScreenShareCoordinator } from "../../src/server/screen-share-coordinator.ts";
import { ScreenShareSfu } from "../../src/server/screen-share-sfu.ts";
import { parseServerMessage } from "../../src/shared/server-messages.ts";
import { parseScreenShareMessage } from "../../src/shared/screen-share.ts";

const chrome = [process.env.WEBSPEAK_TEST_CHROME, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"].find(p => p && existsSync(p));
test("Chromium decodes direct, volunteer, recovered and shared gateway video and audio", { skip: !chrome }, async t => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const vite = await createServer({ root, configFile: false, cacheDir: path.join(root, "node_modules/.vite-share-test"),
    server: { host: "127.0.0.1", port: 0, hmr: false, ws: false, fs: { allow: [path.resolve(root, "..")] } } });
  await vite.listen();
  const sockets = new WebSocketServer({ server: vite.httpServer, path: "/signal" });
  const profile = await mkdtemp(path.join(tmpdir(), "webspeak-share-"));
  const browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--no-first-run", "--disable-gpu",
    "--autoplay-policy=no-user-gesture-required", "--user-data-dir=" + profile,
    "http://127.0.0.1:" + vite.httpServer.address().port + "/test/fixtures/screen-share.html"],
    { stdio: "ignore", windowsHide: true });
  const exited = new Promise(resolve => browser.once("exit", resolve));
  t.after(async () => {
    browser.kill();
    await exited;
    for (const client of sockets.clients) client.terminate();
    sockets.close();
    await vite.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
  });
  let publications = 0;
  let failure = "";
  const result = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Browser timeout " + failure)), 45_000);
    t.after(() => clearTimeout(timeout));
    sockets.on("connection", socket => {
      const entries = new Map(Array.from({ length: 6 }, (_, n) => {
        const id = String(n);
        return [id, { id, screenPeerId: "peer-" + id, nickname: id, target: { host: "room.test", port: 9987 },
          tsClient: { getChannelId: () => 1n, isConnected: () => true, getClientId: () => n + 1, sendProtocolCommand: async () => {} } }];
      }));
      const send = (to, message) => {
        const parsed = parseServerMessage(JSON.parse(JSON.stringify(message)));
        socket.send(JSON.stringify({ to, message: parsed }));
        return true;
      };
      const coordinator = new ScreenShareCoordinator(entries, send, { info() {}, warn() {}, debug() {} }, (owner, audio, sendSignal, fail) => {
        publications++;
        return new ScreenShareSfu(owner, audio, async () => ({
          iceServers: [], iceAdditionalHostAddresses: ["127.0.0.1"], iceUseIpv6: false,
        }), sendSignal, id => { failure = "gateway endpoint " + id; fail(id); });
      });
      socket.on("close", () => coordinator.removePeer("0"));
      socket.on("message", data => {
        const { id, command, result } = JSON.parse(String(data));
        if (result) { clearTimeout(timeout); resolve({ ...result, failure }); return; }
        const msg = parseScreenShareMessage(JSON.stringify(command));
        if (!entries.has(id) || !msg || "error" in msg) return;
        // Make direct negotiation fail for two viewers, leaving the SFU path intact.
        if (Number(id) >= 4 && msg.type === "screenShareSignal" && msg.targetPeerId === "peer-0") {
          if (msg.signal.kind === "offer") send(id, { type: "screenShareSignal", streamId: msg.streamId,
            fromPeerId: "peer-0", signal: { kind: "close" } });
          return;
        }
        coordinator.handleMessage(entries.get(id), msg, reply => send(id, reply));
      });
    });
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.failure, "");
  assert.equal(publications, 1);
});
