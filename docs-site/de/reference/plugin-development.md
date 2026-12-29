# Vollständige Entwicklungsreferenz: Funktionale Plugins (`.wplugin`)

Umfassende Spezifikation aus `docs/PLUGIN_DEVELOPMENT.md` und dem Agent Skill `webspeak-plugin-development`: isolierter Anwendungs-Origin, Geltungsbereiche, Paketgrenzen, API-v2/v3-Kontext und Host-RPC, Grenzen optionaler Node.js-Backends, gemeinsame Arbeitsbereichs-Stage und Katalog-Veröffentlichungsprozess.

## 1. Laufzeitmodell & Bereitstellung

Funktionale Plugins sind eigenständige Webanwendungen (HTML-/CSS-/JS-Frontend + optionales Node.js-Backend), vollständig getrennt von `.wskin`-Skins. Der Host liefert authentifizierten Kontext, Konfiguration, Lebenszyklus-Isolation und einen separaten Origin – keine funktionsspezifischen Geschäfts-APIs oder `room.read/write`-Tabellen.

### Separater Anwendungs-Origin & Proxy

Die Plugin-Laufzeit lauscht standardmäßig auf `0.0.0.0:3042`:

| Umgebungsvariable | Standard | Zweck |
| --- | --- | --- |
| `WEBSPEAK_PLUGIN_PORT` | `3042` | Port der Anwendungslaufzeit (Änderung erfordert Neustart) |
| `WEBSPEAK_PLUGIN_HOST` | `0.0.0.0` | Listen-Adresse (Änderung erfordert Neustart) |
| `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` | Leer | Anfänglicher öffentlicher HTTPS-Origin (z. B. `https://apps.example.com`); gespeicherter Wert unter `/admin/plugins` hat Vorrang |

- **Verbindliche Origin-Isolation**: Öffentliche Bereitstellungen müssen eine **eigene HTTPS-Domain** getrennt von der WebSpeak-Hauptseite zuweisen (bei identischem Origin verweigert der Host das Öffnen von Apps). Lokal koppelt sich `127.0.0.1` automatisch mit `localhost:3042` (und umgekehrt).
- **Proxy-Regeln**: Alle Pfade an `:3042` weiterleiten, WebSocket-Upgrades und ungepufferte SSE-Streams erhalten, **temporäre Tokens in `/apps/...` nicht protokollieren** und niemals Parent-Domain-Cookies mit der Hauptseite teilen.
- **Fehlerisolation**: Scheitert das Binden des Plugin-Ports, bleiben Hauptseite und Sprach-Gateway intakt, während `/admin/plugins` den Dienst als nicht verfügbar meldet. Schlagen alle Apps mit `PLUGIN_PUBLIC_ORIGIN_REQUIRED` fehl, zuerst öffentlichen Origin, DNS, TLS-Zertifikat und Proxy prüfen.

### Vertrauens- & Prüfgrenzen

- Frontends laufen in einem Iframe mit isoliertem Origin; Apps unter demselben App-Origin teilen sich Origin-gebundenen Browserspeicher – Schlüssel daher mit der Plugin-ID präfixen (keine Sicherheitsgrenze zwischen gegenseitig nicht vertrauenswürdigen Apps).
- Optionale Node-Backends laufen in einem Kindprozess mit den **Rechten des WebSpeak-Betriebssystem-Dienstkontos**; Prozesstrennung und die `256 MiB`-JS-Heap-Grenze dienen der Lebenszyklus- und Fehlerkontrolle, **nicht als Sandbox gegen bösartigen Code**.
- Jede Installation und jedes Update entzieht das Vertrauen und deaktiviert die App, bis ein Administrator Code und Abhängigkeiten geprüft und sie erneut aktiviert hat.

## 2. Geltungsbereiche (`server` / `instance`) & Identität

- **`server`**: Gruppiert Besucher nach dem tatsächlich aufgelösten TeamSpeak-`host:port` (inkl. SRV-/Nickname-Auflösung) und Kanal; beim Kanalwechsel muss das Panel neu geöffnet werden.
- **`instance`**: Teilt den Kontext über alle verbundenen Besucher desselben Sprach-Gateways hinweg und überträgt Kanalwechsel live über Kontext-Updates.
- Der Geltungsbereich liefert ausschließlich Zulassung und einen Gruppierungsschlüssel (`scope.key`) – **er synchronisiert keinen Raumzustand**. Backends sollten Autorisierung am vom Host verifizierten `req.webspeak.scope.key` ausrichten und diesen niemals direkt als Dateisystempfad verwenden.
- Trennung, Wiederverbindung, Update, Deaktivierung, Neustart, Konfigurationsänderung oder Deinstallation widerrufen Tokens sofort und beenden HTTP-/SSE-/WS-Sitzungen.

