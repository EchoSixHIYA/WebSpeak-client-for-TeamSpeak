import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:net";
import express from "express";
import { AdminLoginRateLimiter } from "./login-rate-limit.js";
import { AdminService } from "./admin-service.js";
import { AdminSessionStore } from "./admin-session.js";
import { createAdminRouter } from "./admin-router.js";
import { WebSpeakDatabase } from "../persistence/database.js";
import { deploymentOrigin } from "../shared/deployment-origin.js";
import { createWebServer } from "../server/server.js";
import { JoinTicketStore } from "../server/join-ticket.js";
import type { Logger } from "../logger.js";

const logger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return this; } };
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(yes => { resolve = yes; }); return { promise, resolve }; };

test("login reservations bound pending work, count only failures and preserve other lockouts", () => {
  const limiter = new AdminLoginRateLimiter(2, 8);
  const reserved = Array.from({ length: 5 }, () => limiter.reserve("a", 0));
  assert.ok(reserved.every(value => value.allowed));
  assert.equal(limiter.reserve("a", 0).allowed, false);
  for (const item of reserved) if (item.allowed) item.finish("failure");
  const b = limiter.reserve("b", 0); assert.ok(b.allowed); b.finish("failure");
  assert.equal(limiter.reserve("c", 0).allowed, false, "new IPs cannot evict an existing lockout");
  assert.equal(limiter.reserve("a", 0).allowed, false);
  assert.equal(limiter.reserve("a", 300_001).allowed, true);
  const successes = new AdminLoginRateLimiter(1);
  for (let i = 0; i < 20; i++) { const item = successes.reserve("a", 0); assert.ok(item.allowed); item.finish("success"); }
  const cap = new AdminLoginRateLimiter(10, 2);
  const first = cap.reserve("a", 0), second = cap.reserve("b", 0);
  assert.ok(first.allowed && second.allowed);
  assert.equal(cap.reserve("c", 0).allowed, false, "different IPs share the hash concurrency ceiling");
  first.finish("cancelled"); first.finish("cancelled");
  const third = cap.reserve("c", 0); assert.ok(third.allowed);
  assert.equal(cap.reserve("d", 0).allowed, false, "finishing twice cannot release another request's slot");
  second.finish("success"); third.finish("success");
});

test("a pending check cannot expire out of the reservation count", () => {
  const limiter = new AdminLoginRateLimiter(1);
  const checks = Array.from({ length: 5 }, () => limiter.reserve("a", 0));
  assert.ok(checks.every(item => item.allowed));
  assert.equal(limiter.reserve("a", 400_000).allowed, false);
  for (const item of checks) if (item.allowed) item.finish("cancelled");
  assert.equal(limiter.reserve("b", 400_000).allowed, true);
});

test("a successful concurrent login cannot erase another request's reservation", () => {
  const limiter = new AdminLoginRateLimiter(1);
  const slow = limiter.reserve("a", 0), success = limiter.reserve("a", 0);
  assert.ok(slow.allowed && success.allowed);
  success.finish("success");
  const additional = Array.from({ length: 4 }, () => limiter.reserve("a", 0));
  assert.ok(additional.every(item => item.allowed));
  assert.equal(limiter.reserve("a", 0).allowed, false);
  slow.finish("failure");
  assert.equal(limiter.reserve("a", 0).allowed, false);
});

async function availablePort() {
  const server = createServer();
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  await new Promise<void>(resolve => server.close(() => resolve()));
  return address.port;
}

