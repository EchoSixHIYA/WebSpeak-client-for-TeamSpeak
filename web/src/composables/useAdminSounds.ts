import { onScopeDispose, reactive, ref } from "vue";
import type { copy } from "../i18n/admin.js";
import { AdminApiError, isAdminRequestCancelled, type AdminApi } from "../services/admin-api.js";
import { createAdminRequests } from "../services/admin-requests.js";
import {
  CHANNEL_SOUND_MAX_BYTES,
  CHANNEL_SOUND_MAX_SECONDS,
  CHANNEL_SOUND_SLOTS,
  channelSoundDefaultUrl,
  type ChannelSoundLanguage,
  type ChannelSoundSlot,
  type ChannelSoundSummary,
} from "../../../src/shared/channel-sounds.js";

type TranslationKey = keyof typeof copy.zh;

interface Options {
  api: AdminApi;
  tr(key: TranslationKey, vars?: Record<string, string | number>): string;
}

const SLOT_ORDER = new Map<ChannelSoundSlot, number>(CHANNEL_SOUND_SLOTS.map((slot, index) => [slot, index]));
const EXTENSIONS = [".wav", ".mp3", ".ogg", ".m4a", ".flac"];

function emptyBusy(): Record<ChannelSoundSlot, boolean> {
  return { "channel-enter": false, "channel-exit": false, "channel-disconnect": false };
}
function emptyErrors(): Record<ChannelSoundSlot, string> {
  return { "channel-enter": "", "channel-exit": "", "channel-disconnect": "" };
}

/** Reads duration through the browser decoder, the same one used for playback. */
function readAudioDuration(file: File): Promise<number | null> {
  if (typeof Audio === "undefined" || typeof URL.createObjectURL !== "function") return Promise.resolve(null);
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement("audio");
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    timer = setTimeout(() => finish(null), 5_000);
    audio.preload = "metadata";
    audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) ? audio.duration : null);
    audio.onerror = () => finish(null);
    audio.src = url;
  });
}

function isSupportedFile(file: File): boolean {
  return EXTENSIONS.some(extension => file.name.toLowerCase().endsWith(extension));
}

