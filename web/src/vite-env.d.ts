/// <reference types="vite/client" />

declare module "virtual:webspeak-skins" {
  const loaders: ReadonlyMap<string, () => Promise<import("./services/skin-pack.js").InstalledSkin>>;
  export default loaders;
}
