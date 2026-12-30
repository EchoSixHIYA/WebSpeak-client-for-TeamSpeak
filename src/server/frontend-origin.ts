import type { Request, RequestHandler } from "express";

/** Keep the existing Host check behind TLS terminators. Only explicitly trusted
 * external pages may read credentialed responses or submit writes. */
export function acceptsOrigin(request: Request, frontendOrigin?: string): boolean {
  const origin = request.header("origin");
  if (!origin) return false;
  if (frontendOrigin && origin === frontendOrigin) return true;
  try {
    const url = new URL(origin);
    return url.origin === origin && url.host === request.header("host");
  } catch {
    return false;
  }
}

/** Fetch Metadata accounts for public suffixes and schemes. If a proxy strips
 * it, don't assume that an external frontend can use first-party cookies. */
export function needsFirstPartyContext(request: Request, frontendOrigin?: string): boolean {
  if (!frontendOrigin || request.header("origin") !== frontendOrigin) return false;
  const site = request.header("sec-fetch-site");
  return site !== "same-origin" && site !== "same-site";
}

export function frontendCors(frontendOrigin: string): RequestHandler {
  return (request, response, next) => {
    // The plugin control plane uses its own bearer-only CORS policy.
    if (/^\/plugins(?:\/|$)/i.test(request.path)) return next();
    response.vary("Origin");
    if (request.header("origin") !== frontendOrigin) return next();
    response.setHeader("Access-Control-Allow-Origin", frontendOrigin);
    response.setHeader("Access-Control-Allow-Credentials", "true");
    if (request.method !== "OPTIONS") return next();
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token, X-Sound-Name, Range");
    response.sendStatus(204);
  };
}
