# Compatibility, ports and limitations

Check your TeamSpeak server version, browser and required ports before deployment. Configure network access only for the services you enable.

## TeamSpeak Version Compatibility

Ordinary browser voice connections use the standard TeamSpeak client protocol and need **no Query credentials**. Optional `/admin/ts-admin` operations use separate WebQuery / ServerQuery credentials.

- **TeamSpeak 3**: protocol auto-detection recognizes leading `3.x` server versions. Validate older historical releases directly against your target server before production rollout.
- **TeamSpeak 6**: supported, including cross-platform screen sharing with native TeamSpeak 6 clients and channel spacer formatting.
- **Auto-detection**: the gateway reads the server `version` response and logs the detected protocol in connection diagnostics.

### Upstream Dependencies & Attribution

| Component | Dependency | Notes |
| --- | --- | --- |
| **TeamSpeak protocol client** | [`@honeybbq/teamspeak`](https://github.com/HoneyBBQ/teamspeak-js) `1.0.0-beta.24` | Installed directly from npm; no custom SDK fork build required |
| **Gateway WebRTC** | [`werift`](https://github.com/shinyoshiaki/werift-webrtc) `0.24.4` (MIT) | Embedded TypeScript WebRTC stack inside the gateway |
| **Opus codec** | Server `@discordjs/opus` / Android `opusscript` | Native bindings on servers; JS/WASM fallback on Android |
| **Relay service** | Built-in Node.js standard library | Does not depend on GOST, sing-box or external proxy suites |

## Network Port Matrix

| Port / Protocol | Direction | Component | Purpose |
| --- | --- | --- | --- |
| `3040/TCP` | Inbound | Main gateway | Web UI, `/admin` console and `/ws/voice` signaling; front with HTTPS reverse proxy in production |
| `40000–40099/UDP` | Bidirectional | Gateway / Relay | Default WebRTC voice media range (configurable in `/admin`); must be open in host firewall and security group |
| `3042/TCP` | Inbound | Plugin runtime | Functional plugin app host; expose via a **separate HTTPS origin** for public deployments |
| `3041/TCP` | Inbound | Relay node | Independent relay voice gateway (default `127.0.0.1:3041`); expose via HTTPS reverse proxy |
| `39087/UDP` | Bidirectional | Relay node | Legacy UDP compatibility forwarder (override with `WEBSPEAK_RELAY_PORT`) |
| `3478/UDP+TCP`, `49160–49200/UDP` | Bidirectional | Optional coturn | Required only if self-hosting external TURN fallback; never overlap `40000–40099/UDP` |
| Target `9987/UDP` (or SRV port) | Outbound | Gateway / Relay | Outbound TeamSpeak voice traffic to your TS server |

## System Requirements & Operational Limits

| Area | Details |
| --- | --- |
| **Browsers** | Current Chrome, Edge, Firefox or Safari with WebRTC support. Microphone capture, denoising and screen sharing generally require **HTTPS** |
| **Server Node.js** | Building/running from source requires **Node.js `22.12+`** (Docker images and release archives bundle their own runtime) |
| **Session ceiling** | One gateway admits up to **`100` concurrent browser sessions** (`src/constants.ts`). This is an application admission limit, not a hardware performance guarantee or TeamSpeak license allowance |
| **IPv6** | Write IPv6 literals as `[2001:db8::1]#9987`. Requires routed IPv6, IPv6-enabled OS/Node.js and matching firewall rules |
| **Remembered identity** | One browser identity can hold one active connection at a time; disable remembered identity or use a separate browser profile for parallel sessions |
| **Desktop accompaniment** | Desktop browsers only, requires **WebRTC**, and needs audio sharing checked in the browser window/tab picker |
| **Persistent state** | Docker uses the `webspeak-data` volume; archives/source use `data/`. Always keep `webspeak.db` and `master.key` together |
| **UI languages** | Complete 5-language interface: Simplified Chinese, English, Deutsch, Русский and 日本語 |
