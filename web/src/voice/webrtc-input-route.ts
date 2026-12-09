interface InputRouteOptions {
  sender: Pick<RTCRtpSender, "replaceTrack">;
  foreground: MediaStreamTrack;
  background: MediaStreamTrack;
  native: boolean;
  isCurrent(): boolean;
  onChange(native: boolean): void;
  onError(): void;
}

/** Change only the sender track; capture, the processing graph and the peer remain owned by the call. */
export function createWebRtcInputRoute(options: InputRouteOptions) {
  let native = options.native;
  let desired = native;
  let disposed = false;
  let pending: Promise<boolean> | null = null;
  const current = () => !disposed && options.isCurrent();
  async function apply(): Promise<boolean> {
    while (current() && desired !== native) {
      const requested = desired;
      const track = requested ? options.background : options.foreground;
      try {
        if (track.readyState !== "live") throw new Error("Microphone input ended");
        await options.sender.replaceTrack(track);
        if (!current()) return false;
        native = requested;
        options.onChange(native);
      } catch {
        if (!current()) return false;
        // Retry only a newer intent, never spin on a rejected replacement.
        if (desired === requested) { options.onError(); return false; }
      }
    }
    return current() && native === desired;
  }
  return {
    setNative(value: boolean): Promise<boolean> {
      desired = value;
      if (!current()) return Promise.resolve(false);
      if (!pending && native === desired) return Promise.resolve(true);
      if (!pending) {
        const task = apply().finally(() => { if (pending === task) pending = null; });
        pending = task;
      }
      return pending;
    },
    dispose() { disposed = true; },
  };
}
