<template>
  <div
    :class="[
      'web-client',
      'ws-skin-root',
      `language-${language}`,
      { 'skin-initializing': !skinReady, 'keyboard-open': mobileViewport.keyboardOpen },
    ]"
    :style="{ '--ws-viewport-height': `${mobileViewport.height}px`, '--ws-viewport-top': `${mobileViewport.top}px` }"
    :lang="language"
    data-ws-part="app"
    :data-ws-layout="splitWorkspace ? 'split' : undefined"
    :data-ws-form="compactForm ? 'compact' : undefined"
    :data-ws-page="showVoiceShell ? 'voice' : 'home'"
  >
    <SkinPluginOutlet
      v-if="activeSkin"
      :skin-id="activeSkin.id"
      :skin-version="activeSkin.version"
      :document="skinPluginDocument"
      :page="showVoiceShell ? 'voice' : 'home'"
      :data="skinPluginContext"
      :assets="activeSkin.assets"
      :actions="skinPluginActions"
      :server-add-label="t('addFavoriteServer')"
      :on-add-server="openFavoriteServerDialog"
      :widgets="skinPluginWidgets"
      @surface-change="skinPluginSurfaceActive = $event"
      @restore-skin="switchToBuiltIn"
    />
    <SkinPluginEditor
      v-if="activeSkin && skinEditorMode.isEnabled.value"
      :skin-id="activeSkin.id"
      :skin-version="activeSkin.version"
      :base-document="activeSkin.pluginData"
      :page="showVoiceShell ? 'voice' : 'home'"
      :lang="language"
      @updated="skinPluginDocumentRevision += 1"
    />
    <SkinRuntimePluginHost
      v-if="activeSkin?.runtimePlugins"
      :skin-id="activeSkin.id"
      :skin-version="activeSkin.version"
      :plugins="activeSkin.runtimePlugins"
      :files="activeSkin.runtimePluginFiles ?? {}"
      :styles="activeSkin.runtimePluginStyles ?? {}"
      :assets="activeSkin.assets"
      :page="showVoiceShell ? 'voice' : 'home'"
      :mount-revision="`${accessMode}:${isMobileViewport}`"
      :context="skinPluginContext"
      :actions="skinPluginActions"
      :server-add-label="t('addFavoriteServer')"
      :on-add-server="openFavoriteServerDialog"
      :widgets="skinPluginWidgets"
      :read-session-status="readSkinRuntimeSessionStatus"
      @surface-change="skinRuntimePluginSurfaceActive = $event"
      @restore-skin="switchToBuiltIn"
    />
    <VoiceConnectionStatus
      v-if="voiceWorkspace.active.value && !skinPluginSurfaceActive && !skinRuntimePluginSurfaceActive && !favoriteServerDialogOpen && !serverPasswordDialog.open"
      class="workspace-connection-status"
      :connected="voiceState.connected"
      :connecting="voiceConnectionBusy"
      :nickname="nickname"
      :error="voiceConnectionError"
      :can-connect="canRequestVoiceConnection"
      :t="t"
      @update:nickname="nickname = $event"
      @connect="requestVoiceConnection"
    />
    <!-- Connection / welcome screen -->
    <section
      v-if="!showVoiceShell && !skinPluginSurfaceActive && !skinRuntimePluginSurfaceActive"
      class="join-page"
      data-ws-part="home"
    >
      <WebClientHeader
        v-model:language="language"
        v-model:skin-id="activeSkinId"
        :brand-name="skinHomeCopy.brandName || siteName"
        :app-version="appVersion"
        :mobile="mobileMode"
        :skin-options="skinOptions"
        :t="t"
        @open-qq="qqModalOpen = true"
        @skin-change="onSkinChange"
        @language-change="persistLanguage"
      />
      <div class="ws-skin-mount-slot" data-ws-skin-mount="home.header.after"></div>

      <div class="join-notices-anchor">
        <div class="join-notices">
          <DismissibleNotice
            v-if="voiceState.error"
            :key="voiceState.errorCode + voiceState.error"
            role="alert"
            :close-label="t('close')"
            class="notice error-notice"
            data-ws-part="home.notice"
            data-ws-state="error"
            ><span class="notice-symbol">!</span
            ><span class="notice-content"
              ><span>{{ localizedMessage(voiceState.error) }}</span
              ><code v-if="voiceState.errorCode"
                >{{ t("errorCode") }}: {{ visibleErrorCode(voiceState.errorCode) }}</code
              ></span
            ></DismissibleNotice
          >
          <DismissibleNotice
            v-if="browserError"
            :close-label="t('close')"
            class="notice warning-notice"
            data-ws-part="home.notice"
            data-ws-state="warning"
            ><span class="notice-symbol">i</span
            ><span>{{ localizedMessage(browserError) }}</span></DismissibleNotice
          >
          <DismissibleNotice
            v-if="!serverConfigLoading && !initialized"
            :close-label="t('close')"
            class="notice warning-notice"
            data-ws-part="home.notice"
            data-ws-state="unconfigured"
            ><span class="notice-symbol">i</span
            ><span
              >{{ t("notConfigured") }} <a href="/admin">{{ t("configureNow") }}</a></span
            ></DismissibleNotice
          >
          <DismissibleNotice
            v-if="!localPersistenceAvailable"
            :close-label="t('close')"
            class="notice warning-notice"
            data-ws-part="home.notice"
            data-ws-state="storage-warning"
            ><span class="notice-symbol">i</span
            ><span>{{ t("localPersistenceUnavailable") }}</span></DismissibleNotice
          >
          <DismissibleNotice
            v-if="openTargetPrefillBlocked"
            :close-label="t('close')"
            class="notice warning-notice"
            data-ws-part="home.notice"
            data-ws-state="target-prefill-blocked"
            ><span class="notice-symbol">i</span
            ><span>{{ t("openTargetDefaultNotPrefilled") }}</span></DismissibleNotice
          >
        </div>
      </div>

      <main
        class="join-content"
        data-ws-part="home.content"
      >
        <div class="ws-skin-mount-slot" data-ws-skin-mount="home.content.before"></div>
        <div
          class="join-copy"
          data-ws-part="home.hero"
        >
          <div
            class="eyebrow"
            data-ws-part="home.hero.eyebrow"
            ><span class="eyebrow-dot"></span> {{ skinHomeCopy.eyebrow || t("privateAudio") }}</div
          >
          <h1 data-ws-part="home.hero.title"
            >{{ skinHomeCopy.title || t("joinLine1") }}<br /><em>{{
              skinHomeCopy.titleAccent || t("joinLine2")
            }}</em></h1
          >
          <p
            class="join-description"
            data-ws-part="home.hero.description"
            >{{ skinHomeCopy.description || localizedWelcomeText }}</p
          >
          <div
            class="promise-list"
            data-ws-part="home.features"
          >
            <div
              v-for="feature in skinHomeFeatures"
              :key="feature.id"
              class="promise-item"
              data-ws-part="home.feature"
              :data-ws-feature-id="feature.id"
              ><span :class="['promise-icon', feature.tone]"
                ><Icon
                  :name="feature.icon"
                  :size="16" /></span
              ><span
                ><b>{{ feature.title }}</b
                ><small>{{ feature.description }}</small></span
              ></div
            >
          </div>
          <VisitorCount
            v-if="visitorNumber !== null"
            :current-label="t('visitorCount', { count: visitorNumber })"
            :total-label="visitorTotal === null ? undefined : t('visitorTotal', { count: visitorTotal })"
          />
        </div>

        <div
          class="join-card"
          data-ws-part="home.join-card"
        >
          <div
            class="join-card-effects"
            aria-hidden="true"
          >
            <span
              class="join-card-waveform"
              data-ws-part="home.join-card.waveform"
              ><i
                v-for="bar in 9"
                :key="bar"
              ></i
            ></span>
            <span
              class="join-card-sonar"
              data-ws-part="home.join-card.sonar"
              ><i
                v-for="ring in 3"
                :key="ring"
              ></i
            ></span>
          </div>
          <div v-if="compactForm" class="join-card-logo" aria-hidden="true"><img src="/webspeak-icon.jpg" alt="" /></div>
          <h2 data-ws-part="home.join-title">{{
            skinHomeCopy.welcomeTitle || t("welcomeBack")
          }}</h2>
          <p
            class="card-lead"
            data-ws-part="home.join-description"
            >{{ skinHomeCopy.welcomeDescription || t("joinLead") }}</p
          >

          <component :is="compactForm ? CompactJoinForm : JoinForm"
            v-if="initialized"
            :autofocus-nickname="!isMobileViewport"
            v-model:server-host="serverHost"
            v-model:server-port="serverPort"
            v-model:server-password="serverPassword"
            v-model:nickname="nickname"
            v-model:channel="channel"
            v-model:remember-identity="rememberIdentity"
            v-model:acceleration-relay-id="accelerationRelayId"
            :access-mode="accessMode"
            v-bind="compactForm ? { serverLabel: skinHomeCopy.brandName || siteName } : {}"
            :acceleration-relays="accelerationRelays"
            :quick-servers="quickServers"
            :is-favorite="isFavorite"
            :identity-export-busy="identityExportBusy"
            :has-identity="Boolean(identityMaterial)"
            :connecting="voiceState.connecting"
            :join-disabled="
              !canJoin || serverConfigLoading || !identityReady || voiceState.connecting
            "
            :t="t"
            @connect="doConnect"
            @disconnect="doDisconnect"
            @select-server="selectLocalServer"
            @toggle-favorite="toggleFavorite"
            @toggle-quick-favorite="toggleQuickFavorite"
            @import-identity="openIdentityImport"
            @export-identity="exportIdentity"
          />
          <div
            class="join-meta"
            data-ws-part="home.security-note"
            ><Icon
              name="lock"
              :size="14"
            />
            {{ t("connectionAuthorized") }}</div
          >
        </div>
        <div class="ws-skin-mount-slot" data-ws-skin-mount="home.content.after"></div>
      </main>

      <footer
        class="join-footer"
        data-ws-part="home.footer"
      >
        <div class="ws-skin-mount-slot" data-ws-skin-mount="home.footer.before"></div>
        <span data-ws-part="home.footer.decoration">WebSpeak</span><span class="footer-separator" data-ws-part="home.footer.decoration">·</span
        ><span data-ws-part="home.footer.decoration">{{ t("teamSpeakClient") }}</span
        ><span class="footer-spacer"></span
        ><button
          type="button"
          class="clear-local-button"
          data-ws-part="home.footer.clear"
          @click="clearBrowserData"
          >{{ t("clearLocalData") }}</button
        ><span class="footer-separator" data-ws-part="home.footer.decoration">·</span><span data-ws-part="home.footer.decoration">{{ t("browserSupport") }}</span>
      </footer>

      <!-- QQ community modal -->
      <div
        v-if="qqModalOpen"
        class="modal-backdrop qq-modal-backdrop"
        @click.self="qqModalOpen = false"
      >
        <section
          class="qq-modal-card"
          data-ws-part="home.community-dialog"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="'qq-group-title'"
        >
          <button
            type="button"
            class="qq-modal-close"
            :aria-label="t('close')"
            :title="t('close')"
            @click="qqModalOpen = false"
            ><Icon
              name="close"
              :size="19"
          /></button>
          <div class="qq-modal-heading"
            ><span class="card-kicker">{{ t("qqGroup") }}</span
            ><h2 id="qq-group-title">{{ t("qqGroup") }}</h2></div
          >
          <img
            class="qq-qr-image"
            src="/qq-group-qr.jpg"
            :alt="t('qqGroupQrAlt')"
          />
          <p class="qq-direct-join">{{ t("qqJoinDirect") }}</p>
          <a
            class="qq-join-link"
            :href="qqJoinUrl"
            :aria-label="t('joinQqGroup')"
            target="_blank"
            rel="noreferrer"
            >{{ qqJoinUrl }}</a
          >
        </section>
      </div>
    </section>

    <!-- Connected application shell (opt-in split layout) -->
    <div
      v-else-if="showVoiceShell && splitWorkspace"
      ref="workspaceShell"
      :class="['app-shell', 'ws-split-shell', `mobile-view-${mobileSection}`]"
      :style="splitSizingStyle"
      data-ws-layout="split"
      :data-ws-voice-center="isVoiceCenterDesktop ? 'true' : 'false'"
      :data-right-collapsed="splitDesktop && splitRightCollapsed ? 'true' : 'false'"
      :data-ws-resizing="splitResizing ? 'true' : undefined"
      :data-performance-open="performancePanelOpen ? 'true' : 'false'"
      data-ws-part="voice.shell"
      @click="memberMenu = null"
    >
      <header class="ws-split-header workspace-header" data-ws-part="voice.header">
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.header.before"></div>
        <div v-if="isMobileViewport" class="ws-mobile-topbar" :data-mobile-section="mobileSection">
          <template v-if="mobileSection === 'channels'">
            <button
              type="button"
              class="ws-mobile-server-pill"
              data-ws-part="voice.mobile-server-trigger"
              :aria-label="t('mobileSwitchServer')"
              aria-haspopup="dialog"
              :aria-expanded="mobileServerSheetOpen"
              @click.stop="mobileServerSheetOpen = true"
            >
              <span class="ws-mobile-srv-avatar" :style="mobileCurrentServer ? undefined : avatarStyle(currentServerDisplayName)">
                <img v-if="mobileCurrentServer?.serverIcon" :src="mobileCurrentServer.serverIcon" alt="" aria-hidden="true" />
                <template v-else>{{ avatarInitial(currentServerDisplayName) }}</template>
                <i v-if="voiceState.connected" class="ws-mobile-srv-dot" aria-hidden="true"></i>
              </span>
              <span class="ws-mobile-server-pill-copy">
                <strong>{{ currentServerDisplayName }}</strong>
                <small>{{ t("membersOnlineCount", { count: members.length }) }}</small>
              </span>
              <Icon name="chevron-down" :size="15" class="ws-mobile-srv-chev" />
            </button>
            <button
              type="button"
              class="ws-mobile-presence-pill"
              :class="{ 'is-away': away }"
              :aria-pressed="away"
              @click="memberControls.toggleAway()"
            >
              <span class="ws-mobile-presence-dot" aria-hidden="true"></span>
              <span>{{ away ? t("away") : t("available") }}</span>
            </button>
          </template>
          <template v-else-if="mobileSection === 'chat'">
            <div class="ws-mobile-hdr-title">
              <strong>
                <Icon :name="mobileChatHeader.icon" :size="16" />
                <span>{{ mobileChatHeader.title }}</span>
              </strong>
              <small>{{ mobileChatHeader.subtitle }}</small>
            </div>
            <button
              type="button"
              class="ws-mobile-hdr-icon-btn"
              :aria-label="t('mobileJumpVoice')"
              :title="t('mobileJumpVoice')"
              @click="selectMobileSection('voice')"
            >
              <Icon name="activity" :size="18" />
              <span v-if="voiceState.connected" class="ws-btn-live-badge" aria-hidden="true"></span>
            </button>
          </template>
          <template v-else-if="mobileSection === 'voice'">
            <div class="ws-mobile-hdr-title">
              <strong>{{ currentChannelName }}</strong>
              <small>
                <i class="ws-dot" :class="{ warn: voiceState.reconnecting, disconnected: !voiceState.connected && !voiceState.reconnecting }"></i>
                <span>{{ voiceState.connected ? t("membersOnlineCount", { count: currentMembers.length }) : voiceState.reconnecting ? t("connectionInterrupted") : t("connecting") }}</span>
              </small>
            </div>
            <button
              type="button"
              class="ws-mobile-latency-pill"
              :class="{ warn: voiceState.reconnecting || !voiceState.connected }"
              :aria-label="t('mobileDiagnostics')"
              :aria-expanded="performancePanelOpen"
              @click.stop="performance.togglePanel()"
            >
              <Icon name="signal" :size="14" />
              <span>{{ mobileLatencyLabel }}</span>
            </button>
          </template>
          <template v-else>
            <span class="ws-mobile-large-title">{{ t("mobileMore") }}</span>
            <span class="ws-mobile-brand-tag">
              <img src="/webspeak-icon.jpg" alt="WebSpeak" />
              <span>{{ appVersion ? `v${appVersion}` : "WebSpeak" }}</span>
            </span>
          </template>
        </div>
        <template v-else>
        <div class="ws-card-header-leading">
          <VoiceStageTabs
            v-bind="stageTabProps"
            :tab-title="stageTabTitle"
            @select="selectStage"
            @dblclick-tab="onStageTabDblClick"
            @close="closeStagePlugin"
          />
          <div class="ws-breadcrumbs breadcrumbs" data-ws-part="voice.breadcrumbs">
            <Icon name="volume" :size="15" class="ws-header-channel-icon" />
            <strong>{{ currentChannelName }}</strong>
            <span v-if="voiceState.connected" class="ws-connected"><i class="ws-dot"></i>{{ t("connected") }}</span>
          </div>
          <div v-if="isVoiceCenterDesktop && activeStage === 'voice'" class="ws-workspace-bar-meta">
            <span class="ws-online"><i class="ws-dot"></i>{{ t("onlineShort", { count: currentMembers.length }) }}</span>
          </div>
        </div>
        <div class="ws-header-actions workspace-actions" data-ws-part="voice.header-actions">
          <button
            v-if="!mobileMode"
            type="button"
            class="header-action ws-header-extra"
            :title="t('copyInvite')"
            :aria-label="t('copyInvite')"
            @click="doShare"
          ><Icon name="share" :size="17" /></button>
          <button
            v-if="accessMode === 'open'"
            type="button"
            :class="['header-action', 'favorite-current-toggle', 'ws-header-extra', { active: isFavorite }]"
            data-ws-part="voice.favorite-servers.current-toggle"
            :data-ws-state="isFavorite ? 'saved' : 'unsaved'"
            :title="t(isFavorite ? 'removeFavorite' : 'saveFavorite')"
            :aria-label="t(isFavorite ? 'removeFavorite' : 'saveFavorite')"
            :aria-pressed="isFavorite"
            @click="toggleFavorite"
          ><Icon name="star" :size="17" /></button>
          <a
            v-if="!mobileMode && !isMobileViewport"
            class="header-action voice-admin-console ws-header-extra"
            data-ws-part="voice.admin-console"
            href="/admin"
            target="_blank"
            rel="noopener noreferrer"
            :title="t('adminConsoleNewTab')"
            :aria-label="t('adminConsoleNewTab')"
          ><Icon name="settings" :size="17" /></a>
          <span class="ws-tool-divider" aria-hidden="true"></span>
          <SkinSwitcher
            v-model="activeSkinId"
            class="workspace-skin-switcher"
            :menu-label="t('skinSelector')"
            :options="skinOptions"
            :plugin-library-available="pluginLibraryAvailable"
            @change="onSkinChange"
          />
          <LanguageSwitcher
            skin-icon
            v-model="language"
            class="workspace-language"
            :menu-label="t('languageMenu')"
            @change="persistLanguage"
          />
          <span class="ws-tool-divider ws-pane-toggle-divider" aria-hidden="true"></span>
          <button
            v-if="builtinProWorkspace && splitRightCollapsed && thirdPartyAllowed && pluginLibraryAvailable"
            type="button"
            class="header-action ws-header-apps"
            :title="t('pluginLibrary')"
            :aria-label="t('pluginLibrary')"
            @click="openPluginLibraryFromPopover"
          ><Icon name="grid" :size="16" /></button>
          <div v-else-if="!builtinProWorkspace" ref="pluginToolbarTarget" class="webspeak-plugin-toolbar-host" data-ws-part="voice.plugin-toolbar"></div>
          <button
            type="button"
            class="header-action ws-pane-toggle"
            :title="isVoiceCenterDesktop ? (splitRightCollapsed ? t('expandChatPanel') : t('collapseChatPanel')) : (splitRightCollapsed ? t('expandVoicePanel') : t('collapseVoicePanel'))"
            :aria-label="isVoiceCenterDesktop ? (splitRightCollapsed ? t('expandChatPanel') : t('collapseChatPanel')) : (splitRightCollapsed ? t('expandVoicePanel') : t('collapseVoicePanel'))"
            aria-controls="ws-voice-panel"
            :aria-expanded="!splitRightCollapsed"
            @click="splitSizing.toggleRightCollapsed()"
          ><Icon name="panel-right" :size="17" /></button>
        </div>
        </template>
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.header.after"></div>
      </header>

      <div class="workspace-notices-anchor">
        <div class="workspace-banners">
          <div v-if="screenShareError" class="screen-share-inline-error" data-ws-part="voice.screen-share-error" role="alert">
            <Icon name="info" :size="15" />{{ screenShareErrorText }}
          </div>
          <div v-if="screenShareActive && (screenShareReduced || screenShareMissingAudio)"
            class="screen-share-status" data-ws-part="voice.screen-share-status" role="status">
            <span v-if="screenShareReduced">{{ t("screenShareReduced") }}</span>
            <span v-if="screenShareMissingAudio">{{ t("screenShareMissingAudio") }}</span>
          </div>
          <div
            v-if="favoriteSwitchPending || favoriteSwitchFailed"
            :class="['favorite-switch-banner', { failed: favoriteSwitchFailed }]"
            data-ws-part="voice.favorite-servers.switch-status"
            :data-ws-state="favoriteSwitchFailed ? 'failed' : 'connecting'"
            role="status"
            aria-live="polite"
          >
            <span class="favorite-switch-indicator"><Icon :name="favoriteSwitchFailed ? 'info' : 'server'" :size="17" /></span>
            <span class="favorite-switch-copy">
              <strong>{{ favoriteSwitchFailed ? t('favoriteConnectionFailed', { server: favoriteSwitchLabel }) : t('favoriteSwitching', { server: favoriteSwitchLabel }) }}</strong>
              <small v-if="favoriteSwitchPending">{{ t('connecting') }}</small>
              <small v-else>{{ favoriteSwitchError || t('quickConnectFailed') }}</small>
            </span>
            <button v-if="favoriteSwitchFailed" type="button" @click="leaveVoiceWorkspace">{{ t('back') }}</button>
          </div>
          <div
            v-if="voiceState.reconnecting || voiceState.reconnectFailed"
            :class="['reconnect-banner', { failed: voiceState.reconnectFailed }]"
            data-ws-part="voice.connection-status"
            role="status"
          >
            <div class="reconnect-copy">
              <strong>{{ voiceState.reconnectFailed ? t("reconnectFailed") : t("connectionInterrupted") }}</strong>
              <span v-if="voiceState.reconnecting">{{ t("reconnectingAttempt", { attempt: voiceState.reconnectAttempt }) }}</span>
              <span v-else>{{ localizedMessage(voiceState.error) }}</span>
            </div>
            <div class="reconnect-actions">
              <button v-if="voiceState.reconnectFailed" type="button" class="secondary-button" @click="reconnectMobile">{{ t("reconnectNow") }}</button>
              <button type="button" class="text-button" @click="leaveVoiceWorkspace">{{ t("back") }}</button>
            </div>
          </div>
          <DismissibleNotice
            v-if="voiceState.audioNotice"
            :key="voiceState.audioNoticeCode + voiceState.audioNotice"
            :close-label="t('close')"
            class="reconnect-banner degraded"
            data-ws-part="voice.audio-status"
            role="status"
          >
            <div class="reconnect-copy">
              <strong>{{ t("audioStatus") }}</strong>
              <span>{{ localizedAudioNotice(voiceState.audioNoticeCode, voiceState.audioNotice) }}</span>
            </div>
            <div v-if="voiceState.audioNoticeCode === 'WEBRTC_FAILED'" class="reconnect-actions">
              <button
                type="button"
                class="secondary-button"
                data-action="reconnect-webrtc"
                :disabled="voiceState.webrtcReconnecting"
                @click="reconnectWebRtc"
              >{{ voiceState.webrtcReconnecting ? t("reconnectingWebRtc") : t("reconnectWebRtc") }}</button>
            </div>
          </DismissibleNotice>
          <div v-if="(microphoneUnavailable && !microphoneNoticeDismissed) || visiblePokes.length" class="workspace-notifications">
            <MicrophonePermissionNotice
              v-if="microphoneUnavailable && !microphoneNoticeDismissed"
              :failure="microphonePermissionFailure"
              :target="microphoneGuidanceTarget"
              :retrying="microphonePermissionRetryPending"
              :error-message="voiceState.microphoneError ? localizedMessage(voiceState.microphoneError) : ''"
              :t="t"
              floating
              dismissible
              @retry="handleMicrophoneRetry"
              @dismiss="microphoneNoticeDismissed = true"
            />
            <div
              v-for="poke in visiblePokes"
              :key="poke.id"
              class="poke-banner"
              data-ws-part="voice.poke"
              role="status"
            >
              <Icon name="bell" :size="17" />
              <span><strong>{{ poke.invokerName }}</strong> {{ t("pokedYou") }}<small v-if="poke.message">：{{ poke.message }}</small></span>
              <button type="button" @click="dismissPoke(poke.id)"><Icon name="close" :size="15" /></button>
            </div>
          </div>
        </div>
      </div>

      <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.channel-panel.before"></div>
      <ChannelMemberPanel
        id="ws-channel-panel"
        v-model:query="memberQuery"
        :model="memberControls"
        :filtered-member-channels="filteredMemberChannels"
        :current-channel-id="currentChannel?.id"
        :switching-channel-id="switchingChannelId"
        :mobile-visible="mobileSection === 'channels'"
        :data-ws-mobile-inactive="isMobileViewport && mobileSection !== 'channels' ? 'true' : undefined"
        :is-mobile-viewport="isMobileViewport"
        :volumes="volumes"
        :avatar-style="avatarStyle"
        :avatar-initial="avatarInitial"
        :range-style="rangeStyle"
        :split-layout="true"
        :server-name="currentServerDisplayName"
        :online-count="members.length"
        :t="t"
        @select-channel="selectChannel"
        @volume-input="onVolInput"
      >
        <template #top>
          <div v-if="!isMobileViewport" class="ws-nav-top ws-header-leading">
            <div class="ws-brand">
              <img class="rail-brand" src="/webspeak-icon.jpg" alt="WebSpeak" />
              <strong><span>Web</span>Speak</strong>
            </div>
            <div
              ref="serverRailListRef"
              class="ws-server-strip"
              role="group"
              :aria-label="t('quickServers')"
              data-ws-part="voice.favorite-servers.rail"
              @pointerdown="serverRailSort.onPointerDown"
            >
              <button
                v-for="server in splitHeaderServers"
                :key="server.id"
                type="button"
                :class="['ws-server-current', { active: isQuickServerTarget(server) }]"
                data-ws-part="voice.favorite-servers.server"
                :data-ws-state="isQuickServerTarget(server) ? 'current' : 'idle'"
                :data-ws-server-kind="server.isFavorite ? 'favorite' : 'recent'"
                :data-rail-drag-id="server.id"
                :aria-label="t('switchToServer', { server: server.label })"
                :aria-pressed="isQuickServerTarget(server)"
                :disabled="voiceState.connecting && isQuickServerTarget(server)"
                :aria-disabled="!serverCanSwitch(server)"
                :title="serverCanSwitch(server) ? server.label + '\n' + server.address : t('serverSwitchRestricted')"
                @contextmenu.prevent="openServerRailMenu($event, server)"
                @click.stop="connectQuickServer(server)"
              >
                <span class="ws-server-avatar-top" :style="isQuickServerTarget(server) ? undefined : avatarStyle(server.label)">
                  <img v-if="server.serverIcon" :src="server.serverIcon" alt="" aria-hidden="true" />
                  <template v-else>{{ avatarInitial(server.serverName || server.label) }}</template>
                  <i v-if="isQuickServerTarget(server) && voiceState.connected"></i>
                </span>
              </button>
              <button
                type="button"
                class="ws-server-shortcut"
                data-ws-part="voice.favorite-servers.add"
                :aria-label="t('addFavoriteServer')"
                :title="t('addFavoriteServer')"
                @click.stop="openFavoriteServerDialog"
              ><Icon name="plus" :size="15" /></button>
              <button
                type="button"
                class="ws-server-shortcut"
                data-ws-part="voice.favorite-servers.manage"
                :aria-label="t('railManageTitle')"
                :title="t('railManageTitle')"
                @click.stop="railManageOpen = true"
              ><Icon name="sliders" :size="15" /></button>
            </div>
          </div>
        </template>
        <div class="ws-self-card">
          <div
            class="ws-voice-dock"
            :class="{ 'ws-mic-muted': microphoneMuted || microphoneUnavailable }"
          >
            <div class="ws-audio-profile">
              <span class="ws-dock-avatar" :style="selfMember ? avatarStyle(selfMember.nickname, true, selfMember.avatar) : undefined">
                <MemberAvatarContent v-if="selfMember" :avatar="selfMember.avatar" :initial="avatarInitial(selfMember.nickname)" />
                <template v-else>{{ avatarInitial(nickname || "?") }}</template>
              </span>
              <div class="ws-audio-profile-copy">
                <strong>{{ selfMember?.nickname || nickname }} <span class="ws-you-label">{{ t("you") }}</span></strong>
                <span>{{ selfMicCaption }}</span>
              </div>
              <Icon
                :name="microphoneMuted || microphoneUnavailable ? 'mic-off' : 'activity'"
                :size="16"
                :class="['ws-local-mic-status', { 'ws-muted-icon': microphoneMuted || microphoneUnavailable }]"
              />
            </div>
            <div class="ws-meter" aria-hidden="true">
              <i v-for="bar in 24" :key="bar" :class="meterBarClass(bar)"></i>
            </div>
          </div>
          <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.audio-dock.before"></div>
          <Teleport :to="mobileAudioHostTarget ?? 'body'" :disabled="!isMobileViewport || !mobileAudioHostTarget">
            <div class="ws-control-card">
              <AudioDock
                :model="audioDockState"
                :controls="audioControls"
                :t="t"
                :range-style="rangeStyle"
                :split-layout="true"
                :is-mobile-viewport="isMobileViewport"
                :mobile-mode="mobileSection === 'voice' ? 'dock' : 'mini'"
                :channel-name="currentChannelName"
                :status-text="mobileVoiceMiniStatus"
                :speaking="Boolean(selfMember && isSpeaking(selfMember))"
                :connected="voiceState.connected"
                :mic-level="micLevel"
                @settings="settingsOpen = true"
                @output-mute="toggleOutputMute"
                @leave="leaveVoiceWorkspace"
                @open-voice="selectMobileSection('voice')"
              />
            </div>
          </Teleport>
          <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.audio-dock.after"></div>
        </div>
      </ChannelMemberPanel>
      <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.channel-panel.after"></div>

      <main
        class="workspace ws-split-workspace"
        :data-ws-mobile-inactive="isMobileViewport && mobileSection !== 'chat' ? 'true' : undefined"
        data-ws-part="voice.workspace"
      >
        <div v-if="isMobileViewport" class="ws-workspace-bar">
          <VoiceStageTabs
            v-bind="stageTabProps"
            :tab-title="stageTabTitle"
            @select="selectStage"
            @dblclick-tab="onStageTabDblClick"
            @close="closeStagePlugin"
          />
        </div>

        <div class="ws-split-workspace-body">
          <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.chat.before"></div>
          <Teleport :to="sideChatHost ?? 'body'" :disabled="!isVoiceCenterDesktop || !sideChatHost">
            <ChatPanel
              v-show="isVoiceCenterDesktop || activeStage === 'chat'"
              :model="chat"
              :t="t"
              :current-channel-name="currentChannelName"
              :mobile-hidden="false"
              :split-layout="true"
              :heading-title="splitDesktop ? t('doubleClickSwapPanes') : undefined"
              :self-name="selfMember?.nickname || nickname"
              :server-events="serverEvents"
              :avatar-style="avatarStyle"
              :avatar-initial="avatarInitial"
              :message-avatar="messageAvatar"
              :format-time="formatTime"
              @heading-dblclick="toggleVoiceCenterMode"
            />
          </Teleport>
          <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.chat.after"></div>
          <div ref="centerVoiceHost" v-show="isVoiceCenterDesktop && activeStage === 'voice'" class="ws-center-voice-host"></div>
          <div v-show="activeStage !== (isVoiceCenterDesktop ? 'voice' : 'chat')" class="ws-split-stage-wrap">
            <VoiceStagePanels
              v-bind="stagePanelProps"
              :screen-share-error="screenShareViewing ? screenShareError : ''"
              @plugin-target="stagePluginHost = $event"
              @stop-share="stopScreenShare"
            />
          </div>
        </div>
      </main>

      <aside
        id="ws-voice-panel"
        class="ws-voice-panel voice-section"
        :data-ws-mobile-inactive="isMobileViewport && mobileSection !== 'voice' ? 'true' : undefined"
        data-ws-part="voice.activity"
      >
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.activity.before"></div>
        <div ref="sideChatHost" v-show="isVoiceCenterDesktop" class="ws-side-chat-host"></div>
        <Teleport :to="centerVoiceHost ?? 'body'" :disabled="!isVoiceCenterDesktop || !centerVoiceHost">
          <div v-show="!isVoiceCenterDesktop || activeStage === 'voice'" class="ws-voice-pane-inner">
            <div
              class="ws-voice-heading"
              data-ws-part="voice.activity-heading"
              :title="splitDesktop ? t('doubleClickSwapPanes') : undefined"
              @dblclick="toggleVoiceCenterMode"
            >
              <div class="ws-voice-heading-title">
                <Icon name="activity" :size="17" />
                <h2>{{ t("stageVoice") }}</h2>
              </div>
              <span class="ws-online"><i class="ws-dot"></i>{{ t("onlineShort", { count: currentMembers.length }) }}</span>
            </div>
            <div class="ws-voice-content" @scroll.passive="pinPopoverOpen = false">
              <div class="ws-members-caption">
                <span>{{ t("channelMembers") }}</span>
                <strong>{{ currentChannelName }}</strong>
              </div>
              <VoiceMemberCards
                :compact-panel="true"
                :current-members="splitMembers"
                :is-mobile-viewport="isMobileViewport"
                :show-screen-share="true"
                :volumes="volumes"
                :range-style="rangeStyle"
                :sharing="memberSharingState"
                :controls="screenShareControls"
                :is-speaking="isSpeaking"
                :avatar-style="avatarStyle"
                :avatar-initial="avatarInitial"
                :t="t"
                @member-actions="openMemberActions"
                @show-screen="selectStage('screen')"
                @stop-share="stopScreenShare"
                @volume-input="onVolInput"
              />
              <WhisperControls
                v-if="whisperTargetIds.size"
                :targets="whisperTargets"
                :active="whisperActive"
                :enabled="true"
                :controls="audioControls"
                :t="t"
                @clear="clearWhisperTargets"
              />
              <div class="ws-voice-tools-section">
                <div class="ws-tools-caption">{{ t("voiceQuickTools") }}</div>
                <div class="ws-voice-tools">
                  <div class="ws-screen-share">
                    <button
                      type="button"
                      :disabled="screenShareStarting"
                      @click="screenShareActive ? stopScreenShare() : screenShareControls.startWithSettings()"
                    >
                      <Icon name="monitor" :size="16" />
                      <span>{{ screenShareActive ? t("stopScreenShare") : t("startScreenShare") }}</span>
                    </button>
                    <button
                      type="button"
                      class="ws-icon-button"
                      :title="t('screenShareSettings')"
                      :aria-label="t('screenShareSettings')"
                      :aria-expanded="screenShareSettingsOpen"
                      @click="screenShareSettingsOpen = !screenShareSettingsOpen"
                    ><Icon name="settings" :size="15" /></button>
                  </div>
                  <template v-if="thirdPartyAllowed && voiceState.connected && pluginSession">
                    <div
                      v-for="app in pinnedVoicePanelApps"
                      :key="app.id"
                      class="ws-screen-share ws-pinned-app"
                    >
                      <button
                        type="button"
                        class="ws-app-open"
                        :aria-pressed="isPluginAppOpen(app.id)"
                        :title="app.name"
                        @click="openVoicePanelApp(app.id)"
                      >
                        <PluginAppIcon class="ws-pinned-app-mark" :name="app.name" :src="app.iconDataUrl" />
                        <span>{{ app.name }}</span>
                      </button>
                      <button
                        type="button"
                        class="ws-icon-button ws-pin-control"
                        :title="t('managePinnedApps')"
                        :aria-label="t('managePinnedApps')"
                        :aria-expanded="pinPopoverOpen && pinPopoverAppId === app.id"
                        @click.stop="togglePinPopover($event.currentTarget as HTMLElement, app.id)"
                      ><Icon name="pin" :size="15" /></button>
                    </div>
                    <button
                      v-if="!pinnedVoicePanelApps.length"
                      type="button"
                      class="ws-add-pin"
                      :aria-label="t('managePinnedApps')"
                      :aria-expanded="pinPopoverOpen"
                      @click.stop="togglePinPopover($event.currentTarget as HTMLElement)"
                    >
                      <Icon name="plus" :size="14" />
                      <span>{{ t("pinnedApps") }}</span>
                    </button>
                  </template>
                </div>
              </div>
            </div>
            <div class="ws-voice-connection-host">
              <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.diagnostics.before"></div>
              <Teleport :to="mobileDiagHostTarget ?? 'body'" :disabled="!isMobileViewport || !mobileDiagHostTarget">
                <VoicePerformancePanel
                  class="ws-voice-connection-perf"
                  :model="performance"
                  :screen-share-web-rtc-stats="screenShareWebRtcStats"
                  :is-mobile-viewport="isMobileViewport"
                  :t="t"
                />
              </Teleport>
              <button
                type="button"
                class="ws-voice-connection"
                :class="{ disconnected: !voiceState.connected }"
                :aria-expanded="performancePanelOpen"
                @click.stop="performance.togglePanel()"
              >
                <span class="ws-signal-wrap"><Icon name="signal" :size="19" class="ws-signal" /></span>
                <span class="ws-connection-copy">
                  <strong>{{ voiceState.connected ? t("voiceConnected") : voiceState.reconnecting ? t("connectionInterrupted") : t("connecting") }}</strong>
                  <span>{{ currentChannelName }}</span>
                </span>
                <span class="ws-latency">
                  <strong>{{ performance.stats.value.uplinkRttMs != null ? `${Math.round(performance.stats.value.uplinkRttMs)} ms` : "—" }}</strong>
                  <small>{{ t("voiceLatency") }}</small>
                </span>
              </button>
              <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.diagnostics.after"></div>
            </div>
          </div>
        </Teleport>
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.activity.after"></div>
      </aside>

      <PinnedAppsPopover
        :open="pinPopoverOpen"
        :anchor="pinPopoverAnchor"
        :boundary="workspaceShell"
        :apps="railPluginApps"
        :is-pinned="(app) => railPluginOptionEffectivePinned(app, railPluginLayout)"
        :is-mobile-viewport="isMobileViewport"
        :t="t"
        @close="pinPopoverOpen = false"
        @toggle-pin="setPluginRailPinned"
        @open-library="openPluginLibraryFromPopover"
      />

      <SplitWorkspaceDivider
        v-if="splitDesktop"
        side="left"
        :value="splitSizing.leftWidth.value"
        :min="splitSizing.leftLimits.value.min"
        :max="splitSizing.leftLimits.value.max"
        controls="ws-channel-panel"
        :label="t('resizeChannelPanel')"
        @resize="(w) => splitSizing.resize('left', w)"
        @dragging="splitResizing = $event"
        @change="splitSizing.persist"
        @reset="splitSizing.reset('left')"
      />
      <SplitWorkspaceDivider
        v-if="splitDesktop && !splitRightCollapsed"
        side="right"
        :value="splitSizing.rightWidth.value"
        :min="splitSizing.rightLimits.value.min"
        :max="splitSizing.rightLimits.value.max"
        controls="ws-voice-panel"
        :label="isVoiceCenterDesktop ? t('resizeChatPanel') : t('resizeVoicePanel')"
        @resize="(w) => splitSizing.resize('right', w)"
        @dragging="splitResizing = $event"
        @change="splitSizing.persist"
        @reset="splitSizing.reset('right')"
      />

      <section
        v-if="isMobileViewport"
        class="mobile-more-panel"
        :data-ws-mobile-inactive="mobileSection !== 'more' ? 'true' : undefined"
        data-ws-part="voice.mobile-more"
      >
        <h2 class="ws-mobile-more-sr-heading">{{ t("mobileMore") }}</h2>

        <div class="ws-mobile-group-title">{{ t("mobileAudioGroup") }}</div>
        <div class="ws-mobile-inset-group">
          <button
            type="button"
            class="ws-mobile-row"
            @click="settingsOpen = true"
          >
            <span class="ws-mobile-row-ico"><Icon name="settings" :size="16" /></span>
            <span class="ws-mobile-row-label">{{ t("audioSettings") }}</span>
            <span class="ws-mobile-row-val">{{ mobileNoiseSummary }}</span>
            <Icon name="chevron-right" :size="16" class="ws-mobile-row-chev" />
          </button>
          <button
            type="button"
            class="ws-mobile-row"
            @click.stop="performance.togglePanel()"
          >
            <span class="ws-mobile-row-ico"><Icon name="signal" :size="16" /></span>
            <span class="ws-mobile-row-label">{{ t("mobileDiagnostics") }}</span>
            <span class="ws-mobile-row-val">{{ mobileLatencyLabel }}</span>
            <Icon name="chevron-right" :size="16" class="ws-mobile-row-chev" />
          </button>
          <button
            type="button"
            class="mobile-library-entry ws-mobile-row"
            data-ws-part="voice.mobile-plugin-library"
            :disabled="!pluginLibraryAvailable"
            @click="openMobilePluginLibrary"
          >
            <span class="ws-mobile-row-ico"><Icon name="grid" :size="16" /></span>
            <span class="ws-mobile-row-label">{{ hostChromeCopy[language].library }}</span>
            <small v-if="!pluginLibraryAvailable">{{ hostChromeCopy[language].libraryUnavailable }}</small>
            <small v-else-if="!thirdPartyAllowed">{{ hostChromeCopy[language].libraryAuthorizationRequired }}</small>
            <Icon v-else name="chevron-right" :size="16" class="ws-mobile-row-chev" />
          </button>
        </div>

        <div class="ws-mobile-group-title">{{ t("mobileAppearanceGroup") }}</div>
        <div class="ws-mobile-inset-group">
          <SkinSwitcher
            v-model="activeSkinId"
            class="mobile-skin-switcher"
            :menu-label="t('skinSelector')"
            :options="skinOptions"
            :plugin-library-available="pluginLibraryAvailable"
            @change="onSkinChange"
          />
          <div class="language-menu-row">
            <span class="ws-mobile-row-ico"><Icon name="translate" :size="16" /></span>
            <span class="ws-mobile-row-label">{{ t("languageMenu") }}</span>
            <LanguageSwitcher skin-icon v-model="language" :menu-label="t('languageMenu')" @change="persistLanguage" />
          </div>
        </div>

        <div v-if="!mobileMode || accessMode === 'open'" class="ws-mobile-group-title">{{ t("mobileServerGroup") }}</div>
        <div v-if="!mobileMode || accessMode === 'open'" class="ws-mobile-inset-group">
          <button v-if="!mobileMode" type="button" class="ws-mobile-row" :disabled="!voiceState.connected" @click="doShare">
            <span class="ws-mobile-row-ico"><Icon name="share" :size="16" /></span>
            <span class="ws-mobile-row-label">{{ t('copyInvite') }}</span>
            <Icon name="chevron-right" :size="16" class="ws-mobile-row-chev" />
          </button>
          <button
            v-if="accessMode === 'open'"
            type="button"
            class="ws-mobile-row"
            :class="{ active: isFavorite }"
            data-ws-part="voice.favorite-servers.current-toggle"
            :data-ws-state="isFavorite ? 'saved' : 'unsaved'"
            :aria-pressed="isFavorite"
            @click="toggleFavorite"
          >
            <span class="ws-mobile-row-ico"><Icon name="star" :size="16" /></span>
            <span class="ws-mobile-row-label">{{ t(isFavorite ? 'removeFavorite' : 'saveFavorite') }}</span>
            <Icon name="chevron-right" :size="16" class="ws-mobile-row-chev" />
          </button>
          <a
            v-if="!mobileMode"
            class="mobile-more-link ws-mobile-row"
            data-ws-part="voice.mobile-admin-console"
            href="/admin"
            target="_blank"
            rel="noopener noreferrer"
            :aria-label="t('adminConsoleNewTab')"
          >
            <span class="ws-mobile-row-ico"><Icon name="settings" :size="16" /></span>
            <span class="ws-mobile-row-label">{{ t("adminConsole") }}</span>
            <Icon name="chevron-right" :size="16" class="ws-mobile-row-chev" />
          </a>
        </div>

        <div class="ws-mobile-inset-group ws-mobile-danger-group">
          <button type="button" class="ws-mobile-row danger" @click="leaveVoiceWorkspace">
            <Icon name="door" :size="18" />
            <span>{{ t("exit") }}</span>
          </button>
        </div>
      </section>

      <div ref="mobileDiagHostTarget" class="ws-mobile-diag-host" v-show="isMobileViewport"></div>
      <div ref="mobileAudioHostTarget" class="ws-mobile-audio-host" v-show="isMobileViewport"></div>
      <MobileServerSheet
        v-if="isMobileViewport && mobileServerSheetOpen"
        :favorites="railServersForDisplay"
        :recents="mobileSheetRecents"
        :is-current="isQuickServerTarget"
        :can-switch="serverCanSwitch"
        :connecting="voiceState.connecting"
        :connected="voiceState.connected"
        :access-mode="accessMode"
        :avatar-style="avatarStyle"
        :avatar-initial="avatarInitial"
        :t="t"
        @close="mobileServerSheetOpen = false"
        @select="(server) => { mobileServerSheetOpen = false; connectQuickServer(server); }"
        @toggle-favorite="onMobileServerFavoriteToggle"
        @add-server="mobileServerSheetOpen = false; openFavoriteServerDialog()"
        @manage-rail="mobileServerSheetOpen = false; railManageOpen = true"
      />
      <nav
        class="mobile-nav ws-mobile-nav"
        data-ws-part="voice.mobile-nav"
        :aria-label="t('mobileNavigation')"
      >
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.mobile-nav.before"></div>
        <button
          type="button"
          :class="{ active: mobileSection === 'channels' }"
          :aria-current="mobileSection === 'channels' ? 'page' : undefined"
          @click="selectMobileSection('channels')"
        ><Icon name="server" :size="18" /><span>{{ t("mobileChannels") }}</span></button>
        <button
          type="button"
          :class="{ active: mobileSection === 'chat' }"
          :aria-current="mobileSection === 'chat' ? 'page' : undefined"
          @click="selectMobileSection('chat')"
        ><Icon name="message" :size="18" /><span>{{ t("mobileWorkspace") }}</span></button>
        <button
          type="button"
          :class="{ active: mobileSection === 'voice' }"
          :aria-current="mobileSection === 'voice' ? 'page' : undefined"
          @click="selectMobileSection('voice')"
        ><Icon name="activity" :size="18" /><span v-if="voiceState.connected" class="ws-nav-live-dot" aria-hidden="true"></span><span>{{ t("mobileVoice") }}</span></button>
        <button
          type="button"
          :class="{ active: mobileSection === 'more' }"
          data-ws-mobile-more
          :aria-current="mobileSection === 'more' ? 'page' : undefined"
          @click="selectMobileSection('more')"
        ><Icon name="more" :size="18" /><span>{{ t("mobileMore") }}</span></button>
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.mobile-nav.after"></div>
      </nav>
      <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.workspace.overlay"></div>
    </div>

    <!-- Connected application shell -->
    <div
      v-else-if="showVoiceShell && !skinPluginSurfaceActive && !skinRuntimePluginSurfaceActive"
      ref="workspaceShell"
      :class="['app-shell', `mobile-view-${mobileSection}`]"
      :style="workspaceSizingStyle"
      :data-ws-resizing="workspaceResizing ? 'true' : undefined"
      :data-ws-chat-collapsed="workspaceSizingEnabled && workspaceChatCollapsed ? 'true' : undefined"
      :data-ws-chat-stacked="workspaceSizingEnabled && workspaceChatStacked && !workspaceChatCollapsed ? 'true' : undefined"
      :data-ws-stage-full="workspaceSizingEnabled && workspaceChatStacked && !workspaceChatCollapsed && stageFillsWorkspace ? 'true' : undefined"
      :data-ws-stage-layout="standardStageEnabled ? 'true' : undefined"
      :data-performance-open="performancePanelOpen ? 'true' : 'false'"
      :data-favorite-rail="'true'"
      data-ws-part="voice.shell"
      @click="memberMenu = null"
    >
      <aside
        class="favorite-server-rail"
        data-ws-part="voice.favorite-servers.rail"
        :aria-label="t('quickServers')"
      >
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.server-rail.before"></div>
        <img v-if="builtinWorkspace" class="rail-brand" src="/webspeak-icon.jpg" alt="WebSpeak" />
        <span v-if="builtinWorkspace" class="rail-server-heading" data-ws-part="voice.favorite-servers.rail.heading" :title="t('railServers')">{{ t('railServers') }}</span>
        <div
          ref="serverRailListRef"
          class="favorite-server-rail-list"
          data-ws-part="voice.favorite-servers.rail.list"
          @pointerdown="serverRailSort.onPointerDown"
        >
          <div
            v-for="server in railServersForDisplay"
            :key="server.id"
            :class="['favorite-server-rail-item', { dragging: serverRailSort.draggingId.value === server.id }]"
            data-ws-part="voice.favorite-servers.rail.item"
            :data-ws-state="server.isFavorite ? 'favorite' : 'recent'"
            :data-rail-drag-id="server.id"
            @contextmenu.prevent="openServerRailMenu($event, server)"
          >
            <button
              type="button"
              :class="['favorite-server-button', { active: isQuickServerTarget(server) }]"
              data-ws-part="voice.favorite-servers.server"
              :data-ws-state="isQuickServerTarget(server) ? 'current' : 'idle'"
              :data-ws-server-kind="server.isFavorite ? 'favorite' : 'recent'"
              :aria-label="t('switchToServer', { server: server.label })"
              :aria-pressed="isQuickServerTarget(server)"
              :disabled="voiceState.connecting && isQuickServerTarget(server)"
              :aria-disabled="!serverCanSwitch(server)"
              :title="serverCanSwitch(server) ? server.label + '\n' + server.address : t('serverSwitchRestricted')"
              @click.stop="connectQuickServer(server)"
            >
              <span class="favorite-server-avatar" data-ws-part="voice.favorite-servers.avatar" :style="avatarStyle(server.label)"><img v-if="server.serverIcon" :src="server.serverIcon" alt="" aria-hidden="true" /><template v-else>{{ avatarInitial(server.serverName || server.label) }}</template></span>
              <span class="favorite-server-tooltip" data-ws-part="voice.favorite-servers.tooltip"><strong>{{ server.label }}</strong><small>{{ server.address }}</small></span>
            </button>
            <button
              type="button"
              :class="['favorite-server-toggle', { active: server.isFavorite }]"
              data-ws-part="voice.favorite-servers.favorite-toggle"
              data-rail-no-drag
              :data-ws-state="server.isFavorite ? 'saved' : 'unsaved'"
              :aria-label="server.isFavorite ? t('railRemoveServerFor', { server: server.label }) : t('saveFavoriteForServer', { server: server.label })"
              :title="server.isFavorite ? t('railRemoveFromRail') : t('saveFavorite')"
              :aria-pressed="server.isFavorite"
              @click.stop="server.isFavorite ? unpinRailServer(server.id) : toggleQuickFavorite(server)"
            >
              <Icon name="star" :size="11" />
            </button>
          </div>
        </div>
        <div id="webspeak-plugin-rail" ref="pluginRailTarget" class="webspeak-plugin-rail-host" data-ws-part="voice.plugin-rail"></div>
        <button
          type="button"
          class="favorite-server-add"
          data-ws-part="voice.favorite-servers.add"
          :aria-label="t('addFavoriteServer')"
          :title="t('addFavoriteServer')"
          @click.stop="openFavoriteServerDialog"
        ><Icon name="plus" :size="20" /></button>
        <button
          type="button"
          class="favorite-server-manage"
          data-ws-part="voice.favorite-servers.manage"
          :aria-label="t('railManageTitle')"
          :title="t('railManageTitle')"
          @click.stop="railManageOpen = true"
        ><Icon name="sliders" :size="18" /></button>
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.server-rail.after"></div>
      </aside>

      <nav
        v-if="!isMobileViewport || mobileSection === 'channels'"
        class="favorite-server-strip"
        data-ws-part="voice.favorite-servers.strip"
        :aria-label="t('quickServers')"
      >
        <div
          v-for="server in railServersForDisplay"
          :key="server.id"
          class="favorite-server-strip-item"
          data-ws-part="voice.favorite-servers.strip.item"
          :data-ws-state="server.isFavorite ? 'favorite' : 'recent'"
        ><button
          type="button"
          :class="['favorite-server-strip-button', { active: isQuickServerTarget(server) }]"
          data-ws-part="voice.favorite-servers.strip.server"
          :data-ws-state="isQuickServerTarget(server) ? 'current' : 'idle'"
          :data-ws-server-kind="server.isFavorite ? 'favorite' : 'recent'"
          :aria-label="t('switchToServer', { server: server.label })"
          :aria-pressed="isQuickServerTarget(server)"
          :disabled="voiceState.connecting && isQuickServerTarget(server)"
          :aria-disabled="!serverCanSwitch(server)"
          :title="serverCanSwitch(server) ? server.label : t('serverSwitchRestricted')"
          @click="connectQuickServer(server)"
        ><span class="favorite-server-avatar" data-ws-part="voice.favorite-servers.avatar" :style="avatarStyle(server.label)"><img v-if="server.serverIcon" :src="server.serverIcon" alt="" aria-hidden="true" /><template v-else>{{ avatarInitial(server.serverName || server.label) }}</template></span><span>{{ server.label }}</span></button
          ><button
            type="button"
            :class="['favorite-server-strip-toggle', { active: server.isFavorite }]"
            data-ws-part="voice.favorite-servers.strip.favorite-toggle"
            :data-ws-state="server.isFavorite ? 'saved' : 'unsaved'"
            :aria-label="server.isFavorite ? t('railRemoveServerFor', { server: server.label }) : t('saveFavoriteForServer', { server: server.label })"
            :title="server.isFavorite ? t('railRemoveFromRail') : t('saveFavorite')"
            :aria-pressed="server.isFavorite"
            @click.stop="server.isFavorite ? unpinRailServer(server.id) : toggleQuickFavorite(server)"
          ><Icon name="star" :size="11" /></button
        ></div>
        <button
          type="button"
          class="favorite-server-strip-add"
          data-ws-part="voice.favorite-servers.strip.add"
          :aria-label="t('addFavoriteServer')"
          :title="t('addFavoriteServer')"
          @click="openFavoriteServerDialog"
        ><Icon name="plus" :size="18" /></button>
        <button
          type="button"
          class="favorite-server-strip-manage"
          data-ws-part="voice.favorite-servers.strip.manage"
          :aria-label="t('railManageTitle')"
          :title="t('railManageTitle')"
          @click="railManageOpen = true"
        ><Icon name="sliders" :size="16" /></button>
      </nav>

      <div v-if="isMobileViewport" ref="mobileNoticeAnchor" class="workspace-notices-anchor"></div>

      <main
        class="workspace"
        :data-ws-mobile-inactive="isMobileViewport && mobileSection !== 'voice' && mobileSection !== 'chat' ? 'true' : undefined"
        data-ws-part="voice.workspace"
      >
        <header
          v-if="!isMobileViewport"
          class="workspace-header"
          :class="{ 'stage-header-multiple': standardStageEnabled && stageTabs.length > 1 }"
          data-ws-part="voice.header"
        >
          <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.header.before"></div>
          <VoiceStageTabs
            v-if="standardStageEnabled"
            v-bind="stageTabProps"
            @select="selectStage"
            @close="closeStagePlugin"
          />
          <div
            class="breadcrumbs"
            data-ws-part="voice.breadcrumbs"
            ><span class="mobile-brand">TeamSpeak <em>Web</em></span
            ><span class="crumb-muted">{{ builtinWorkspace ? currentServerDisplayName : t("serverBreadcrumb") }}</span
            ><Icon
              name="chevron-right"
              :size="14"
            /><strong>{{ currentChannelName }}</strong>
            <span v-if="builtinWorkspace && voiceState.connected" class="channel-live">{{ t("connected") }}</span></div
          >
          <div
            class="workspace-actions"
            data-ws-part="voice.header-actions"
          >
            <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.diagnostics.before"></div>
            <VoicePerformancePanel
              :model="performance"
              :screen-share-web-rtc-stats="screenShareWebRtcStats"
              :t="t"
            />
            <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.diagnostics.after"></div>
            <div id="webspeak-plugin-toolbar" ref="pluginToolbarTarget" class="webspeak-plugin-toolbar-host" data-ws-part="voice.plugin-toolbar"></div>
            <button
              v-if="workspaceSizingEnabled && workspaceChatCollapsed"
              type="button"
              class="header-action chat-header-toggle"
              data-ws-part="voice.chat.expand"
              :title="t('expandChatPanel')"
              :aria-label="t('expandChatPanel')"
              aria-expanded="false"
              @click="workspaceSizing.setCollapsed(false)"
              ><Icon
                name="hash"
                :size="18"
            /></button>
            <button
              class="header-action"
              :title="t('copyInvite')"
              @click="doShare"
              ><Icon
                name="share"
                :size="18"
            /></button>
            <button
              v-if="accessMode === 'open'"
              :class="['header-action', 'favorite-current-toggle', { active: isFavorite }]"
              data-ws-part="voice.favorite-servers.current-toggle"
              :data-ws-state="isFavorite ? 'saved' : 'unsaved'"
              :title="t(isFavorite ? 'removeFavorite' : 'saveFavorite')"
              :aria-label="t(isFavorite ? 'removeFavorite' : 'saveFavorite')"
              :aria-pressed="isFavorite"
              @click="toggleFavorite"
            ><Icon name="star" :size="18" /></button>
            <a
              v-if="!mobileMode && !isMobileViewport"
              class="header-action voice-admin-console"
              data-ws-part="voice.admin-console"
              href="/admin"
              target="_blank"
              rel="noopener noreferrer"
              :title="t('adminConsoleNewTab')"
              :aria-label="t('adminConsoleNewTab')"
            ><Icon name="settings" :size="18" /></a>
            <SkinSwitcher
              v-model="activeSkinId"
              class="workspace-skin-switcher"
              :menu-label="t('skinSelector')"
              :options="skinOptions"
              :plugin-library-available="voiceState.connected && Boolean(pluginSession)"
              @change="onSkinChange"
            />
            <LanguageSwitcher skin-icon
              v-model="language"
              class="workspace-language"
              :menu-label="t('languageMenu')"
              @change="persistLanguage"
            />
            <button
              class="disconnect-button"
              :data-ws-mobile-inactive="isMobileViewport ? 'true' : undefined"
              :aria-label="t('exit')"
              @click="leaveVoiceWorkspace"
            ><Icon
                name="door"
                :size="17"
              /><span>{{ t("exit") }}</span></button
            >
          </div>
          <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.header.after"></div>
        </header>

        <VoiceStageTabs
          v-if="isMobileViewport && mobileSection === 'voice' && standardStageEnabled && stageTabs.length > 1"
          class="mobile-stage-tabs"
          v-bind="stageTabProps"
          @select="selectStage"
          @close="closeStagePlugin"
        />

        <!-- On mobile the workspace is hidden on Channels and More. Keep the
             same notices and actions mounted just below the server strip there. -->
        <div class="workspace-notices-anchor">
          <Teleport
            :to="mobileNoticeAnchor ?? 'body'"
            :disabled="!mobileNoticeAnchor || mobileSection === 'voice' || mobileSection === 'chat'"
          >
            <div class="workspace-banners">
              <div
                v-if="favoriteSwitchPending || favoriteSwitchFailed"
                :class="['favorite-switch-banner', { failed: favoriteSwitchFailed }]"
                data-ws-part="voice.favorite-servers.switch-status"
                :data-ws-state="favoriteSwitchFailed ? 'failed' : 'connecting'"
                role="status"
                aria-live="polite"
              >
                <span class="favorite-switch-indicator"><Icon :name="favoriteSwitchFailed ? 'info' : 'server'" :size="17" /></span>
                <span class="favorite-switch-copy">
                  <strong>{{ favoriteSwitchFailed ? t('favoriteConnectionFailed', { server: favoriteSwitchLabel }) : t('favoriteSwitching', { server: favoriteSwitchLabel }) }}</strong>
                  <small v-if="favoriteSwitchPending">{{ t('connecting') }}</small>
                  <small v-else>{{ favoriteSwitchError || t('quickConnectFailed') }}</small>
                </span>
                <button v-if="favoriteSwitchFailed" type="button" @click="leaveVoiceWorkspace">{{ t('back') }}</button>
              </div>

              <div
                v-if="voiceState.reconnecting || voiceState.reconnectFailed"
                :class="['reconnect-banner', { failed: voiceState.reconnectFailed }]"
                data-ws-part="voice.connection-status"
                role="status"
              >
                <div class="reconnect-copy"
                  ><strong>{{
                    voiceState.reconnectFailed ? t("reconnectFailed") : t("connectionInterrupted")
                  }}</strong
                  ><span v-if="voiceState.reconnecting">{{
                    t("reconnectingAttempt", { attempt: voiceState.reconnectAttempt })
                  }}</span
                  ><span v-else>{{ localizedMessage(voiceState.error) }}</span></div
                >
                <div class="reconnect-actions"
                  ><button
                    v-if="voiceState.reconnectFailed"
                    type="button"
                    class="secondary-button"
                    @click="reconnectMobile"
                    >{{ t("reconnectNow") }}</button
                  ><button
                    type="button"
                    class="text-button"
                    @click="leaveVoiceWorkspace"
                    >{{ t("back") }}</button
                  ></div
                >
              </div>
              <DismissibleNotice
                v-if="voiceState.audioNotice"
                :key="voiceState.audioNoticeCode + voiceState.audioNotice"
                :close-label="t('close')"
                class="reconnect-banner degraded"
                data-ws-part="voice.audio-status"
                role="status"
                ><div class="reconnect-copy"
                  ><strong>{{ t("audioStatus") }}</strong
                  ><span>{{
                    localizedAudioNotice(voiceState.audioNoticeCode, voiceState.audioNotice)
                  }}</span></div
                ><div
                  v-if="voiceState.audioNoticeCode === 'WEBRTC_FAILED'"
                  class="reconnect-actions"
                  ><button
                    type="button"
                    class="secondary-button"
                    data-action="reconnect-webrtc"
                    :disabled="voiceState.webrtcReconnecting"
                    @click="reconnectWebRtc"
                    >{{ voiceState.webrtcReconnecting ? t("reconnectingWebRtc") : t("reconnectWebRtc") }}</button
                  ></div
                ></DismissibleNotice
              >
              <div v-if="(microphoneUnavailable && !microphoneNoticeDismissed) || visiblePokes.length" class="workspace-notifications">
                <MicrophonePermissionNotice
                  v-if="microphoneUnavailable && !microphoneNoticeDismissed"
                  :failure="microphonePermissionFailure"
                  :target="microphoneGuidanceTarget"
                  :retrying="microphonePermissionRetryPending"
                  :error-message="voiceState.microphoneError ? localizedMessage(voiceState.microphoneError) : ''"
                  :t="t"
                  floating
                  dismissible
                  @retry="handleMicrophoneRetry"
                  @dismiss="microphoneNoticeDismissed = true"
                />
                <div
                  v-for="poke in visiblePokes"
                  :key="poke.id"
                  class="poke-banner"
                  data-ws-part="voice.poke"
                  role="status"
                  ><Icon
                    name="bell"
                    :size="17" /><span
                    ><strong>{{ poke.invokerName }}</strong> {{ t("pokedYou")
                    }}<small v-if="poke.message">：{{ poke.message }}</small></span
                  ><button
                    type="button"
                    @click="dismissPoke(poke.id)"
                    ><Icon
                      name="close"
                      :size="15" /></button
                ></div>
              </div>
            </div>
          </Teleport>
        </div>

        <div
          class="workspace-scroll"
          data-ws-part="voice.scroll"
        >
          <div
            class="workspace-content"
            data-ws-part="voice.content"
          >
            <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.activity.before"></div>
            <p v-if="screenShareActive && (screenShareReduced || screenShareMissingAudio)" role="status"
              class="screen-share-status" data-ws-part="voice.screen-share-status">
              <span v-if="screenShareReduced">{{ t("screenShareReduced") }}</span>
              <span v-if="screenShareMissingAudio">{{ t("screenShareMissingAudio") }}</span>
            </p>
            <section
              :class="['voice-section', { 'mobile-section-hidden': mobileSection !== 'voice' }]"
              :data-ws-mobile-inactive="isMobileViewport && mobileSection !== 'voice' ? 'true' : undefined"
              data-ws-part="voice.activity"
              :data-ws-stage="standardStageEnabled ? activeStage : undefined"
            >
              <div
                class="voice-activity-artwork"
                data-ws-part="voice.activity.artwork"
                aria-hidden="true"
              ></div>
              <VoiceStagePanels
                v-if="standardStageEnabled"
                v-bind="stagePanelProps"
                @plugin-target="stagePluginHost = $event"
                @stop-share="stopScreenShare"
              >
                <div
                  class="section-heading"
                  data-ws-part="voice.activity-heading"
                  ><div
                    ><span class="section-kicker">{{ t("voiceActivity") }}</span
                    ><h2>{{ t("speakingNow") }}</h2></div
                  ><span class="section-counter">{{
                    t("onlineShort", { count: currentMembers.length })
                  }}</span></div
                >
                <VoiceMemberCards
                  :stage-layout="true"
                  :current-members="currentMembers"
                  :is-mobile-viewport="isMobileViewport"
                  :show-screen-share="true"
                  :sharing="memberSharingState"
                  :controls="screenShareControls"
                  :is-speaking="isSpeaking"
                  :avatar-style="avatarStyle"
                  :avatar-initial="avatarInitial"
                  :t="t"
                  @member-actions="openMemberActions"
                  @show-screen="selectStage('screen')"
                  @stop-share="stopScreenShare"
                />
                <WhisperControls
                  v-if="whisperTargetIds.size"
                  :targets="whisperTargets"
                  :active="whisperActive"
                  :enabled="activeStage === 'voice' && (!isMobileViewport || mobileSection === 'voice')"
                  :controls="audioControls"
                  :t="t"
                  @clear="clearWhisperTargets"
                />
              </VoiceStagePanels>
              <template v-else>
                <div
                  class="section-heading"
                  data-ws-part="voice.activity-heading"
                  ><div
                    ><span class="section-kicker">{{ t("voiceActivity") }}</span
                    ><h2>{{ t("speakingNow") }}</h2></div
                  ><span class="section-counter">{{
                    t("onlineShort", { count: currentMembers.length })
                  }}</span></div
                >
                <div
                  v-if="screenShareError"
                  class="screen-share-inline-error"
                  data-ws-part="voice.screen-share-error"
                  role="status"
                  ><Icon
                    name="info"
                    :size="15"
                  /> <span>{{ screenShareErrorText }}</span></div
                >
                <ScreenSharePlayer
                  v-if="screenShareViewing"
                  :model="screenShareControls"
                  :screen-share-remote-stream="screenShareRemoteStream"
                  :screen-share-remote-volume="screenShareRemoteVolume"
                  :screen-share-error="screenShareError"
                  :leave-screen-share="leaveScreenShare"
                  :avatar-initial="avatarInitial"
                  :t="t"
                />
                <VoiceMemberCards
                  :current-members="currentMembers"
                  :is-mobile-viewport="isMobileViewport"
                  :show-screen-share="true"
                  :sharing="memberSharingState"
                  :controls="screenShareControls"
                  :is-speaking="isSpeaking"
                  :avatar-style="avatarStyle"
                  :avatar-initial="avatarInitial"
                  :t="t"
                  @member-actions="openMemberActions"
                  @stop-share="stopScreenShare"
                />
                <WhisperControls
                  v-if="whisperTargetIds.size"
                  :targets="whisperTargets"
                  :active="whisperActive"
                  :enabled="!isMobileViewport || mobileSection === 'voice'"
                  :controls="audioControls"
                  :t="t"
                  @clear="clearWhisperTargets"
                />
              </template>
              <div v-if="!isMobileViewport || mobileSection === 'voice'" class="mobile-voice-controls" role="toolbar" :aria-label="t('desktopAudioControls')">
                <button
                  type="button"
                  class="mobile-voice-toggle"
                  :class="{ muted: microphoneMuted || microphoneUnavailable }"
                  :aria-label="microphoneUnavailable ? t('microphonePermissionRetryHint') : t('microphone')"
                  :title="microphoneUnavailable ? t('microphonePermissionRetryHint') : microphoneMuted ? t('microphoneMuted') : t('microphoneActive')"
                  :aria-pressed="microphoneUnavailable ? undefined : !microphoneMuted"
                  @click="toggleMicrophone"
                  ><Icon
                    :name="microphoneMuted || microphoneUnavailable ? 'mic-off' : 'mic'"
                    :size="18"
                  /><span>{{ t("microphone") }}</span></button
                >
                <button
                  type="button"
                  class="mobile-voice-toggle"
                  :class="{ muted: outputMuted }"
                  :aria-label="t('speaker')"
                  :title="outputMuted ? t('outputMuted') : t('speaker')"
                  :aria-pressed="!outputMuted"
                  @click="toggleOutputMute"
                  ><Icon :name="outputMuted ? 'volume-off' : 'volume'" :size="18" /><span>{{ t("speaker") }}</span></button
                >
                <button type="button" class="mobile-voice-leave" :aria-label="t('exit')" :title="t('exit')" @click="leaveVoiceWorkspace"><Icon name="door" :size="17" /></button
                >
              </div>
              <Teleport :to="sidebarDockTarget ?? 'body'" :disabled="!sidebarDockActive">
                <div v-if="builtinWorkspace && !isMobileViewport" ref="stageDock" class="stage-dock" :class="{ 'stage-dock-sidebar': sidebarDockActive }">
                  <div v-if="selfMember" class="stage-self">
                    <span :style="{ ...avatarStyle(selfMember.nickname, true, selfMember.avatar), color: 'var(--ws-color-accent)' }"><MemberAvatarContent :avatar="selfMember.avatar" :initial="avatarInitial(selfMember.nickname)" /></span>
                    <div><strong>{{ selfMember.nickname }}</strong>
                      <small>{{ microphoneUnavailable ? t("microphoneUnavailable") : microphoneMuted ? t("microphoneMuted") : isSpeaking(selfMember) ? t("speaking") : t("microphoneActive") }}</small>
                    </div>
                  </div>
                  <button class="stage-leave" type="button" :title="t('exitVoice')" :aria-label="t('exitVoice')" @click="leaveVoiceWorkspace">
                    <Icon name="door" :size="16" /><span>{{ t("exit") }}</span>
                  </button>
                </div>
              </Teleport>
            </section>

            <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.activity.after"></div>
            <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.chat.before"></div>
            <ChatPanel
              :model="chat"
              :t="t"
              :current-channel-name="currentChannelName"
              :mobile-hidden="mobileSection !== 'chat'"
              :collapsible="workspaceSizingEnabled"
              :restorable="workspaceSizingEnabled && workspaceChatStacked"
              :data-ws-mobile-inactive="isMobileViewport && mobileSection !== 'chat' ? 'true' : undefined"
              :server-events="serverEvents"
              :avatar-style="avatarStyle"
              :avatar-initial="avatarInitial"
              :message-avatar="messageAvatar"
              :format-time="formatTime"
              @collapse="workspaceSizing.setCollapsed(true)"
              @restore="workspaceSizing.setStacked(false)"
            />
            <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.chat.after"></div>
            <WorkspaceSplitter v-if="workspaceSizingEnabled" side="chat" :value="workspaceChatWidth"
              :min="workspaceSizing.min" :max="workspaceChatMax"
              :label="t('resizeChatPanel')"
              @resize="workspaceSizing.resize" @dragging="workspaceResizing = $event"
              @change="workspaceSizing.persist" @reset="workspaceSizing.reset" />
          </div>
        </div>
      </main>

      <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.channel-panel.before"></div>
      <ChannelMemberPanel
        v-model:query="memberQuery"
        :model="memberControls"
        :filtered-member-channels="filteredMemberChannels"
        :current-channel-id="currentChannel?.id"
        :switching-channel-id="switchingChannelId"
        :mobile-visible="mobileSection === 'channels'"
        :data-ws-mobile-inactive="isMobileViewport && mobileSection !== 'channels' ? 'true' : undefined"
        :is-mobile-viewport="isMobileViewport"
        :volumes="volumes"
        :avatar-style="avatarStyle"
        :avatar-initial="avatarInitial"
        :range-style="rangeStyle"
        :t="t"
        @select-channel="selectChannel"
        @volume-input="onVolInput"
      >
        <div v-if="builtinWorkspace && wideWorkspace" v-show="sidebarDockActive" ref="sidebarDockTarget" class="stage-sidebar-dock-host"></div>
        <div v-if="isMobileViewport && mobileSection === 'channels'" class="mobile-member-controls" role="toolbar" :aria-label="t('desktopAudioControls')">
          <button type="button" class="mobile-voice-toggle" :class="{ muted: microphoneMuted || microphoneUnavailable }" :aria-label="microphoneUnavailable ? t('microphonePermissionRetryHint') : t('microphone')" :title="microphoneUnavailable ? t('microphonePermissionRetryHint') : microphoneMuted ? t('microphoneMuted') : t('microphoneActive')" :aria-pressed="microphoneUnavailable ? undefined : !microphoneMuted" @click="toggleMicrophone"><Icon :name="microphoneMuted || microphoneUnavailable ? 'mic-off' : 'mic'" :size="20" /><span>{{ t('microphone') }}</span></button>
          <button type="button" class="mobile-voice-toggle" :class="{ muted: outputMuted }" :aria-label="t('speaker')" :title="outputMuted ? t('outputMuted') : t('speaker')" :aria-pressed="!outputMuted" @click="toggleOutputMute"><Icon :name="outputMuted ? 'volume-off' : 'volume'" :size="20" /><span>{{ t('speaker') }}</span></button>
          <button type="button" class="mobile-member-leave" :aria-label="t('exit')" :title="t('exit')" @click="leaveVoiceWorkspace"><Icon name="door" :size="18" /></button>
        </div>
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.audio-dock.before"></div>
        <Teleport :to="stageDock ?? 'body'" :disabled="!stageDock">
          <AudioDock
            v-if="!isMobileViewport"
            :model="audioDockState"
            :controls="audioControls"
            :t="t"
            :range-style="rangeStyle"
            @settings="settingsOpen = true"
            @output-mute="toggleOutputMute"
          />
        </Teleport>
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.audio-dock.after"></div>
      </ChannelMemberPanel>
      <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.channel-panel.after"></div>

      <section
        v-if="isMobileViewport"
        class="mobile-more-panel"
        :data-ws-mobile-inactive="mobileSection !== 'more' ? 'true' : undefined"
        data-ws-part="voice.mobile-more"
      >
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.header.before"></div>
        <h2>{{ t("mobileMore") }}</h2>
        <button
          type="button"
          :class="{ muted: microphoneMuted || microphoneUnavailable }"
          :title="microphoneUnavailable ? t('microphonePermissionRetryHint') : undefined"
          :aria-label="microphoneUnavailable ? t('microphonePermissionRetryHint') : undefined"
          @click="toggleMicrophone"
          ><Icon
            :name="microphoneMuted || microphoneUnavailable ? 'mic-off' : 'mic'"
            :size="18"
          />
          {{ microphoneUnavailable ? t("microphonePermissionRetryHint") : microphoneMuted ? t("unmuteMic") : t("muteMic") }}</button
        >
        <button
          type="button"
          @click="settingsOpen = true"
          ><Icon
            name="settings"
            :size="18"
          />
          {{ t("audioSettings") }}</button
        >
        <button
          type="button"
          class="mobile-library-entry"
          data-ws-part="voice.mobile-plugin-library"
          :disabled="!pluginLibraryAvailable"
          @click="openMobilePluginLibrary"
        >
          <Icon name="grid" :size="18" />
          <span>{{ hostChromeCopy[language].library }}</span>
          <small v-if="!pluginLibraryAvailable">{{ hostChromeCopy[language].libraryUnavailable }}</small>
          <small v-else-if="!thirdPartyAllowed">{{ hostChromeCopy[language].libraryAuthorizationRequired }}</small>
          <Icon v-else name="chevron-right" :size="16" />
        </button>
        <SkinSwitcher
          v-model="activeSkinId"
          class="mobile-skin-switcher"
          :menu-label="t('skinSelector')"
          :options="skinOptions"
          :plugin-library-available="pluginLibraryAvailable"
          @change="onSkinChange"
        />
        <div class="language-menu-row"
          ><Icon name="translate" :size="18" /><span>{{ t("languageMenu") }}</span>
          <LanguageSwitcher skin-icon v-model="language" :menu-label="t('languageMenu')" @change="persistLanguage" />
        </div>
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.diagnostics.before"></div>
        <VoicePerformancePanel
          class="mobile-performance"
          :model="performance"
          :screen-share-web-rtc-stats="screenShareWebRtcStats"
          :t="t"
        />
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.diagnostics.after"></div>
        <button v-if="!mobileMode" type="button" :disabled="!voiceState.connected" @click="doShare">
          <Icon name="share" :size="18" />{{ t('copyInvite') }}
        </button>
        <button
          v-if="accessMode === 'open'"
          type="button"
          :class="{ active: isFavorite }"
          data-ws-part="voice.favorite-servers.current-toggle"
          :data-ws-state="isFavorite ? 'saved' : 'unsaved'"
          :aria-pressed="isFavorite"
          @click="toggleFavorite"
        >
          <Icon name="star" :size="18" />{{ t(isFavorite ? 'removeFavorite' : 'saveFavorite') }}
        </button>
        <a
          v-if="!mobileMode"
          class="mobile-more-link"
          data-ws-part="voice.mobile-admin-console"
          href="/admin"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="t('adminConsoleNewTab')"
        ><Icon name="settings" :size="18" /><span>{{ t("adminConsole") }}</span></a>
        <button
          type="button"
          class="danger"
          @click="leaveVoiceWorkspace"
          ><Icon
            name="door"
            :size="18"
          />
          {{ t("exit") }}</button
        >
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.header.after"></div>
      </section>

      <nav
        class="mobile-nav"
        data-ws-part="voice.mobile-nav"
        :aria-label="t('mobileNavigation')"
      >
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.mobile-nav.before"></div>
        <button
          type="button"
          :class="{ active: mobileSection === 'channels' }"
          :aria-current="mobileSection === 'channels' ? 'page' : undefined"
          @click="selectMobileSection('channels')"
          ><Icon
            name="volume"
            :size="18"
          /><span>{{ t("mobileChannels") }}</span></button
        >
        <button
          type="button"
          :class="{ active: mobileSection === 'chat' }"
          :aria-current="mobileSection === 'chat' ? 'page' : undefined"
          @click="selectMobileSection('chat')"
          ><Icon
            name="message"
            :size="18"
          /><span>{{ t("mobileChat") }}</span></button
        >
        <button
          type="button"
          :class="{ active: mobileSection === 'voice' }"
          :aria-current="mobileSection === 'voice' ? 'page' : undefined"
          @click="selectMobileSection('voice')"
          ><Icon
            name="mic"
            :size="18"
          /><span>{{ t("mobileVoice") }}</span></button
        >
        <button
          type="button"
          :class="{ active: mobileSection === 'more' }"
          data-ws-mobile-more
          :aria-current="mobileSection === 'more' ? 'page' : undefined"
          @click="selectMobileSection('more')"
        ><Icon
            name="more"
            :size="18"
          /><span>{{ t("mobileMore") }}</span></button
        >
        <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.mobile-nav.after"></div>
      </nav>
      <div class="ws-skin-mount-slot" data-ws-skin-mount="voice.workspace.overlay"></div>
    </div>

    <PluginPanel
      ref="pluginPanelRef"
      :stage-target="stagePluginTarget"
      :session-token="pluginSession"
      :gateway-url="pluginVoiceSocket?.url ?? ''"
      :connected="voiceState.connected"
      :language="language"
      :toolbar-target="skinPluginToolbar?.element ?? pluginToolbarTarget"
      :rail-target="mobileWorkspaceNavigation || splitWorkspace ? null : resolvedPluginRailTarget"
      :grouped-rail="builtinWorkspace"
      :presentation="mobileWorkspaceNavigation ? 'dialog' : skinPluginToolbar?.presentation ?? (pluginToolbarTarget ? 'drawer-below' : 'dialog')"
      :hide-toolbar="mobileWorkspaceNavigation || builtinProWorkspace"
      :external-shortcuts="splitWorkspace"
      :plugin-rail-layout="railPluginLayout"
      :is-mobile-viewport="isMobileViewport"
      :on-host-invoke="invokePluginHostCapability"
      @stage="onPluginStage"
      @library-open="onPluginLibraryOpen"
      @apps-change="onPluginRailAppsChange"
      @set-pinned="setPluginRailPinned"
      @reorder-pinned="reorderRailPlugins"
      @open-manage="railManageOpen = true"
    />
    <HostChrome :language="language" :connected="voiceState.connected" :plugin-library-available="voiceState.connected && Boolean(pluginSession)" :built-in-skin="builtinWorkspace || builtinProWorkspace" :skin-launcher-mounted="Boolean(skinPluginToolbar)" :skin-surface-active="skinPluginSurfaceActive || skinRuntimePluginSurfaceActive" :mobile-menu-section="isMobileViewport && showVoiceShell && !skinPluginSurfaceActive && !skinRuntimePluginSurfaceActive ? mobileSection : undefined" />
    <IdentityImportDialog
      v-if="identityImportOpen"
      v-model="identityImportText"
      :busy="identityImportBusy"
      :reading="identityFileReading"
      :error="identityImportError"
      :t="t"
      @close="closeIdentityImport"
      @submit="importIdentity"
      @file="readIdentityFile"
    />

    <ScreenShareSettingsDialog
      v-if="screenShareSettingsOpen"
      :model="screenShareControls"
      :t="t"
      @close="screenShareSettingsOpen = false"
    />

    <component :is="splitWorkspace ? SplitMemberMenu : MemberActionsMenu"
      v-bind="splitWorkspace ? { avatarStyle, avatarInitial, memberChannelName } : {}"
      :model="memberControls"
      :is-mobile-viewport="isMobileViewport"
      :volumes="volumes"
      :whisper-target-ids="whisperTargetIds"
      :range-style="rangeStyle"
      :t="t"
      @private-chat="openPrivateChat"
      @volume-input="onVolInput"
    />

    <WorkspaceInviteDialog v-if="inviteDialogOpen && voiceState.connected" :t="t" :create="createInvite" @close="inviteDialogOpen = false" />

    <!-- Protected channel password modal -->
    <ChannelPasswordDialog
      v-if="channelPasswordDialog.open"
      v-model="channelPasswordDialog.password"
      :busy="channelPasswordDialog.submitting"
      :error="channelPasswordDialog.error"
      :submit-label="skinMessageOverrides.passwordDialogConfirm"
      :t="t"
      @cancel="cancelChannelPassword"
      @submit="submitChannelPassword"
    />

    <!-- TeamSpeak server password modal -->
    <ServerPasswordDialog
      v-if="serverPasswordDialog.open"
      v-model="serverPasswordDialog.password"
      :error-code="serverPasswordDialog.errorCode"
      :submit-label="skinMessageOverrides.passwordDialogConfirm"
      :t="t"
      @cancel="cancelFavoriteServerPassword"
      @submit="submitServerPassword"
    />

    <FavoriteServerDialog
          :open="favoriteServerDialogOpen"
          :busy="favoriteDialogBusy"
          :default-nickname="nickname"
          :t="t"
          @close="favoriteServerDialogOpen = false"
      @submit="submitFavoriteServerDraft"
    />

    <RailManageDialog
      v-if="railManageOpen"
      :favorites="railServersForDisplay"
      :recents="railRecentServersForDisplay"
      :plugins="railPluginApps"
      :plugin-layout="railPluginLayout"
      :customized="railCustomized"
      :mobile="isMobileViewport"
      :can-add-server="accessMode === 'open' && !voiceState.connecting && !serverConfigLoading && identityReady"
      :plugin-library-available="voiceState.connected && Boolean(pluginSession)"
      :t="t"
      @close="railManageOpen = false"
      @add-server="openAddServerFromManager"
      @open-plugin-library="openPluginLibraryFromManager"
      @unpin-server="unpinRailServer"
      @pin-server="pinRailServer"
      @reorder-servers="reorderRailServers"
      @set-plugin-pinned="setPluginRailPinned"
      @reorder-plugins="reorderRailPlugins"
      @reset-defaults="resetRailDefaults"
    />

    <RailActionMenu
      :open="Boolean(serverRailMenu)"
      :title="serverRailMenu?.server.label ?? ''"
      :subtitle="serverRailMenu?.server.address"
      :items="serverRailMenuItems"
      :x="serverRailMenu?.x ?? 0"
      :y="serverRailMenu?.y ?? 0"
      :sheet="isMobileViewport"
      :close-label="t('close')"
      @select="onServerRailMenuSelect"
      @close="serverRailMenu = null"
    />

    <!-- Audio settings modal -->
    <AudioSettingsDialog
      v-if="settingsOpen"
      :model="audioSettingsState"
      :controls="audioControls"
      :microphone-error="voiceState.microphoneError"
      :platform="platformProfile"
      @retry-microphone="handleMicrophoneRetry"
      @update:accompaniment-while-hidden="setAccompanimentWhileHidden"
      :t="t"
      :localized-message="localizedMessage"
      :range-style="rangeStyle"
      @close="settingsOpen = false"
    />

    <div
      v-if="toast"
      class="toast"
      data-ws-part="app.toast"
      :data-ws-state="toastError ? 'error' : undefined"
      :role="toastError ? 'alert' : 'status'"
      ><Icon
        :name="toastError ? 'info' : 'check'"
        :size="16"
      />
      {{ toast }}</div
    >
  </div>
  <SkinLoadRecoveryNotice :error="skinLoadError" :language="language" @use-built-in="switchToBuiltInAfterLoadError" />
  <InstanceAuthorization :language="language" />