for (const trusted of [true, false]) test(`HTTP login and join limits ${trusted ? "separate trusted proxy clients" : "ignore spoofed headers from an untrusted peer"}`, async t => {
  let checks = 0;
  const gate = deferred();
  const service = { credentialRevision: 0, isInitialized: () => true,
    verifyPassword: async () => { checks++; await gate.promise; return false; },
    database: { addAudit() {} },
    getConnectionPolicy: () => ({ accessMode: "fixed", defaultTarget: "8.8.8.8#9987", serverPassword: "" }),
    isPasswordChangeRequired: () => false,
  } as unknown as AdminService;
  const port = await availablePort(), origin = `http://127.0.0.1:${port}`;
  const gateway = createWebServer({ port, logger, adminService: service, voiceBridgeOptions: {
    joinTickets: new JoinTicketStore(), trustedProxies: trusted ? ["127.0.0.1", "::1"] : ["192.0.2.1"],
  } });
  await gateway.start();
  t.after(async () => { gate.resolve(); await gateway.stop(); });
  const post = (route: string, client: string, body: unknown) => fetch(origin + route, {
    method: "POST", headers: { origin, "content-type": "application/json", "x-forwarded-for": client }, body: JSON.stringify(body),
  });
  const a = "203.0.113.9", b = "198.51.100.4";
  const logins = Array.from({ length: 12 }, () => post("/api/admin/login", a, { username: "admin", password: "bad" }));
  const results = Promise.all(logins);
  gate.resolve();
  const responses = await results;
  const statuses = responses.map(r => r.status);
  assert.equal(checks, 5);
  assert.equal(statuses.filter(s => s === 401).length, 5);
  assert.equal(statuses.filter(s => s === 429).length, 7);
  assert.ok(Number(responses.find(r => r.status === 429)!.headers.get("retry-after")) > 0);
  assert.equal((await post("/api/admin/login", b, { username: "admin", password: "bad" })).status, trusted ? 401 : 429);
  for (let i = 0; i < 30; i++) assert.equal((await post("/api/join-ticket", a, { nickname: "Test" })).status, 201);
  assert.equal((await post("/api/join-ticket", a, { nickname: "Test" })).status, 429);
  assert.equal((await post("/api/join-ticket", b, { nickname: "Test" })).status, trusted ? 201 : 429);
});

test("password-verifier exceptions release reservations without leaking their details", async t => {
  const app = express(); app.use(express.json());
  const service = { credentialRevision: 0, isInitialized: () => true,
    verifyPassword: async () => { throw new Error("secret verifier failure detail"); },
  } as unknown as AdminService;
  app.use("/api/admin", createAdminRouter({ service, sessions: new AdminSessionStore(), logger,
    getActiveSessions: () => 0, getPeakSessions: () => 0, startedAt: Date.now() }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  for (let i = 0; i < 10; i++) {
    const response = await fetch(origin + "/api/admin/login", { method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "irrelevant" }) });
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { ok: false, code: "INTERNAL_ERROR" });
  }
});

async function adminFixture(t: TestContext) {
  const directory = await mkdtemp(path.join(tmpdir(), "webspeak-auth-race-"));
  const database = new WebSpeakDatabase(path.join(directory, "webspeak.db"));
  const service = new AdminService(database, Buffer.alloc(32, 3), logger, path.join(directory, "absent.json"));
  await service.initialize(); // Intentionally keep the default password for the bootstrap race.
  const app = express(); app.use(express.json());
  app.use("/api/admin", createAdminRouter({ service, sessions: new AdminSessionStore(), logger,
    getActiveSessions: () => 0, getPeakSessions: () => 0, startedAt: Date.now() }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); database.close(); await rm(directory, { recursive: true }); });
  const post = (route: string, body: unknown, cookie = "", csrf = "") => fetch(origin + "/api/admin" + route, {
    method: "POST", headers: { origin, cookie, "content-type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify(body),
  });
  const login = async (password: string) => {
    const response = await post("/login", { username: "admin", password });
    assert.equal(response.status, 200);
    const body = await response.json() as { csrfToken: string };
    return { cookie: response.headers.get("set-cookie")!.split(";", 1)[0]!, csrf: body.csrfToken };
  };
  const authenticated = async (cookie: string) => (await (await fetch(origin + "/api/admin/session", { headers: { cookie } })).json() as { authenticated: boolean }).authenticated;
  return { service, database, post, login, authenticated };
}

