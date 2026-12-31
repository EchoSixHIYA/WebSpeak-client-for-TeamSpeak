# Admin console and TeamSpeak settings

Sign in to `/admin` to configure the gateway, manage visitor access and inspect active sessions. Before moving the instance, back up the entire data directory, including `webspeak.db` and `master.key`.

## Console Routes

| Route | Responsibility |
| --- | --- |
| `/admin` | Overview, servers and access policy, WebRTC / network / voice and relay settings, invitations, active sessions, logs, diagnostics, backups and release checks |
| `/admin/sounds` | Channel sound management (Chinese / English built-in presets or custom join, leave and disconnect audio) |
| [`/admin/skins`](/en/extensions/skins#manage) | Built-in and instance skins, default skin selection and GitHub skin store |
| [`/admin/plugins`](/en/extensions/plugins#setup) | Functional plugin installation, code review, trust/enable toggle, public/private configuration, pinned shortcuts and application runtime origin |
| `/admin/ts-admin` | Optional TeamSpeak administration connection (fixed-server mode only) |

## Access Modes & Target Resolution

Under **Servers**, choose between two access modes:

1. **Fixed server mode**: visitors connect only to the single TeamSpeak target configured by the administrator. **Required** when connecting to a TeamSpeak server on the same host or private network.
2. **Open mode**: visitors can enter public TeamSpeak addresses and manage multiple server tabs; loopback (`127.0.0.1` / `::1`) and private targets are blocked by default to prevent SSRF.

Supported target address formats:

- **SRV discovery**: enter only a hostname (such as `voice.example.com`) and leave the port blank to resolve `_ts3._udp` SRV records, falling back to `9987`.
- **Explicit port**: paste `voice.example.com:12345` or `voice.example.com#12345` (takes priority over SRV).
- **TeamSpeak Nickname**: supports resolving registered TeamSpeak server nicknames.
- **IPv6 literal**: format as `[2001:db8::1]#9987`.

Administrators can also generate **expiring private workspace invitation links** for one-click room entry.

## Channel Sounds (`/admin/sounds`)

Choose Chinese or English built-in prompts or upload separate audio files for:

- Member joined channel
- Member left channel
- Disconnected

Resetting any sound restores the selected language's default. Each visitor can also mute notifications and channel sounds together inside browser audio settings.

## Optional TeamSpeak Administration (`/admin/ts-admin`)

::: info Independent from Ordinary Voice
WebSpeak administration and visitor voice sessions do **not** require Query credentials.
:::

In **fixed-server mode**, `/admin/ts-admin` lets you configure an optional management connection over three protocols:

1. **WebQuery (Recommended, TS3 3.12+ & TS6)**
   - Enable WebQuery on TeamSpeak and have an authorized TS admin create an API key.
   - Enter the TS Query HTTP/HTTPS URL and API key (this is the TS Query endpoint, not the WebSpeak website).
   - Virtual server ID `0` selects the fixed target's voice port; restricted keys should specify their authorized virtual server ID.
   - Read-only keys support inspection; mutations require a writable scope and corresponding TS permissions.
2. **ServerQuery SSH**
   - Provide Query host (blank inherits the fixed target), port, username, password and a **trusted host-key fingerprint**.
   - Note: this is TeamSpeak's Query SSH service, not an operating-system SSH login.
3. **ServerQuery TCP (TS3 only)**
   - Unencrypted; use only on fully trusted internal networks.

Once connected, inspect and manage server settings, channels (create/rename/delete), members (move/kick/ban), server groups and bans:

- Every write operation asks for confirmation, enforces TS server permissions and is never retried automatically.
- Bans are created by member **UID**—WebSpeak never bans the shared gateway IP.
- Credentials are encrypted on the server and never returned to the browser.

### TeamSpeak client anti-flood {#client-antiflood}

The first sign-in explains the shared gateway IP. Acknowledging the notice dismisses it in this browser. Opening the console changes nothing on TeamSpeak.

1. In fixed-target mode, open `/admin/ts-admin`. Connect a Query account with anti-flood write permission and select **TeamSpeak client anti-flood** in the overview.
2. Record the current values. Tick reduction drains points, the command threshold limits client actions and the IP threshold limits new connections. Keep protection enabled on public servers. Raise the IP threshold gradually only if normal joins or reconnects fail.
3. Confirmation writes only changed values for the entire virtual server. Incomplete data disables editing. Refresh if another administrator changed the settings. ServerQuery rate limits and allowlists stay unchanged.

## Environment Variables Reference

Console settings stored in SQLite take precedence over environment variables for most options. Common startup variables include:

| Variable | Description | Default |
| --- | --- | --- |
| `WEBSPEAK_DATA_DIR` | Persistent directory storing `webspeak.db`, `master.key`, etc. | `data/` (Docker: `/data`) |
| `WEBSPEAK_TRUSTED_PROXIES` | Comma-separated IPs/CIDRs trusted for forwarded headers (`X-Forwarded-For` / `CF-Connecting-IP`) | Loopback only |
| `WEBSPEAK_VOICE_INGRESS_MODE` | Voice ingress mode: `auto` / `cloudflare-tunnel` / `direct-dns` | `auto` |
| `WEBSPEAK_VOICE_PROFILE` | Audio timing profile: `auto` (adaptive) / `adaptive` / `legacy` | `auto` |
| `WEBSPEAK_VOICE_OPUS_WS` | Set to `0` to force PCM on the compatibility WebSocket path | Enabled in adaptive mode |
| `WEBSPEAK_TURN_REST_URLS` | Comma-separated `turn:` / `turns:` endpoints | Empty |
| `WEBSPEAK_TURN_REST_SECRET` | Shared `static-auth-secret` matching coturn | Empty |
| `WEBSPEAK_TURN_REST_TTL_SECONDS` | Ephemeral TURN credential TTL in seconds | `21600` |
| `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY` | `all` (direct UDP first) or `relay` (troubleshooting only) | `all` |
| `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` | JSON array of external ICE/TURN servers for screen sharing | TeamSpeak STUN |
| `WEBSPEAK_SCREEN_SFU` | Set to `0` and restart to disable automatic gateway SFU fallback | Enabled with WebRTC |
| `WEBSPEAK_PLUGIN_PORT` / `WEBSPEAK_PLUGIN_HOST` | Functional plugin runtime listen port and host | `3042` / `0.0.0.0` |
| `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` | Initial separate HTTPS origin for plugins | Empty |
| `WEBSPEAK_MODE` | Set to `relay` to launch a distributed relay node | Gateway mode |

::: tip Legacy Fields
Legacy `config.json` performs a one-time import of `tsHost`, `tsPort` and `tsServerPassword` on initial boot. Historical fields such as `voiceToken`, `tsApiKey`, `tsQueryPort`, `port` and `maxClients` are no longer used.
:::
