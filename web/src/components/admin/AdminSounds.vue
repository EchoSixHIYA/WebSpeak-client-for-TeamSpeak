<template>
  <section class="page-content sounds-page">
    <div class="page-heading">
      <div>
        <h2>{{ tr("soundsTitle") }}</h2>
        <p>{{ tr("soundsLead") }}</p>
      </div>
    </div>

    <div class="alert info sounds-format-hint">
      <Icon name="info" :size="16" />
      <span>{{ tr("soundsFormatHint") }} {{ tr("soundsUploadHint") }}</span>
    </div>

    <div v-if="loaded" class="sound-language settings-card">
      <div class="sound-language-copy">
        <span class="sound-card-icon"><Icon name="volume" :size="20" /></span>
        <div>
          <h3>{{ tr("soundsLanguage") }}</h3>
          <p>{{ tr("soundsLanguageHint") }}</p>
        </div>
      </div>
      <div class="sound-language-options" role="group" :aria-label="tr('soundsLanguage')">
        <span v-if="languageBusy" class="spinner small"></span>
        <button
          v-for="language in LANGUAGES"
          :key="language.id"
          class="sound-language-option"
          :class="{ active: defaultLanguage === language.id }"
          type="button"
          :aria-pressed="defaultLanguage === language.id"
          :disabled="languageBusy || loading"
          @click="selectLanguage(language.id)"
        >{{ tr(language.label) }}</button>
      </div>
    </div>

    <div v-if="loadError" class="alert error" role="alert">{{ loadError }}</div>
    <div v-if="notice" class="alert success" role="status">{{ notice }}</div>

    <div v-if="loading && !sounds.length" class="skin-library-loading">
      <span class="spinner"></span>{{ tr("loading") }}
    </div>

    <div v-else-if="loaded" class="settings-grid sounds-grid">
      <article v-for="slot in SLOTS" :key="slot.id" class="settings-card sound-card">
        <header class="admin-card-heading sound-card-heading">
          <div class="sound-card-title">
            <span class="sound-card-icon"><Icon :name="slot.icon" :size="20" /></span>
            <div>
              <h3>{{ tr(slot.title) }}</h3>
              <p>{{ tr(slot.lead) }}</p>
            </div>
          </div>
          <span class="sound-state" :class="{ custom: soundFor(slot.id)?.custom }">
            {{ soundFor(slot.id)?.custom ? tr("soundsCustom") : tr("soundsDefault") }}
          </span>
        </header>

        <audio
          v-if="soundFor(slot.id)"
          :key="soundFor(slot.id)!.url"
          class="sound-preview"
          :src="gatewayUrl(soundFor(slot.id)!.url)"
          controls
          preload="none"
          :aria-label="`${tr('soundsPreview')} — ${tr(slot.title)}`"
        ></audio>

        <dl v-if="soundFor(slot.id)?.custom" class="sound-meta">
          <div>
            <dt>{{ tr("soundsName") }}</dt>
            <dd>{{ soundFor(slot.id)?.name || "—" }}</dd>
          </div>
          <div>
            <dt>{{ tr("soundsFileSize") }}</dt>
            <dd>{{ formatSize(soundFor(slot.id)?.size) }}</dd>
          </div>
          <div>
            <dt>{{ tr("soundsUpdated") }}</dt>
            <dd>{{ formatDate(soundFor(slot.id)?.updatedAt ?? null) }}</dd>
          </div>
        </dl>

        <div class="sound-actions">
          <button
            class="secondary-button"
            type="button"
            :disabled="busy[slot.id] || languageBusy"
            @click="chooseFile(slot.id)"
          >
            <span v-if="busy[slot.id]" class="spinner small"></span>
            <Icon v-else name="share" :size="16" />
            {{ soundFor(slot.id)?.custom ? tr("soundsReplace") : tr("soundsUpload") }}
          </button>
          <button
            v-if="soundFor(slot.id)?.custom"
            class="secondary-button"
            type="button"
            :disabled="busy[slot.id] || languageBusy"
            @click="restore(slot.id)"
          >
            <Icon name="refresh" :size="16" />
            {{ tr("soundsReset") }}
          </button>
        </div>

        <p v-if="errors[slot.id]" class="field-error" role="alert">{{ errors[slot.id] }}</p>
      </article>
    </div>

    <p v-else class="empty-state">{{ tr("soundsEmpty") }}</p>

    <input
      ref="fileInput"
      class="sound-file-input"
      type="file"
      accept=".wav,.mp3,.ogg,.m4a,.flac,audio/*"
      @change="onFileChanged"
    />
  </section>
</template>

<script setup lang="ts">
import { gatewayUrl } from "../../services/gateway.js";
import { ref } from "vue";
import Icon from "../Icon.vue";
import type { useAdminSounds } from "../../composables/useAdminSounds.js";
import type { useAdminI18n } from "../../composables/useAdminI18n.js";
import type { ChannelSoundSlot } from "../../../../src/shared/channel-sounds.js";
const props = defineProps<{
  model: ReturnType<typeof useAdminSounds>;
  i18n: ReturnType<typeof useAdminI18n>;
}>();

const SLOTS = [
  { id: "channel-enter", title: "soundsEnterTitle", lead: "soundsEnterLead", icon: "volume" },
  { id: "channel-exit", title: "soundsExitTitle", lead: "soundsExitLead", icon: "volume" },
  { id: "channel-disconnect", title: "soundsDisconnectTitle", lead: "soundsDisconnectLead", icon: "volume-off" },
] as const satisfies readonly { id: ChannelSoundSlot; title: "soundsEnterTitle" | "soundsExitTitle" | "soundsDisconnectTitle"; lead: "soundsEnterLead" | "soundsExitLead" | "soundsDisconnectLead"; icon: string }[];

const LANGUAGES = [
  { id: "zh", label: "soundsLanguageZh" },
  { id: "en", label: "soundsLanguageEn" },
] as const;

const { sounds, defaultLanguage, loading, loaded, loadError, notice, languageBusy, busy, errors, setLanguage, upload, resetSlot } = props.model;
const { tr, formatDate } = props.i18n;
const fileInput = ref<HTMLInputElement | null>(null);
const pendingSlot = ref<ChannelSoundSlot | null>(null);

function soundFor(slot: ChannelSoundSlot) {
  return sounds.value.find(sound => sound.slot === slot);
}
function formatSize(bytes?: number): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
function chooseFile(slot: ChannelSoundSlot): void {
  if (busy[slot] || languageBusy.value) return;
  pendingSlot.value = slot;
  fileInput.value?.click();
}
function selectLanguage(language: (typeof LANGUAGES)[number]["id"]): void {
  if (languageBusy.value || language === defaultLanguage.value) return;
  void setLanguage(language);
}
async function onFileChanged(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  const slot = pendingSlot.value;
  input.value = "";
  pendingSlot.value = null;
  if (file && slot) await upload(slot, file);
}
function restore(slot: ChannelSoundSlot): void {
  if (busy[slot] || languageBusy.value || !window.confirm(tr("soundsResetConfirm"))) return;
  void resetSlot(slot);
}
</script>
