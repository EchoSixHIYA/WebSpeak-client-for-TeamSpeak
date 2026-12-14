import dns, { lookup } from "node:dns/promises";
import { Resolver, ResolveSource, type SrvRecord } from "@honeybbq/teamspeak/client";
import { isTeamSpeakDnsHost, parseTeamSpeakTarget, type TeamSpeakTarget } from "../domain/teamspeak-target.js";
import { isIP } from "node:net";

const LOCAL_ALIAS_LOOKUP_TIMEOUT_MS = 1_000;

export type TeamSpeakSrvLookup = (service: string) => Promise<readonly SrvRecord[]>;

/**
 * Use the SDK's priority and weight selection without allowing its TSDNS
 * fallback to contact unvalidated hosts. Only feed it a nonempty DNS answer.
 * Return all candidates so open mode can validate every address before dialing.
 */
export async function resolveTeamSpeakSrv(
  target: TeamSpeakTarget,
  lookupSrv: TeamSpeakSrvLookup = dns.resolveSrv,
): Promise<TeamSpeakTarget[]> {
  if (!target.autoPort || !isTeamSpeakDnsHost(target.host)) return [];
  const service = `_ts3._udp.${target.host}`;
  const records = await raceWithTimeout(Promise.resolve().then(() => lookupSrv(service)), 5000).catch(() => null);
  if (!records?.length) return [];
  for (const { name, port, priority, weight } of records) {
    if (!/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.?$/i.test(name) || !Number.isInteger(port) || port < 1 || port > 65535
      || !Number.isInteger(priority) || priority < 0 || !Number.isInteger(weight) || weight < 0) {
      throw new Error("Invalid TeamSpeak SRV record");
    }
  }
  const resolver = new Resolver({ resolveSrv: async () => records });
  const answers = await resolver.resolve(target.host);
  if (answers.length !== records.length || answers.some(answer => answer.source !== ResolveSource.SRV)) {
    throw new Error("Invalid TeamSpeak SRV resolution");
  }
  return answers.map(({ addr }) => parseTeamSpeakTarget(addr));
}

type LocalAddress = { address: string; family: number };
type LocalLookup = (hostname: string) => Promise<LocalAddress[]>;

/**
 * Resolve an internal short hostname before the upstream SDK's SRV/TSDNS and
 * optional nickname resolution. Public hosts are left to the SDK's resolver.
 */
export async function resolveLocalTeamSpeakAlias(
  host: string,
  options: { lookup?: LocalLookup; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string | undefined> {
  if (!/^[a-z0-9_-]+$/i.test(host)) return undefined;
  const localLookup = options.lookup ?? ((name: string) => lookup(name, { all: true, verbatim: true }));
  const addresses = await raceWithTimeout(
    Promise.resolve().then(() => localLookup(host)),
    options.timeoutMs ?? LOCAL_ALIAS_LOOKUP_TIMEOUT_MS,
    options.signal,
  ).catch((error: unknown) => {
    if (options.signal?.aborted) throw options.signal.reason ?? error;
    return null;
  });
  return addresses?.find(({ address }) => isPrivateNetworkAddress(address))?.address;
}

function isPrivateNetworkAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const [a, b] = address.split(".").map(Number) as [number, number, number, number];
    return a === 10
      || a === 127
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168);
  }
  if (version !== 6) return false;

  const normalized = address.toLowerCase();
  if (normalized.startsWith("::ffff:")) return isPrivateNetworkAddress(normalized.slice("::ffff:".length));
  if (normalized === "::" || normalized === "::1") return true;
  const firstGroup = Number.parseInt(normalized.split(":", 1)[0] || "0", 16);
  return (firstGroup & 0xfe00) === 0xfc00 || (firstGroup & 0xffc0) === 0xfe80;
}

function raceWithTimeout<T>(work: Promise<T>, timeoutMs: number, signal?: AbortSignal): Promise<T | null> {
  if (signal?.aborted) return Promise.reject(signal.reason ?? new Error("TeamSpeak address resolution was aborted"));

  return new Promise<T | null>((resolve, reject) => {
    let settled = false;
    const finish = (callback: (value: T | null) => void, value: T | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      callback(value);
    };
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(signal?.reason ?? new Error("TeamSpeak address resolution was aborted"));
    };
    const timer = setTimeout(() => finish(resolve, null), timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => finish(resolve, value),
      (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}