## 3. Paketaufbau, Icons, Grenzen & Packager

`docs/templates/plugin-app/` als Vorlage kopieren:

```text
my-app/
  manifest.json
  client/index.html
  client/main.js
  client/style.css
  client/assets/icon.png  # Optional: statisches PNG, 128×128 empfohlen, ≤ 64 KiB, ≤ 512px
  server/main.mjs         # Optional (.mjs / .cjs)
  server/node_modules/    # Optional: geprüfte Laufzeitabhängigkeiten (Host führt nie npm install aus)
```

- Frontend-Assets müssen **relative Pfade** verwenden (niemals von Wurzel `/` ausgehen).
- Icons müssen statische PNGs sein (keine Remote-URLs, kein SVG, kein APNG, kein Pfad-Traversal).
- Eigenständiger Packager ohne externe Abhängigkeiten (kann sicher ins eigene Plugin-Repository kopiert werden):

```bash
node scripts/build-plugin.mjs docs/templates/plugin-app /tmp/application.wplugin
```

- `.wplugin` ist UTF-8-JSON `{ manifest, files }`, das relative Pfade auf `{ encoding: "utf8" | "base64", data }` abbildet.
- **Harte Validierungsgrenzen**: Archiv `≤ 48 MiB`, dekodierter Inhalt `≤ 32 MiB`, einzelne Datei `≤ 16 MiB`, max. `4096` Dateien, max. `50` installierte Plugins pro Instanz; verbietet Pfad-Traversal, Symlinks, Windows-Gerätenamen und Groß-/Kleinschreibungs-Kollisionen; Einstiegsdateien müssen UTF-8 sein; der Host erfordert Node `22.12+`.

## 4. Browser-Kontext & API v2 / v3

Wird vor Ausführung der App-Skripte über `window.webspeak` injiziert:

| Feld | API v2 | API v3 |
| --- | --- | --- |
| `apiVersion` | `2` | `3` (deklariert bis zu 32 `capabilities`; lehnt veraltetes `permissions` ab) |
| `capabilities` | Leer (`invoke` nicht verfügbar) | Vom Host verifizierte Liste deklarierter Fähigkeiten |
| `plugin` | Manifest-Objekt | Gleich |
| `self` | Öffentliche `id` / `nickname` / `uid?` | `id`/`nickname` erfordern `host.session.read`; `uid` erfordert `host.directory.read` |
| `connection` | Enthält `target`, `channelId`, öffentliche `members` | Fähigkeitsgesteuerte `channelId` & `members`; **`target` entfällt** |
| `scope` | `{ type, key }` | Opaker, prozessspezifischer `scope.key` im Bereich `server` (ändert sich bei Gateway-Neustart) |
| `config` | Öffentliches Administrator-JSON | Gleich |
| `theme` / `language` | `light/dark` & `zh/en/de/ru/ja` auf `<html>` synchronisiert | Gleich |
| `appId` | Kurzlebige öffentliche Öffnungs-ID | Gleich |
| `serverUrl` / `socketUrl` / `contextUrl` | Sitzungs-Backend-Roots (`null` bei reinen Frontend-Apps) & Kontext-URL | Gleich (enthalten temporäre Zugangsdaten – **niemals speichern, weitergeben oder loggen**) |

### Stabile API-v3-Host-RPC-Fähigkeiten

Aufruf über `await window.webspeak.invoke(capability, args)` mit strengen Prüfungen auf Origin, Fensterquelle, Instanz, Manifest, Struktur und Ratenlimit:

| Fähigkeit | Argumente / Rückgabe | Zustimmung beim Öffnen |
| --- | --- | --- |
| `host.theme.read` | Keine → `{ theme, language, tokens }` + Live-Push bei Skin-Wechsel | Nein |
| `host.window.control` | `{ action: "minimize" \| "maximize" \| "close" }` | Nein |
| `host.session.read` | Keine → Verbindungszustand & `channelId` (keine Zugangsdaten oder Host) | Nein |
| `host.directory.read` | Ergänzt öffentliche Kanalmitglieder und `uid` im Kontext | Nein |
| `host.audio.read` | Keine → Verbindungs-, Mikrofon-Stumm- und Ausgabe-Stumm-Zustände | Nein |
| `host.audio.control` | `{ action: "toggleMicrophone" \| "toggleOutputMute" \| "openSettings" }` | **Ja** |
| `host.chat.send` | `{ text }` sendet Klartext als aktiver Nutzer an den aktuellen Kanal | **Ja** |

