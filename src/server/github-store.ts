import { setTimeout as delay } from "node:timers/promises";

type Failure = "INVALID" | "UNAVAILABLE" | "TOO_LARGE";

// Only translate canonical, public GitHub file locations produced by the catalogs.
// Never follow a redirect, forward credentials or use a URL from a response body.
const RAW_FILE = /^https:\/\/raw\.githubusercontent\.com\/([a-zA-Z0-9][a-zA-Z0-9-]{0,38})\/([a-zA-Z0-9_.-]{1,100})\/([a-zA-Z0-9][a-zA-Z0-9._-]{0,99})\/((?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+)$/;

export async function readGitHubFile(
  fetcher: typeof fetch, url: string, limit: number, error: (reason: Failure) => Error,
): Promise<Buffer> {
  const match = RAW_FILE.exec(url);
  if (!match || match.slice(1).some(part => part === "." || part === "..")) throw error("INVALID");
  const [, owner, repo, ref, path] = match;
  const api = `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${ref}`;
  const small = limit <= 128 * 1024;
  const deadline = AbortSignal.timeout(small ? 13_000 : 30_000);
  // Give Raw one more chance if the Contents API is rate limited or also offline.
  for (const [attempt, source] of [url, api, url].entries()) {
    if (attempt === 2) await delay(200);
    if (deadline.aborted) break;
    const signal = AbortSignal.any([deadline, AbortSignal.timeout(
      small ? (source === api ? 7_000 : 3_000) : (source === api ? 20_000 : 10_000),
    )]);
    let response: Response;
    try {
      response = await fetcher(source, {
        signal, redirect: "error", credentials: "omit",
        headers: { accept: source === api ? "application/vnd.github.raw+json" : "application/octet-stream", "user-agent": "WebSpeak-Store" },
      });
    } catch { continue; }

    if (response.status !== 200 || !response.body) {
      await response.body?.cancel().catch(() => {});
      if ([403, 408, 429].includes(response.status) || response.status >= 500) continue;
      throw error("UNAVAILABLE");
    }
    if (Number(response.headers.get("content-length")) > limit) {
      await response.body.cancel().catch(() => {});
      throw error("TOO_LARGE");
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) return Buffer.concat(chunks, size);
        size += part.value.byteLength;
        if (size > limit) break;
        chunks.push(part.value);
      }
    } catch {
      // A reset during streaming must discard the partial file before retrying.
      continue;
    } finally { reader.releaseLock(); }
    await response.body.cancel().catch(() => {});
    throw error("TOO_LARGE");
  }
  throw error("UNAVAILABLE");
}

const FRESH_MS = 5 * 60_000;
const STALE_MS = 30 * 60_000;
interface CatalogEntry { id: string; repository: string; metadataPath?: string; error: string | null }

/** Per-store, in-memory browsing cache. Installs never read from this cache. */
export class StoreCatalogCache<T extends { entries: CatalogEntry[] }> {
  private saved?: { catalog: T; at: number };
  private pending?: Promise<T>;

  constructor(private readonly unavailable: string) {}

  invalidate() { this.saved = undefined; }

  async list(refresh: boolean, read: () => Promise<T>): Promise<T> {
    if (this.pending) return this.pending;
    if (!refresh && this.saved && Date.now() - this.saved.at < FRESH_MS) return this.saved.catalog;
    this.pending = this.load(refresh, read);
    try { return await this.pending; }
    finally { this.pending = undefined; }
  }

  private async load(refresh: boolean, read: () => Promise<T>): Promise<T> {
    let catalog: T;
    try { catalog = await read(); }
    catch (e) {
      if (!refresh && e instanceof Error && e.message === this.unavailable
        && this.saved && Date.now() - this.saved.at < STALE_MS) return this.saved.catalog;
      throw e;
    }
    if (!catalog.entries.some(entry => entry.error === this.unavailable)) {
      this.saved = { catalog, at: Date.now() };
    } else if (!refresh && this.saved && Date.now() - this.saved.at < STALE_MS) {
      // Only reuse the exact same source. Never reintroduce a removed or moved entry,
      // mask a validation failure, or renew the timestamp of a stale result.
      const old = this.saved.catalog.entries;
      for (const [i, entry] of catalog.entries.entries()) {
        if (entry.error !== this.unavailable) continue;
        const backup = old.find(item => item.id === entry.id && item.repository === entry.repository
          && item.metadataPath === entry.metadataPath && !item.error);
        if (backup) catalog.entries[i] = backup;
      }
    }
    return catalog;
  }
}
