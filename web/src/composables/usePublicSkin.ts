import { preferenceStorage } from "../services/preference-storage.js";
import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from "vue";
import { canUseSkin, thirdPartyAllowed } from '../services/instance-authorization.js';
import { listInstalledSkins, loadLocalPreferences, saveLocalPreferences } from "../services/local-persistence.js";
import { BUILTIN_SKIN_CATALOG, getPublicDefaultSkinId, isPublicSkinEnabled, listPublicSkins, type SkinCatalogEntry } from "../services/skin-catalog.js";
import { activateSkin, BUILTIN_DARK_SKIN, BUILTIN_LIGHT_SKIN, BUILTIN_PRO_DARK_SKIN, BUILTIN_PRO_LIGHT_SKIN, clearCustomSkinStyle, getStoredSkinId, isBuiltInSkinId, normalizeStoredSkinId } from "../services/skin-runtime.js";
import { createSkinOperation } from "../services/skin-operation.js";
import { setSkinHostChromeParts, setHostChromeActiveSkin, hostBuiltInSkinRequests } from "../services/host-chrome.js";
import { defaultProSkinId, getStoredTheme, isDarkTheme, saveTheme, type ThemeMode } from "../services/theme.js";
import type { InstalledSkin } from "../services/skin-pack.js";

interface PublicSkinOptions {
  activeSkin?: Ref<InstalledSkin | null>;
  themeMode?: Ref<ThemeMode>;
  appVersion?: () => string;
  timeoutMs?: number;
}
const readChoice = () => { try { return normalizeStoredSkinId(localStorage.getItem("webspeak:skin-choice")); } catch { return null; } };
const builtin = (id: string) => isBuiltInSkinId(id);
const fallbackId = () => defaultProSkinId();

