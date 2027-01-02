import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SkinRegistry } from "../admin/skin-registry.js";
import type { AdminService } from "../admin/admin-service.js";
import type { Logger } from "../logger.js";
import { JoinTicketStore } from "./join-ticket.js";
import { createWebServer } from "./server.js";

test("the entry paint hint tracks the instance default, without changing admin or asset responses", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "webspeak-skin-entry-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const template = '<meta name="webspeak-default-skin" content="" />';
  await writeFile(path.join(dir, "index.html"), template);
  await writeFile(path.join(dir, "asset.txt"), "original");
  await mkdir(path.join(dir, "lite/plain"), { recursive: true });
  await writeFile(path.join(dir, "lite/plain/index.html"), "plain");
  await writeFile(path.join(dir, "lite/index.html"), "compat");
  const skinRegistry = new SkinRegistry(path.join(dir, "skins"));
  const probe = createServer();
  await new Promise<void>(resolve => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  assert.ok(address && typeof address !== "string");
  await new Promise<void>(resolve => probe.close(() => resolve()));
  const { port } = address;
  const logger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return this; } };
  const gateway = createWebServer({
    port, logger, staticDir: dir, skinRegistry,
    adminService: { isInitialized: () => true } as AdminService,
    voiceBridgeOptions: { joinTickets: new JoinTicketStore() },
  });
  await gateway.start();
  t.after(() => gateway.stop());
  const get = (route: string) => fetch("http://127.0.0.1:" + port + route);
  assert.match(await (await get("/")).text(), /content="official.modern-light"/);
  await skinRegistry.setDefaultSkin("official.modern-dark");
  for (const page of ["/", "/demo", "/join?server=example.com"]) {
    const response = await get(page);
    assert.equal(response.headers.get("cache-control"), "no-cache");
    assert.match(await response.text(), /content="official.modern-dark"/);
  }
  assert.equal(await (await get("/admin")).text(), template);
  assert.equal(await (await get("/asset.txt")).text(), "original");
  for (const url of ["/lite/plain/", "/lite/plain/index.html?channel=Lobby", "/lite/plain"]) {
    const res = await get(url);
    assert.equal(await res.text(), "plain");
    assert.equal(res.headers.get("cross-origin-opener-policy"), "same-origin");
    assert.equal(res.headers.get("cross-origin-embedder-policy"), "require-corp");
    assert.equal(res.headers.get("cache-control"), "no-cache");
  }
  for (const url of ["/", "/admin", "/demo", "/lite/", "/asset.txt", "/api/health"]) {
    const res = await get(url);
    assert.equal(res.headers.get("cross-origin-opener-policy"), null);
    assert.equal(res.headers.get("cross-origin-embedder-policy"), null);
  }
});