</template>

<script setup lang="ts">
import { preferenceStorage } from "../services/preference-storage.js";
import { observeMobileViewport } from "../services/mobile-viewport.js";
import { resolvePluginRailTarget } from "../services/plugin-rail-target.js";
import { computed, h, nextTick, onMounted, onUnmounted, provide, reactive, ref, shallowRef, watch } from "vue";
import Icon from "../components/Icon.vue";
import DismissibleNotice from "../components/web-client/DismissibleNotice.vue";
import MemberAvatarContent from "../components/web-client/MemberAvatarContent.vue";
import { nativeMemberAvatars } from "../services/member-avatar-presentation.js";
import VoiceConnectionStatus from "../components/web-client/VoiceConnectionStatus.vue";
import { useVoiceWorkspace } from "../composables/useVoiceWorkspace.js";
import SkinPluginOutlet from "../components/SkinPluginOutlet.js";
import SkinPluginEditor from "../components/SkinPluginEditor.vue";
import SkinRuntimePluginHost from "../components/SkinRuntimePluginHost.js";
import SkinLoadRecoveryNotice from "../components/SkinLoadRecoveryNotice.vue";
import VoiceMemberCards from "../components/web-client/VoiceMemberCards.vue";
import VoiceStageTabs from "../components/web-client/VoiceStageTabs.vue";
import WorkspaceSplitter from "../components/web-client/WorkspaceSplitter.vue";
import { useWorkspacePanelWidths } from "../composables/useWorkspacePanelWidths.js";
import VoiceStagePanels from "../components/web-client/VoiceStagePanels.vue";
import VoicePerformancePanel from "../components/web-client/VoicePerformancePanel.vue";
import VoiceChannelTree from "../components/web-client/VoiceChannelTree.vue";
import { channelDisplayName, getChannelSpacer } from "../../../src/shared/channel-spacer.js";
import VoiceServerSwitcher from "../components/web-client/VoiceServerSwitcher.vue";
import VoiceServerHeader from "../components/web-client/VoiceServerHeader.vue";
import VoiceServerBanner from "../components/web-client/VoiceServerBanner.vue";
import VisitorCount from "../components/web-client/VisitorCount.vue";
import ScreenShareSettingsDialog from "../components/web-client/ScreenShareSettingsDialog.vue";
import ScreenSharePlayer from "../components/web-client/ScreenSharePlayer.vue";
import AudioDock from "../components/web-client/AudioDock.vue";
import MicrophonePermissionNotice from "../components/web-client/MicrophonePermissionNotice.vue";
import WhisperControls from "../components/web-client/WhisperControls.vue";
import AudioSettingsDialog from "../components/web-client/AudioSettingsDialog.vue";
import ChannelPasswordDialog from "../components/web-client/ChannelPasswordDialog.vue";
import ServerPasswordDialog from "../components/web-client/ServerPasswordDialog.vue";
import ChannelMemberPanel from "../components/web-client/ChannelMemberPanel.vue";
import MemberActionsMenu from "../components/web-client/MemberActionsMenu.vue";
import PinnedAppsPopover from "../components/web-client/PinnedAppsPopover.vue";
import MobileServerSheet from "../components/web-client/MobileServerSheet.vue";
import PluginAppIcon from "../components/web-client/PluginAppIcon.vue";
import CompactJoinForm from "../components/web-client/CompactJoinForm.vue";
import SplitMemberMenu from "../components/web-client/SplitMemberMenu.vue";
import SplitWorkspaceDivider from "../components/web-client/SplitWorkspaceDivider.vue";
import { useSplitWorkspace } from "../composables/useSplitWorkspace.js";
import "../styles/split-workspace.css";
import JoinForm from "../components/web-client/JoinForm.vue";
import ChatPanel from "../components/web-client/ChatPanel.vue";
import WebClientHeader from "../components/web-client/WebClientHeader.vue";
import IdentityImportDialog from "../components/web-client/IdentityImportDialog.vue";
import FavoriteServerDialog, { type FavoriteServerDraft } from "../components/web-client/FavoriteServerDialog.vue";
import RailManageDialog from "../components/web-client/RailManageDialog.vue";
import RailActionMenu, { type RailActionMenuItem } from "../components/web-client/RailActionMenu.vue";
import { useWebClientRailCustomization } from "../composables/useWebClientRailCustomization.js";
import { useRailSortable, type RailMenuPoint } from "../composables/useRailSortable.js";
import { usePublicSkin } from "../composables/usePublicSkin.js";
import { useSkinEditorMode } from "../services/skin-editor-mode.js";
import { REMEMBER_IDENTITY_KEY, useWebClientIdentity } from "../composables/useWebClientIdentity.js";
import LanguageSwitcher from "../components/LanguageSwitcher.vue";
import { bundledSkinLabel } from "../i18n/bundled-skins.js";
import SkinSwitcher, { type SkinOption } from "../components/SkinSwitcher.vue";
import { useWebClientChat } from "../composables/useWebClientChat.js";
import { useWebClientAudioControls } from "../composables/useWebClientAudioControls.js";
import { useWebClientChannels, type TreeChannel } from "../composables/useWebClientChannels.js";
import { useWebClientConnection } from "../composables/useWebClientConnection.js";
import { useWebClientMembers } from "../composables/useWebClientMembers.js";
import PluginPanel from "../components/PluginPanel.vue";
import { pluginTranslations } from "../i18n/plugins.js";
import { hostChromeCopy } from "../i18n/host-chrome.js";
import { openInstanceAuthorization, thirdPartyAllowed } from "../services/instance-authorization.js";
import HostChrome from "../components/HostChrome.vue";
import InstanceAuthorization from '../components/InstanceAuthorization.vue';
import WorkspaceInviteDialog from "../components/web-client/WorkspaceInviteDialog.vue";
import { useVoiceWebSocket, type ChannelMember, type ChatMessage } from "../composables/useVoiceWebSocket.js";
import { useVoiceStage, type StageWindowId, type VoiceStageTab } from "../composables/useVoiceStage.js";
import { useWebClientScreenShare } from "../composables/useWebClientScreenShare.js";
import { useWebClientPerformance } from "../composables/useWebClientPerformance.js";
import { useWebClientI18n } from "../composables/useWebClientI18n.js";
import { useWebClientPublicConfig } from "../composables/useWebClientPublicConfig.js";
import { useWebClientServerHistory } from "../composables/useWebClientServerHistory.js";
import { getInitialLanguage, type Language } from "../i18n/web-client.js";
import { clearLocalData as clearStoredLocalData, isLocalPersistenceAvailable, loadLocalPreferences, removeStoredIdentity, saveLocalPreferences, saveStoredIdentity, type FavoriteServer } from "../services/local-persistence.js";
import { isQuickServerAddressLabel, quickServerTargetKey, quickServerTargetsEqual, type QuickServer } from "../services/quick-servers.js";
import { orderRailPluginOptions, orderRailServers, railPluginOptionEffectivePinned, type RailPluginOption } from "../services/rail-layout.js";
import { requestIdentityProviderLogin as dispatchIdentityProviderLogin } from "../services/identity-provider.js";
import type { InstalledSkin, SkinHomeCopy } from "../services/skin-pack.js";
import { isPublicSkinEnabled } from "../services/skin-catalog.js";
import { BUILTIN_DARK_SKIN, BUILTIN_LIGHT_SKIN, BUILTIN_PRO_DARK_SKIN, BUILTIN_PRO_LIGHT_SKIN, isBuiltInSkinId } from "../services/skin-runtime.js";
import { applyTheme, getStoredTheme, type ThemeMode } from "../services/theme.js";
import { createScreenWakeLockController, getScreenWakeLockApi, type ScreenWakeLockController, type ScreenWakeLockSnapshot } from "../services/screen-wake-lock.js";
import { createMobileAwayController, type MobileAwayController } from "../services/mobile-away.js";
import { resolvePlatform, readPlatformSignals, type PlatformProfile } from "../services/platform-profile.js";
import { createSkinPluginQuickServerProjection, safeSkinServerDisplayName } from "../services/skin-plugin-context.js";
import { resolveSkinMessages } from "../services/skin-content.js";
import { loadSkinPluginAuthoringDocument } from "../services/skin-plugin-authoring.js";
import type { SkinPluginDocument, SkinPluginWidgetOptions } from "../../../src/shared/skin-plugin.js";
import { combineTeamSpeakTarget, isValidTeamSpeakPort, splitTeamSpeakTarget } from "../services/teamspeak-target.js";

