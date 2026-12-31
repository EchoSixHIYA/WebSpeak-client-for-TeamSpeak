import { computed, readonly, ref, shallowRef } from "vue";
import { DECORATIVE_PART_IDS, HOST_SLOTTABLE_PART_IDS } from "../../../src/shared/skin-visual-parts.js";
import { resolveHiddenHostParts, type SkinChromeDocument, type SkinChromeSlot } from "../../../src/shared/skin-chrome.js";
import { isHostPartReachable } from "./host-chrome-visibility.js";

/**
 * Host-owned state shared by Teleported host chrome components. Skin CSS can
 * never mutate this state: it is only written by the host from a validated
 * instance setting or a validated chrome.json document.
 */

const instanceHiddenParts = ref<ReadonlySet<string>>(new Set());
const skinChrome = shallowRef<SkinChromeDocument | undefined>(undefined);
const activeSkin = ref<string | undefined>(undefined);

/** The id of the skin currently applied by `usePublicSkin`. */
export function setHostChromeActiveSkin(id: string | undefined): void {
  activeSkin.value = id;
}

/** Read-only view for host chrome that reacts to skin activations. */
export const hostChromeActiveSkinId = readonly(activeSkin);

/**
 * Decorations (`host.watermark`, `host.hint`, `host.voice-status-decoration`)
 * are hidden unless the active skin opts in with `chrome.json#visibleParts`,
 * so official and built-in skins stay identical to production.
 */
const hiddenParts = computed(() => resolveHiddenHostParts(skinChrome.value, [...instanceHiddenParts.value]));

/** Instance-level default, supplied by /api/public-config. */
export function setInstanceHiddenParts(parts: readonly string[]): void {
  instanceHiddenParts.value = new Set(parts.filter((part) => DECORATIVE_PART_IDS.has(part)));
}

/** The active skin's validated chrome.json (or undefined for built-in skins). */
export function setSkinHostChromeParts(document: SkinChromeDocument | undefined): void {
  skinChrome.value = document;
}

export function isHostPartHidden(part: string): boolean {
  return hiddenParts.value.has(part);
}

/** Read the slot declared by the active skin for a supported host control. */
export function activeHostSlot(part: string): SkinChromeSlot | undefined {
  if (!HOST_SLOTTABLE_PART_IDS.has(part)) return undefined;
  return skinChrome.value?.slots?.[part];
}

/**
 * Read the live DOM to find out whether a host part can actually be used.
 * Declarative hiding (`v-if`) removes the element entirely; CSS-only hiding
 * leaves it in place, so this also checks computed style and on-screen bounds.
 */
export function isHostPartVisuallyReachable(part: string): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return true;
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  for (const element of document.querySelectorAll(`[data-ws-part="${part}"]`)) {
    if (typeof element.checkVisibility === "function" && !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    if (isHostPartReachable({
      display: style.display,
      visibility: style.visibility,
      opacity: style.opacity,
      pointerEvents: style.pointerEvents,
      clipPath: style.clipPath,
      clip: style.clip,
      rect,
      viewport,
    })) return true;
  }
  return false;
}

function isReachableButton(element: HTMLButtonElement | null, transientPanel?: string): boolean {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  if (!element || element.disabled || element.closest("[inert]")) return false;
  if (typeof element.checkVisibility === "function" && !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  if (!isHostPartReachable({ display: style.display, visibility: style.visibility, opacity: style.opacity,
    pointerEvents: style.pointerEvents, clipPath: style.clipPath, clip: style.clip, rect, viewport })) return false;
  const x = (Math.max(0, rect.left) + Math.min(viewport.width, rect.right)) / 2;
  const y = (Math.max(0, rect.top) + Math.min(viewport.height, rect.bottom)) / 2;
  // A dismissible host popover can temporarily cover the menu. Check
  // beneath it so opening a panel does not summon a second launcher.
  const hit = transientPanel
    ? document.elementsFromPoint(x, y).find(node => !node.closest(transientPanel))
    : document.elementFromPoint(x, y);
  return Boolean(hit && element.contains(hit));
}

/** A visible host menu that opens the library is an alternative to the toolbar.
 * A clipped or covered button must not suppress the recovery entry. */
export function isLibraryMenuReachable(): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return false;
  return [...document.querySelectorAll<HTMLButtonElement>(".ws-skin-root .app-shell button[data-ws-library-menu]")]
    .some(button => isReachableButton(button, '[role="dialog"]:is([data-ws-part="voice.performance.panel"], .ws-pin-popover)'));
}

/** The normal mobile shell offers reset and library through More > Skin.
 * Check only host-rendered controls, and fail closed if a skin covers them.
 * Once More is open, also check its actual skin trigger so a broken skin does
 * not strand the user after navigating there. */
export function isMobileRecoveryMenuReachable(moreOpen: boolean): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return false;
  const reachable = (selector: string) => isReachableButton(document.querySelector<HTMLButtonElement>(selector));
  if (!reachable('.ws-skin-root .app-shell .mobile-nav button[data-ws-mobile-more]')) return false;
  return !moreOpen || reachable('.ws-skin-root .app-shell .mobile-more-panel button[data-ws-part="skin.trigger"]');
}

/** A monotonically increasing request counter; PluginPanel watches it. */
const libraryRequests = ref(0);
export const pluginLibraryRequests = readonly(libraryRequests);

export function openPluginLibrary(): void {
  libraryRequests.value += 1;
}

/**
 * True while a toolbar-mode recovery slot provides the application library.
 * PluginPanel then hides its ordinary `host.plugins.launcher` so the same page
 * has exactly one application-library entry. The state is host-only: a skin
 * can request the slot through chrome.json, but cannot set this flag or click
 * the host button.
 */
const inlineLibraryEntry = ref(false);

export function setInlineLibraryEntryVisible(visible: boolean): void {
  inlineLibraryEntry.value = visible;
}

export function isInlineLibraryEntryVisible(): boolean {
  return inlineLibraryEntry.value;
}

/**
 * Recovery's guaranteed escape hatch: reset to the built-in Day/Night skin.
 * `usePublicSkin` watches this counter, so it works even when the skinnable
 * plugin overlay is `display: none`.
 */
const builtInSkinRequests = ref(0);
export const hostBuiltInSkinRequests = readonly(builtInSkinRequests);

export function requestBuiltInSkin(): void {
  builtInSkinRequests.value += 1;
}

type RecoveryShortcutEvent = Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "key" | "code">;

/**
 * The documented recovery shortcut: Ctrl+Alt+Shift+R, or ⌘+⌥+⇧+R on macOS.
 * On macOS, Option/Shift turn the letter key into a derived character (US
 * layout: ®), so `event.key` is not "r". Match the physical `code` as well;
 * every modifier is still required so ordinary app shortcuts (Ctrl+R, Alt+R,
 * Ctrl+Shift+R) keep their meaning.
 */
export function isRecoveryShortcut(event: RecoveryShortcutEvent): boolean {
  return (event.ctrlKey || event.metaKey)
    && event.altKey
    && event.shiftKey
    && (event.key?.toLowerCase() === "r" || event.code === "KeyR");
}
