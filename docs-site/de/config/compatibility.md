# Kompatibilität, Ports und Einschränkungen

Prüfe vor der Installation die TeamSpeak-Version, den Browser und die benötigten Ports. Richte den Netzwerkzugriff nur für aktivierte Dienste ein.

## TeamSpeak-Versionskompatibilität

Normale Sprachverbindungen im Browser verwenden das reguläre TeamSpeak-Clientprotokoll und benötigen **keine Query-Zugangsdaten**. Die optionale Verwaltung unter `/admin/ts-admin` nutzt getrennte WebQuery-/ServerQuery-Zugangsdaten.

- **TeamSpeak 3**: Die automatische Protokollerkennung wertet führende `3.x`-Serverversionen aus. Ältere historische Serverversionen vor dem Produktivbetrieb direkt gegen den Zielserver testen.
- **TeamSpeak 6**: Voll unterstützt, einschließlich plattformübergreifender Bildschirmfreigabe mit nativen TeamSpeak-6-Clients und Formatierung von Kanaltrennern.
- **Automatische Erkennung**: Das Gateway liest die `version`-Antwort des Servers aus und hält das erkannte Protokoll in der Verbindungsdiagnose fest.

### Upstream-Abhängigkeiten & Herkunft

| Komponente | Abhängigkeit | Hinweise |
| --- | --- | --- |
| **TeamSpeak-Protokollclient** | [`@honeybbq/teamspeak`](https://github.com/HoneyBBQ/teamspeak-js) `1.0.0-beta.24` | Direkt über npm installiert; kein eigener SDK-Fork erforderlich |
| **Gateway-WebRTC** | [`werift`](https://github.com/shinyoshiaki/werift-webrtc) `0.24.4` (MIT) | Eingebetteter TypeScript-WebRTC-Stack direkt im Gateway |
| **Opus-Codec** | Server `@discordjs/opus` / Android `opusscript` | Native Bindings auf Servern; JS/WASM-Fallback auf Android |
| **Relay-Dienst** | Integrierte Node.js-Standardbibliothek | Keine Abhängigkeit von GOST, sing-box oder externen Proxy-Suiten |

## Netzwerkport-Matrix

| Port / Protokoll | Richtung | Komponente | Zweck |
| --- | --- | --- | --- |
| `3040/TCP` | Eingehend | Haupt-Gateway | Web-UI, `/admin`-Konsole und `/ws/voice`-Signalisierung; im Produktivbetrieb hinter HTTPS-Reverse-Proxy betreiben |
| `40000–40099/UDP` | Bidirektional | Gateway / Relay | Standard-WebRTC-Sprachmedienbereich (unter `/admin` anpassbar); muss in Host-Firewall und Sicherheitsgruppe offen sein |
| `3042/TCP` | Eingehend | Plugin-Laufzeit | Host für funktionale Plugin-Apps; im öffentlichen Betrieb über einen **separaten HTTPS-Origin** bereitstellen |
| `3041/TCP` | Eingehend | Relay-Knoten | Eigenständiges Relay-Sprach-Gateway (Standard `127.0.0.1:3041`); über HTTPS-Reverse-Proxy bereitstellen |
| `39087/UDP` | Bidirektional | Relay-Knoten | Ältere UDP-Kompatibilitätsweiterleitung (anpassbar über `WEBSPEAK_RELAY_PORT`) |
| `3478/UDP+TCP`, `49160–49200/UDP` | Bidirektional | Optionales coturn | Nur erforderlich bei selbst gehostetem externem TURN-Fallback; niemals mit `40000–40099/UDP` überschneiden |
| Ziel `9987/UDP` (oder SRV-Port) | Ausgehend | Gateway / Relay | Ausgehender TeamSpeak-Sprachverkehr zum Ziel-TS-Server |

## Systemanforderungen & Betriebsgrenzen

| Bereich | Details |
| --- | --- |
| **Browser** | Aktuelles Chrome, Edge, Firefox oder Safari mit WebRTC-Unterstützung. Mikrofonaufnahme, Rauschunterdrückung und Bildschirmfreigabe erfordern in der Regel **HTTPS** |
| **Server-Node.js** | Bauen und Ausführen aus dem Quellcode erfordert **Node.js `22.12+`** (Docker-Images und Release-Pakete liefern ihre eigene Laufzeit mit) |
| **Sitzungslimit** | Ein Gateway lässt bis zu **`100` gleichzeitige Browsersitzungen** zu (`src/constants.ts`). Dies ist eine Anwendungs-Zugangsgrenze, keine Hardware-Leistungszusage oder TeamSpeak-Lizenzgrenze |
| **IPv6** | IPv6-Literale als `[2001:db8::1]#9987` eintragen. Erfordert geroutetes IPv6, aktiviertes IPv6 in Betriebssystem/Node.js und passende Firewall-Regeln |
| **Gespeicherte Identität** | Eine Browseridentität kann jeweils nur eine aktive Verbindung halten; für parallele Sitzungen deaktivieren oder ein eigenes Browserprofil verwenden |
| **Desktop-Begleitton** | Nur in Desktop-Browsern, erfordert **WebRTC** sowie die aktivierte Audiofreigabe im Fenster-/Tab-Auswahldialog |
| **Persistenter Zustand** | Docker nutzt das Volume `webspeak-data`; Release-Pakete und Quellcode nutzen `data/`. `webspeak.db` und `master.key` immer gemeinsam aufbewahren |
| **Oberflächensprachen** | Vollständige Benutzeroberfläche in 5 Sprachen: Vereinfachtes Chinesisch, English, Deutsch, Русский und 日本語 |
