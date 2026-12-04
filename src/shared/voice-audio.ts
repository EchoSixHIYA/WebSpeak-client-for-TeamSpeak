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
