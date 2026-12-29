# WebRTC, Cloudflare Tunnel & TURN

WebSpeak bietet zwei Sprachtransporte: den **WebRTC-Medienpfad mit niedriger Latenz** (empfohlen; schaltet Desktop-Begleitton und mobile Hintergrundgespräche frei) und den **adaptiven kompatiblen WebSocket-Pfad** (automatisches Fallback).

Diese Seite erklärt, wie direktes UDP für Medien hinter Reverse Proxys, Cloudflare Tunnel und restriktiven Mobilfunknetzen eingerichtet wird. Die vollständige Umgebungsvariablen-Matrix, adaptive v4/v3-Interna, Verifikations-Checklisten und Rollback-Schritte stehen in der [Vollständigen Referenz zu Cloudflare Tunnel & coturn](/de/reference/cloudflare-tunnel-voice).

## Grundtopologie: Getunnelte Signalisierung, direktes UDP für Medien, TURN als Fallback

```mermaid
flowchart LR
  Browser["Besucher-Browser"] -->|"HTTPS / WSS Web & Signalisierung"| Ingress["Reverse Proxy / Cloudflare Tunnel"]
  Ingress -->|"HTTP / WS :3040"| Gateway["WebSpeak-Gateway"]
  Browser <-->|"1. Direktes UDP zuerst 40000-40099"| Gateway
  Browser <-.->|"2. Fallback nur bei blockiertem UDP"| TURN["Externes coturn (3478/UDP+TCP)"]
  TURN <-.->|"49160-49200/UDP"| Gateway
  Gateway <-->|"TeamSpeak-UDP-Sprache"| TS["TeamSpeak-3/6-Server"]
```

Dabei gelten drei Grundprinzipien:

1. **Cloudflare Tunnel transportiert kein UDP**: Die Webdomain bleibt für HTTPS/WSS hinter Cloudflare Tunnel, und es darf **niemals ein über Cloudflare geproxyter Hostname als öffentliche Medienadresse eingetragen werden**.
2. **Direktes UDP zuerst**: Browser tauschen WebRTC-Medien direkt mit der öffentlichen IP des Gateways über `40000–40099/UDP` aus – unabhängig von CDN-Routing oder Zertifikaten.
3. **TURN nur als Fallback**: `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all` beibehalten, damit zunächst direktes UDP versucht wird, bei Mobilfunk oder blockiertem UDP auf TURN ausgewichen wird und erst als letzte Stufe der adaptive kompatible WebSocket-Transport einspringt.

## 1. WebRTC-Sprache mit niedriger Latenz aktivieren

1. `/admin` → **Server → Erweiterte Einstellungen** öffnen.
2. Bei deaktiviertem WebRTC den UDP-Portbereich prüfen (Standard `40000–40099`).
3. Den **gesamten UDP-Bereich** in Host-Firewall und Cloud-Sicherheitsgruppe freigeben (bei statischer NAT-Portweiterleitung externe und interne Portnummern identisch halten).
4. **WebRTC** aktivieren und speichern – Änderungen gelten sofort für neue Verbindungen.

::: tip Portbereich ändern
Der UDP-Bereich ist bei aktiviertem WebRTC gesperrt. Zuerst WebRTC deaktivieren und speichern, dann Bereich und Firewall-Regeln anpassen und WebRTC anschließend wieder aktivieren.
:::

## 2. Ingress-Modus & öffentliche Medienadresse

Oben unter **Administration → Server → Netzwerk** den **Ingress-Modus** (`voiceIngressMode` / `WEBSPEAK_VOICE_INGRESS_MODE`) wählen:

| Ingress-Modus | Web & Signalisierung | Verhalten bei WebRTC-Medienkandidaten | Geeignet für |
| --- | --- | --- | --- |
| **`Direktes DNS` (`direct-dns`)** | Domain-A/AAAA direkt auf Gateway/Proxy | Ignoriert injizierte `cf-*`-Header; leitet die Medienadresse bei leerem Feld aus `Origin` / `X-Forwarded-Host` / `Host` ab | Klassische DNS-Setups direkt auf das Gateway |
| **`Cloudflare Tunnel` (`cloudflare-tunnel`)** | Über `cloudflared` geproxyt | Verwendet **niemals** den Cloudflare-Edge-`Host` als Medienadresse; erfordert explizite öffentliche IP oder TURN | Über Cloudflare Tunnel veröffentlichte Instanzen (inkl. reiner IP-Medien-Setups) |
| **`Automatisch` (`auto`, Standard)** | Automatische Erkennung | Behandelt Anfragen nur dann als getunnelt, wenn ein vertrauenswürdiger Proxy aus `WEBSPEAK_TRUSTED_PROXIES` `cf-ray` / `cf-connecting-ip` / `cdn-loop: cloudflare` sendet | Gemischte oder wechselnde Ingress-Setups |