// Platform profile shared by the voice composable and the settings UI, so both sides
// agree on desktop vs mobile/shell (external review I3). Declared before the composable
// because the composable receives it as a lazy accessor rather than a frozen value; the
// server's `mobile` flag is folded in below, once the public config has been loaded.
const platformProfile = shallowRef<PlatformProfile>(resolvePlatform(readPlatformSignals()));
const {
  state: voiceState,
  voiceTransport,
  serverInfo: voiceServerInfo,
  sessionEpoch,
  memberConversationKey,
  members,
  channels,
  chatMessages,
  serverEvents,
  channelActivity,
  pokeNotifications,
  microphoneMuted,
  backgroundCallAvailable,
  backgroundCallActive,
  backgroundCallInterrupted,
  noiseSuppressionEnabled,
  noiseSuppressionMode,
  inputVolume,
  microphoneAgc,
  outputVolume,
  outputMuted,
  notificationVolume,
  voxThreshold,
  inputDevices,
  outputDevices,
  selectedInputDeviceId,
  selectedOutputDeviceId,
  outputDeviceSupported,
  audioPermission,
  microphonePermissionState,
  microphonePermissionFailure,
  microphonePermissionRetryPending,
  microphoneGuidanceTarget,
  microphoneReady,
  microphoneUnavailable,
  audioContextState,
  microphoneProcessing,
  identityMaterial,
  micLevel,
  microphoneTestActive,
  testAudioUrl,
  testAudioDryUrl,
  speakingIds,
  volumes,
  whisperTargetIds,
  whisperActive,
  setVolume,
  setInputVolume,
  setMicrophoneAgc,
  setNoiseSuppressionMode,
  setOutputVolume,
  toggleOutputMute,
  setVoxThreshold,
  setNotificationVolume,
  notificationSoundsEnabled,
  setNotificationSoundsEnabled,
  prepareInputDevices,
  refreshAudioDevices,
  setInputDevice,
  setOutputDevice,
  startMicrophoneTest,
  stopMicrophoneTest,
  playNotification,
  preloadChannelSounds,
  connect,
  reconnectNow,
  reconnectWebRtc,
  disconnect,
  switchChannel,
  moveClient,
  sendTextMessage,
  sendServerMessage,
  sendPrivateMessage,
  sendPoke,
  setAway,
  setWhisperTargets,
  setWhisperActive,
  setMicrophoneMuted,
  retryMicrophonePermission,
  primeMicrophonePermission,
  accompanimentActive,
  accompanimentErrorCode,
  accompanimentWhileHidden,
  setAccompanimentWhileHidden,
  screenShareStreams,
  screenShareActive,
  screenSharePreview,
  screenShareStarting,
  screenShareViewing,
  screenShareViewingStreamId,
  screenShareRemoteStream,
  screenShareError,
  screenShareErrorCode,
  screenShareRemoteVolume,
  screenShareWebRtcStats,
  screenShareGateway, screenShareRoute, screenShareCanAssist, screenShareAssisting, setScreenShareAssist,
  screenShareReduced, screenShareMissingAudio,
  startAccompaniment,
  stopAccompaniment,
  startScreenShare,
  stopScreenShare,
  joinScreenShare,
  leaveScreenShare,
  checkSupport,
  clearError,
  pluginSession,
  ws: pluginVoiceSocket,
  createInvite,
  measureVoiceAudioStatus,
  sessionTrace,
} = useVoiceWebSocket({ platform: () => platformProfile.value });
const performance = {
  ...useWebClientPerformance(computed(() => voiceState.connected), measureVoiceAudioStatus, sessionTrace),
  transport: voiceTransport,
};
const { panelOpen: performancePanelOpen } = performance;
const pluginLibraryAvailable = computed(() => voiceState.connected && Boolean(pluginSession.value));

