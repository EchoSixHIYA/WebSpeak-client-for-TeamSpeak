import assert from "node:assert/strict";
import test from "node:test";
import {
  isRestrictedAddress,
  isSafeOpenTargetForPrefill,
  resolveSafeOpenTarget,
  TeamSpeakTargetResolutionError,
} from "./open-target-policy.js";

const resolved = (...addresses: string[]) => async () => addresses.map((address) => ({
  address,
  family: address.includes(":") ? 6 : 4,
}));

test("open targets classify equivalent IPv6 spellings and embedded IPv4 before DNS pinning", async () => {
  const blocked = ["0:0:0:0:0:0:0:1", "0::1", "0:1234::1", "0:0:0:0:0:0:0:0", "0:0:0:0:0:ffff:a00:1",
    "::ffff:7f00:1", "0::ffff:192.168.1.1", "0:0:0:0:0:0:7f00:1", "fe80::1%1",
    "64:ff9b::808:808", "64:ff9b:1:abcd::1", "2002:0808:0808::1", "2001:0:4136:e378::1",
    "0100:0000:0:0:ffff::1", "100:0:0:1::1", "2001:0db8::1", "3fff::1"];
  for (const host of blocked) {
    assert.equal(isRestrictedAddress(host), true, host);
    await assert.rejects(resolveSafeOpenTarget({ host, port: 9987 }), { name: "UnsafeTeamSpeakTargetError" });
    await assert.rejects(resolveSafeOpenTarget({ host: "voice.example.com", port: 9987 }, {
      resolveSrv: async () => [], lookup: resolved("8.8.8.8", host),
    }), { name: "UnsafeTeamSpeakTargetError" });
  }
  for (const host of ["0:0:0:0:0:ffff:808:808", "::ffff:1.1.1.1", "2001:4860:0000:0:0:0:0:8888",
    "64:ff9b:2::1", "100:0:1::1", "2001:db9::1", "2003::1"]) {
    assert.equal(isRestrictedAddress(host), false, host);
    assert.deepEqual(await resolveSafeOpenTarget({ host, port: 9987 }), { host, port: 9987 });
  }
});

test("Mihomo fake-IP DNS answers remain connectable without allowing literal or mixed fake-IP targets", async () => {
  const target = { host: "ts.twilightly.top", port: 9987 };

  assert.equal(isRestrictedAddress("198.18.0.32"), true);
  assert.deepEqual(await resolveSafeOpenTarget(target, { lookup: resolved("198.18.0.32"), resolveSrv: async () => [] }), {
    host: "198.18.0.32",
    port: 9987,
  });
  await assert.rejects(resolveSafeOpenTarget({ host: "198.18.0.32", port: 9987 }));
  await assert.rejects(resolveSafeOpenTarget(target, { lookup: resolved("198.19.0.32"), resolveSrv: async () => [] }));
  await assert.rejects(resolveSafeOpenTarget(target, { lookup: resolved("198.18.0.32", "192.168.1.10"), resolveSrv: async () => [] }));
  await assert.rejects(resolveSafeOpenTarget(target, { lookup: resolved("198.18.0.32", "8.8.8.8"), resolveSrv: async () => [] }));
});

test("TeamSpeak SRV records resolve before the input hostname and pin the advertised endpoint", async () => {
  const lookups: string[] = [];
  const target = await resolveSafeOpenTarget({ host: "ts.twilightly.top", port: 9987, autoPort: true }, {
    resolveSrv: async (service) => {
      assert.equal(service, "_ts3._udp.ts.twilightly.top");
      return [{ name: "routerstun.speedtest.twilightly.top.", port: 18967, priority: 0, weight: 5 }];
    },
    lookup: async (hostname) => {
      lookups.push(hostname);
      assert.equal(hostname, "routerstun.speedtest.twilightly.top");
      return [{ address: "183.200.23.34", family: 4 }];
    },
  });

  assert.deepEqual(target, { host: "183.200.23.34", port: 18967 });
  assert.deepEqual(lookups, ["routerstun.speedtest.twilightly.top"]);
});