export function useAdminSounds(options: Options) {
  const requests = createAdminRequests();
  const sounds = ref<ChannelSoundSummary[]>([]);
  const defaultLanguage = ref<ChannelSoundLanguage>("zh");
  const loading = ref(false);
  const loaded = ref(false);
  const loadError = ref("");
  const notice = ref("");
  const languageBusy = ref(false);
  const busy = reactive(emptyBusy());
  const errors = reactive(emptyErrors());
  /** Invalidates work that was still validating a local file when the page left. */
  let pageGeneration = 0;

  function cancelRequests() {
    pageGeneration++;
    requests.reset();
    loading.value = false;
    languageBusy.value = false;
    for (const slot of CHANNEL_SOUND_SLOTS) busy[slot] = false;
  }

  function reset() {
    cancelRequests();
    sounds.value = [];
    defaultLanguage.value = "zh";
    loaded.value = false;
    loadError.value = "";
    notice.value = "";
    Object.assign(busy, emptyBusy());
    Object.assign(errors, emptyErrors());
  }
  onScopeDispose(reset);

  function failure(error: unknown, fallback: TranslationKey): string {
    if (error instanceof AdminApiError && error.code) return options.tr(mapError(error.code));
    return options.tr(fallback);
  }

  function replace(sound: ChannelSoundSummary): void {
    const next = sounds.value.filter(item => item.slot !== sound.slot);
    next.push(sound);
    sounds.value = next.sort((left, right) => (SLOT_ORDER.get(left.slot) ?? 99) - (SLOT_ORDER.get(right.slot) ?? 99));
  }

  function normalize(list: ChannelSoundSummary[], language: ChannelSoundLanguage): ChannelSoundSummary[] {
    const bySlot = new Map(list.map(sound => [sound.slot, sound]));
    return CHANNEL_SOUND_SLOTS.map(slot => bySlot.get(slot) ?? {
      slot, custom: false, url: channelSoundDefaultUrl(language, slot),
    });
  }

  async function load(): Promise<void> {
    if (loading.value) return;
    const request = requests.begin("load");
    loading.value = true;
    loadError.value = "";
    try {
      const result = await options.api.channelSounds(request.signal);
      if (!request.isCurrent()) return;
      defaultLanguage.value = result.defaultLanguage;
      sounds.value = normalize(result.sounds, result.defaultLanguage);
      loaded.value = true;
    } catch (error) {
      if (request.isCurrent() && !isAdminRequestCancelled(error)) loadError.value = failure(error, "soundsLoadFailed");
    } finally {
      if (request.isCurrent()) loading.value = false;
      request.finish();
    }
  }

  async function setLanguage(language: ChannelSoundLanguage): Promise<void> {
    if (languageBusy.value || language === defaultLanguage.value) return;
    const request = requests.begin("language");
    languageBusy.value = true;
    loadError.value = "";
    notice.value = "";
    try {
      const result = await options.api.setChannelSoundLanguage(language, request.signal);
      if (!request.isCurrent()) return;
      defaultLanguage.value = result.defaultLanguage;
      sounds.value = sounds.value.map(sound => sound.custom
        ? sound
        : { ...sound, url: channelSoundDefaultUrl(result.defaultLanguage, sound.slot) });
      notice.value = options.tr("soundsLanguageSaved");
    } catch (error) {
      if (request.isCurrent() && !isAdminRequestCancelled(error)) loadError.value = failure(error, "soundsLanguageSaveFailed");
    } finally {
      if (request.isCurrent()) languageBusy.value = false;
      request.finish();
    }
  }

  async function upload(slot: ChannelSoundSlot, file: File): Promise<void> {
    if (busy[slot]) return;
    const generation = pageGeneration;
    errors[slot] = "";
    notice.value = "";
    if (file.size === 0) { errors[slot] = options.tr("soundsEmptyFile"); return; }
    if (file.size > CHANNEL_SOUND_MAX_BYTES) { errors[slot] = options.tr("soundsTooLarge"); return; }
    if (!isSupportedFile(file)) { errors[slot] = options.tr("soundsUnsupported"); return; }
    const duration = await readAudioDuration(file).catch(() => null);
    if (generation !== pageGeneration || busy[slot]) return;
    if (duration === null) { errors[slot] = options.tr("soundsDurationUnknown"); return; }
    if (duration > CHANNEL_SOUND_MAX_SECONDS + 0.05) { errors[slot] = options.tr("soundsTooLong"); return; }

    requests.cancel("load");
    loading.value = false;
    const request = requests.begin(`mutation:${slot}`);
    busy[slot] = true;
    try {
      const sound = await options.api.uploadChannelSound(slot, file, request.signal);
      if (!request.isCurrent()) return;
      replace(sound);
      notice.value = options.tr("soundsUploaded");
    } catch (error) {
      if (request.isCurrent() && !isAdminRequestCancelled(error)) errors[slot] = failure(error, "soundsUploadFailed");
    } finally {
      if (request.isCurrent()) busy[slot] = false;
      request.finish();
    }
  }

  async function resetSlot(slot: ChannelSoundSlot): Promise<void> {
    if (busy[slot]) return;
    requests.cancel("load");
    loading.value = false;
    const request = requests.begin(`mutation:${slot}`);
    busy[slot] = true;
    errors[slot] = "";
    notice.value = "";
    try {
      const result = await options.api.resetChannelSound(slot, request.signal);
      if (!request.isCurrent()) return;
      replace(result.sound);
      notice.value = options.tr("soundsResetDone");
    } catch (error) {
      if (request.isCurrent() && !isAdminRequestCancelled(error)) errors[slot] = failure(error, "soundsResetFailed");
    } finally {
      if (request.isCurrent()) busy[slot] = false;
      request.finish();
    }
  }

  return {
    sounds, defaultLanguage, loading, loaded, loadError, notice, languageBusy,
    busy, errors, load, setLanguage, upload, resetSlot, cancelRequests, reset,
  };
}

function mapError(code: string): TranslationKey {
  const labels: Record<string, TranslationKey> = {
    SOUND_SLOT_INVALID: "soundsSlotInvalid",
    SOUND_LANGUAGE_INVALID: "soundsLanguageInvalid",
    SOUND_EMPTY: "soundsEmptyFile",
    SOUND_TOO_LARGE: "soundsTooLarge",
    SOUND_TYPE_UNSUPPORTED: "soundsUnsupported",
    SOUND_TOO_LONG: "soundsTooLong",
    SOUND_STORAGE_UNAVAILABLE: "soundsStorageUnavailable",
    SOUND_NOT_FOUND: "soundsNotFound",
  };
  return labels[code] ?? "requestFailed";
}
