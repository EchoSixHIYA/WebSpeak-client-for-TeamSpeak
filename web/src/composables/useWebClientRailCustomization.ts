import { computed, ref, watch, type ComputedRef, type Ref } from "vue";
import {
  clearRailLayout,
  createEmptyRailLayout,
  forgetRailServer,
  pluginRailLayout,
  readRailLayout,
  setPluginRailOrder,
  setPluginRailPinned,
  setRailServerOrder,
  writeRailLayout,
  type PluginRailLayout,
  type RailLayout,
  type RailLayoutStorage,
} from "../services/rail-layout.js";

interface UseWebClientRailCustomizationOptions {
  /** Stable IDs of the user's saved favorites; used to prune removed servers from the saved order. */
  favoriteServerIds: Ref<string[]> | ComputedRef<string[]>;
  /** Canonical target key for the current TeamSpeak server. */
  targetKey: Ref<string> | ComputedRef<string>;
  storage?: RailLayoutStorage | null;
}

export function useWebClientRailCustomization({ favoriteServerIds, targetKey, storage }: UseWebClientRailCustomizationOptions) {
  const layout = ref<RailLayout>(readRailLayout(storage));
  const serverOrder = computed(() => layout.value.serverOrder);
  const currentPluginLayout = computed<PluginRailLayout | undefined>(() => pluginRailLayout(layout.value, targetKey.value));

  function commit(next: RailLayout): void {
    if (next === layout.value) return;
    layout.value = next;
    // Persistence is best effort: private mode/quota leaves the in-memory layout usable for this session.
    writeRailLayout(next, storage);
  }

  watch(favoriteServerIds, (nextIds, previousIds) => {
    const next = new Set(nextIds);
    const removed = previousIds.filter((id) => !next.has(id));
    if (!removed.length) return;
    let nextLayout = layout.value;
    for (const id of removed) nextLayout = forgetRailServer(nextLayout, id);
    commit(nextLayout);
  });

  function setServerOrder(orderedIds: readonly string[]): void {
    commit(setRailServerOrder(layout.value, orderedIds));
  }

  function forgetServer(id: string): void {
    commit(forgetRailServer(layout.value, id));
  }

  function setPluginPinned(appId: string, pinned: boolean): void {
    commit(setPluginRailPinned(layout.value, targetKey.value, appId, pinned));
  }

  function setPluginOrder(orderedVisibleIds: readonly string[]): void {
    commit(setPluginRailOrder(layout.value, targetKey.value, orderedVisibleIds));
  }

  /** Clear saved ordering and plugin pin overrides; favorites and plugin installations stay intact. */
  function resetDefaults(): void {
    commit(createEmptyRailLayout());
  }

  /** Used by the existing "clear local data" flow to remove the isolated key as well. */
  function clear(): void {
    layout.value = createEmptyRailLayout();
    clearRailLayout(storage);
  }

  return {
    layout,
    serverOrder,
    currentPluginLayout,
    setServerOrder,
    forgetServer,
    setPluginPinned,
    setPluginOrder,
    resetDefaults,
    clear,
  };
}