Weitere Netzwerkfelder:

- **Öffentliche Medienadresse**: Direkt per UDP erreichbare IP oder Domain ohne Schema, Pfad oder Port (z. B. `203.0.113.10`). Hat stets Vorrang vor der Header-Ableitung.
- **IPv6-Kandidaten**: Optional; sammelt IPv6-Medienkandidaten zusätzlich zu IPv4, sofern Host-Routing und Firewall-Regeln IPv6-UDP erlauben.
- **Sprach-STUN-Server**: Optionale IPv4-erreichbare UDP-STUN-URL (z. B. `stun:turn.teamspeak.com:3478`), die Browser und Gateway gemeinsam nutzen. STUN ermittelt nur NAT-Abbildungen und leitet kein Audio weiter.
- **Vertrauenswürdige Proxys (`WEBSPEAK_TRUSTED_PROXIES`)**: Loopback ist standardmäßig vertrauenswürdig. Quell-IP/CIDR jedes entfernten Reverse Proxys oder `cloudflared`-Dienstes eintragen, damit echte Client-IPs (`X-Forwarded-For` / `CF-Connecting-IP`) und Tunnel-Erkennung zuverlässig arbeiten.

## 3. Reine öffentliche IP für Medien + Cloudflare Tunnel

Wenn der Server über eine öffentliche IP verfügt und HTTPS/WSS über Cloudflare Tunnel laufen soll, während Medien unabhängig vom Domain-Routing bleiben:

1. Den Cloudflare Tunnel auf `http://127.0.0.1:3040` zeigen lassen (Vorlagen unter [deploy/cloudflared/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/deploy/cloudflared)).
2. Den Ingress-Modus auf `Cloudflare Tunnel` stellen, die reine öffentliche IP (z. B. `203.0.113.10`) als **öffentliche Medienadresse** eintragen und `40000–40099/UDP` freigeben.
3. Optional `coturn` auf derselben öffentlichen IP mit [deploy/coturn/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/deploy/coturn) und unverschlüsselten `turn:`-URLs betreiben (weder Domain noch TLS-Zertifikat nötig):
   - `turn:203.0.113.10:3478?transport=udp`
   - `turn:203.0.113.10:3478?transport=tcp` (oder den Listen-Port von coturn auf `443/TCP` umstellen, falls 3478/TCP blockiert ist)
   - Den coturn-Relay-Bereich (`49160–49200/UDP`) strikt vom WebSpeak-WebRTC-Bereich (`40000–40099/UDP`) getrennt halten.

## 4. TURN-Fallback unter `/admin` einrichten

Unter **Administration → Server → Sprache** lässt sich TURN ohne Neustart des Gateways konfigurieren (gespeicherte Konsolenwerte überschreiben Umgebungsvariablen):

- **TURN-REST-URLs**: Kommagetrennte `turn:`- / `turns:`-Endpunkte
- **Gemeinsames Geheimnis**: Entspricht `static-auth-secret` von coturn (mit `master.key` verschlüsselt; wird nie an Browser zurückgegeben)
- **Gültigkeitsdauer (TTL)**: Standard `21600` Sekunden (kurzlebige HMAC-SHA1-Zugangsdaten werden pro Sitzung erzeugt)

Wenn direktes UDP scheitert und TURN eingerichtet ist, führt der Browser einmalig automatisch einen `relay-only`-Neuversuch (nach ca. 3 Sekunden) aus, während kompatibles Audio unterbrechungsfrei weiterläuft. Scheitern sowohl direktes UDP als auch TURN, meldet die Sitzung `NO_MEDIA_PATH` und bleibt im kompatiblen Sprachtransport.

## 5. Adaptives Audio & Kompatibilitäts-Feintuning

Unter **Administration → Server → Sprache**:

- **Sprachprofil**: Standardmäßig `Automatisch` (einheitliches `adaptive`-Timing, dedizierter Kompatibilitäts-Audio-Socket, Audio-Clock-Anker, p95-Jitterziel und PLC-Paketverlustverdeckung). `Legacy` bleibt ausschließlich als explizite Rückfalloption auf das ältere 80-ms-Fenster erhalten.
- **Adaptives Opus**: Standardmäßig aktiviert. Browser mit WebCodecs `AudioEncoder` senden **24 kbit/s Opus + FEC** über den Kompatibilitätspfad und fallen sonst automatisch auf PCM zurück (`WEBSPEAK_VOICE_OPUS_WS=0` erzwingt PCM).
- **Adaptives Jitter-Limit**: Einstellbereich `80–500 ms` für die adaptive Zielpufferung.
- **Automatischer TURN-Neuversuch**: Schaltet den automatischen Relay-Fallback-Versuch nach fehlgeschlagenem direktem UDP ein oder aus (standardmäßig aktiv).
