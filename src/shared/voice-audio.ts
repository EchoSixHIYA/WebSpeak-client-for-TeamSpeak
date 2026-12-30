/** Shared binary framing for the compatibility (PCM/Opus over WebSocket) path. */

export const VOICE_FRAME_SAMPLES = 960;
export const VOICE_PCM_FRAME_BYTES = VOICE_FRAME_SAMPLES * 2;
export const VOICE_PCM_TAG = 0x01;
export const VOICE_OPUS_TAG = 0x02;
/** RFC 6716 maximum Opus packet length; the server validates the same bound. */
export const VOICE_MAX_OPUS_FRAME_BYTES = 1_275;

/**
 * Downlink batch tag. Deliberately outside the TeamSpeak codec range (0-5) and
 * above the uplink tags so a legacy client drops the packet instead of trying
 * to decode the batch header as Opus.
 */
export const VOICE_BATCH_TAG = 0xf3;
export const VOICE_BATCH_HEADER_BYTES = 6;
export const VOICE_BATCH_MAX_ENTRIES = 32;
export const VOICE_BATCH_MAX_BYTES = 16 * 1024;

export interface VoiceBatchEntry {
  codec: number;
  clientId: number;
  /** Per-speaker 8-bit sequence; wraps every 256 packets. */
  seq: number;
  data: Uint8Array;
}

export interface DecodedVoiceBatch {
  audioStartMs: number;
  entries: VoiceBatchEntry[];
}

/**
 * Downlink v5 single-frame tag. Frames carry their own sequence and audio
 * clock. Sequence counts media frames before gateway congestion drops,
 * separately for each speaker. Silence alone never creates a gap.
 * Layout (big-endian):
 *   0xF4 | codec:u8 | clientId:u16be | seq:u8 | audioMs:u32be | payload
 * The codec byte matches the v2 compatibility packet (`4` = Opus voice,
 * `5` = Opus music/accompaniment), so one parser can share it.
 */
export const VOICE_V5_FRAME_TAG = 0xf4;
export const VOICE_V5_HEADER_BYTES = 9;
const VOICE_V5_MAX_PAYLOAD_BYTES = VOICE_MAX_OPUS_FRAME_BYTES;

export interface DecodedVoiceV5Frame {
  codec: 4 | 5;
  clientId: number;
  seq: number;
  audioMs: number;
  payload: Uint8Array;
}

const isVoiceV5Codec = (codec: number): codec is 4 | 5 => codec === 4 || codec === 5;

/** Encodes one v5 downlink frame; throws RangeError on input it cannot represent. */
export function encodeVoiceV5Frame(codec: number, clientId: number, seq: number, audioMs: number, payload: Uint8Array): Buffer {
  if (!isVoiceV5Codec(codec)) throw new RangeError("Invalid voice codec");
  if (!Number.isInteger(clientId) || clientId < 1 || clientId > 65_535) throw new RangeError("Invalid client id");
  if (!Number.isInteger(seq) || seq < 0 || seq > 255) throw new RangeError("Invalid sequence");
  if (!Number.isInteger(audioMs) || audioMs < 0 || audioMs > 0xffff_ffff) throw new RangeError("Invalid audio clock");
  if (payload.length < 1 || payload.length > VOICE_V5_MAX_PAYLOAD_BYTES) throw new RangeError("Invalid voice payload length");
  const frame = Buffer.allocUnsafe(VOICE_V5_HEADER_BYTES + payload.length);
  frame[0] = VOICE_V5_FRAME_TAG;
  frame[1] = codec;
  frame.writeUInt16BE(clientId, 2);
  frame[4] = seq;
  frame.writeUInt32BE(audioMs, 5);
  frame.set(payload, VOICE_V5_HEADER_BYTES);
  return frame;
}

