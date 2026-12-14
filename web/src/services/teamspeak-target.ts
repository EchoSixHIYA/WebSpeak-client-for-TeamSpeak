import {
  formatTeamSpeakConnectionTarget,
  parseTeamSpeakConnectionTarget,
} from "../../../src/domain/teamspeak-connection-target.js";

export const DEFAULT_TEAM_SPEAK_PORT = "9987";

export interface TeamSpeakTargetFields {
  address: string;
  port: string;
}

/** Split both the current canonical target and the legacy address#port form. */
export function splitTeamSpeakTarget(value: unknown, fallbackPort?: string): TeamSpeakTargetFields {
  const input = typeof value === "string" ? value.trim() : "";
  if (!input) return { address: "", port: fallbackPort ?? "" };

  try {
    const target = parseTeamSpeakConnectionTarget(input);
    if (target.kind === "nickname") {
      return { address: formatTeamSpeakConnectionTarget({ ...target, port: undefined }), port: target.port === undefined ? fallbackPort ?? "" : String(target.port) };
    }
    const hasPort = input.includes("#") || /^\[[^\]]+\]:/.test(input) || /^[^:]+:/.test(input);
    return { address: target.target.host, port: hasPort ? String(target.target.port) : fallbackPort ?? (target.target.autoPort ? "" : DEFAULT_TEAM_SPEAK_PORT) };
  } catch {
    return { address: stripBrackets(input), port: fallbackPort ?? "" };
  }
}

/** Wait for a complete port before splitting typed input. Never split bare IPv6. */
export function inlineTeamSpeakTarget(value: string): TeamSpeakTargetFields | null {
  const input = value.trim();
  if (!/(?:#|^\[[^\]]+\]:|^[^:]+:)\d+$/.test(input)) return null;
  const fields = splitTeamSpeakTarget(input);
  return fields.port ? fields : null;
}

/** Build the canonical API value from the two user-facing fields. */
export function combineTeamSpeakTarget(address: string, port: string): string {
  const normalizedAddress = stripBrackets(address.trim());
  const normalizedPort = port.trim();
  if (!normalizedAddress) return "";
  const input = !normalizedAddress.startsWith("[") && normalizedAddress.indexOf(":") !== normalizedAddress.lastIndexOf(":") && !/^https?:\/\//i.test(normalizedAddress)
    ? `[${normalizedAddress}]`
    : normalizedAddress;
  try {
    const target = parseTeamSpeakConnectionTarget(input);
    if (normalizedPort && !inlineTeamSpeakTarget(address)) {
      if (!isPort(normalizedPort)) throw new Error("Invalid port");
      if (target.kind === "nickname") target.port = Number(normalizedPort);
      else target.target = { host: target.target.host, port: Number(normalizedPort) };
    }
    return formatTeamSpeakConnectionTarget(target);
  } catch {
    return normalizedPort ? `${input}:${normalizedPort}` : input;
  }
}

export function isValidTeamSpeakPort(value: string): boolean {
  return !value.trim() || isPort(value.trim());
}

/** Keep custom overrides and let a pasted endpoint replace any stale port. */
export function suggestedTeamSpeakPort(previousAddress: string, address: string, port: string): string {
  const inline = inlineTeamSpeakTarget(address);
  if (inline) return inline.port;
  if (!address.trim()) return "";
  const previous = inlineTeamSpeakTarget(previousAddress);
  // On blur the form moves the port into its own field. Vue may suppress
  // that second update if the value already matched the suggested port.
  if (previous) return previous.address === address ? previous.port : splitTeamSpeakTarget(address).port;
  if (port && port !== DEFAULT_TEAM_SPEAK_PORT) return port;
  const next = splitTeamSpeakTarget(address);
  if (next.port) return next.port;
  try {
    if (parseTeamSpeakConnectionTarget(previousAddress).kind === "nickname"
      && parseTeamSpeakConnectionTarget(address).kind === "nickname") return port;
  } catch { /* Incomplete input has no port to preserve. */ }
  return "";
}

function isPort(value: string): boolean {
  if (!/^\d+$/.test(value)) return false;
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function stripBrackets(value: string): string {
  return value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
}
