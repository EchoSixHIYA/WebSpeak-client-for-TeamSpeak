/**
 * Browser microphone permission helpers.
 *
 * Mature conferencing clients split a missing microphone permission into
 * distinct, actionable states: a dismissed prompt can be requested again from
 * a user gesture, a blocked site permission can only be restored through the
 * browser's site settings, and an OS/policy block needs its own guidance. The
 * browser does not expose one API for that distinction, so this module combines
 * the Permissions API (best-effort) with getUserMedia failure wording.
 */

export type MicrophonePermissionState = "unknown" | "prompt" | "granted" | "denied" | "unsupported";

export type MicrophonePermissionFailure = "dismissed" | "blocked" | "system" | "policy";

export type MicrophoneGuidanceTarget = "chromium" | "firefox" | "safari" | "ios" | "other";

interface PermissionStatusLike extends EventTarget {
  state: string;
  onchange?: ((this: PermissionStatus, ev: Event) => unknown) | null;
}

interface PermissionsPolicyLike {
  allowsFeature?: (feature: string) => boolean;
}

interface DocumentWithPolicies extends Document {
  permissionsPolicy?: PermissionsPolicyLike;
  featurePolicy?: PermissionsPolicyLike;
}

const PERMISSION_ERROR_NAMES = new Set([
  "NOTALLOWEDERROR",
  "PERMISSIONDENIEDERROR",
  "PERMISSIONDISMISSEDERROR",
  "PERMISSION_DISMISSED",
  "PERMISSIONDISMISSED",
  "SECURITYERROR",
]);

function normalizePermissionState(value: unknown): MicrophonePermissionState {
  switch (value) {
    case "granted":
    case "denied":
    case "prompt":
      return value;
    default:
      return "unknown";
  }
}

function errorName(error: unknown): string {
  if (error instanceof Error) return String(error.name || "");
  if (typeof error === "object" && error !== null && "name" in error) {
    return String((error as { name?: unknown }).name ?? "");
  }
  return "";
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return String(error.message || "");
  if (typeof error === "object" && error !== null && "message" in error) {
    return String((error as { message?: unknown }).message ?? "");
  }
  return typeof error === "string" ? error : "";
}

function microphoneBlockedByPolicy(): boolean {
  if (typeof document === "undefined") return false;
  const doc = document as DocumentWithPolicies;
  for (const policy of [doc.permissionsPolicy, doc.featurePolicy]) {
    if (!policy || typeof policy.allowsFeature !== "function") continue;
    try {
      if (policy.allowsFeature("microphone") === false) return true;
    } catch {
      // An unsupported feature name leaves the decision to the browser error.
    }
  }
  return false;
}

/** Query the site-level microphone permission; never throws. */
export async function queryMicrophonePermission(): Promise<MicrophonePermissionState> {
  const permissions = typeof navigator === "undefined" ? undefined : navigator.permissions;
  if (!permissions || typeof permissions.query !== "function") return "unsupported";
  try {
    const status = await permissions.query({ name: "microphone" as PermissionName });
    return normalizePermissionState(status?.state);
  } catch {
    // Safari < 16 and some WebViews reject the "microphone" permission name.
    return "unsupported";
  }
}

export function isMicrophonePermissionError(error: unknown): boolean {
  return PERMISSION_ERROR_NAMES.has(errorName(error).toUpperCase());
}

/**
 * Classify a microphone failure into a permission state that changes the UI
 * guidance. Device failures (NotFoundError, NotReadableError, ...) return null.
 */
export function classifyMicrophonePermissionFailure(
  error: unknown,
  permissionState: MicrophonePermissionState,
): MicrophonePermissionFailure | null {
  if (!isMicrophonePermissionError(error)) return null;
  const name = errorName(error).toUpperCase();
  const message = errorMessage(error);
  if (/dismiss/i.test(name) || /dismiss/i.test(message)) {
    return permissionState === "denied" ? "blocked" : "dismissed";
  }
  if (/denied by (?:the )?(?:system|os|operating system)/i.test(message)) return "system";
  if (name === "SECURITYERROR" || microphoneBlockedByPolicy()) return "policy";
  // Browsers such as Chromium raise NotAllowedError with "Permission denied"
  // even when the user only dismissed the prompt and the site permission is
  // still "prompt" (a retry can show the prompt again).
  return permissionState === "denied" ? "blocked" : "dismissed";
}