const query = new URLSearchParams(location.search);
const initialChannel = query.get("channel") ?? "";
const inviteToken = ref(query.get("invite") ?? "");
const initialTarget = initialServerTarget();
const nickname = ref(preferenceStorage.getItem("webspeak:nickname") ?? "");
const channel = ref(initialChannel);
const serverHost = ref(initialTarget.address);
const serverPort = ref(initialTarget.port);
const serverPassword = ref("");
const accelerationRelayId = ref("");
const browserError = ref("");
const memberQuery = ref("");
const channelTreeSearchQuery = ref("");
const selectedChannelId = ref("");
const settingsOpen = ref(false);
const favoriteServerDialogOpen = ref(false);
const favoriteDialogBusy = ref(false);
const favoriteSwitchPending = ref(false);
const favoriteSwitchFailed = ref(false);
const favoriteSwitchError = ref("");
const channelPasswordDialog = reactive({ open: false, channelId: "", password: "", error: "", submitting: false });
const serverPasswordDialog = reactive({ open: false, password: "", errorCode: "" });
const qqModalOpen = ref(false);
const qqJoinUrl = "http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475";
const githubRepositoryUrl = "https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak";
const toast = ref("");
const toastError = ref(false);
const localPersistenceAvailable = isLocalPersistenceAvailable();
const identityReady = ref(!localPersistenceAvailable);
const mobileNoticeAnchor = ref<HTMLElement | null>(null);
const mobileSection = ref<"channels" | "chat" | "voice" | "more">("channels");
const isMobileViewport = ref(window.matchMedia("(max-width: 740px)").matches);
const wideWorkspaceQuery = window.matchMedia("(min-width: 981px)");
const wideWorkspace = ref(wideWorkspaceQuery.matches);
const updateWideWorkspace = () => { wideWorkspace.value = wideWorkspaceQuery.matches; };
let mobileAwayController: MobileAwayController | undefined;
const shouldKeepScreenAwake = computed(() => isMobileViewport.value && (voiceState.connected || voiceState.connecting || voiceState.reconnecting));
const screenWakeLockState = ref<ScreenWakeLockSnapshot>({ supported: false, enabled: false, active: false, requesting: false, unavailable: false });
let screenWakeLockController: ScreenWakeLockController | undefined;
const mobileViewport = reactive({ height: window.innerHeight, top: 0, keyboardOpen: false });
let stopViewportObservation: (() => void) | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const language = ref<Language>(getInitialLanguage());
const activeSkin = shallowRef<InstalledSkin | null>(null);
const skinEditorMode = useSkinEditorMode();
const skinPluginDocumentRevision = ref(0);
const emptySkinPluginDocument: SkinPluginDocument = { schemaVersion: 3, components: [] };
const skinPluginDocument = computed<SkinPluginDocument>(() => {
  skinPluginDocumentRevision.value;
  const skin = activeSkin.value;
  if (!skin) return emptySkinPluginDocument;
  return loadSkinPluginAuthoringDocument(skin.id, skin.version) ?? skin.pluginData ?? emptySkinPluginDocument;
});
const pluginToolbarTarget = ref<HTMLElement | null>(null);
const pluginRailTarget = ref<HTMLElement | null>(null);
const pluginPanelRef = ref<InstanceType<typeof PluginPanel> | null>(null);
const stageDock = ref<HTMLElement | null>(null);
const sidebarDockTarget = ref<HTMLElement | null>(null);
const selfMember = computed(() => currentMembers.value.find(member => member.isSelf));
const stagePluginHost = ref<HTMLElement | null>(null);
const skinStagePluginHost = shallowRef<HTMLElement | null>(null);
const skinPluginToolbar = shallowRef<{ element: HTMLElement; presentation: NonNullable<SkinPluginWidgetOptions["pluginPresentation"]> } | null>(null);
const skinPluginRail = shallowRef<{ element: HTMLElement } | null>(null);
// Prefer a skin-provided rail mount. Fall back to the host left favorites
// rail host only while that default shell node is still mounted; placing
// voice.plugin-launcher must not clear the rail by itself.
const resolvedPluginRailTarget = computed(() => resolvePluginRailTarget(
  skinPluginRail.value?.element,
  pluginRailTarget.value,
));
const skinPluginSurfaceActive = ref(false);
const skinRuntimePluginSurfaceActive = ref(false);
const mobileWorkspaceNavigation = computed(() => isMobileViewport.value && !skinPluginSurfaceActive.value && !skinRuntimePluginSurfaceActive.value);
watch([mobileWorkspaceNavigation, mobileSection], ([mobile, section]) => {
  if (mobile && section !== 'more') performancePanelOpen.value = false;
});
watch(activeSkin, () => {
  skinPluginSurfaceActive.value = false;
  skinRuntimePluginSurfaceActive.value = false;
  skinPluginToolbar.value = null;
  skinPluginRail.value = null;
  skinStagePluginHost.value = null;
}, { flush: "sync" });
const skinMessageOverrides = computed(() => resolveSkinMessages(activeSkin.value?.contentData, language.value));
const { t: translate, localizedMessage, localizedAudioNotice, visibleErrorCode } = useWebClientI18n(language);
function t(key: string, variables: Record<string, string | number> = {}) {
  const template = skinMessageOverrides.value[key];
  // WebSpeak's own locale dictionaries are the complete baseline; a skin only
  // replaces non-empty strings it explicitly provides.
  if (template === undefined || !template.trim()) return translate(key, variables);
  return Object.entries(variables).reduce((value, [name, replacement]) => value.replaceAll(`{{${name}}}`, String(replacement)), template);
}
const {
  rememberIdentity, open: identityImportOpen, text: identityImportText, error: identityImportError,
  busy: identityImportBusy, reading: identityFileReading, exporting: identityExportBusy,
  show: openIdentityImport, close: closeIdentityImport, reset: resetIdentityOperations, restore: restoreIdentity,
  readFile: readIdentityFile, submit: importIdentity, exportIdentity,
} = useWebClientIdentity({ identityMaterial, t, showToast });
const {
  favoriteServers,
  recentServers,
  quickServers,
  isFavorite,
  loadSavedServers,
  recordCurrentServer,
  updateCurrentServerIdentity,
  selectLocalServer,
  saveFavoriteServer,
  removeFavoriteServer,
  toggleFavorite,
  toggleQuickServerFavorite,
  clearServerHistory,
} = useWebClientServerHistory({ serverHost, serverPort, nickname, channel, rememberIdentity, identityMaterial, t, showToast });
const {
  accessMode,
  initialized,
  mobileMode,
  siteName,
  appVersion,
  visitorNumber,
  visitorTotal,
  accelerationRelays,
  openTargetPrefillBlocked,
  serverConfigLoading,
  localizedWelcomeText,
  loadPublicConfig,
} = useWebClientPublicConfig({ serverHost, serverPort, accelerationRelayId, language, t });
// Fold the server's `mobile` flag into the same profile the voice path reads. This is
// the one signal the browser cannot supply by itself, and it only exists after the
// public config loads, so the update has to land in the shared ref (external review I3).
watch(mobileMode, () => {
  platformProfile.value = resolvePlatform(readPlatformSignals({ publicConfigMobile: mobileMode.value }));
});
const themeMode = ref<ThemeMode>(getStoredTheme());
applyTheme(themeMode.value);
const publicSkin = usePublicSkin({ activeSkin, themeMode, appVersion: () => appVersion.value });
const { activeSkinId, skinReady, skinLoadError, installedSkins, catalogSkins,
  select: onSkinChange, initialize: initializeSkin, switchToBuiltIn, switchToBuiltInAfterLoadError } = publicSkin;
