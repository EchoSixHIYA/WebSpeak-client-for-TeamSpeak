// The HTML-only client loads same-origin assets and has no plugin frames.
// Keep its isolation boundary off the main app, compatibility client and admin.
export const plainEntryHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cache-Control": "no-cache",
} as const;
