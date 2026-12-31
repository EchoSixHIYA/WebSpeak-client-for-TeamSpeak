import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createServer } from "vite";

const chrome = [process.env.WEBSPEAK_TEST_CHROME, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"]
  .find(candidate => candidate && existsSync(candidate));

test("real WebCodecs Opus encoding survives a VOX pause and reset", { skip: !chrome && "Chrome is not installed" }, async t => {
  const profile = await mkdtemp(path.join(tmpdir(), "webspeak-opus-browser-"));
  t.after(async () => {
    assert.equal(path.dirname(profile), path.resolve(tmpdir()));
    assert.ok(path.basename(profile).startsWith("webspeak-opus-browser-"));
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  let report;
  const reported = new Promise(resolve => { report = resolve; });
  const receiveReport = (request, response) => {
    if (request.method !== 'POST') { response.statusCode = 405; response.end(); return; }
    let body = '';
    request.setEncoding('utf8');
    request.on('error', () => {});
    response.on('error', () => {});
    request.on('data', chunk => {
      body += chunk;
      if (body.length > 16_384) request.destroy();
    });
    request.on('end', () => {
      try { const value = JSON.parse(body); response.once('finish', () => report(value)); response.end('ok'); }
      catch { response.statusCode = 400; response.end(); }
    });
  };
  const server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)), logLevel: "silent",
    plugins: [{ name: 'opus-test-result', configureServer(server) { server.middlewares.use('/__opus_test_result', receiveReport); } }],
    server: { host: "127.0.0.1", port: 0, hmr: false, ws: false },
  });
  t.after(() => server.close());
  await server.listen();
  const port = server.httpServer.address().port;
  // WebCodecs runs outside Chrome's virtual clock. A virtual-time DOM dump can
  // finish while encode/flush is still pending on a busy CI runner. Wait for
  // the actual browser operation to report, with a wall-clock deadline.
  const result = await new Promise((resolve, reject) => {
    const child = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
      "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-renderer-backgrounding", "--remote-debugging-pipe",
      `--user-data-dir=${profile}`,
      `http://127.0.0.1:${port}/test/fixtures/opus-uplink-browser.html?report=1`], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
    let error = "";
    let outcome;
    child.stderr.on('error', () => {});
    child.stdio[3].on('error', () => { child.kill(); });
    child.stdio[4].on('error', () => {});
    child.stdio[4].resume();
    child.stderr.on("data", data => { error += data; });
    const timer = setTimeout(() => { child.kill(); reject(new Error(`Browser timed out: ${error.slice(-2000)}`)); }, 30_000);
    child.on("error", err => { clearTimeout(timer); reject(err); });
    child.on("exit", () => { clearTimeout(timer); outcome ? resolve(outcome) : reject(new Error(`Browser exited before reporting: ${error.slice(-2000)}`)); });
    reported.then(value => {
      outcome = value;
      // Close the isolated browser gracefully before shutting down Vite or
      // removing its profile; killing it mid-request can reset server sockets.
      child.stdio[3].write(JSON.stringify({ id: 1, method: 'Browser.close' }) + '\0');
    });
  });
  assert.equal(result.error, undefined);
  assert.equal(result.initialized, true);
  assert.equal(result.before.active, true);
  assert.ok(result.before.frames > 0, JSON.stringify(result));
  assert.equal(result.after.active, true);
  assert.ok(result.after.frames > result.before.frames, JSON.stringify(result));
  assert.ok(result.opening.encoded.length >= 3, JSON.stringify(result.opening));
  assert.deepEqual(result.opening.sent, result.opening.encoded.slice(1),
    "the live packet and nearest pre-roll packet take priority over the oldest silence");
  assert.deepEqual(result.fallback, []);
  assert.deepEqual(result.decodedTimestamps, result.submittedTimestamps,
    "real Opus decoder output preserves the timestamp used to reserve its adaptive playback slot");
});