/**
 * Request microphone access as a permission probe and release the tracks
 * immediately. The getUserMedia call happens synchronously before the first
 * await, so callers must invoke this directly from a user gesture handler for
 * browsers that only prompt during transient activation.
 */
export async function requestMicrophonePermission(): Promise<void> {
  const mediaDevices = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
    throw new DOMException("Microphone access is not available in this browser", "NotSupportedError");
  }
  const stream = await mediaDevices.getUserMedia({ audio: true });
  try {
    for (const track of stream.getTracks()) track.stop();
  } catch {
    // Releasing the probe stream is best-effort; the permission was granted.
  }
}

/**
 * Watch microphone permission changes. PermissionStatus 'change' is not
 * Baseline (missing in Android WebView), so focus and visibility are used as
 * fallbacks. Only state transitions are reported.
 */
export function watchMicrophonePermission(
  listener: (state: MicrophonePermissionState) => void,
): () => void {
  let disposed = false;
  let last: MicrophonePermissionState | undefined;
  let status: PermissionStatusLike | null = null;

  const report = (state: MicrophonePermissionState): void => {
    if (disposed || state === last) return;
    last = state;
    listener(state);
  };

  const refresh = (): void => {
    if (disposed) return;
    void queryMicrophonePermission().then(report);
  };

  const onStatusChange = (): void => {
    if (disposed || !status) return;
    report(normalizePermissionState(status.state));
  };

  const onFocus = (): void => refresh();
  const onVisibilityChange = (): void => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") refresh();
  };

  const permissions = typeof navigator === "undefined" ? undefined : navigator.permissions;
  if (permissions && typeof permissions.query === "function") {
    void Promise.resolve()
      .then(() => permissions.query({ name: "microphone" as PermissionName }))
      .then((queried) => {
        if (disposed) return;
        status = queried as unknown as PermissionStatusLike;
        report(normalizePermissionState(status?.state));
        if (status && typeof status.addEventListener === "function") {
          status.addEventListener("change", onStatusChange);
        }
      })
      .catch(() => {
        // Unsupported permission name: fall back to the focus/visibility probes.
        report("unsupported");
      });
  } else {
    report("unsupported");
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("focus", onFocus);
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  return () => {
    if (disposed) return;
    disposed = true;
    if (status && typeof status.removeEventListener === "function") {
      status.removeEventListener("change", onStatusChange);
    }
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("focus", onFocus);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
  };
}

/** Pick the browser-specific site-settings instructions to show the user. */
export function detectMicrophoneGuidanceTarget(): MicrophoneGuidanceTarget {
  if (typeof navigator === "undefined") return "other";
  const userAgent = String(navigator.userAgent || "");
  const touchPoints = typeof navigator.maxTouchPoints === "number" ? navigator.maxTouchPoints : 0;
  // iPadOS reports a Macintosh UA; touch points distinguish it from desktop Safari.
  if (/iPad|iPhone|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && touchPoints > 1)) return "ios";
  if (/Firefox\//i.test(userAgent) || /FxiOS\//i.test(userAgent)) return "firefox";
  if (/Edg\//i.test(userAgent) || /Chrome\//i.test(userAgent) || /Chromium\//i.test(userAgent)) return "chromium";
  if (/Safari\//i.test(userAgent)) return "safari";
  return "other";
}

/**
 * Decide whether microphone recovery should rebuild the WebRTC transport or
 * only restore compatibility capture. A session that already fell back from
 * WebRTC must not restart negotiation on a permission retry.
 */
export function shouldRecoverMicrophoneWithWebRtc(input: {
  webRtcAvailable: boolean;
  webRtcFailed: boolean;
  peerConnectionSupported: boolean;
  socketOpen: boolean;
}): boolean {
  return input.webRtcAvailable && !input.webRtcFailed && input.peerConnectionSupported && input.socketOpen;
}