// Initialize the skin before registering the sizing watcher: watch sources
// are evaluated synchronously even when their callbacks use flush: "post".
const builtinWorkspace = computed(() => activeSkinId.value === BUILTIN_LIGHT_SKIN || activeSkinId.value === BUILTIN_DARK_SKIN);
const builtinProWorkspace = computed(() => activeSkinId.value === BUILTIN_PRO_LIGHT_SKIN || activeSkinId.value === BUILTIN_PRO_DARK_SKIN);
const splitWorkspace = computed(() => (builtinProWorkspace.value || activeSkin.value?.workspace?.layout === "split")
  && !skinPluginSurfaceActive.value && !skinRuntimePluginSurfaceActive.value);
const compactForm = computed(() => builtinProWorkspace.value || activeSkin.value?.workspace?.joinForm === "compact");
const splitDesktop = computed(() => splitWorkspace.value && !isMobileViewport.value);
const splitMembers = computed(() => [...currentMembers.value].sort((a, b) => Number(Boolean(b.isSelf)) - Number(Boolean(a.isSelf))));
provide(nativeMemberAvatars, computed(() => builtinWorkspace.value || splitWorkspace.value));
const workspaceShell = ref<HTMLElement | null>(null);
const mobileAudioHostTarget = ref<HTMLElement | null>(null);
const mobileDiagHostTarget = ref<HTMLElement | null>(null);
const mobileServerSheetOpen = ref(false);
const centerVoiceHost = ref<HTMLElement | null>(null);
const sideChatHost = ref<HTMLElement | null>(null);
const pinPopoverOpen = ref(false);
const pinPopoverAnchor = ref<HTMLElement | null>(null);
const pinPopoverAppId = ref<string | null>(null);
const splitSizing = useSplitWorkspace(workspaceShell, splitDesktop);
const { rightCollapsed: splitRightCollapsed, voiceCenter: workspaceVoiceCenter, style: splitSizingStyle, dragging: splitResizing } = splitSizing;
const isVoiceCenterDesktop = computed(() => splitDesktop.value && workspaceVoiceCenter.value);
watch([splitWorkspace, isMobileViewport], ([split], [wasSplit]) => {
  if (!split && !wasSplit) return;
  mobileServerSheetOpen.value = false;
  pinPopoverOpen.value = false;
  pinPopoverAnchor.value = null;
  memberMenu.value = null;
});
const workspaceSizingEnabled = computed(() => builtinWorkspace.value && wideWorkspace.value);
const workspaceSizing = useWorkspacePanelWidths(workspaceShell, workspaceSizingEnabled);
const { width: workspaceChatWidth, collapsed: workspaceChatCollapsed, stacked: workspaceChatStacked, max: workspaceChatMax, style: workspaceSizingStyle, dragging: workspaceResizing } = workspaceSizing;
const standardStageEnabled = computed(() => builtinWorkspace.value || builtinProWorkspace.value || activeSkin.value?.workspace?.stage === "tabs");
const stagePluginTarget = computed(() => skinPluginSurfaceActive.value || skinRuntimePluginSurfaceActive.value
  ? skinStagePluginHost.value
  : standardStageEnabled.value ? stagePluginHost.value : null);
const { activeStage, stageTabs, pluginStage, selectStage, onPluginStage } = useVoiceStage({
  screenSharePreview, screenShareViewingStreamId, pluginPanelRef,
  chatFirst: computed(() => splitWorkspace.value && !isVoiceCenterDesktop.value),
  pluginIcon: () => (splitWorkspace.value ? "folder" : "grid"),
  t,
  pluginLabel: () => pluginTranslations[language.value].title,
  showVoicePage: () => { if (isMobileViewport.value) mobileSection.value = splitWorkspace.value ? "chat" : "voice"; },
});
function toggleVoiceCenterMode(): void {
  if (!splitDesktop.value) return;
  pinPopoverOpen.value = false;
  pinPopoverAppId.value = null;
  splitSizing.toggleVoiceCenter();
}
function onStageTabDblClick(id: StageWindowId): void {
  if (id === "chat" || id === "voice") toggleVoiceCenterMode();
}
function stageTabTitle(tab: VoiceStageTab): string {
  return splitDesktop.value && (tab.id === "chat" || tab.id === "voice")
    ? `${tab.label} · ${t("doubleClickSwapPanes")}`
    : tab.label;
}
const selfMicCaption = computed(() => {
  if (microphoneUnavailable.value) return t("microphoneUnavailable");
  if (microphoneMuted.value) return t("microphoneMuted");
  if (selfMember.value && isSpeaking(selfMember.value)) return t("speaking");
  return t("autoDetect");
});
function meterBarClass(bar: number): string {
  if (microphoneMuted.value || microphoneUnavailable.value) return "";
  const level = Math.max(0, Math.min(1, micLevel.value));
  const active = Math.round(level * 24);
  if (bar <= active) return "ws-meter-active";
  if (bar <= active + 3 && active > 0) return "ws-meter-trail";
  return "";
}
function togglePinPopover(anchor: HTMLElement, appId: string | null = null): void {
  if (pinPopoverOpen.value && pinPopoverAnchor.value === anchor) {
    pinPopoverOpen.value = false;
    pinPopoverAppId.value = null;
    return;
  }
  memberMenu.value = null;
  pinPopoverAnchor.value = anchor;
  pinPopoverAppId.value = appId;
  pinPopoverOpen.value = true;
}
function openVoicePanelApp(id: string): void {
  pluginPanelRef.value?.toggleApp(id);
}
function isPluginAppOpen(id: string): boolean {
  return Boolean(pluginPanelRef.value?.isAppOpen(id));
}
function openPluginLibraryFromPopover(): void {
  pinPopoverOpen.value = false;
  if (mobileWorkspaceNavigation.value) openMobilePluginLibrary();
  else pluginPanelRef.value?.openLibrary();
}
function memberChannelName(clientId: number): string {
  return memberChannels.value.find((item) => item.members.some((member) => member.id === clientId))?.name ?? currentChannelName.value;
}
const stageFillsWorkspace = computed(() => activeStage.value === "plugin" || activeStage.value === "preview" || activeStage.value === "screen");
// Keep the same audio controls mounted when a plugin takes over the stage or
// the chat stacks below the stage. Custom skins retain their own placement;
// narrow layouts keep their existing dock.
const sidebarDockActive = computed(() => builtinWorkspace.value && wideWorkspace.value && Boolean(sidebarDockTarget.value)
  && (activeStage.value === "plugin" || (workspaceChatStacked.value && !workspaceChatCollapsed.value)));
