/** Carry explicit join links across clients, never credentials or a spent invitation. */
export function clientModePath(path: "/" | "/lite/" | "/lite/plain/", query: URLSearchParams, keepInvite: boolean): string {
  const next = new URLSearchParams();
  for (const key of ["server", "target", "tsHost", "tsPort", "channel"]) {
    const value = query.get(key);
    if (value) next.set(key, value);
  }
  const invite = query.get("invite");
  if (invite && keepInvite) next.set("invite", invite);
  const search = next.toString();
  return search ? path + "?" + search : path;
}