test("all TeamSpeak SRV destinations are checked and failed hostname resolution is classified", async () => {
  await assert.rejects(resolveSafeOpenTarget({ host: "voice.example.com", port: 9987, autoPort: true }, {
    resolveSrv: async () => [
      { name: "public.example.net", port: 18967, priority: 0, weight: 5 },
      { name: "private.example.net", port: 18967, priority: 0, weight: 5 },
    ],
    lookup: async (hostname) => [{ address: hostname.startsWith("private") ? "10.0.0.8" : "8.8.8.8", family: 4 }],
  }));

  await assert.rejects(resolveSafeOpenTarget({ host: "missing.example.com", port: 9987 }, {
    resolveSrv: async () => [],
    lookup: async () => { throw Object.assign(new Error("no records"), { code: "ENOTFOUND" }); },
  }), TeamSpeakTargetResolutionError);
});

test("SDK SRV priority wins over wire order and all candidates stay checked", async () => {
  const names: string[] = [];
  const target = { host: "voice.example", autoPort: true, port: 9987 } as const;
  const options = {
    resolveSrv: async () => [
      { name: "backup.example", port: 11001, priority: 100, weight: 0 },
      { name: "main.example.", port: 11002, priority: 10, weight: 0 },
    ],
    lookup: async (name: string) => {
      names.push(name);
      return resolved(name === "main.example" ? "8.8.8.8" : "1.1.1.1")();
    },
  };
  assert.deepEqual(await resolveSafeOpenTarget(target, options), { host: "8.8.8.8", port: 11002 });
  assert.deepEqual(names.sort(), ["backup.example", "main.example"]);
  await assert.rejects(resolveSafeOpenTarget(target, {
    ...options, lookup: async name => resolved(name === "backup.example" ? "192.168.1.1" : "8.8.8.8")(),
  }), { name: "UnsafeTeamSpeakTargetError" });
  await assert.rejects(resolveSafeOpenTarget(target, {
    ...options, resolveSrv: async () => [{ name: ".", port: 0, priority: 0, weight: 0 }],
  }), TeamSpeakTargetResolutionError);
});

test("explicit ports skip discovery while missing SRV falls back to the original DNS name", async () => {
  let queries = 0;
  const options = { resolveSrv: async () => { queries++; return []; }, lookup: resolved("8.8.8.8") };
  for (const port of [9987, 12000]) {
    assert.deepEqual(await resolveSafeOpenTarget({ host: "voice.example", port }, options), { host: "8.8.8.8", port });
  }
  assert.equal(queries, 0);
  assert.deepEqual(await resolveSafeOpenTarget({ host: "voice.example", port: 9987, autoPort: true }, options), { host: "8.8.8.8", port: 9987 });
  assert.equal(queries, 1);
});

test("open-mode hostname checks still pin public DNS results and block ordinary private answers", async () => {
  assert.deepEqual(await resolveSafeOpenTarget({ host: "voice.example.com", port: 9987 }, {
    lookup: resolved("8.8.8.8", "1.1.1.1"),
    resolveSrv: async () => [],
  }), { host: "8.8.8.8", port: 9987 });
  await assert.rejects(resolveSafeOpenTarget({ host: "voice.example.com", port: 9987 }, {
    lookup: resolved("8.8.8.8", "10.0.0.5"),
    resolveSrv: async () => [],
  }));
});

test("open-mode target prefill follows the same allow/deny result as the join policy", async () => {
  assert.equal(await isSafeOpenTargetForPrefill({ host: "198.51.100.24", port: 9987 }, {
    resolveTarget: async (target) => target,
  }), true);
  assert.equal(await isSafeOpenTargetForPrefill({ host: "teamspeak", port: 9987 }, {
    resolveTarget: async () => { throw new Error("private or unresolved target"); },
  }), false);
});

test("open-mode target prefill fails closed when DNS validation stalls", async () => {
  const result = await isSafeOpenTargetForPrefill({ host: "internal.example", port: 9987 }, {
    timeoutMs: 10,
    resolveTarget: async () => new Promise(() => undefined),
  });
  assert.equal(result, false);
});
