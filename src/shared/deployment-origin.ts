/** Optional deployment origins are configuration, never URL or request parameters. */
export function deploymentOrigin(value: string | undefined): string {
  const input = value?.trim();
  if (!input) return "";
  const url = new URL(input);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!/^https?:\/\/[^/?#@\\*]+\/?$/i.test(input)
    || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new Error("Expected an HTTPS origin without credentials or path (HTTP allowed on loopback)");
  }
  return url.origin;
}
