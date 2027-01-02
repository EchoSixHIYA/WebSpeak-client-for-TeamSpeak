import type { ScreenShareCodec } from "../../../src/shared/screen-share.js";

export interface ScreenShareOutputSettings {
  maxWidth?: number;
  maxHeight?: number;
  maxFrameRate?: number;
  maxBitrate?: number;
  audioBitrate?: number;
  codec?: ScreenShareCodec | "auto";
  preference?: "motion" | "detail" | "balanced";
  autoDowngrade?: boolean;
  onlyReduceFrameRate?: boolean;
}

export function setVideoHint(track: MediaStreamTrack, preference: ScreenShareOutputSettings["preference"]) {
  try {
    // "balanced" is an RTP preference, not a valid capture content hint.
    if ("contentHint" in track) track.contentHint = preference === "balanced" ? "" : preference ?? "motion";
  } catch { /* Optional on older browsers. */ }
}

export function captureOptions(audio: boolean, settings: ScreenShareOutputSettings): DisplayMediaStreamOptions {
  const fps = settings.maxFrameRate ?? 60;
  return {
    video: {
      ...(settings.maxWidth ? { width: { max: settings.maxWidth } } : {}),
      ...(settings.maxHeight ? { height: { max: settings.maxHeight } } : {}),
      frameRate: { ideal: fps, max: fps },
    },
    audio: audio && { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    systemAudio: audio ? "include" : "exclude",
    windowAudio: audio ? "window" : "exclude",
    selfBrowserSurface: "exclude",
  } as DisplayMediaStreamOptions;
}

const formats = { h264: "avc1.42E02A", av1: "av01.0.13M.08", vp8: "vp8" } as const;

// WebCodecs only provides a hint. WebRTC negotiates the actual codec independently.
export async function preferredCodec(settings: ScreenShareOutputSettings, source: MediaTrackSettings): Promise<ScreenShareCodec> {
  if (settings.codec && settings.codec !== "auto") return settings.codec;
  if (typeof VideoEncoder === "undefined" || typeof RTCRtpSender === "undefined") return "h264";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const codecs = RTCRtpSender.getCapabilities?.("video")?.codecs ?? [];
    const candidates = (Object.keys(formats) as ScreenShareCodec[]).filter(key =>
      codecs.some(c => c.mimeType.toLowerCase() === "video/" + key));
    const supported = candidates.map(async key => {
      try {
        const result = await VideoEncoder.isConfigSupported({
          codec: formats[key], hardwareAcceleration: "prefer-hardware", latencyMode: "realtime",
          width: source.width || settings.maxWidth || 1920, height: source.height || settings.maxHeight || 1080,
          framerate: Math.min(source.frameRate || 60, settings.maxFrameRate || 60),
          bitrate: settings.maxBitrate || 12_000_000,
        });
        return result.supported ? key : null;
      } catch { return null; }
    });
    return await Promise.race([
      Promise.all(supported).then(values => values.find(v => v !== null) ?? "h264"),
      new Promise<ScreenShareCodec>(resolve => { timer = setTimeout(() => resolve("h264"), 350); }),
    ]);
  } catch { return "h264"; }
  finally { clearTimeout(timer); }
}

export function preferCodecs(peer: RTCPeerConnection, sending: boolean, preferred: ScreenShareCodec): void {
  try {
    const capabilities = !sending && typeof RTCRtpReceiver !== "undefined"
      ? RTCRtpReceiver.getCapabilities?.("video")
      : typeof RTCRtpSender !== "undefined" ? RTCRtpSender.getCapabilities?.("video") : null;
    const video = peer.getTransceivers().find(t => t.sender.track?.kind === "video" || t.receiver.track?.kind === "video");
    if (!video?.setCodecPreferences || !capabilities?.codecs.length) return;
    const order = [...new Set([preferred, "h264", "av1", "vp8"])];
    const rank = (mime: string) => {
      const i = order.indexOf(mime.toLowerCase().split("/")[1] ?? "");
      return i < 0 ? order.length : i;
    };
    video.setCodecPreferences([...capabilities.codecs].sort((a, b) => rank(a.mimeType) - rank(b.mimeType)));
  } catch { /* Retain the browser's full codec list when preferences are unsupported. */ }
}

