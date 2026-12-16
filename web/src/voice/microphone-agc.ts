/**
 * Create the AGC node after its module loads. The caller owns the graph edge:
 * this helper only creates the node and sends the initial switch state, so a
 * failed load leaves the caller free to keep the direct path.
 */
export async function createMicrophoneAgcWorklet(
  context: AudioContext,
  loadModule: () => Promise<void>,
  enabled: boolean,
): Promise<AudioWorkletNode | null> {
  let node: AudioWorkletNode | null = null;
  try {
    await loadModule();
    node = new AudioWorkletNode(context, "webspeak-mic-agc", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: "explicit",
    });
    node.port.postMessage({ type: "enabled", value: enabled });
    return node;
  } catch {
    if (node) {
      try { node.port.close(); } catch { /* release the other side */ }
      try { node.disconnect(); } catch { /* release the other side */ }
    }
    return null;
  }
}
