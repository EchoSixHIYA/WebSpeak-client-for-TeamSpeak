/**
 * Packet-loss concealment for the compatibility player. The last decoded frame
 * is looped with a linear fade so a dropped Opus frame becomes a short decay
 * instead of a click or a hole in the timeline.
 */
export function buildConcealmentFrame(lastFrame: Float32Array | undefined, frameSamples: number, sourceSampleRate = 48_000): Float32Array {
  const length = Math.max(1, Math.round(frameSamples));
  const output = new Float32Array(length);
  if (!lastFrame || lastFrame.length === 0) return output;
  const source = lastFrame;
  const playbackLength = Math.max(1, Math.round(source.length * (48_000 / Math.max(1, sourceSampleRate))));
  for (let index = 0; index < length; index++) {
    const fade = 1 - index / Math.max(1, length - 1);
    output[index] = (source[index % playbackLength] ?? 0) * fade;
  }
  return output;
}