function closeStagePlugin() {
  pluginPanelRef.value?.close();
}
const skinOptions = computed<SkinOption[]>(() => [
  ...catalogSkins.value.map((skin) => ({
    value: skin.id,
    label: skin.id === BUILTIN_LIGHT_SKIN ? t("skinDay") : skin.id === BUILTIN_DARK_SKIN ? t("skinNight") : skin.id === "community.illusia-voice" ? t("skinIllusia") : bundledSkinLabel(skin.id, language.value) ?? skin.name,
    icon: skin.id === BUILTIN_LIGHT_SKIN || skin.id === BUILTIN_PRO_LIGHT_SKIN ? "sun" : skin.id === BUILTIN_DARK_SKIN || skin.id === BUILTIN_PRO_DARK_SKIN ? "moon" : "compass",
  })),
  ...installedSkins.value.filter((skin) => !catalogSkins.value.some((item) => item.id === skin.id) && isPublicSkinEnabled(skin.id)).map((skin) => ({ value: skin.id, label: skin.name, icon: "compass" })),
]);
const skinHomeCopy = computed<SkinHomeCopy>(() => resolveSkinHomeCopy(activeSkin.value, language.value));
const skinHomeFeatures = computed(() => {
  const defaults = [
    { id: "quality", title: t("highQuality"), description: t("opusAudio"), icon: "waveform", tone: "" },
    { id: "secure", title: t("secureJoin"), description: t("inviteProtected"), icon: "shield", tone: "mint" },
    { id: "realtime", title: t("realtime"), description: t("membersSync"), icon: "users", tone: "sand" },
  ];
  const features = [...defaults];
  const custom = skinHomeCopy.value.features ?? [];
  const icons = ["waveform", "shield", "users"];
  const tones = ["", "mint", "sand"];
  custom.forEach((feature, index) => {
    const base = defaults[index];
    const replacement = {
      id: base?.id ?? `custom-${index}`,
      title: feature.title.trim() || base?.title || "",
      description: feature.description.trim() || base?.description || "",
      icon: base?.icon ?? icons[index % icons.length],
      tone: base?.tone ?? tones[index % tones.length],
    };
    if (base) features[index] = replacement;
    else if (replacement.title && replacement.description) features.push(replacement);
  });
  return features;
});
const audioControls = useWebClientAudioControls({
  settingsOpen,
  microphoneMuted,
  microphoneUnavailable,
  microphonePermissionRetryPending,
  retryMicrophonePermission: handleMicrophoneRetry,
  noiseSuppressionMode,
  inputVolume,
  voxThreshold,
  notificationVolume,
  micLevel,
  microphoneTestActive,
  accompanimentActive,
  accompanimentErrorCode,
  whisperTargetIds,
  prepareInputDevices,
  setInputVolume,
  setMicrophoneAgc,
  setNoiseSuppressionMode,
  setOutputVolume,
  setVoxThreshold,
  setNotificationVolume,
  setNotificationSoundsEnabled,
  setInputDevice,
  setOutputDevice,
  setMicrophoneMuted,
  startMicrophoneTest,
  stopMicrophoneTest,
  startAccompaniment,
  stopAccompaniment,
  setWhisperActive,
  localizedMessage,
  showToast,
  t,
});
function enableScreenWakeLockForSession(): void {
  if (isMobileViewport.value) screenWakeLockController?.enable();
}
function reconnectMobile(): void {
  enableScreenWakeLockForSession();
  reconnectNow(inviteToken.value);
}
const { toggleMicrophone, stopWhisperTalk } = audioControls;
const audioDockState = { microphoneMuted, microphoneUnavailable, inputVolume, outputVolume, outputMuted, noiseSuppressionMode, accompanimentActive, backgroundCallActive };
const audioSettingsState = {
  backgroundCallActive,
  backgroundCallInterrupted,
  inputDevices,
  outputDevices,
  selectedInputDeviceId,
  selectedOutputDeviceId,
  outputDeviceSupported,
  audioPermission,
  microphonePermissionState,
  microphonePermissionFailure,
  microphonePermissionRetryPending,
  microphoneGuidanceTarget,
  microphoneReady,
  microphoneUnavailable,
  audioContextState,
  microphoneProcessing,
  microphoneMuted,
  noiseSuppressionMode,
  inputVolume,
  microphoneAgc,
  outputVolume,
  voxThreshold,
  notificationVolume,
  notificationSoundsEnabled,
  micLevel,
  microphoneTestActive,
  testAudioUrl,
  testAudioDryUrl,
  accompanimentWhileHidden,
};

const microphoneNoticeDismissed = ref(false);
watch(microphonePermissionFailure, () => {
  microphoneNoticeDismissed.value = false;
});
watch(microphoneUnavailable, (unavailable, previous) => {
  // A new session that is still missing the microphone should show the notice again.
  if (unavailable && !previous) microphoneNoticeDismissed.value = false;
});
watch(microphonePermissionRetryPending, (pending, previous) => {
  // A retry started from the mic dock should bring the notice back if it still fails.
  if (previous && !pending && microphoneUnavailable.value) microphoneNoticeDismissed.value = false;
});

function handleMicrophoneRetry(): Promise<boolean> {
  microphoneNoticeDismissed.value = false;
  // retryMicrophonePermission() must run synchronously inside the click so the
  // browser still treats the permission prompt as user-initiated.
  const pending = retryMicrophonePermission();
  void pending.then((ok) => {
    if (!ok && voiceState.connected) showToast(t("microphonePermissionStillBlocked"));
  });
  return pending;
}
// Success toasts belong to the unavailable -> available transition so manual
// retries and site-setting auto-recovery report once, while a normal first
// join (never unavailable) stays quiet.
watch(microphoneUnavailable, (unavailable, previous) => {
  if (!previous || unavailable || !voiceState.connected || !microphoneReady.value) return;
  showToast(t(microphoneMuted.value ? "microphonePermissionRestoredMuted" : "microphonePermissionRestored"));
});


function initialServerTarget() {
  const explicit = query.get("server") ?? query.get("target");
  if (explicit?.trim()) return splitTeamSpeakTarget(explicit);
  const host = (query.get("tsHost") ?? location.hostname).trim();
  return splitTeamSpeakTarget(host, query.get("tsPort")?.trim() || undefined);
}

function persistLanguage() {
  preferenceStorage.setItem("webspeak:language", language.value);
  void saveLocalPreferences({ schemaVersion: 1, language: language.value });
}

const screenShareControls = useWebClientScreenShare({
  streams: screenShareStreams,
  delivery: { screenShareGateway, screenShareRoute, screenShareCanAssist, screenShareAssisting, setScreenShareAssist, screenShareWebRtcStats },
  viewing: screenShareViewing,
  viewingStreamId: screenShareViewingStreamId,
  remoteStream: screenShareRemoteStream,
  remoteVolume: screenShareRemoteVolume,
  error: screenShareError,
  errorCode: screenShareErrorCode,
  startScreenShare,
  joinScreenShare,
  leaveScreenShare,
  nickname,
  avatarStyle,
  memberAvatar: memberAvatarById,
  t,
});
const { settingsOpen: screenShareSettingsOpen, errorText: screenShareErrorText } = screenShareControls;
const memberSharingState = { screenShareActive, screenShareStarting, screenShareViewingStreamId, settingsOpen: screenShareSettingsOpen };
const {
  channelTree,
  currentChannel,
  currentChannelName,
  currentChannelDescription,
  currentMembers,
  memberChannels,
  filteredMemberChannels,
  whisperTargets,
} = useWebClientChannels({
  channels,
  members,
  clientId: computed(() => voiceState.tsClientId),
  selectedChannelId,
  channelName: channel,
  memberQuery,
  whisperTargetIds,
  t,
});
const memberControls = useWebClientMembers({
  channels: memberChannels,
  currentChannel,
  members,
  speakingIds,
  whisperTargetIds,
  moveClient,
  setWhisperTargets,
  sendPoke,
  setAway,
  onManualStatusChange: () => mobileAwayController?.preserveManualStatus(),
  stopWhisperTalk,
  localizedMessage,
  showToast,
  t,
});
const { away, memberMenu, clearWhisperTargets, isSpeaking, openMemberMenu, openMemberActions, setAutomaticAway } = memberControls;
const chat = useWebClientChat({
  messages: chatMessages,
  members,
  currentChannel,
  currentChannelName,
  selectedChannelId,
  clientId: computed(() => voiceState.tsClientId),
  connected: computed(() => voiceState.connected),
  sessionEpoch,
  serverKey: computed(() => combineTeamSpeakTarget(serverHost.value, serverPort.value)),
  isMobileViewport,
  mobileSection,
  closeMemberMenu: () => { memberMenu.value = null; },
  sendTextMessage,
  sendServerMessage,
  sendPrivateMessage,
  notifyPrivateMessage: () => playNotification("private"),
  t,
});
watch(() => mobileViewport.height, () => chat.scrollIfFollowing(), { flush: "post" });
const { tab: chatTab, openPrivateChat: openPrivateConversation } = chat;
function openPrivateChat(clientId: number): void {
  if (splitWorkspace.value) {
    if (isVoiceCenterDesktop.value) splitSizing.setRightCollapsed(false);
    else selectStage("chat");
  } else workspaceSizing.setCollapsed(false);
  openPrivateConversation(clientId);
}
const {
  canJoin,
  currentServerTarget,
  doConnect,
  doDisconnect,
  submitServerPassword,
  cancelServerPassword,
  selectChannel,
  switchingChannelId,
  submitChannelPassword,
  cancelChannelPassword,
  selectChannelById,
} = useWebClientConnection({
  initialized,
  accessMode,
  isConnecting: computed(() => voiceState.connecting),
  isConnected: computed(() => voiceState.connected),
  errorCode: computed(() => voiceState.errorCode),
  nickname,
  channelName: channel,
  serverHost,
  serverPort,
  serverPassword,
  rememberIdentity,
  identityMaterial,
  accelerationRelayId,
  inviteToken,
  selectedChannelId,
  channels: channelTree,
  clientId: computed(() => voiceState.tsClientId),
  channelPasswordDialog,
  serverPasswordDialog,
  chatTab,
  beforeConnect: () => {
    primeMicrophonePermission();
    enableScreenWakeLockForSession();
  },
  connect,
  disconnect,
  switchChannel,
  clearError,
  saveNickname: (value) => {
    preferenceStorage.setItem("webspeak:nickname", value);
    void saveLocalPreferences({ schemaVersion: 1, lastNickname: value });
  },
  showToast,
  localizedMessage,
  t,
});

const railCustomization = useWebClientRailCustomization({
  favoriteServerIds: computed(() => favoriteServers.value.map(server => server.id)),
  targetKey: computed(() => quickServerTargetKey(currentServerTarget())),
});
const railManageOpen = ref(false);
const railPluginApps = shallowRef<RailPluginOption[]>([]);
const railPluginLayout = computed(() => railCustomization.currentPluginLayout.value);
const railCustomized = computed(() => railCustomization.layout.value.serverOrder.length > 0
  || Object.keys(railCustomization.layout.value.pluginLayouts).length > 0);

const voiceWorkspace = useVoiceWorkspace({
  enabled: computed(() => activeSkin.value?.workspace?.apiVersion === 1 && activeSkin.value.workspace.mode === "persistent"),
  connected: computed(() => voiceState.connected),
});
const voiceConnectionBusy = computed(() => voiceState.connecting || voiceState.reconnecting || favoriteSwitchPending.value);
const voiceConnectionError = computed(() => voiceState.error ? localizedMessage(voiceState.error) : favoriteSwitchError.value);
const canRequestVoiceConnection = computed(() => canJoin.value && !serverConfigLoading.value && identityReady.value
  && !voiceState.connected && !voiceConnectionBusy.value);
function requestVoiceConnection(): void {
  if (!canRequestVoiceConnection.value || favoriteServerDialogOpen.value || serverPasswordDialog.open) return;
  beginFavoriteConnection();
}
const showVoiceShell = computed(() => Boolean(
  voiceWorkspace.active.value ||
  voiceState.connected || voiceState.reconnecting || voiceState.reconnectFailed
  || favoriteSwitchPending.value || favoriteSwitchFailed.value,
));
const favoriteSwitchLabel = computed(() => quickServers.value.find((server) =>
  isQuickServerTarget(server),
)?.label ?? currentServerTarget());

function isQuickServerTarget(server: QuickServer): boolean {
  return server.id === currentServerTarget().toLowerCase()
    || quickServerTargetsEqual(server.address, currentServerTarget());
}

function serverCanSwitch(_server: QuickServer): boolean {
  return accessMode.value === "open";
}

const quickServersForDisplay = computed(() => quickServers.value.map((server) => {
  const liveInfo = isQuickServerTarget(server) ? voiceServerInfo.value : null;
  const serverName = liveInfo?.name.trim() || server.serverName;
  const label = serverName && (!server.label.trim() || isQuickServerAddressLabel(server.label, server.address))
    ? serverName
    : server.label;
  return {
    ...server,
    label,
    ...(serverName ? { serverName } : {}),
    serverIcon: liveInfo ? (liveInfo.icon || undefined) : server.serverIcon,
  };
}));

const favoriteServersForDisplay = computed(() => quickServersForDisplay.value.filter(server => server.isFavorite));
const railRecentServersForDisplay = computed(() => quickServersForDisplay.value.filter(server => !server.isFavorite));
const serverRailListRef = ref<HTMLElement | null>(null);
const serverRailMenu = ref<{ server: QuickServer; x: number; y: number } | null>(null);
const serverRailSort = useRailSortable({
  container: serverRailListRef,
  itemSelector: "[data-rail-drag-id]",
  onReorder: ids => railCustomization.setServerOrder(ids),
  onContext: (id, point) => {
    const server = (splitWorkspace.value ? splitHeaderServers.value : favoriteServersForDisplay.value).find(item => item.id === id);
    if (server) openServerRailMenuAt(server, point);
  },
});
const railServersForDisplay = computed(() => serverRailSort.applyPreview(
  orderRailServers(favoriteServersForDisplay.value, railCustomization.serverOrder.value),
));
const splitHeaderServers = computed<QuickServer[]>(() => {
  const favorites = railServersForDisplay.value;
  if (favorites.some(isQuickServerTarget)) return favorites;
  const current = quickServersForDisplay.value.find(isQuickServerTarget);
  if (current) return [current, ...favorites];
  const fallback: QuickServer = {
    id: currentServerTarget().toLowerCase() || "current",
    address: currentServerTarget(),
    label: currentServerDisplayName.value,
    serverName: currentServerDisplayName.value,
    isFavorite: false,
    ...(voiceServerInfo.value?.icon ? { serverIcon: voiceServerInfo.value.icon } : {}),
  };
  return [fallback, ...favorites];
});
const pinnedVoicePanelApps = computed(() => orderRailPluginOptions(railPluginApps.value, railPluginLayout.value));
const mobileCurrentServer = computed<QuickServer | undefined>(() =>
  splitHeaderServers.value.find(isQuickServerTarget) ?? splitHeaderServers.value[0],
);
const mobileSheetRecents = computed<QuickServer[]>(() => {
  const favorites = railServersForDisplay.value;
  const recents = railRecentServersForDisplay.value;
  if (favorites.some(isQuickServerTarget) || recents.some(isQuickServerTarget)) return recents;
  const current = mobileCurrentServer.value;
  return current ? [current, ...recents] : recents;
});
const mobileLatencyLabel = computed(() => {
  if (voiceState.connected) {
    const rtt = performance.stats.value.uplinkRttMs;
    return rtt != null ? `${Math.round(rtt)} ms` : t("voiceConnected");
  }
  return voiceState.reconnecting ? t("connectionInterrupted") : t("connecting");
});
const mobileVoiceMiniStatus = computed(() => {
  if (voiceState.reconnecting) return t("connectionInterrupted");
  if (!voiceState.connected) return t("connecting");
  if (microphoneUnavailable.value) return t("microphoneUnavailable");
  if (microphoneMuted.value) return t("microphoneMuted");
  if (accompanimentActive.value) return t("accompanimentActive");
  const rtt = performance.stats.value.uplinkRttMs;
  return rtt != null ? `${t("voiceConnected")} · ${Math.round(rtt)} ms` : t("voiceConnected");
});
const mobileNoiseSummary = computed(() => {
  const mode = backgroundCallActive.value && noiseSuppressionMode.value !== "off" ? "browser" : noiseSuppressionMode.value;
  if (mode === "off") return t("noiseSuppressionOff");
  if (mode === "rnnoise") return t("noiseSuppressionLightShort");
  if (mode === "gtcrn") return t("noiseSuppressionStrongShort");
  return t("noiseSuppressionStandardShort");
});
const mobileChatHeader = computed(() => {
  if (activeStage.value === "screen") return { icon: "monitor", title: t("watchScreenShare"), subtitle: currentChannelName.value };
  if (activeStage.value === "preview") return { icon: "monitor", title: t("sharingScreen"), subtitle: currentChannelName.value };
  if (activeStage.value === "plugin") return { icon: "grid", title: pluginStage.value.title || t("openPluginLibrary"), subtitle: currentServerDisplayName.value };
  if (chatTab.value === "server") return { icon: "server", title: t("serverChat"), subtitle: currentServerDisplayName.value };
  if (chatTab.value === "events") return { icon: "bell", title: t("eventLog"), subtitle: t("eventCount", { count: serverEvents.length }) };
  if (chatTab.value === "private") {
    const activeConv = chat.conversations.value.find(c => c.key === chat.privateConversationKey.value);
    return { icon: "message", title: activeConv?.name || t("privateMessage"), subtitle: t("privateMessage") };
  }
  return { icon: "hash", title: currentChannelName.value, subtitle: t("membersOnlineCount", { count: currentMembers.value.length }) };
});
function onMobileServerFavoriteToggle(server: QuickServer): void {
  if (server.isFavorite) unpinRailServer(server.id);
  else toggleQuickFavorite(server);
}
const serverRailMenuItems = computed<RailActionMenuItem[]>(() => {
  if (!serverRailMenu.value) return [];
  const items: RailActionMenuItem[] = [];
  if (!splitWorkspace.value || serverRailMenu.value.server.isFavorite) {
    items.push({ id: "unpin", label: t("railRemoveFromRail"), icon: "star" });
  } else if (accessMode.value === "open" && isQuickServerTarget(serverRailMenu.value.server)) {
    items.push({ id: "pin", label: t("saveFavorite"), icon: "star" });
  }
  items.push({ id: "manage", label: t("railManageTitle"), icon: "sliders" });
  return items;
});

function connectQuickServer(server: QuickServer): void {
  if (serverConfigLoading.value || !identityReady.value) return;
  if ((voiceState.connecting || voiceState.connected) && isQuickServerTarget(server)) return;
  if (accessMode.value !== "open") {
    showToast(t("serverSwitchRestricted"));
    return;
  }
  // A slow TeamSpeak handshake can leave the previous attempt pending for a
  // long time. Stop its ticket request/socket before starting the new target.
  if (voiceState.connecting) doDisconnect(false);
  const target = splitTeamSpeakTarget(server.address);
  serverHost.value = target.address;
  serverPort.value = target.port;
  nickname.value = server.nickname?.trim() || nickname.value.trim();
  channel.value = server.lastChannelHint?.name ?? "";
  serverPassword.value = "";
  accelerationRelayId.value = "";
  inviteToken.value = "";
  selectedChannelId.value = "";
  serverPasswordDialog.open = false;
  serverPasswordDialog.password = "";
  serverPasswordDialog.errorCode = "";
  favoriteServerDialogOpen.value = false;
  beginFavoriteConnection();
}

function beginFavoriteConnection(): void {
  favoriteSwitchPending.value = true;
  favoriteSwitchFailed.value = false;
  favoriteSwitchError.value = "";
  if (!canJoin.value) {
    failFavoriteConnection(t("quickConnectFailed"));
    return;
  }
  doConnect();
}

function failFavoriteConnection(message: string): void {
  favoriteSwitchPending.value = false;
  favoriteSwitchFailed.value = true;
  favoriteSwitchError.value = message;
}

function cancelFavoriteServerPassword(): void {
  cancelServerPassword();
  if (favoriteSwitchPending.value) failFavoriteConnection(t("quickConnectFailed"));
}

function leaveVoiceWorkspace(): void {
  favoriteSwitchPending.value = false;
  favoriteSwitchFailed.value = false;
  favoriteSwitchError.value = "";
  doDisconnect();
}

function toggleQuickFavorite(server: QuickServer): void {
  void toggleQuickServerFavorite(server);
}

async function unpinRailServer(id: string): Promise<void> {
  try {
    await removeFavoriteServer(id);
    railCustomization.forgetServer(id);
    showToast(t("railServerRemovedToast"));
  } catch {
    showToast(t("railUpdateError"));
  }
}

async function pinRailServer(server: QuickServer): Promise<void> {
  try {
    await saveFavoriteServer(server.address, server.label, server.nickname ?? "", server.lastChannelHint?.name ?? "");
    showToast(t("railPinnedToast"));
  } catch {
    showToast(t("railUpdateError"));
  }
}

function reorderRailServers(ids: string[]): void {
  railCustomization.setServerOrder(ids);
}

function onPluginRailAppsChange(apps: RailPluginOption[]): void {
  railPluginApps.value = apps;
}

function setPluginRailPinned(id: string, pinned: boolean): void {
  const previous = railCustomization.layout.value;
  railCustomization.setPluginPinned(id, pinned);
  if (railCustomization.layout.value === previous) return;
  showToast(t(pinned ? "railPinnedToast" : "railPluginUnpinnedToast"));
}