test("password rotation revokes other default-password sessions and a login finishing after rotation", { timeout: 15_000 }, async t => {
  const f = await adminFixture(t);
  const current = await f.login("admin"), other = await f.login("admin");
  const verified = deferred(), release = deferred();
  const verify = f.service.verifyPassword.bind(f.service);
  t.mock.method(f.service, "verifyPassword", async (username: string, password: string) => {
    const result = await verify(username, password);
    if (password === "admin") { verified.resolve(); await release.promise; }
    return result;
  });
  const pending = f.post("/login", { username: "admin", password: "admin" });
  await verified.promise;
  try {
    const changed = await f.post("/change-password", { newPassword: "new-password-for-test" }, current.cookie, current.csrf);
    assert.equal(changed.status, 200);
    assert.equal(await f.authenticated(current.cookie), true);
    assert.equal(await f.authenticated(other.cookie), false);
  } finally { release.resolve(); }
  const stale = await pending;
  assert.equal(stale.status, 401);
  assert.equal(stale.headers.get("set-cookie"), null, "an old verification cannot mint a new session");
  await f.login("new-password-for-test");
});

test("failed password updates keep other sessions and concurrent rotations cannot overwrite a winner", { timeout: 15_000 }, async t => {
  const f = await adminFixture(t);
  const current = await f.login("admin"), other = await f.login("admin");
  assert.equal((await f.post("/change-password", { newPassword: "short" }, current.cookie, current.csrf)).status, 400);
  assert.equal(await f.authenticated(other.cookie), true);
  const results = await Promise.all([
    f.post("/change-password", { newPassword: "first-possible-password" }, current.cookie, current.csrf),
    f.post("/change-password", { newPassword: "second-possible-password" }, other.cookie, other.csrf),
  ]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 401]);
  const winner = results[0]!.status === 200 ? current : other;
  const loser = winner === current ? other : current;
  assert.equal(await f.authenticated(winner.cookie), true);
  assert.equal(await f.authenticated(loser.cookie), false);
});

