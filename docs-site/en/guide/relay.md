# Distributed Relay Mode

Deploy one or more **WebSpeak relay nodes** when a TeamSpeak server blocks connections from another region or when the direct path between your main gateway and TeamSpeak is unstable.

A relay is **not a general-purpose VPN**: it forwards only the TeamSpeak session traffic delegated by your ingress WebSpeak gateway, while visitors still select the target server on the main page. It is implemented natively with Node.js standard libraries without GOST, sing-box or external proxy frameworks.

## How It Works

```mermaid
flowchart LR
  Browser["Visitor Browser"] -->|"1. Load UI & request join ticket"| Ingress["Ingress Gateway (:3040)"]
  Ingress -.->|"Signs one-time voice ticket with shared token"| Browser
  Browser -->|"2. Direct WSS to relay voice gateway (:3041 / HTTPS)"| Relay["Relay Node (WEBSPEAK_MODE=relay)"]
  Browser <-->|"WebRTC UDP 40000-40099"| Relay
  Relay <-->|"TeamSpeak UDP Voice & Protocol"| TS["Target TeamSpeak 3/6 Server"]
```

- Each relay instance runs both an **independent voice gateway** (`127.0.0.1:3041` by default) and the **legacy UDP compatibility forwarder** (`39087/UDP`), with no visitor UI or `/admin` console.
- The browser stays on the ingress gateway URL while opening its voice WebSocket and WebRTC media directly to the chosen relay node, eliminating extra forwarding hops.
- Ingress and relay share a random `WEBSPEAK_RELAY_TOKEN` of **at least 16 characters** to sign one-time delegated voice tickets.

## 1. Start a Relay Node

::: code-group

```bash [Docker (Recommended)]
docker run -d --name webspeak-relay --restart unless-stopped --network host \
  -e WEBSPEAK_MODE=relay \
  -e WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
  -e WEBSPEAK_RELAY_PORT='39087' \
  -e WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20' \
  ghcr.io/echosixhiya/webspeak:latest
```

```bash [Linux Release Archive]
export WEBSPEAK_MODE=relay
export WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token'
export WEBSPEAK_RELAY_HOST='0.0.0.0'
export WEBSPEAK_RELAY_PORT='39087'
export WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20'
./runtime/node ./dist/index.js
```

```powershell [Windows Archive / Source (PowerShell)]
$env:WEBSPEAK_MODE = "relay"
$env:WEBSPEAK_RELAY_TOKEN = "replace-with-a-long-random-token"
$env:WEBSPEAK_RELAY_HOST = "0.0.0.0"
$env:WEBSPEAK_RELAY_PORT = "39087"
$env:WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST = "203.0.113.20"
# Use .\runtime\node.exe for release archives or node for source builds
node .\dist\index.js
```

```bash [From Source]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm run build

WEBSPEAK_MODE=relay \
WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
WEBSPEAK_RELAY_HOST='0.0.0.0' \
WEBSPEAK_RELAY_PORT='39087' \
WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20' \
node dist/index.js
```

:::

## 2. Configure HTTPS and Firewall on the Relay Host

1. Assign an HTTPS hostname to the relay and reverse-proxy it to `127.0.0.1:3041`:

```txt
relay.example.com {
  reverse_proxy 127.0.0.1:3041
}
```

2. Open the following ports in the relay host firewall and security group:
   - **HTTPS port** (typically `443/TCP`) for WSS voice connections
   - **WebRTC UDP range**: default `40000–40099/UDP` (WebRTC is enabled by default on relays)
   - **Legacy compatibility forwarder**: default `39087/UDP`
3. Set `WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST` to a public IP or directly reachable hostname of the relay node.

## 3. Register the Relay in Your Ingress Gateway

1. Sign in to `/admin` on the ingress gateway and open **Servers → Relay server**.
2. Add one or more relay entries:
   - **Display name**: label shown on the visitor welcome page (e.g., `Hong Kong`, `Frankfurt`)
   - **UDP endpoint**: e.g. `relay.example.com#39087`
   - **Voice gateway address**: HTTPS origin such as `https://relay.example.com`
   - **Token**: exact match for `WEBSPEAK_RELAY_TOKEN`
3. Save. Visitors can now select Direct or any configured relay node on the welcome page. Disabling relays hides the selector.

::: tip Functional Plugins with Relays
Functional plugins run on the **gateway actually handling the voice connection**. When browsers connect directly to a relay voice gateway, install and configure plugins on that gateway; gateways do not automatically share plugin state.
:::