## 5. Optionales Node-Backend & Ressourcengrenzen

Standard-Export `activate({ dataDir, config, publicConfig, events, signal, log })` liefert `{ handle(req, res), upgrade(req, socket, head), stop() }` (oder direkt einen `(req, res) => ...`-Handler):

- `req.webspeak` trägt vom Host verifizierte Werte `apiVersion`/`appId`/`self`/`connection`/`scope` (niemals Admin-Geheimnisse); der Proxy entfernt Hauptseiten-Cookies, `Authorization` und gefälschte `x-webspeak-*`-Header.
- `dataDir` überlebt Updates, Neustarts und Deinstallationen; niemals persistente Dateien im entpackten Codeverzeichnis ablegen.
- `config` enthält das entschlüsselte private JSON (niemals in Antworten oder Logs ausgeben); `publicConfig` enthält das öffentliche JSON.
- `events` (`EventEmitter`) feuert `participantJoined`, `contextChanged` und `participantLeft` (`{ appId, selfId, scopeKey }`) für geöffnete App-Panels.
- `signal` bricht bei Stopp/Widerruf ab; `log(level, message)` schreibt ratenbegrenzte Debug-Logs.

| Laufzeitgrenze | Wert |
| --- | --- |
| Aktive Backend-Kindprozesse pro Instanz | Standardmäßig max. `8` |
| Start-Timeout / Stopp-Kulanzzeit | `10 s` / `2 s` |
| JS-Heap-Obergrenze je Backend | `256 MiB` (kein endloser Auto-Neustart; manueller Neustart unter `/admin`) |
| Offene Sitzungen je Sprachverbindung / global | `8` / `800` |
| Gleichzeitige Proxy-Verbindungen / Kontext-SSE je Sitzung | `32` / `4` |
| HTTP-Leerlauf-Timeout / Bereinigung ohne SSE | `120 s` / `90 s` |

## 6. Fenster, gemeinsame Stage & Admin-Konfiguration

- **Minimieren ist kein Beenden**: Minimieren oder Tabwechsel erhält den laufenden Iframe und die Backend-Sitzung; erst das Schließen des Tabs/Fensters, das Öffnen einer anderen App oder ein Host-Widerruf beendet die Sitzung (maximal 1 aktive Frontend-App gleichzeitig).
- **Gemeinsame Arbeitsbereichs-Stage**: Die integrierten Skins Tag/Nacht sowie unterstützende offene Skins betten den Iframe randlos in einen Arbeitsbereichs-Tab ein, ganz ohne Manifest-Änderung – responsives CSS und `ResizeObserver` nutzen und keine doppelten Host-Titelleisten zeichnen.
- **Admin-Konfiguration**: Eine kopierbare `config.example.json` bereitstellen, die `config` (öffentlich) und `serverConfig` (privat) trennt; `/admin/plugins` bietet eigene Formulare für P2P-Dateitransfer, gemeinsames Anschauen und TSMusicBot sowie einen generischen typisierten Editor für alle übrigen Apps.

## 7. Store-Verteilung & automatisierter Katalog-PR-Workflow

Offizieller Katalog: [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) (`schemaVersion: 2`):

1. Quellcode, Lizenz, Tests und das `.wplugin`-Artefakt (versionierte Dateinamen wie `dist/community.my-app-1.2.0.wplugin` werden unterstützt; sichere Pfadzeichen, `≤ 160` Zeichen) in einem eigenen öffentlichen GitHub-Repository hosten.
2. Zuerst das finale `.wplugin` committen und pushen, den **vollständigen 40-stelligen Commit-SHA** sowie den **64-stelligen SHA-256 in Kleinbuchstaben** der Rohbytes bestimmen und danach `plugin.json` (`manifest` + `package: { ref, path, sha256 }`) auf dem Standardbranch veröffentlichen.
3. Instanzen lesen zuerst über GitHub Raw und weichen bei Ratenlimits oder Verbindungsabbrüchen automatisch auf die GitHub Contents API aus (5 Min. Cache, 30 Min. Offline-Kulanz).
4. Für Neuaufnahmen `{ id, repository, metadataPath: "plugin.json" }` in `index.json` eintragen, im Katalog `npm run verify` und `npm run verify:remote` bestehen und einen PR öffnen; für reine Versions-Updates genügt das Aktualisieren von `plugin.json` im eigenen Repository.
