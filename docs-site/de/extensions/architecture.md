# Systemarchitektur

WebSpeak trennt den **Browserclient** von einem **selbst gehosteten Node.js-Sprach-Gateway**: Jede verbundene Browsersitzung besitzt im Gateway einen eigenen TeamSpeak-Client mit einem streng typisierten Vertrag und sauberer Trennung zwischen Steuersignalisierung und Echtzeitmedien.

## Übersichts-Topologie

```mermaid
flowchart LR
  Browser["Besucher-Browser / Vue-3-SPA<br/>(GTCRN / RNNoise / AGC / Skins / Plugins)"] -->|"1. POST /api/join-ticket"| Http["WebSpeak HTTP / HTTPS (:3040)<br/>Statische SPA · /admin · Skins · Tickets"]
  Browser <-->|"2. WSS /ws/voice<br/>JSON-Steuerung · Chat · Bildschirm-Signalisierung · Kompatibles Audio"| Bridge["VoiceBridge & SessionManager<br/>(Bis zu 100 gleichzeitige Sitzungen)"]
  Browser <-->|"3. Optionales WebRTC-UDP 40000-40099<br/>Niedrige Latenz für Sprache & Begleitton"| Werift["werift WebRTC-Mixer & Opus"]
  Browser <-.->|"4. Optionaler separater HTTPS-Origin (:3042)"| PluginRT["Plugin-Laufzeit<br/>Isolierter Origin + optionale Node-Worker"]

  subgraph Gateway["WebSpeak Node.js-Gateway (Node 22.12+)"]
    Http --> DB[("SQLite webspeak.db + master.key")]
    Bridge <--> Werift
    Bridge <--> Adapter["TS-Client-Adapter<br/>(@honeybbq/teamspeak)"]
    Http -.->|"Optional /admin/ts-admin"| TSAdmin["QueryClient<br/>(WebQuery / SSH / TCP)"]
  end

  Adapter <-->|"Standard-TS-Clientprotokoll UDP"| TS["TeamSpeak-3/6-Server"]
  TSAdmin -.->|"Optionale Verwaltungsverbindung"| TS
```

## Verbindungs- & Steuer-Handshake

1. **Einmaliges Beitritts-Ticket**: Der Browser sendet `POST /api/join-ticket`. Das Gateway prüft die aktive Zugriffsregel (fester Server, SSRF-Schutz für offene Ziele oder Einladungslinks) und liefert ein kurzlebiges Einmal-Ticket (15 Sekunden Browser-Frist).
2. **Sitzungszulassung**: Der Browser verbindet sich mit diesem Ticket zu `/ws/voice`. Die Bridge prüft das 100-Sitzungen-Limit, erwirbt bei Bedarf das Identitäts-Lease und erstellt einen dedizierten TeamSpeak-Client.
3. **Text- vs. Binär-Frames**: WebSocket-Textframes transportieren JSON-Befehle, Verzeichnis-/Kanalereignisse, WebRTC-Offers/-Answers und Signalisierung für die Bildschirmfreigabe; Binärframes (`isBinary`) transportieren kompatibles Audio.
4. **Abonnieren vor dem Verbinden**: TeamSpeak-Event-Listener werden vor dem Handshake registriert, damit anfängliche Verzeichnis-Snapshots und Live-Mitgliedereignisse über `DirectorySynchronizer` abgeglichen werden – **weder WebQuery noch API-Schlüssel sind nötig**.

## Modulgrenzen

| Pfad | Zuständigkeit |
| --- | --- |
| `src/index.ts` | Gateway-Start, SQLite, Master-Key, Admin-Service, geordnetes Herunterfahren und Einstiegspunkt für `WEBSPEAK_MODE=relay` |
| `src/server/server.ts` | HTTP-/HTTPS-Listener, öffentliche Konfiguration, Auslieferung von Skins, Beitritts-Tickets, `/admin`-Routen und statisches Vue-Bundle |
| `src/server/voice-bridge.ts` | `/ws/voice`-Lebenszyklus, Zugangskontrolle, Wiederverbindungs-Orchestrierung und Transport-Aufbau |
| `src/server/ts-client.ts` & `teamspeak-adapter.ts` | `@honeybbq/teamspeak`-Integration, TS3-/TS6-Aushandlung, Identität, Chat, Sprache und begrenzte Avatar-Abrufe |
| `src/server/webrtc-audio.ts` & `session-audio.ts` | `werift`-WebRTC-Mixing, Opus-Codecs, exklusives WebRTC-/WebSocket-Routing, Flüstern und begrenzter Egress |
| `src/server/screen-share-coordinator.ts` | Server-/kanalbezogene Teilnehmerverwaltung für Bildschirmfreigaben, Zuschauer-Relay-Orchestrierung, SFU-Fallback und Signalisierung |
| `src/admin/`, `src/security/`, `src/persistence/` | Admin-Authentifizierung/-Sitzungen, CSRF- & Origin-Prüfungen, IPv6-/Privatadressen-Schutz, SQLite-Persistenz und verschlüsselte Geheimnisse |
| `src/relay.ts` & `acceleration-relay.ts` | Eigenständiger verteilter Relay-Knoten und Ticket-Delegation am Eingangs-Gateway |
| `web/src/voice/` & `web/src/composables/` | Mikrofonaufnahme & GTCRN-/RNNoise-/AGC-Worklets, WebRTC-/Kompatibilitäts-Wiedergabe, Hintergrundgespräche, Bildschirmfreigabe und Raumzustand |
| `web/src/skins/` & `src/plugins/` | `.wskin`-Parser & begrenzter Wasm-Interpreter; `.wplugin`-Laufzeit mit isoliertem Origin & Host-RPC-Bridge |

## Sicherheitsgrenzen

- **Verschlüsselte Speicherung von Geheimnissen**: Admin-Hashes, TS-Query-Zugangsdaten, TURN-Secrets, Relay-Tokens und private Plugin-Konfigurationen werden mit `master.key` in `webspeak.db` verschlüsselt; Admin-APIs geben niemals Klartext-Geheimnisse zurück.
- **Absicherung der Administration**: Schreibvorgänge verlangen authentifizierte Sitzungen, Origin-Validierung, sitzungsgebundene CSRF-Tokens und Audit-Protokollierung; ein Passwortwechsel widerruft bestehende Sitzungen.
- **SSRF-Schutz bei offenen Zielen**: Der offene Modus lehnt Loopback- und private IPv4-/IPv6-Ziele ab und wendet Proxy-bewusstes Rate-Limiting über `WEBSPEAK_TRUSTED_PROXIES` an.
- **Isolation von Erweiterungen**:
  - Skins (`.wskin`) führen ausschließlich freigegebene deklarative Komponenten und begrenztes Wasm aus – **Skin-JavaScript wird niemals ausgeführt**, und `/admin/**` wird nie durch Skins gestaltet.
  - Funktionale Plugins (`.wplugin`) laden in einem Iframe mit isoliertem Origin getrennt vom DOM und den Cookies der Hauptseite; optionale Node-Backends laufen in Kindprozessen und erfordern ausdrückliche Codeprüfung und Freigabe durch Administratoren.