function reorderRailPlugins(ids: string[]): void {
  railCustomization.setPluginOrder(ids);
}

function resetRailDefaults(): void {
  railCustomization.resetDefaults();
  showToast(t("railResetDoneToast"));
}

function openAddServerFromManager(): void {
  railManageOpen.value = false;
  void nextTick(() => openFavoriteServerDialog());
}

function openPluginLibraryFromManager(): void {
  railManageOpen.value = false;
  void nextTick(() => {
    if (mobileWorkspaceNavigation.value) openMobilePluginLibrary();
    else pluginPanelRef.value?.openLibrary();
  });
}

function openMobilePluginLibrary(): void {
  if (!pluginLibraryAvailable.value) return;
  if (!thirdPartyAllowed.value) {
    openInstanceAuthorization();
    return;
  }
  pluginPanelRef.value?.openLibrary();
}

function onPluginLibraryOpen(): void {
  if (mobileWorkspaceNavigation.value && stagePluginTarget.value) selectMobileSection(splitWorkspace.value ? 'chat' : 'voice');
}

function openServerRailMenu(event: MouseEvent, server: QuickServer): void {
  if (serverRailMenu.value?.server.id === server.id) return;
  const element = event.currentTarget instanceof HTMLElement ? event.currentTarget : event.target instanceof HTMLElement ? event.target : null;
  const rect = element?.getBoundingClientRect();
  const x = event.clientX || (rect ? rect.left + rect.width / 2 : 24);
  const y = event.clientY || (rect ? rect.top + rect.height / 2 : innerHeight - 24);
  openServerRailMenuAt(server, { clientX: x, clientY: y });
}

function openServerRailMenuAt(server: QuickServer, point: RailMenuPoint): void {
  if (serverRailMenu.value?.server.id === server.id) return;
  serverRailMenu.value = { server, x: Math.round(point.clientX), y: Math.round(point.clientY) };
}

function onServerRailMenuSelect(action: string): void {
  const server = serverRailMenu.value?.server;
  serverRailMenu.value = null;
  if (!server) return;
  if (action === "unpin") void unpinRailServer(server.id);
  else if (action === "pin" && isQuickServerTarget(server)) void toggleFavorite();
  else if (action === "manage") railManageOpen.value = true;
}

watch(showVoiceShell, visible => {
  if (!visible) {
    railManageOpen.value = false;
    serverRailMenu.value = null;
  }
});

function openFavoriteServerDialog(): void {
  if (accessMode.value !== "open") {
    showToast(t("serverFeatureAdminDisabled"));
    return;
  }
  if (!showVoiceShell.value || serverConfigLoading.value || !identityReady.value || voiceState.connecting || favoriteDialogBusy.value) return;
  favoriteServerDialogOpen.value = true;
}

async function submitFavoriteServerDraft(draft: FavoriteServerDraft): Promise<void> {
  if (favoriteDialogBusy.value || serverConfigLoading.value || !identityReady.value || voiceState.connecting || accessMode.value !== "open") return;
  const port = draft.port;
  if (!draft.address || !draft.nickname || !isValidTeamSpeakPort(port)) {
    showToast(t("quickConnectFailed"));
    return;
  }

  const parsed = splitTeamSpeakTarget(draft.address, port || undefined);
  serverHost.value = parsed.address;
  serverPort.value = parsed.port;
  nickname.value = draft.nickname;
  channel.value = draft.channel;
  serverPassword.value = "";
  accelerationRelayId.value = "";
  inviteToken.value = "";
  selectedChannelId.value = "";
  serverPasswordDialog.open = false;
  serverPasswordDialog.password = "";
  serverPasswordDialog.errorCode = "";

  favoriteDialogBusy.value = true;
  try {
    const target = currentServerTarget();
    await saveFavoriteServer(target, draft.label || target, nickname.value, channel.value);
    favoriteServerDialogOpen.value = false;
    beginFavoriteConnection();
  } finally {
    favoriteDialogBusy.value = false;
  }
}

const visiblePokes = computed(() => pokeNotifications.slice(-3));

const skinPluginQuickServers = createSkinPluginQuickServerProjection();
const skinPluginQuickList = computed(() => skinPluginQuickServers.project(
  quickServersForDisplay.value,
  isQuickServerTarget,
  accessMode.value !== "open",
  t("serverSwitchRestricted"),
));
const currentServerDisplayName = computed(() => {
  // The skin/plugin projection deliberately hides names that look like an
  // address. The host's own server header should still show TeamSpeak's
  // configured public server name instead of a synthetic "Recent N" label.
  const liveName = cleanServerDisplayName(voiceServerInfo.value?.name);
  if (liveName) return liveName;
  const savedCurrent = quickServers.value.find(isQuickServerTarget);
  const savedName = cleanServerDisplayName(savedCurrent?.serverName);
  const savedLabel = savedCurrent?.label.trim() ?? "";
  return savedName || (savedCurrent && savedLabel && !isQuickServerAddressLabel(savedLabel, savedCurrent.address) ? savedLabel : "TeamSpeak");
});
const currentServerPluginLabel = computed(() => {
  const target = currentServerTarget();
  const liveName = safeSkinServerDisplayName(voiceServerInfo.value?.name ?? "", target);
  if (liveName) return liveName;
  const savedCurrent = quickServers.value.find(isQuickServerTarget);
  const savedName = savedCurrent ? safeSkinServerDisplayName(savedCurrent.serverName ?? "", savedCurrent.address) : "";
  return savedName || skinPluginQuickList.value.find((server) => server.current)?.label || "TeamSpeak";
});

function cleanServerDisplayName(value: string | undefined): string {
  return value?.trim().replace(/\u0000/g, "").slice(0, 160) ?? "";
}
const skinPluginFavorites = computed(() => skinPluginQuickList.value
  .filter((server) => server.favorite)
  .map(({ favorite: _favorite, ...server }) => server));
const skinPluginMembers = computed(() => memberChannels.value.flatMap((item) => item.members.map((member) => {
  const screenShare = screenShareControls.streamForMember(member);
  return {
    id: String(member.id),
    name: member.nickname,
    avatarInitial: Array.from(member.nickname.trim())[0] ?? "?",
    channelId: item.id,
    status: member.away ? "away" : member.inputMuted ? "muted" : speakingIds.has(member.id) ? "speaking" : "online",
    speaking: speakingIds.has(member.id),
    self: member.id === voiceState.tsClientId,
    screenSharing: Boolean(screenShare),
    ...(screenShare ? { screenShareStreamId: screenShare.streamId } : {}),
  };
})));

