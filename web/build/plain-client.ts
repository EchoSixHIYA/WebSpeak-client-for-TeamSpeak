import type { Plugin } from "vite";
import { webClientTranslations } from "../src/i18n/web-client.js";

// Project only the labels used by the HTML client out of the main dictionaries.
// Neither the complete catalog nor the Vue application should boot in this tab.
const keys = `liteMode backToNormalMode modeChangeConfirm compatibilityMode
  serverAddress serverPort serverPassword targetChannel nickname enterVoice
  serverPasswordTitle serverPasswordInvalidLead passwordDialogConfirm mobileSwitchServer
  channelPasswordTitle channelPasswordSubmit connecting cancel exitVoice reconnectNow
  liteStacked liteColumns channelMembers voiceChannels voiceLobby serverChat chatTabs chatStart chatTargetUnavailable chatSendFailed
  microphonePermissionRetry muteMic unmuteMic muteOutput unmuteOutput outputVolume
  stopScreenShare startScreenShare watchScreenShare leaveScreenShare send speaking you
  microphoneMuted outputMuted privateMessage notConfigured quickConnectFailed`.split(/\s+/);

export function plainClient(): Plugin {
  const id = "virtual:webspeak-plain-labels";
  return {
    name: "webspeak-plain-client",
    resolveId(source) { if (source === id) return "\0" + id; },
    load(source) {
      if (source !== "\0" + id) return;
      const labels = Object.fromEntries(Object.entries(webClientTranslations).map(([lang, dictionary]) => [
        lang, Object.fromEntries(keys.map(key => {
          const value = dictionary[key] ?? webClientTranslations.en[key];
          if (!value) this.error("Missing WebSpeak translation for " + key);
          return [key, value];
        })),
      ]));
      return "export default " + JSON.stringify(labels);
    },
    generateBundle(_, bundle) {
      const visited = new Set<string>();
      const check = (name: string) => {
        if (visited.has(name)) return;
        visited.add(name);
        const chunk = bundle[name];
        if (chunk?.type !== "chunk") return;
        for (const module of chunk.moduleIds) {
          if (/[/\\]node_modules[/\\](?:@vue|vue|pinia|vue-router)[/\\]|\.vue(?:$|\?)/.test(module)) {
            this.error("HTML client includes a UI framework via " + module);
          }
        }
        for (const dep of [...chunk.imports, ...chunk.dynamicImports]) check(dep);
      };
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === "chunk" && chunk.facadeModuleId?.endsWith("/lite/plain/index.html")) check(chunk.fileName);
      }
    },
  };
}