/** Strict decoder; returns null for anything the encoder would not have produced. */
export function decodeVoiceV5Frame(frame: Uint8Array): DecodedVoiceV5Frame | null {
  if (!(frame instanceof Uint8Array)) return null;
  if (frame.length < VOICE_V5_HEADER_BYTES + 1 || frame[0] !== VOICE_V5_FRAME_TAG) return null;
  if (frame.length - VOICE_V5_HEADER_BYTES > VOICE_V5_MAX_PAYLOAD_BYTES) return null;
  const codec = frame[1]!;
  if (!isVoiceV5Codec(codec)) return null;
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const clientId = view.getUint16(2, false);
  if (clientId < 1) return null;
  const seq = frame[4]!;
  const audioMs = view.getUint32(5, false);
  return { codec, clientId, seq, audioMs, payload: frame.subarray(VOICE_V5_HEADER_BYTES) };
}

/**
 * Encode one downlink batch:
 *   0xF3 | count:u8 | audioStartMs:u32be | entries
 *   entry: codec:u8 | clientId:u16be | seq:u8 | length:u16be | payload
 *
 * Returns null when the caller supplied something that would not decode
 * identically (bad id/length, too many entries, oversized batch).
 */
export function encodeVoiceBatch(audioStartMs: number, entries: readonly VoiceBatchEntry[]): Uint8Array | null {
  if (entries.length < 1 || entries.length > VOICE_BATCH_MAX_ENTRIES) return null;
  let total = VOICE_BATCH_HEADER_BYTES;
  for (const entry of entries) {
    if (!Number.isInteger(entry.codec) || entry.codec < 0 || entry.codec > 255
      || !Number.isInteger(entry.clientId) || entry.clientId < 1 || entry.clientId > 65_535
      || !Number.isInteger(entry.seq) || entry.seq < 0 || entry.seq > 255
      || entry.data.length < 1 || entry.data.length > VOICE_MAX_OPUS_FRAME_BYTES) return null;
    total += 6 + entry.data.length;
    if (total > VOICE_BATCH_MAX_BYTES) return null;
  }
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  out[0] = VOICE_BATCH_TAG;
  out[1] = entries.length;
  view.setUint32(2, Math.max(0, Math.floor(audioStartMs)) >>> 0, false);
  let offset = VOICE_BATCH_HEADER_BYTES;
  for (const entry of entries) {
    out[offset] = entry.codec;
    view.setUint16(offset + 1, entry.clientId, false);
    out[offset + 3] = entry.seq;
    view.setUint16(offset + 4, entry.data.length, false);
    out.set(entry.data, offset + 6);
    offset += 6 + entry.data.length;
  }
  return out;
}

/** Strict decoder; returns null for anything the encoder would not have produced. */
export function decodeVoiceBatch(packet: Uint8Array): DecodedVoiceBatch | null {
  if (packet.length < VOICE_BATCH_HEADER_BYTES + 7 || packet[0] !== VOICE_BATCH_TAG) return null;
  const count = packet[1]!;
  if (count < 1 || count > VOICE_BATCH_MAX_ENTRIES) return null;
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const audioStartMs = view.getUint32(2, false);
  const entries: VoiceBatchEntry[] = [];
  let offset = VOICE_BATCH_HEADER_BYTES;
  for (let i = 0; i < count; i++) {
    if (offset + 6 > packet.length) return null;
    const codec = packet[offset]!;
    const clientId = view.getUint16(offset + 1, false);
    const seq = packet[offset + 3]!;
    const length = view.getUint16(offset + 4, false);
    if (clientId < 1 || length < 1 || length > VOICE_MAX_OPUS_FRAME_BYTES) return null;
    const start = offset + 6;
    const end = start + length;
    if (end > packet.length) return null;
    entries.push({ codec, clientId, seq, data: packet.subarray(start, end) });
    offset = end;
  }
  // Trailing bytes mean the sender and receiver disagree about the framing.
  if (offset !== packet.length) return null;
  return { audioStartMs, entries };
}