const skinPluginContext = computed(() => ({
  skin: {
    locale: language.value,
    messages: skinMessageOverrides.value,
  },
  session: {
    status: {
      connected: voiceState.connected,
      connecting: voiceState.connecting,
      connectionState: voiceState.connected ? "connected" : voiceState.connecting || voiceState.reconnecting ? "connecting" : "disconnected",
      channelId: currentChannel.value?.id ?? "",
      channelName: currentChannelName.value,
      userName: nickname.value,
      serverLabel: currentServerPluginLabel.value,
    },
    channels: channelTree.value.map((item) => {
      const members = skinPluginMembers.value.filter((member) => member.channelId === item.id);
      const spacer = getChannelSpacer(item);
      return {
        id: item.id,
        name: item.name,
        displayName: channelDisplayName(item),
        isSpacer: Boolean(spacer),
        spacerAlignment: spacer?.alignment ?? "",
        spacerStyle: spacer?.style ?? "",
        parentId: item.parentID,
        depth: item.depth,
        memberCount: item.members.length,
        memberCountLabel: String(item.members.length).padStart(2, "0"),
        ...(typeof item.maxClients === "number" && typeof item.maxClientsLimited === "boolean"
          ? { maxClients: item.maxClients, maxClientsLimited: item.maxClientsLimited }
          : {}),
        current: item.id === currentChannel.value?.id,
        members,
      };
    }),
    members: skinPluginMembers.value,
  },
  favorites: { items: skinPluginFavorites.value },
  servers: { quickList: skinPluginQuickList.value },
  chat: {
    status: {
      panelOpen: chat.panelOpen.value,
      tab: chat.tab.value,
      tabLabel: chat.tabLabel.value,
    },
    messages: chat.visibleMessages.value.filter((message) => message.scope === "channel").map((message) => ({
      id: message.id,
      author: message.invokerName,
      text: message.message,
      time: new Date(message.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      kind: message.isSelf ? "self" : "message",
      channelId: message.targetId ?? currentChannel.value?.id ?? "",
    })),
  },
  audio: {
    status: {
      microphoneMuted: microphoneMuted.value,
      outputMuted: outputMuted.value,
      noiseSuppressionEnabled: noiseSuppressionEnabled.value,
      accompanimentActive: accompanimentActive.value,
    },
  },
  whisper: {
    status: {
      active: whisperActive.value,
      targetCount: whisperTargetIds.size,
    },
  },
  screenShare: {
    status: {
      active: screenShareActive.value,
      starting: screenShareStarting.value,
      viewing: screenShareViewing.value,
    },
    streams: screenShareStreams.map((stream) => ({
      streamId: stream.streamId,
      source: stream.source,
      ownerClientId: stream.ownerClientId ?? 0,
      ownerNickname: stream.ownerNickname,
      name: stream.name,
      audio: stream.audio,
      viewerCount: stream.viewerCount,
    })),
  },
}));

const readSkinRuntimeSessionStatus = (_signal: AbortSignal) => ({
  connected: voiceState.connected,
  channelName: voiceState.connected ? currentChannelName.value : null,
  memberCount: skinPluginMembers.value.length,
});

function switchQuickServerByOpaqueId(quickServerId: string): void {
  if (accessMode.value !== "open") {
    showToast(t("serverSwitchRestricted"));
    return;
  }
  const target = skinPluginQuickServers.resolve(quickServerId);
  if (target && quickServers.value.some((server) => server.id === target.id)) connectQuickServer(target);
}

const skinPluginActions = {
  "voice.joinChannel": (args: Record<string, string | number | boolean>) => {
    if (!voiceState.connected || typeof args.channelId !== "string") return;
    const target = channelTree.value.find((item) => item.id === args.channelId);
    if (target && target.id !== currentChannel.value?.id) selectChannel(target);
  },
  "favorites.switch": (args: Record<string, string | number | boolean>) => {
    if (accessMode.value !== "open" || typeof args.favoriteId !== "string") return;
    const target = skinPluginQuickServers.resolve(args.favoriteId);
    if (target?.isFavorite && quickServers.value.some((server) => server.id === target.id && server.isFavorite)) connectQuickServer(target);
  },
  "quickServers.switch": (args: Record<string, string | number | boolean>) => {
    if (typeof args.quickServerId !== "string") return;
    switchQuickServerByOpaqueId(args.quickServerId);
  },
  "chat.sendMessage": (args: Record<string, string | number | boolean>) => {
    if (!voiceState.connected || typeof args.text !== "string" || !currentChannel.value?.id) return;
    const text = args.text.trim();
    if (!text || text.length > 1000 || text.includes("\u0000")) return;
    void sendTextMessage(text, currentChannel.value.id);
  },
  "session.copyInviteLink": () => doShare(),
  "chat.togglePanel": () => chat.togglePanel(),
  "voice.toggleMicrophone": () => { if (voiceState.connected) toggleMicrophone(); },
  "voice.toggleOutputMute": () => { if (voiceState.connected) toggleOutputMute(); },
  "audio.openSettings": () => { settingsOpen.value = true; },
  "audio.toggleNoiseSuppression": () => { if (voiceState.connected) audioControls.toggleNoiseSuppression(); },
  "audio.toggleAccompaniment": () => { if (voiceState.connected) void audioControls.toggleAccompaniment(); },
  "voice.setOutputVolume": (args: Record<string, string | number | boolean>) => {
    if (!voiceState.connected) return;
    const volume = typeof args.volume === "number" ? args.volume
      : typeof args.volume === "string" && args.volume.trim() ? Number(args.volume) : Number.NaN;
    if (!Number.isFinite(volume)) return;
    setOutputVolume(Math.max(0, Math.min(1, volume)));
  },
  "member.setVolume": (args: Record<string, string | number | boolean>) => {
    if (!voiceState.connected || typeof args.memberId !== "string") return;
    const member = skinPluginMembers.value.find((item) => item.id === args.memberId);
    if (!member || member.self) return;
    const volume = typeof args.volume === "number" ? args.volume
      : typeof args.volume === "string" && args.volume.trim() ? Number(args.volume) : Number.NaN;
    if (!Number.isFinite(volume)) return;
    const clientId = Number(member.id);
    if (!Number.isInteger(clientId) || clientId <= 0) return;
    setVolume(clientId, Math.max(0, Math.min(1, volume)));
  },
  "voice.connect": () => requestVoiceConnection(),
  "voice.disconnect": () => { if (voiceState.connected || voiceState.connecting || favoriteSwitchPending.value) leaveVoiceWorkspace(); },
  "voice.setAway": (args: Record<string, string | number | boolean>) => {
    if (!voiceState.connected || typeof args.away !== "boolean") return;
    const message = typeof args.message === "string" ? args.message.slice(0, 200) : "";
    setAway(args.away, message);
  },
  "voice.setWhisperActive": (args: Record<string, string | number | boolean>) => {
    if (!voiceState.connected || typeof args.active !== "boolean") return;
    setWhisperActive(args.active);
  },
  "voice.startScreenShare": () => {
    if (voiceState.connected && !screenShareActive.value && !screenShareStarting.value) void screenShareControls.startWithSettings();
  },
  "voice.stopScreenShare": () => { if (screenShareActive.value) stopScreenShare(); },
  "voice.joinScreenShare": (args: Record<string, string | number | boolean>) => {
    if (!voiceState.connected || typeof args.streamId !== "string") return;
    if (screenShareStreams.some((stream) => stream.streamId === args.streamId)) joinScreenShare(args.streamId);
  },
  "voice.leaveScreenShare": () => { if (screenShareViewing.value) leaveScreenShare(); },
  "ui.showToast": (args: Record<string, string | number | boolean>) => {
    if (typeof args.message !== "string" || !args.message.trim()) return;
    showToast(args.message.replace(/\s+/g, " ").trim().slice(0, 200));
  },
  "diagnostics.exportTrace": () => { performance.exportTrace(); },
};

async function invokePluginHostCapability(
  capability: string,
  args: Record<string, string | number | boolean>,
): Promise<unknown> {
  if (capability === "host.audio.read") {
    return {
      connected: voiceState.connected,
      microphoneMuted: microphoneMuted.value,
      outputMuted: outputMuted.value,
    };
  }
  if (capability === "host.audio.control") {
    if (!voiceState.connected) throw new Error("PLUGIN_VOICE_NOT_CONNECTED");
    if (args.action === "toggleMicrophone") toggleMicrophone();
    else if (args.action === "toggleOutputMute") toggleOutputMute();
    else if (args.action === "openSettings") settingsOpen.value = true;
    return { accepted: true };
  }
  if (capability === "host.chat.send") {
    if (!voiceState.connected || !currentChannel.value?.id) throw new Error("PLUGIN_CHANNEL_UNAVAILABLE");
    const text = typeof args.text === "string" ? args.text.trim() : "";
    if (!text || text.length > 1000 || text.includes("\u0000")) throw new Error("PLUGIN_RPC_ARGS_INVALID");
    await sendTextMessage(text, currentChannel.value.id);
    return { accepted: true };
  }
  if (capability === "host.session.read") {
    return {
      connected: voiceState.connected,
      channelId: voiceState.connected ? (currentChannel.value?.id ?? null) : null,
    };
  }
  throw new Error("PLUGIN_CAPABILITY_DENIED");
}

const homeConnectionStatus = computed(() => {
  if (voiceState.connecting) return t("connecting");
  if (voiceState.error) return localizedMessage(voiceState.error);
  if (browserError.value) return localizedMessage(browserError.value);
  if (!serverConfigLoading.value && !initialized.value) return t("notConfigured");
  if (!localPersistenceAvailable) return t("localPersistenceUnavailable");
  return "";
});

// The built-in page and approved custom surfaces share one set of windows,
// one tab selection and one body-mounted plugin iframe.
const stageTabProps = computed(() => ({
  tabs: stageTabs.value, active: activeStage.value, pluginOpen: pluginStage.value.open,
  label: t("stageWindows"), closeLabel: pluginTranslations[language.value].close,
}));
const stagePanelProps = computed(() => ({
  active: activeStage.value, pluginOpen: pluginStage.value.open,
  screenSharePreview: screenSharePreview.value, screenShareViewing: screenShareViewing.value,
  screenShareRemoteStream: screenShareRemoteStream.value, screenShareRemoteVolume: screenShareRemoteVolume.value,
  screenShareError: screenShareError.value, screenShareErrorText: screenShareErrorText.value,
  screenShareControls, leaveScreenShare, avatarInitial, t,
}));
function renderSkinStageTabs() {
  return h(VoiceStageTabs, { ...stageTabProps.value, prefix: "skin-stage", onSelect: selectStage, onClose: closeStagePlugin });
}
function renderSkinStageContent() {
  return h(VoiceStagePanels, {
    ...stagePanelProps.value, prefix: "skin-stage",
    onPluginTarget: (target: HTMLElement | null) => { skinStagePluginHost.value = target; },
    onStopShare: stopScreenShare,
  }, { default: () => [
    h("div", { class: "section-heading", "data-ws-part": "voice.activity-heading" }, [
      h("div", null, [h("span", {class: "section-kicker"}, t("voiceActivity")), h("h2", null, t("speakingNow"))]),
      h("span", { class: "section-counter" }, t("onlineShort", { count: currentMembers.value.length })),
    ]),
    h(VoiceMemberCards, {
      stageLayout: true, currentMembers: currentMembers.value, isMobileViewport: isMobileViewport.value,
      showScreenShare: true, sharing: memberSharingState, controls: screenShareControls,
      isSpeaking, avatarStyle, avatarInitial, t, onMemberActions: openMemberActions,
      onShowScreen: () => selectStage("screen"), onStopShare: stopScreenShare,
    }),
  ] });
}
const skinPluginWidgets = {
  "home.visitor-count": () => visitorNumber.value === null ? null : h(VisitorCount, {
    currentLabel: t("visitorCount", { count: visitorNumber.value }),
    totalLabel: visitorTotal.value === null ? undefined : t("visitorTotal", { count: visitorTotal.value }),
  }),
  "home.server-announcement": () => h("section", {
    "data-ws-part": "home.server-announcement",
    "aria-label": t("serverAnnouncement"),
  }, [
    h("h2", { "data-ws-part": "home.server-announcement.title" }, t("serverAnnouncement")),
    h("p", { "data-ws-part": "home.server-announcement.body" }, localizedWelcomeText.value),
  ]),
  "home.social-links": (options?: SkinPluginWidgetOptions) => h("nav", {
    "data-ws-part": "home.social-links",
    "aria-label": t("communityLinks"),
  }, [
    ...(options?.communityLinks === false ? [] : [h("a", {
      href: githubRepositoryUrl,
      target: "_blank",
      rel: "noreferrer",
      title: t("githubRepository"),
      "aria-label": t("githubRepository"),
    }, [h(Icon, { name: "github", size: 20 })]),
    h("a", {
      href: qqJoinUrl,
      target: "_blank",
      rel: "noreferrer",
      title: t("qqGroup"),
      "aria-label": t("qqGroup"),
    }, [h(Icon, { name: "qq", size: 20 })])]),
    h("a", {
      href: "/admin",
      title: t("adminConsole"),
      "aria-label": t("adminConsole"),
    }, [h(Icon, { name: "settings", size: 20 })]),
  ]),
  "voice.screen-share-start": () => h("button", {
    type: "button",
    class: "skin-runtime-screen-share-start",
    disabled: !voiceState.connected || screenShareActive.value || screenShareStarting.value,
    "aria-label": t("startScreenShare"),
    onClick: () => {
      if (voiceState.connected && !screenShareActive.value && !screenShareStarting.value) void screenShareControls.startWithSettings();
    },
  }, [h(Icon, { name: "share", size: 16 }), h("span", null, t("startScreenShare"))]),
  "home.connection-form": () => h(compactForm.value ? CompactJoinForm : JoinForm, {
    ...(compactForm.value ? { serverLabel: skinHomeCopy.value.brandName || siteName.value } : {}),
    autofocusNickname: !isMobileViewport.value,
    serverHost: serverHost.value,
    "onUpdate:serverHost": (value: string) => { serverHost.value = value; },
    serverPort: serverPort.value,
    "onUpdate:serverPort": (value: string) => { serverPort.value = value; },
    serverPassword: serverPassword.value,
    "onUpdate:serverPassword": (value: string) => { serverPassword.value = value; },
    nickname: nickname.value,
    "onUpdate:nickname": (value: string) => { nickname.value = value; },
    channel: channel.value,
    "onUpdate:channel": (value: string) => { channel.value = value; },
    rememberIdentity: rememberIdentity.value,
    "onUpdate:rememberIdentity": (value: boolean) => { rememberIdentity.value = value; },
    accelerationRelayId: accelerationRelayId.value,
    "onUpdate:accelerationRelayId": (value: string) => { accelerationRelayId.value = value; },
    accessMode: accessMode.value,
    // A skin surface replaces the default home page, including its notices.
    openTargetPrefillBlocked: openTargetPrefillBlocked.value,
    accelerationRelays: accelerationRelays.value,
    quickServers: quickServersForDisplay.value,
    isFavorite: isFavorite.value,
    identityExportBusy: identityExportBusy.value,
    hasIdentity: Boolean(identityMaterial.value),
    connecting: voiceState.connecting,
    joinDisabled: !canJoin.value || serverConfigLoading.value || !identityReady.value || voiceState.connecting,
    t,
    onConnect: doConnect,
    onDisconnect: doDisconnect,
    onSelectServer: selectLocalServer,
    onToggleFavorite: toggleFavorite,
    onToggleQuickFavorite: toggleQuickFavorite,
    onImportIdentity: openIdentityImport,
    onExportIdentity: exportIdentity,
  }),
  "home.connection-status": () => h("p", {
    "data-ws-part": "home.connection-status",
    role: "status",
    "aria-live": "polite",
  }, homeConnectionStatus.value),
  "home.identity-provider": (options?: SkinPluginWidgetOptions) => {
    const providerId = options?.identityProviderId ?? "external";
    const providerLabel = options?.identityProviderLabel ?? providerId;
    return h("button", {
      type: "button",
      class: "ws-home-identity-provider-button",
      "data-ws-part": "home.identity-provider.button",
      "aria-label": t("identityProviderLogin", { provider: providerLabel }),
      onClick: () => requestIdentityProviderLogin(providerId, providerLabel),
    }, [h("span", { class: "ws-home-identity-provider-label", "data-ws-part": "home.identity-provider.label", "aria-hidden": "true" }, providerLabel)]);
  },
  "app.skin-switcher": () => h(SkinSwitcher, {
    modelValue: activeSkinId.value,
    "onUpdate:modelValue": (value: string) => { activeSkinId.value = value; },
    class: "skin-switcher",
    menuLabel: t("skinSelector"),
    options: skinOptions.value,
    onChange: onSkinChange,
  }),
  "app.language-switcher": () => h(LanguageSwitcher, {
    skinIcon: true,
    modelValue: language.value,
    "onUpdate:modelValue": (value: Language) => { language.value = value; },
    menuLabel: t("languageMenu"),
    onChange: persistLanguage,
  }),
  "voice.stage": () => h("div", { class: "ws-skin-stage-combined" }, [renderSkinStageTabs(), renderSkinStageContent()]),
  "voice.stage-tabs": renderSkinStageTabs,
  "voice.stage-content": renderSkinStageContent,
  "voice.plugin-launcher": (options?: SkinPluginWidgetOptions) => h("div", {
    ref: (element) => {
      if (element instanceof HTMLElement) {
        const presentation = options?.pluginPresentation ?? "dialog";
        if (skinPluginToolbar.value?.element !== element || skinPluginToolbar.value.presentation !== presentation) {
          skinPluginToolbar.value = { element, presentation };
        }
      } else if (skinPluginToolbar.value && !skinPluginToolbar.value.element.isConnected) {
        skinPluginToolbar.value = null;
      } else if (skinPluginToolbar.value) {
        const previous = skinPluginToolbar.value.element;
        void nextTick(() => {
          if (skinPluginToolbar.value?.element === previous && !previous.isConnected) skinPluginToolbar.value = null;
        });
      }
    },
    class: "webspeak-plugin-toolbar-skin-slot",
  }),
  "voice.plugin-rail": () => h("div", {
    ref: (element) => {
      if (element instanceof HTMLElement) {
        if (skinPluginRail.value?.element !== element) {
          skinPluginRail.value = { element };
        }
      } else if (skinPluginRail.value && !skinPluginRail.value.element.isConnected) {
        skinPluginRail.value = null;
      } else if (skinPluginRail.value) {
        const previous = skinPluginRail.value.element;
        void nextTick(() => {
          if (skinPluginRail.value?.element === previous && !previous.isConnected) skinPluginRail.value = null;
        });
      }
    },
    class: "webspeak-plugin-rail-skin-slot",
    "data-ws-part": "voice.plugin-rail",
  }),
  "voice.channel-panel": () => h(ChannelMemberPanel, {
    query: memberQuery.value,
    "onUpdate:query": (value: string) => { memberQuery.value = value; },
    model: memberControls,
    filteredMemberChannels: filteredMemberChannels.value,
    currentChannelId: currentChannel.value?.id,
    switchingChannelId: switchingChannelId.value,
    mobileVisible: true,
    isMobileViewport: isMobileViewport.value,
    volumes,
    avatarStyle,
    avatarInitial,
    rangeStyle,
    t,
    onSelectChannel: selectChannel,
    onVolumeInput: onVolInput,
  }),
  "voice.server-switcher": () => h(VoiceServerSwitcher, {
    servers: skinPluginQuickList.value,
    onSwitchServer: switchQuickServerByOpaqueId,
  }),
  "voice.server-header": () => h(VoiceServerHeader, {
    serverLabel: currentServerDisplayName.value,
    connectionState: voiceState.connected ? "connected" : voiceState.connecting || voiceState.reconnecting ? "connecting" : "disconnected",
    servers: skinPluginQuickList.value,
    onSwitchServer: switchQuickServerByOpaqueId,
    "onUpdate:query": (value: string) => { channelTreeSearchQuery.value = value; },
  }),
  "voice.server-banner": () => h(VoiceServerBanner, {
    bannerUrl: voiceServerInfo.value?.bannerUrl ?? null,
    welcomeMessage: voiceServerInfo.value?.welcomeMessage ?? "",
    t,
  }),
  "voice.channel-tree": (options?: SkinPluginWidgetOptions) => h(VoiceChannelTree, {
    channels: channelTree.value,
    currentChannelId: currentChannel.value?.id,
    switchingChannelId: switchingChannelId.value,
    isMobileViewport: isMobileViewport.value,
    query: channelTreeSearchQuery.value,
    layout: options?.layout === "server-sidebar" ? "server-sidebar" : "default",
    avatarStyle,
    avatarInitial,
    isSpeaking,
    isScreenSharing: (member: ChannelMember) => Boolean(screenShareControls.streamForMember(member)),
    showMemberActions: options?.memberActions === true,
    memberDragDrop: options?.memberDragDrop === true,
    draggedMemberId: memberControls.draggedMember.value?.id ?? null,
    dragOverChannelId: memberControls.dragOverChannelId.value,
    t,
    onJoin: selectChannel,
    onMemberContextMenu: ({ member, event }: { member: ChannelMember; event: MouseEvent }) => openMemberMenu(member, event),
    onMemberDragStart: ({ member, event }: { member: ChannelMember; event: DragEvent }) => memberControls.onMemberDragStart(member, event),
    onMemberDragEnd: () => memberControls.onMemberDragEnd(),
    onChannelDragOver: ({ channel, event }: { channel: TreeChannel; event: DragEvent }) => memberControls.onChannelDragOver(channel, event),
    onChannelDragLeave: ({ channel, event }: { channel: TreeChannel; event: DragEvent }) => memberControls.onChannelDragLeave(channel, event),
    onChannelDrop: ({ channel, event }: { channel: TreeChannel; event: DragEvent }) => memberControls.onChannelDrop(channel, event),
  }),
  "voice.member-cards": (options?: SkinPluginWidgetOptions) => h(VoiceMemberCards, {
    currentMembers: currentMembers.value,
    isMobileViewport: isMobileViewport.value,
    showMemberActions: options?.memberActions === true,
    showScreenShare: options?.screenShare !== false,
    sharing: options?.screenShare === false ? undefined : memberSharingState,
    controls: options?.screenShare === false ? undefined : screenShareControls,
    isSpeaking,
    avatarStyle,
    avatarInitial,
    t,
    onMemberActions: openMemberActions,
    onStopShare: stopScreenShare,
  }),
  "voice.chat-panel": () => h(ChatPanel, {
    model: chat,
    t,
    currentChannelName: currentChannelName.value,
    mobileHidden: false,
    serverEvents,
    avatarStyle,
    avatarInitial,
    messageAvatar,
    formatTime,
  }),
  "voice.audio-controls": () => isMobileViewport.value
    ? h("div", { class: "mobile-voice-controls", role: "toolbar", "aria-label": t("desktopAudioControls") }, [
      h("button", {
        type: "button",
        class: ["mobile-voice-toggle", "mobile-microphone-toggle", (microphoneMuted.value || microphoneUnavailable.value) && "muted"],
        "aria-label": microphoneUnavailable.value ? t("microphonePermissionRetryHint") : t("microphone"),
        "aria-pressed": microphoneUnavailable.value ? undefined : !microphoneMuted.value,
        onClick: toggleMicrophone,
      }, [h(Icon, { name: microphoneMuted.value || microphoneUnavailable.value ? "mic-off" : "mic", size: 20 }), h("span", null, t("microphone"))]),
      h("button", {
        type: "button",
        class: ["mobile-voice-toggle", "mobile-output-toggle", outputMuted.value && "muted"],
        "aria-label": t("speaker"),
        "aria-pressed": !outputMuted.value,
        onClick: toggleOutputMute,
      }, [h(Icon, { name: outputMuted.value ? "volume-off" : "volume", size: 20 }), h("span", null, t("speaker"))]),
    ])
    : h(AudioDock, {
      model: audioDockState,
      controls: audioControls,
      t,
      rangeStyle,
      onSettings: () => { settingsOpen.value = true; },
      onOutputMute: toggleOutputMute,
    }),
  "voice.screen-share-player": () => screenShareViewing.value ? h(ScreenSharePlayer, {
    model: screenShareControls,
    screenShareRemoteStream: screenShareRemoteStream.value,
    screenShareRemoteVolume: screenShareRemoteVolume.value,
    screenShareError: screenShareError.value,
    leaveScreenShare,
    avatarInitial,
    t,
  }) : null,
  "voice.whisper-controls": () => whisperTargetIds.size ? h(WhisperControls, {
    targets: whisperTargets.value,
    active: whisperActive.value,
    enabled: !isMobileViewport.value || mobileSection.value === "voice",
    controls: audioControls,
    t,
    onClear: clearWhisperTargets,
  }) : null,
  "voice.performance-panel": (options?: SkinPluginWidgetOptions) => h(VoicePerformancePanel, {
    model: performance,
    screenShareWebRtcStats,
    showScreenShare: options?.screenShare !== false,
    t,
  }),
  "voice.connection-status": () => favoriteServerDialogOpen.value || serverPasswordDialog.open ? null : h(VoiceConnectionStatus, {
    connected: voiceState.connected,
    connecting: voiceConnectionBusy.value,
    nickname: nickname.value,
    "onUpdate:nickname": (value: string) => { if (!voiceConnectionBusy.value) nickname.value = value; },
    error: voiceConnectionError.value,
    canConnect: canRequestVoiceConnection.value,
    t,
    onConnect: requestVoiceConnection,
  }),
  "voice.connection-controls": () => h("div", { class: "ws-plugin-connection-controls", role: "toolbar", "aria-label": t("desktopAudioControls") }, [
    h("button", { type: "button", "aria-label": t("copyInvite"), title: t("copyInvite"), onClick: doShare }, [h(Icon, { name: "share", size: 18 })]),
    ...(accessMode.value === "open" ? [h("button", {
      type: "button",
      "aria-label": t(isFavorite.value ? "removeFavorite" : "saveFavorite"),
      "aria-pressed": isFavorite.value,
      title: t(isFavorite.value ? "removeFavorite" : "saveFavorite"),
      onClick: toggleFavorite,
    }, [h(Icon, { name: "star", size: 18 })])] : []),
    h("button", { type: "button", "aria-label": t("exit"), title: t("exit"), onClick: leaveVoiceWorkspace }, [h(Icon, { name: "door", size: 18 }), h("span", null, t("exit"))]),
  ]),
  "voice.disconnect-control": () => h("button", {
    type: "button",
    class: "ws-plugin-disconnect-control",
    "aria-label": t("exit"),
    onClick: leaveVoiceWorkspace,
  }, [h(Icon, { name: "power", size: 18 }), h("span", null, t("exit"))]),
};

async function requestIdentityProviderLogin(providerId: string, providerLabel: string): Promise<void> {
  try {
    const handled = await dispatchIdentityProviderLogin({ providerId, providerLabel });
    if (!handled) showToast(t("identityProviderInDevelopment", { provider: providerLabel }));
  } catch {
    showToast(t("identityProviderLoginFailed", { provider: providerLabel }));
  }
}

watch(() => pokeNotifications.length, (length, previousLength) => {
  const latest = pokeNotifications[length - 1];
  if (!latest || length <= previousLength) return;
  showToast(`${latest.invokerName} ${t("pokedYou")}${latest.message ? `：${latest.message}` : ""}`);
  playNotification("poke");
  if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification(t("poke"), { body: `${latest.invokerName}: ${latest.message || t("pokedYou")}` });
});
watch(() => channelActivity[channelActivity.length - 1], (latest, previous) => {
  if (!latest || latest === previous) return;
  playNotification(latest.kind, latest.cause);
});
watch(rememberIdentity, (remember) => {
  preferenceStorage.setItem(REMEMBER_IDENTITY_KEY, remember ? "1" : "0");
  if (!remember) {
    identityMaterial.value = "";
    void removeStoredIdentity();
  }
});
watch([rememberIdentity, identityMaterial], ([remember, material]) => {
  if (remember && material) void saveStoredIdentity(material);
  if (!remember && material) identityMaterial.value = "";
});
watch(() => voiceState.connected, (connected) => {
  if (!connected) return;
  favoriteSwitchPending.value = false;
  favoriteSwitchFailed.value = false;
  favoriteSwitchError.value = "";
  playNotification("connected");
  preloadChannelSounds();
  recordCurrentServer();
});
watch(voiceServerInfo, (server) => {
  if (server && voiceState.connected && server.name.trim()) {
    void updateCurrentServerIdentity(server.name, server.icon ?? null);
  }
});
watch(() => voiceState.errorCode, (code) => {
  if (!favoriteSwitchPending.value || !code || code === "SERVER_PASSWORD_REQUIRED" || code === "INVALID_SERVER_PASSWORD") return;
  failFavoriteConnection(localizedMessage(voiceState.error) || t("quickConnectFailed"));
});
watch(() => showVoiceShell.value, (roomVisible) => {
  if (roomVisible) resetIdentityOperations();
}, { flush: "sync" });

watch(() => voiceState.reconnecting, (reconnecting, wasReconnecting) => {
  if (reconnecting && !wasReconnecting) {
    playNotification("disconnected");
  }
});
watch(() => voiceState.reconnectFailed, (failed, wasFailed) => {
  if (failed && !wasFailed) playNotification("reconnectFailed");
});
watch(shouldKeepScreenAwake, (keepAwake) => {
  if (!screenWakeLockController) return;
  if (keepAwake) screenWakeLockController.enable();
  else screenWakeLockController.disable();
});
watch([() => voiceState.connected, isMobileViewport, backgroundCallAvailable], () => mobileAwayController?.sync());
watch(screenWakeLockState, (state, previous) => {
  if (!state.unavailable || previous.unavailable || !shouldKeepScreenAwake.value) return;
  showToast(t(state.supported ? "screenWakeLockUnavailable" : "screenWakeLockUnsupported"));
});

let deviceChangeHandler: (() => void) | undefined;
let viewportMediaQuery: MediaQueryList | undefined;
let viewportChangeHandler: (() => void) | undefined;


onMounted(() => {
  mobileAwayController = createMobileAwayController(document, window, {
    isMobileClient: () => isMobileViewport.value,
    isConnected: () => voiceState.connected,
    isAway: () => away.value,
    keepOnline: () => backgroundCallAvailable.value,
    setAway: setAutomaticAway,
  });
  mobileAwayController.sync();
  screenWakeLockController = createScreenWakeLockController(getScreenWakeLockApi(), document, state => { screenWakeLockState.value = state; });
  if (shouldKeepScreenAwake.value) screenWakeLockController.enable();
  stopViewportObservation = observeMobileViewport(window, value => Object.assign(mobileViewport, value));
  // The selected skin is applied to this public root, never to the admin DOM.
  applyTheme(themeMode.value, {
    builtinSkinId: isBuiltInSkinId(activeSkinId.value) ? activeSkinId.value : undefined,
  });
  browserError.value = checkSupport() ?? "";
  void voiceWorkspace.restore(async () => {
    const [, , , preferences] = await Promise.all([loadPublicConfig(), initializeSkin(), loadSavedServers(), loadLocalPreferences()]);
    return { preferences, recent: [...recentServers.value] };
  }, (snapshot) => {
    const { preferences, recent } = snapshot;
    if (!preferenceStorage.getItem("webspeak:language") && (preferences.language === "zh" || preferences.language === "en" || preferences.language === "de" || preferences.language === "ru" || preferences.language === "ja")) language.value = preferences.language;
    if (!nickname.value.trim()) nickname.value = preferences.lastNickname || recent[0]?.nickname || "";
    const hasInvite = ["invite", "server", "target", "tsHost", "tsPort", "channel"].some(key => query.has(key));
    if (voiceWorkspace.active.value && !hasInvite && accessMode.value === "open"
      && !voiceState.connected && !voiceState.connecting && !favoriteSwitchPending.value
      && !favoriteServerDialogOpen.value && !serverPasswordDialog.open) {
      const latest = recent[0];
      if (latest) selectLocalServer(latest.address, latest.nickname, latest.lastChannelHint?.name);
    }
  });
  void restoreIdentity().finally(() => {
    identityReady.value = true;
  });
  deviceChangeHandler = () => { void refreshAudioDevices().catch(() => undefined); };
  navigator.mediaDevices?.addEventListener("devicechange", deviceChangeHandler);
  viewportMediaQuery = window.matchMedia("(max-width: 740px)");
  viewportChangeHandler = () => {
    isMobileViewport.value = viewportMediaQuery?.matches ?? false;
    if (!isMobileViewport.value) memberMenu.value = null;
    else if (accompanimentActive.value) void stopAccompaniment();
  };
  viewportChangeHandler();
  viewportMediaQuery.addEventListener?.("change", viewportChangeHandler);
  updateWideWorkspace();
  wideWorkspaceQuery.addEventListener?.("change", updateWideWorkspace);
});
onUnmounted(() => {
  mobileAwayController?.dispose();
  screenWakeLockController?.dispose();
  stopViewportObservation?.();
  disconnect();
  if (deviceChangeHandler) navigator.mediaDevices?.removeEventListener("devicechange", deviceChangeHandler);
  if (viewportMediaQuery && viewportChangeHandler) viewportMediaQuery.removeEventListener?.("change", viewportChangeHandler);
  wideWorkspaceQuery.removeEventListener?.("change", updateWideWorkspace);
  if (toastTimer) clearTimeout(toastTimer);
});

function selectMobileSection(section: typeof mobileSection.value): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  memberMenu.value = null;
  mobileServerSheetOpen.value = false;
  mobileSection.value = section;
}

function channelLabel(item: TreeChannel) {
  return `${"　".repeat(item.depth)}${item.name}`;
}

const inviteDialogOpen = ref(false);
watch(() => voiceState.connected, connected => { if (!connected) inviteDialogOpen.value = false; });
function doShare() {
  if (voiceState.connected) inviteDialogOpen.value = true;
}

async function clearBrowserData(): Promise<void> {
  if (!window.confirm(t("clearLocalDataConfirm"))) return;
  resetIdentityOperations();
  publicSkin.cancel();
  voiceWorkspace.reset();
  voiceTransport.setPreference("auto");
  await clearStoredLocalData();
  workspaceSizing.clear();
  splitSizing.clear();
  railCustomization.clear();
  railPluginApps.value = [];
  railManageOpen.value = false;
  serverRailMenu.value = null;
  for (const key of ["webspeak:nickname", "webspeak:language", "webspeak:theme", "webspeak:active-skin", "webspeak:skin-choice", "webspeak:input-device", "webspeak:output-device", REMEMBER_IDENTITY_KEY]) preferenceStorage.removeItem(key);
  await publicSkin.reset();
  identityMaterial.value = "";
  rememberIdentity.value = false;
  clearServerHistory();
  showToast(t("localDataCleared"));
}

function dismissPoke(id: string): void {
  const index = pokeNotifications.findIndex((poke) => poke.id === id);
  if (index >= 0) pokeNotifications.splice(index, 1);
}

function showToast(message: string, kind?: "error") {
  toastError.value = kind === "error";
  toast.value = message;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.value = ""; }, 2800);
}

function avatarInitial(name: string) {
  return (name.trim()[0] || "?").toUpperCase();
}

const legacyAvatarColors = ["#9edbd4", "#b9d4c5", "#e8c6a8", "#c5c7e8", "#edd2d4", "#c8d9e9", "#e4d3b8"];
const avatarColors = ["#0c766e", "#2f5f9e", "#6b4a9e", "#a8542f", "#3f7a46", "#9a3f5c", "#3f6f7a"];
function avatarStyle(name: string, isSelf = false, avatar = ""): Record<string, string> {
  const fallback = isSelf ? "linear-gradient(135deg, #006a64, #2e9f96)" : "";
  let hash = 0;
  for (let index = 0; index < name.length; index++) hash = name.charCodeAt(index) + ((hash << 5) - hash);
  const color = isSelf ? avatarColors[0] : avatarColors[Math.abs(hash) % avatarColors.length];
  if (builtinWorkspace.value || builtinProWorkspace.value) {
    return {
      background: `color-mix(in srgb, ${color} 14%, var(--ws-color-surface))`,
      color: `color-mix(in srgb, ${color} 65%, var(--ws-color-text-primary))`,
    };
  }
  return {
    background: fallback || legacyAvatarColors[Math.abs(hash) % legacyAvatarColors.length],
    ...(avatar ? { backgroundImage: `url("${avatar}")`, backgroundPosition: "center", backgroundSize: "cover" } : {}),
  };
}

function memberAvatarById(clientId: number): string {
  return members.find((candidate) => candidate.id === clientId)?.avatar ?? "";
}

function messageAvatar(message: ChatMessage): string {
  const member = members.find(candidate => message.senderUid
    ? candidate.uid === message.senderUid
    : typeof message.senderId === "number" && candidate.id === message.senderId);
  return member?.avatar ?? "";
}

function formatTime(timestamp: number) {
  const locale = language.value === "zh" ? "zh-CN" : language.value === "de" ? "de-DE" : language.value === "ru" ? "ru-RU" : language.value === "ja" ? "ja-JP" : "en-US";
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(timestamp);
}

function rangeStyle(value: number, max: number) {
  const percent = Math.max(0, Math.min(100, (value / max) * 100));
  return {
    "--ws-range-progress": `${percent}%`,
    background: `linear-gradient(to right, #006a64 0%, #006a64 ${percent}%, #e7eceb ${percent}%, #e7eceb 100%)`,
  };
}

function onVolInput(clientId: number, event: Event) {
  setVolume(clientId, Number((event.target as HTMLInputElement).value) / 100);
}

function resolveSkinHomeCopy(skin: InstalledSkin | null, locale: Language): SkinHomeCopy {
  const content = skin?.contentData;
  if (!content) return {};
  const fullLocale = locale === "zh" ? "zh-CN" : locale === "en" ? "en-US" : locale === "de" ? "de-DE" : locale === "ru" ? "ru-RU" : "ja-JP";
  const candidates = [...new Set([content.defaultLocale, locale, fullLocale])];
  const result: SkinHomeCopy = {};
  for (const candidate of candidates) Object.assign(result, content.locales[candidate]?.home ?? {});
  return result;
}

</script>

<style scoped src="../styles/web-client.css"></style>

<style scoped src="../styles/web-client-mobile.css"></style>

<style src="../styles/skin-plugin.css"></style>
