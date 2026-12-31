# Changelog

## Unreleased {#unreleased}

The changes below are on the [main branch](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master) and are not part of release 0.3.9. Download published builds and checksums from [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases).

- [Both Pro skins](/en/extensions/skins) are now at 1.0.3 and appear first in the selector. Skin IDs, personal choices and instance defaults stay the same.
- In both Pro skins, your status icons now line up with other members’ icons on desktop and mobile. In narrow channel trees the icons move below the name to keep it readable. ([#98](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/98))
- The build generates [on-demand files](/en/reference/skin-development#startup) from the `.wskin` archives. This fixes a flash of the base colors on reload.
- Restored rounded corners on the skin and language menus, member badges, speaking indicators and docked apps. Corrected text size and spacing on the English and German home pages.
- The top toolbar now opens the [app library](/en/extensions/skins#apps) when the right pane is collapsed. Opening the voice status panel no longer adds a duplicate button.

## [v0.3.9](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.9) · 2026-12-31

**Keep the same TeamSpeak UID after a refresh when remembering an identity is enabled by default**

- Returning to the same site now restores saved and imported identities even if you never touched the checkbox. Turning it off still uses a temporary identity.
- **Upgrading** · The original identity is restored automatically if it is still in your browser. Keep the box checked and leave site data intact until you upgrade. If the identity was already overwritten, import a previously exported backup.

[Issue #96](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues/96) · [halcyonmage](https://github.com/halcyonmage)

## [v0.3.8](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.8) · 2026-12-31

**Day mode Pro is now the default. Manage TeamSpeak client anti-flood from the console.**

- **Skins** · Day mode Pro and Night mode Pro add resizable sidebars, swappable chat and voice panels and mobile server switching. Both original modes remain available. Saved user choices and administrator defaults are preserved.
- **Dark colors** · Updated KAAK and Pro packages remove light patches from voice metrics, diagnostics, microphone status and automatic gain controls.
- **Administration** · The first visit explains shared gateway IPs. In fixed-target mode, TS admin can adjust point reduction and command and IP thresholds with appropriate Query write permissions. Upgrading does not change TeamSpeak settings.
- **Voice** · Improved speech onset, live audio priority under congestion, WebRTC recovery and TS6 channel changes. Silent intervals no longer create RTP sequence gaps. Compatibility audio supports sequenced v5 downlink.
- **Deployment and guides** · Host the web client separately from a trusted gateway. Android keeps its embedded gateway. Updated the five-language documentation, live room screenshots and skin authoring guide.

## [v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7) · 2026-12-27

**Automatic Viewer Relay & Gateway SFU Fallback for Screen Sharing**

- **Viewer relay enabled by default**: direct viewers automatically use their upload bandwidth to serve up to two other viewers in the same channel once video arrives. The people button shows active relay count and toggles relay off/on with browser persistence.
- **Adaptive video quality**: new profiles default to `1080p @ 60 FPS` with selectable H.264 / VP8 / AV1 codecs and live route/FPS readouts. Under sustained encoder overload, automatic downscaling steps down once without asking you to pick the window again.
- **Automatic SFU fallback**: when WebRTC is enabled with a working media path, the gateway automatically forwards VP8/Opus streams to up to 8 viewers (max 24 SFU endpoints per process) if direct and viewer routes fail. Disable via `WEBSPEAK_SCREEN_SFU=0` and restart.
- **Voice & connectivity**: switch transports live in Voice Status; improved microphone permission recovery, compatibility downlink and Cloudflare Tunnel ingress; losing the input device no longer interrupts listening.
- **Room controls**: reorder saved servers, keep pinned plugin shortcuts per server, fixed mobile channel scrolling/switching, wait for join confirmation before switching chat, and switched connection notices to floating overlays.

## [v0.3.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.6) · 2026-12-21

**Resizable Workspace, Automatic Microphone Gain (AGC) & Plugin API v3**

- **Workspace (#81)**: drag dividers to resize panes, collapse chat to widen screen shares, and switch between the voice room and apps in shared workspace tabs.
- **Screen sharing & members**: fullscreen share preview with automatic decoder cleanup when hidden; fixed channel nesting, avatars and server banners.
- **Automatic microphone gain (#79)**: enabled by default via an independent AudioWorklet (`-20 dBFS` target) to equalize speaker loudness; can be disabled in audio settings.
- **Store resilience**: falls back to the GitHub Contents API if GitHub Raw disconnects or rate-limits; supports versioned `.wplugin` filenames with full SHA-256 and manifest verification.
- **Extensions API v3**: preserves API v2 compatibility while adding capability-declared v3 apps with open-time approval for `host.audio.control` and `host.chat.send`; added the `Stage Surface` skin example.

::: tip Upgrade Reminder
Back up `webspeak.db` and `master.key` before upgrading. After updating any plugin, review, trust and re-enable it under `/admin/plugins`.
:::

## [v0.3.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.5) · 2026-12-15

**SRV Discovery, Smart Call Recovery & Channel Sounds**

- **Server discovery (#78)**: leaving the voice port blank queries `_ts3._udp` SRV records and defaults to `9987`; explicit `host:port` / `host#port` takes precedence. Updated `@honeybbq/teamspeak` to `1.0.0-beta.24`.
- **Call recovery (#77)**: gateway factors recent audio uplink into liveness grace so active calls are not dropped on delayed pings; browser auto-reconnects after unexpected drops while retaining invite targets.
- **Desktop background audio (#75)**: minimized desktop browsers retain denoising, input gain and VOX; mobile browsers continue switching to the raw microphone for lock-screen calls.
- **Channel sounds (#74)**: choose Chinese or English defaults or upload custom join/leave/disconnect sounds at `/admin/sounds`.
- **Plugin settings & Classic (#73 / #76)**: improved generic config editor guards and bundled official Classic `4.1.22` with app drawer support.

## [v0.3.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.4) · 2026-12-09

**Automatic Lock-Screen Calls, Tunnel Voice Tuning & GTCRN Denoising**

- Enabled automatic background/lock-screen calls and fixed automatic TeamSpeak away status discarding voice (#55).
- Improved Cloudflare Tunnel and restricted-network voice with console-managed TURN fallback, automatic relay retry and adaptive buffering.
- Added the **GTCRN** neural denoiser alongside RNNoise, plus dual-track raw/denoised mic testing.
- Added dockable pinned plugin rails (`voice.plugin-rail`) and bundled Classic skin.

## [v0.3.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.3) · 2026-11-26

**Console Release Checks & One-Click Updates**

- Added GitHub Releases version checking and SHA-256-verified one-click updates with health checks and rollback for foreground official Linux `x64` packages.
- Enabled skins to style host controls and recovery slots through protected tokens (#60 / #61 / #62).

## [v0.3.2](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.2) · 2026-11-14

- Opened host chrome decoration styling and protected skin recovery (#57); improved TS3 version detection (#46).
- Added generic plugin field editor and dedicated forms for P2P File Transfer, Watch Together and TSMusicBot.

## [v0.3.1](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.1) · 2026-11-13

- Preserved Opus channels in WebSocket playback and stereo downlink mixing in WebRTC (#54).
- Added RNNoise strong denoising (#53), 2-minute exportable voice diagnostics (#49 / #55), toolbar plugin launcher (#56) and expiring workspace invitations.

## [v0.3.0](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.0) · 2026-11-03

- Launched **Functional Plugin API v2** with separate application origins (default `:3042`), optional Node backends, floating windows, app library and Agent Skill.
- Added unified instance-level third-party skin/plugin authorization and fixed native TS clients ignoring video-only screen-share offers.

## Earlier Releases (v0.1.3 – v0.2.9)

- **v0.2.9 (2026-10-24)**: Live client directory without Query permissions, GitHub skin store, optional `/admin/ts-admin` panel, direct relay voice gateway and TS channel spacers.
- **v0.2.7 – v0.2.8 (2026-10-13 to 10-17)**: Open skin editor, bundled KAAK sample, SRV/Nickname resolution, multi-server tabs, persistent local chat and cross-platform share fixes.
- **v0.2.5 (2026-09-27)**: Introduced `.wskin` packages, protected Day/Night/ILLUSIA skins and official Skin Agent Skill.
- **v0.2.4 (2026-09-22)**: Cross-platform P2P screen sharing between browsers and TeamSpeak 6 native clients.
- **v0.2.0 – v0.2.3 (2026-09-10 to 09-19)**: Formal relay mode, IPv6 targets, member movement & avatars, browser denoising and 5-language localization.
- **v0.1.3 – v0.1.8 (2026-09-03 to 09-08)**: Built-in WebRTC, migration to `@honeybbq/teamspeak`, desktop accompaniment, network panel and simplified Docker deployment.
