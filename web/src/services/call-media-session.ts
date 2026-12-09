interface CallSnapshot {
  active: boolean;
  muted: boolean;
  microphoneReady: boolean;
  outputMuted: boolean;
  title: string;
}
interface AudioSession {
  type: string;
  state?: string;
  addEventListener?: EventTarget['addEventListener'];
  removeEventListener?: EventTarget['removeEventListener'];
}
type CallAction = MediaSessionAction | 'hangup' | 'togglemicrophone';
type CallNavigator = Pick<Navigator, 'mediaSession'> & { audioSession?: AudioSession };
type CaptureMediaSession = MediaSession & { setMicrophoneActive?: (active: boolean) => void | Promise<void> };
interface CallActions {
  resume(): void;
  pause(): void;
  toggleMicrophone(): void;
  hangup(): void;
  onEvent?(event: string, data: Record<string, string | number | boolean | null>): void;
}

/** Optional OS integration; actual microphone acquisition remains caller-owned. */
export function createCallMediaSession(actions: CallActions, target: Partial<CallNavigator> = navigator) {
  let active = false;
  let generation = 0;
  let metadata: MediaMetadata | null = null;
  let oldMetadata: MediaMetadata | null = null;
  let oldPlayback: MediaSessionPlaybackState = 'none';
  let oldAudioType: string | undefined;
  let observedAudioSession: AudioSession | undefined;
  let latest: CallSnapshot | null = null;
  let requestedCapture: { value: boolean; generation: number } | null = null;
  let appliedCapture: boolean | undefined;
  let capturePending = false;
  const installed: CallAction[] = [];
  const safely = (operation: () => void) => { try { operation(); } catch { /* partial API support */ } };
  const report = (event: string, data: Record<string, string | number | boolean | null>) => safely(() => actions.onEvent?.(event, data));

  function recordingCategory(): void {
    safely(() => {
      if (target.audioSession && target.audioSession.type !== 'play-and-record') target.audioSession.type = 'play-and-record';
    });
  }

  const audioStateChanged = () => {
    if (!active) return;
    safely(() => {
      recordingCategory();
      report('audio.session', { type: target.audioSession?.type ?? 'unknown', state: target.audioSession?.state ?? 'unknown' });
    });
  };

  function updateCapture(): void {
    if (capturePending || !requestedCapture || !active || requestedCapture.value === appliedCapture) return;
    const request = requestedCapture;
    const session = target.mediaSession as CaptureMediaSession | undefined;
    if (!session?.setMicrophoneActive) return;
    capturePending = true;
    const settled = (error?: unknown) => {
      capturePending = false;
      if (active && generation === request.generation) {
        appliedCapture = error ? undefined : request.value;
        report('media.microphone', { active: request.value, result: error ? 'rejected' : 'applied',
          error: error instanceof Error ? error.name : error ? 'Error' : '' });
      }
      // Only an intent changed during the operation is queued. A rejection
      // must not start a loop that repeatedly asks the browser to activate.
      if (requestedCapture && requestedCapture !== request) updateCapture();
    };
    try {
      const result = session.setMicrophoneActive(request.value);
      if (result && typeof result.then === 'function') void Promise.resolve(result).then(() => settled(), error => settled(error));
      else settled();
    } catch (error) { settled(error); }
  }

  function captureIntent(value: boolean, refresh = false): void {
    if (!refresh && requestedCapture?.generation === generation && requestedCapture.value === value
      && (capturePending || appliedCapture === value)) return;
    if (refresh) appliedCapture = undefined;
    requestedCapture = { value, generation };
    updateCapture();
  }

  function stop(): void {
    if (!active) return;
    active = false;
    generation++;
    latest = null;
    requestedCapture = null;
    appliedCapture = undefined;
    // setMicrophoneActive(false) can mute every microphone track in a document.
    // Teardown stops the owned tracks; delayed page-wide cleanup must not mute
    // a replacement call or a newly opened microphone preview.
    const session = target.mediaSession;
    for (const action of installed.splice(0)) safely(() => session?.setActionHandler(action as MediaSessionAction, null));
    if (session && session.metadata === metadata) safely(() => { session.metadata = oldMetadata; session.playbackState = oldPlayback; });
    safely(() => observedAudioSession?.removeEventListener?.('statechange', audioStateChanged));
    observedAudioSession = undefined;
    safely(() => {
      if (target.audioSession?.type === 'play-and-record' && oldAudioType !== undefined) target.audioSession.type = oldAudioType;
    });
    metadata = null;
  }

  function sync(snapshot: CallSnapshot, refresh = false): void {
    if (!snapshot.active) { stop(); return; }
    const lostCapture = latest?.microphoneReady && !snapshot.microphoneReady;
    latest = snapshot;
    const session = target.mediaSession;
    if (!active) {
      active = true;
      const owner = ++generation;
      oldMetadata = session?.metadata ?? null;
      oldPlayback = session?.playbackState ?? 'none';
      safely(() => { oldAudioType = target.audioSession?.type; });
      safely(() => { observedAudioSession = target.audioSession; });
      safely(() => observedAudioSession?.addEventListener?.('statechange', audioStateChanged));
      if (session) {
        const handlers: Partial<Record<CallAction, () => void>> = {
          play: actions.resume, pause: actions.pause,
          stop: actions.hangup, hangup: actions.hangup, togglemicrophone: actions.toggleMicrophone,
        };
        for (const [action, handler] of Object.entries(handlers)) safely(() => {
          session.setActionHandler(action as MediaSessionAction, () => {
            if (!active || generation !== owner) return;
            report('media.action', { action });
            handler();
          });
          installed.push(action as CallAction);
        });
      }
    }
    // Synchronous, including before getUserMedia and without MediaSession.
    recordingCategory();
    if (session) safely(() => {
      if (!metadata || metadata.title !== snapshot.title) {
        metadata = new MediaMetadata({ title: snapshot.title, artist: 'WebSpeak' });
        session.metadata = metadata;
      }
      session.playbackState = snapshot.outputMuted ? 'paused' : 'playing';
    });
    if (snapshot.microphoneReady) captureIntent(!snapshot.muted, refresh);
    else if (lostCapture) captureIntent(false);
  }

  return {
    sync: (snapshot: CallSnapshot): void => sync(snapshot),
    refresh(): void { if (active && latest) sync(latest, true); },
    dispose: stop,
  };
}