test("split deployment trusts one exact origin for tickets and cookie-backed admin requests", async t => {
  const frontend = "https://voice.example.com";
  const port = await availablePort(), url = `http://127.0.0.1:${port}/api`;
  const service = {
    isInitialized: () => true, isPasswordChangeRequired: () => false,
    verifyPassword: async () => true, database: { addAudit() {} },
    getConnectionPolicy: () => ({ accessMode: "fixed", defaultTarget: "127.0.0.1#9987", serverPassword: "" }),
  } as unknown as AdminService;
  const gateway = createWebServer({ port, logger, frontendOrigin: frontend + "/", adminService: service,
    voiceBridgeOptions: { joinTickets: new JoinTicketStore() } });
  await gateway.start();
  t.after(() => gateway.stop());

  const headers = { origin: frontend, "content-type": "application/json" };
  const preflight = await fetch(url + "/admin/sounds/test", { method: "OPTIONS", headers: {
    origin: frontend, "access-control-request-method": "PUT", "access-control-request-headers": "x-csrf-token,x-sound-name,content-type",
  } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("vary")!, /Origin/i);
  assert.match(preflight.headers.get("access-control-allow-methods")!, /PUT/);
  assert.match(preflight.headers.get("access-control-allow-headers")!, /X-Sound-Name/i);
  for (const origin of ["null", frontend + ".invalid", frontend + ":8443", "http://voice.example.com"]) {
    for (const path of ["/join-ticket", "/admin/login"]) {
      const denied = await fetch(url + path, { method: "POST", headers: { ...headers, origin }, body: "{}" });
      assert.equal(denied.status, 403);
      assert.equal(denied.headers.has("access-control-allow-origin"), false);
    }
  }
  const ticket = await fetch(url + "/join-ticket", { method: "POST", headers, body: JSON.stringify({ nickname: "Test" }) });
  assert.equal(ticket.status, 201);
  assert.equal(ticket.headers.get("access-control-allow-origin"), frontend);
  const login = await fetch(url + "/admin/login", { method: "POST", headers, body: JSON.stringify({ username: "admin", password: "test" }) });
  assert.equal(login.status, 200);
  assert.equal(login.headers.get("access-control-allow-credentials"), "true");
  assert.match(login.headers.get("set-cookie")!, /SameSite=Strict/i);
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const { csrfToken } = await login.json() as { csrfToken: string };
  const logout = (token: string) => fetch(url + "/admin/logout", {
    method: "POST", headers: { ...headers, cookie, "x-csrf-token": token }, body: "{}",
  });
  assert.equal((await logout("wrong")).status, 403);
  assert.equal((await logout(csrfToken)).status, 200);
});

test("split deployments keep Strict admin sessions and only allocate cross-site visitor numbers on demand", async t => {
  const origin = "https://voice.example.org";
  const port = await availablePort(), url = `http://127.0.0.1:${port}/api`;
  let visits = 0;
  const gateway = createWebServer({
    port, logger, frontendOrigin: origin,
    adminService: { isInitialized: () => true, getPublicConfig: () => ({}) } as unknown as AdminService,
    nextVisitorNumber: () => ++visits, visitorCount: () => visits,
    voiceBridgeOptions: { joinTickets: new JoinTicketStore() },
  });
  await gateway.start();
  t.after(() => gateway.stop());
  for (const [headers, expected] of [
    [{ origin, "sec-fetch-site": "same-site" }, false],
    [{ origin, "sec-fetch-site": "cross-site" }, true],
    [{ origin }, true],
    [{}, false],
  ] as const) {
    const response = await fetch(url + "/admin/session", { headers });
    assert.equal((await response.json() as { gatewayAdminRequired?: boolean }).gatewayAdminRequired === true, expected);
  }
  const headers = { origin, "sec-fetch-site": "cross-site" };
  const first = await fetch(url + "/public-config?visitor=new", { headers });
  assert.equal(first.headers.has("set-cookie"), false);
  const config = await first.json() as { visitorStorage: string; visitorNumber: number };
  assert.equal(config.visitorStorage, "frontend");
  assert.equal(config.visitorNumber, 1);
  const repeat = await fetch(url + "/public-config", { headers });
  assert.equal((await repeat.json() as { visitorTotal: number }).visitorTotal, 1);
  const sameSite = { origin, "sec-fetch-site": "same-site" };
  const local = await fetch(url + "/public-config?visitor=new", { headers: sameSite });
  const cookie = local.headers.get("set-cookie")!;
  assert.match(cookie, /SameSite=Lax/);
  await fetch(url + "/public-config?visitor=new", { headers: { ...sameSite, cookie: cookie.split(";")[0]! } });
  assert.equal(visits, 2);
});

test("deployment origins reject paths, wildcards, credentials and insecure remote sites", () => {
  assert.equal(deploymentOrigin(undefined), "");
  assert.equal(deploymentOrigin("http://localhost:5173/"), "http://localhost:5173");
  assert.equal(deploymentOrigin("https://VOICE.example:443"), "https://voice.example");
  for (const invalid of ["*", "null", "https://*.example", "https://user@voice.example", "http://voice.example",
    "https://voice.example/app", "https://voice.example?x", "https://voice.example#x", "file:///tmp"]) {
    assert.throws(() => deploymentOrigin(invalid), invalid);
  }
});

test("external pages have no credentialed API access by default", async t => {
  const port = await availablePort();
  const gateway = createWebServer({ port, logger, adminService: {} as AdminService,
    voiceBridgeOptions: { joinTickets: new JoinTicketStore() } });
  await gateway.start();
  t.after(() => gateway.stop());
  const denied = await fetch(`http://127.0.0.1:${port}/api/join-ticket`, {
    method: "POST", headers: { origin: "https://voice.example", "content-type": "application/json" }, body: "{}",
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.has("access-control-allow-origin"), false);
});