/** One page owns initialization, choices and their late responses, including persistence. */
export function usePublicSkin(options: PublicSkinOptions = {}) {
  const activeSkin = options.activeSkin ?? shallowRef<InstalledSkin | null>(null);
  const candidate = getStoredSkinId();
  const stored = candidate && canUseSkin(candidate) ? candidate : null;
  const activeSkinId = ref(stored ?? fallbackId());
  // An automatically applied skin may have changed with the instance default.
  const skinReady = ref(Boolean(stored && builtin(stored) && readChoice() === stored));
  const skinLoadError = shallowRef<{ skinId: string } | null>(null);
  const installedSkins = ref<InstalledSkin[]>([]);
  const catalogSkins = ref<SkinCatalogEntry[]>([...BUILTIN_SKIN_CATALOG]);
  let current: ReturnType<typeof createSkinOperation> | undefined;
  let disposed = false;
  const owns = (operation: ReturnType<typeof createSkinOperation>) => !disposed && current === operation;
  function cancel() { current?.cancel(); current = undefined; }
  function begin(timeoutMs = options.timeoutMs) {
    cancel();
    return current = createSkinOperation({ timeoutMs });
  }
  onScopeDispose(() => { disposed = true; cancel(); });
  // Host decorations depend on the active skin's chrome.json opt-in. Built-in
  // skins leave `activeSkin` empty, which keeps host chrome hidden by default.
  // Only `visibleParts` opts in: chrome.json hiddenParts/icons generate host
  // CSS containing `data-ws-part="host.…"`, so inspecting the combined stylesheet
  // would wrongly treat every hiddenParts-only pack as host-chrome themed.
  watch(activeSkin, (skin) => setSkinHostChromeParts(skin?.chromeData), { immediate: true, flush: "sync" });
  // The recovery affordance is persistent while a non-bundled skin is applied.
  watch(activeSkinId, (id) => setHostChromeActiveSkin(id), { immediate: true, flush: "sync" });

  async function apply(id: string, operation: ReturnType<typeof createSkinOperation>, persist = true, updateTheme = false, clearLoadError = true) {
    operation.check();
    if (!canUseSkin(id)) id = fallbackId();
    const entry = catalogSkins.value.find(skin => skin.id === id);
    const skin = await operation.wait(activateSkin(id, entry?.version, options.appVersion?.(), { signal: operation.signal, timeoutMs: operation.timeoutMs }));
    if (!owns(operation)) return;
    if (!builtin(id) && !skin) throw new Error("The selected skin could not be activated.");
    activeSkin.value = skin;
    activeSkinId.value = skin?.id ?? (builtin(id) ? id : fallbackId());
    if (clearLoadError) skinLoadError.value = null;
    const mode = activeSkinId.value === BUILTIN_LIGHT_SKIN || activeSkinId.value === BUILTIN_PRO_LIGHT_SKIN ? "light"
      : activeSkinId.value === BUILTIN_DARK_SKIN || activeSkinId.value === BUILTIN_PRO_DARK_SKIN ? "dark"
      : isDarkTheme(getStoredTheme()) ? "dark" : "light";
    if (options.themeMode && updateTheme) {
      options.themeMode.value = mode;
      saveTheme(mode, {
        preserveCustomSkins: !builtin(activeSkinId.value),
        builtinSkinId: builtin(activeSkinId.value) ? activeSkinId.value : undefined,
      });
    }
    if (persist) void saveLocalPreferences({ schemaVersion: 1, skinId: activeSkinId.value,
      ...(options.themeMode && updateTheme ? { theme: mode } : {}) }, operation.signal).catch(() => undefined);
  }
  async function recover(error: unknown, operation: ReturnType<typeof createSkinOperation>, failedSkinId: string) {
    if (!owns(operation) || (error as { name?: string })?.name === "AbortError") return;
    if (!builtin(failedSkinId)) skinLoadError.value = { skinId: failedSkinId };
    // Retire every stage of the old operation before installing a fallback.
    operation.cancel();
    const fallback = begin();
    try { await apply(fallbackId(), fallback, false, false, false); }
    catch { /* A newer selection or page can retire the fallback as well. */ }
    finally { if (owns(fallback)) skinReady.value = true; fallback.finish(); }
  }
  async function initialize() {
    if (disposed) return;
    const operation = begin();
    let requestedSkinId = fallbackId();
    try {
      const [preferences, installed, available] = await operation.wait(Promise.all([
        loadLocalPreferences(), listInstalledSkins(), listPublicSkins({ signal: operation.signal }),
      ]));
      installedSkins.value = installed;
      catalogSkins.value = available;
      if (options.themeMode && !preferenceStorage.getItem("webspeak:theme")) {
        if (preferences.theme) options.themeMode.value = preferences.theme;
        saveTheme(options.themeMode.value);
      }
      // Only an explicit user choice overrides the instance default.
      const choice = readChoice();
      requestedSkinId = choice && isPublicSkinEnabled(choice) ? choice : getPublicDefaultSkinId();
      await apply(requestedSkinId, operation);
    } catch (error) { await recover(error, operation, requestedSkinId); }
    finally { if (owns(operation)) skinReady.value = true; operation.finish(); }
  }
  async function select(id: string) {
    if (disposed) return;
    // A user-selected package can take longer to download on a cold cache.
    const operation = begin(options.timeoutMs ?? (builtin(id) ? undefined : 25_000));
    try {
      try { localStorage.setItem("webspeak:skin-choice", id); } catch { /* Optional storage. */ }
      await apply(id, operation, true, true);
    } catch (error) { await recover(error, operation, id); }
    finally { if (owns(operation)) skinReady.value = true; operation.finish(); }
  }
  async function reset() {
    if (disposed) return;
    const operation = begin();
    skinLoadError.value = null;
    clearCustomSkinStyle();
    activeSkin.value = null;
    installedSkins.value = [];
    catalogSkins.value = [...BUILTIN_SKIN_CATALOG];
    const mode: ThemeMode = "system";
    if (options.themeMode) options.themeMode.value = mode;
    const builtInId = isDarkTheme(mode) ? BUILTIN_PRO_DARK_SKIN : BUILTIN_PRO_LIGHT_SKIN;
    saveTheme(mode, { builtinSkinId: builtInId });
    activeSkinId.value = builtInId;
    skinReady.value = true;
    try {
      catalogSkins.value = await operation.wait(listPublicSkins({ signal: operation.signal }));
      await apply(getPublicDefaultSkinId(), operation, false);
    }
    catch { /* Reset remains usable even if refreshing the optional catalog fails. */ }
    finally { operation.finish(); }
  }
  async function switchToBuiltInAfterLoadError(): Promise<void> {
    if (!skinLoadError.value) return;
    await select(fallbackId());
  }
  async function switchToBuiltIn(): Promise<void> {
    await select(fallbackId());
  }

  watch(thirdPartyAllowed, allowed => {
    if (disposed) return;
    if (allowed) { void initialize(); return; }
    cancel();
    // Revocation retires third-party work, but official skins (Day/Night,
    // ILLUSIA, Classic) stay applied. Only a skin that no longer passes
    // canUseSkin falls back to the built-in palette.
    if (skinLoadError.value && !canUseSkin(skinLoadError.value.skinId)) skinLoadError.value = null;
    if (canUseSkin(activeSkinId.value)) return;
    activeSkin.value = null;
    skinLoadError.value = null;
    clearCustomSkinStyle();
    activeSkinId.value = fallbackId();
    skinReady.value = true;
    void select(fallbackId());
  }, { flush: 'sync' });
  // Host-owned recovery's guaranteed action: reset to the built-in skin. It is
  // independent of the skinnable plugin overlay, so it also works when that
  // overlay is hidden with `display: none`.
  watch(hostBuiltInSkinRequests, () => { if (!disposed) void switchToBuiltIn(); }, { flush: 'sync' });
  return { activeSkin, activeSkinId, skinReady, skinLoadError,
    installedSkins: computed(() => installedSkins.value.filter(skin => canUseSkin(skin.id))),
    catalogSkins: computed(() => catalogSkins.value.filter(skin => canUseSkin(skin.id))),
    initialize, select, cancel, reset, switchToBuiltIn, switchToBuiltInAfterLoadError };
}