export async function configureSender(sender: RTCRtpSender, settings: ScreenShareOutputSettings): Promise<boolean> {
  const track = sender.track;
  if (!sender.setParameters || !track) return false;
  const video = track.kind === "video";
  for (const includePreference of video ? [true, false] : [false]) {
    try {
      const params = sender.getParameters();
      if (!params.encodings?.length) params.encodings = [{}];
      for (const encoding of params.encodings) {
        if (!video) {
          encoding.maxBitrate = settings.audioBitrate ?? 128_000;
          continue;
        }
        const source = track.getSettings();
        const scale = Math.max(1, (source.width || 1) / (settings.maxWidth || Infinity),
          (source.height || 1) / (settings.maxHeight || Infinity));
        if (scale > 1 || encoding.scaleResolutionDownBy) encoding.scaleResolutionDownBy = scale;
        encoding.maxFramerate = Math.min(settings.maxFrameRate ?? 60, source.frameRate || Infinity);
        if (settings.maxBitrate) encoding.maxBitrate = settings.maxBitrate;
        else delete encoding.maxBitrate;
      }
      if (includePreference) params.degradationPreference = settings.preference === "balanced" ? "balanced"
        : settings.preference === "detail" ? "maintain-resolution" : "maintain-framerate";
      await sender.setParameters(params);
      return true;
    } catch { /* Some engines only accept a subset or require completed SDP negotiation. */ }
  }
  return false;
}

export function lowerProfile(settings: ScreenShareOutputSettings, source: MediaTrackSettings): ScreenShareOutputSettings | null {
  if (settings.autoDowngrade === false) return null;
  const fps = Math.min(settings.maxFrameRate ?? 60, source.frameRate || Infinity);
  if (fps > 30) return { ...settings, maxFrameRate: 30 };
  if (settings.onlyReduceFrameRate) return null;
  const width = Math.min(settings.maxWidth ?? Infinity, source.width || Infinity);
  const height = Math.min(settings.maxHeight ?? Infinity, source.height || Infinity);
  if (!Number.isFinite(width) && !Number.isFinite(height)) return null;
  for (const [w, h] of [[3840, 2160], [2560, 1440], [1920, 1080], [1280, 720]] as const) {
    if ((Number.isFinite(width) && width > w) || (Number.isFinite(height) && height > h)) {
      return { ...settings, maxWidth: Math.min(width, w), maxHeight: Math.min(height, h) };
    }
  }
  return null;
}

export interface EncodingSample {
  time: number;
  source: string | null;
  outbound: string | null;
  captured: number | null;
  encoded: number | null;
  limitation: string | null;
}

// Per-sender windows. Never combine a slow sample from A with a slow sample from B.
export class EncoderHealth {
  private previous?: EncodingSample;
  private strikes = 0;

  observe(sample: EncodingSample, fps: number): boolean {
    const last = this.previous;
    if (last && sample.time > last.time && sample.time - last.time < 1_900) return false;
    this.previous = sample;
    const elapsed = last ? sample.time - last.time : 0;
    if (!last || elapsed < 1_900 || elapsed > 4_000 || sample.outbound !== last.outbound || sample.source !== last.source
      || sample.limitation === "bandwidth" || sample.encoded === null || last.encoded === null || sample.encoded < last.encoded) {
      this.strikes = 0;
      return false;
    }
    const target = fps * elapsed / 1000;
    const captured = sample.captured !== null && last.captured !== null ? sample.captured - last.captured : null;
    const busy = sample.limitation === "cpu";
    // Idle windows, a slow source and missing capture counters do not prove encoder overload.
    const enoughInput = captured === null ? busy : captured >= target * 0.8;
    const slow = enoughInput && (busy || sample.encoded - last.encoded < target * 0.75);
    this.strikes = slow ? this.strikes + 1 : 0;
    return this.strikes >= 2;
  }
}
