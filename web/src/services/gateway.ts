import { deploymentOrigin } from "../../../src/shared/deployment-origin.js";

export const gatewayOrigin = deploymentOrigin(import.meta.env?.VITE_WEBSPEAK_GATEWAY_ORIGIN);
export const gatewayCredentials: RequestCredentials = gatewayOrigin ? "include" : "same-origin";

/** Only gateway routes move. Bundled skins, worklets and sounds stay on the page origin. */
export function gatewayUrl(path: string): string {
  return path.startsWith("/api/") ? gatewayOrigin + path : path;
}
