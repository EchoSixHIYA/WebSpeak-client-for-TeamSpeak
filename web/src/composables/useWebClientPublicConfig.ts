import { gatewayCredentials, gatewayUrl } from "../services/gateway.js";
import { computed, reactive, ref, type Ref } from "vue";
import { splitTeamSpeakTarget } from "../services/teamspeak-target.js";
import { APP_VERSION } from "../services/app-version.js";
import { setInstanceHiddenParts } from "../services/host-chrome.js";
import type { Language } from "../i18n/web-client.js";

interface RelayOption {
  id: string;
  name: string;
}

type Translator = (key: string, variables?: Record<string, string | number>) => string;

interface UseWebClientPublicConfigOptions {
  serverHost: Ref<string>;
  serverPort: Ref<string>;
  accelerationRelayId: Ref<string>;
  language: Ref<Language>;
  t: Translator;
}

export function useWebClientPublicConfig({
  serverHost,
  serverPort,
  accelerationRelayId,
  language,
  t,
}: UseWebClientPublicConfigOptions) {
  const accessMode = ref<"fixed" | "open">("fixed");
  const initialized = ref(false);
  const mobileMode = ref(false);
  const siteName = ref("WebSpeak");
  const appVersion = ref(APP_VERSION);
  const visitorNumber = ref<number | null>(null);
  const visitorTotal = ref<number | null>(null);
  const accelerationRelays = ref<RelayOption[]>([]);
  const openTargetPrefillBlocked = ref(false);
  const serverConfigLoading = ref(true);
  const welcomeTexts = reactive<Record<Language, string>>({ zh: "", en: "", de: "", ru: "", ja: "" });
  const accelerationAvailable = computed(() => accelerationRelays.value.length > 0);
  const localizedWelcomeText = computed(() => welcomeTexts[language.value] || t("joinDescription"));

  async function loadPublicConfig(): Promise<void> {
    const query = new URLSearchParams(location.search);
    try {
      const response = await fetch(gatewayUrl("/api/public-config"), { credentials: gatewayCredentials, headers: { accept: "application/json" } });
      if (!response.ok) return;
      const config = await response.json() as {
        version?: unknown;
        initialized?: unknown;
        mobile?: unknown;
        siteName?: unknown;
        welcomeText?: unknown;
        welcomeTextEn?: unknown;
        welcomeTexts?: unknown;
        accessMode?: unknown;
        target?: unknown;
        targetPrefillBlocked?: unknown;
        visitorNumber?: unknown;
        visitorTotal?: unknown;
        accelerationRelays?: unknown;
        hiddenHostParts?: unknown;
      };
      setInstanceHiddenParts(Array.isArray(config.hiddenHostParts)
        ? config.hiddenHostParts.filter((part): part is string => typeof part === "string")
        : []);
      if (typeof config.version === "string" && config.version.trim()) appVersion.value = config.version.trim();
      visitorNumber.value = Number.isSafeInteger(config.visitorNumber) && Number(config.visitorNumber) > 0 ? Number(config.visitorNumber) : null;
      visitorTotal.value = Number.isSafeInteger(config.visitorTotal) && Number(config.visitorTotal) > 0 ? Number(config.visitorTotal) : null;
      initialized.value = config.initialized === true;
      mobileMode.value = config.mobile === true;
      if (typeof config.siteName === "string" && config.siteName.trim()) siteName.value = config.siteName.trim();
      if (typeof config.welcomeText === "string") welcomeTexts.zh = config.welcomeText;
      if (typeof config.welcomeTextEn === "string") welcomeTexts.en = config.welcomeTextEn;
      if (config.welcomeTexts && typeof config.welcomeTexts === "object" && !Array.isArray(config.welcomeTexts)) {
        const configuredTexts = config.welcomeTexts as Record<string, unknown>;
        for (const languageCode of ["zh", "en", "de", "ru", "ja"] as const) {
          const text = configuredTexts[languageCode];
          if (typeof text === "string") welcomeTexts[languageCode] = text;
        }
      }
      accessMode.value = config.accessMode === "open" ? "open" : "fixed";
      accelerationRelays.value = Array.isArray(config.accelerationRelays)
        ? config.accelerationRelays.flatMap((value) => {
          if (!value || typeof value !== "object") return [];
          const relay = value as { id?: unknown; name?: unknown };
          return typeof relay.id === "string" && typeof relay.name === "string" && relay.id && relay.name
            ? [{ id: relay.id, name: relay.name }]
            : [];
        })
        : [];
      if (!accelerationAvailable.value || !accelerationRelays.value.some((relay) => relay.id === accelerationRelayId.value)) accelerationRelayId.value = "";
      const hasInviteTarget = query.has("server") || query.has("target") || query.has("tsHost") || query.has("tsPort");
      openTargetPrefillBlocked.value = !hasInviteTarget && accessMode.value === "open" && config.targetPrefillBlocked === true;
      if (openTargetPrefillBlocked.value) {
        serverHost.value = "";
        serverPort.value = "";
      } else if (!hasInviteTarget && typeof config.target === "string" && config.target.trim()) {
        const target = splitTeamSpeakTarget(config.target);
        serverHost.value = target.address;
        serverPort.value = target.port;
      }
    } catch {
      // Keep joining disabled until the gateway confirms its initialized policy.
    } finally {
      serverConfigLoading.value = false;
    }
  }

  return {
    accessMode,
    initialized,
    mobileMode,
    siteName,
    appVersion,
    visitorNumber,
    visitorTotal,
    accelerationRelays,
    openTargetPrefillBlocked,
    accelerationAvailable,
    serverConfigLoading,
    localizedWelcomeText,
    loadPublicConfig,
  };
}
