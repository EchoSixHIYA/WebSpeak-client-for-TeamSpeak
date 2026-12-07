/**
 * Resolve where PluginPanel should teleport the pinned-app rail.
 *
 * Skin-authored `voice.plugin-rail` mounts win when connected. Otherwise the
 * official default left favorites rail (`#webspeak-plugin-rail`) is used only
 * while that host node remains mounted. Placing `voice.plugin-launcher` alone
 * must not clear the rail.
 */
export function resolvePluginRailTarget(
  skinRail: HTMLElement | null | undefined,
  defaultRail: HTMLElement | null | undefined,
): HTMLElement | null {
  if (skinRail?.isConnected) return skinRail;
  if (defaultRail?.isConnected) return defaultRail;
  return null;
}
