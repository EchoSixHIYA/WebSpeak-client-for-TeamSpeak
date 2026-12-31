# Release-Pakete & Quellcode

Wer ohne Docker arbeiten möchte – etwa auf einem Windows-Host, einem Bare-Metal-Linux-Server oder einer lokalen Entwicklungsmaschine – kann die vorgefertigten Release-Pakete nutzen oder direkt aus dem Quellcode bauen.

## Vorgefertigte Release-Pakete

Das passende Archiv aus den [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) herunterladen:

| Archiv | Plattform | Hinweise |
| --- | --- | --- |
| `windows-x64.zip` | Windows 64-Bit | Enthält Node.js-Laufzeit und Produktionsabhängigkeiten; entpacken und starten |
| `linux-x64.tar.gz` | Linux x86_64 (gebaut unter Ubuntu 24.04) | Enthält Node.js-Laufzeit; im Vordergrund ausgeführte Instanzen unterstützen Ein-Klick-Updates unter `/admin` |
| `linux-arm64.tar.gz` | Linux ARM64 (gebaut unter Ubuntu 24.04) | Enthält Node.js-Laufzeit für ARM-Server und Einplatinenrechner |

Release-Pakete speichern persistente Dateien unter `data/` neben dem Starter (`webspeak.db` und `master.key`) oder im über `WEBSPEAK_DATA_DIR` festgelegten Pfad.

## Ein-Klick-Updates in der Konsole & Upgrade-Matrix

Seit `v0.3.3` prüft `/admin` offizielle GitHub Releases und zeigt die Versionshinweise an. Ob eine direkte In-Place-Installation aktiviert ist, hängt von der Betriebsart ab:

| Bereitstellung | Versionsprüfung | Update über Konsole | Empfohlenes Upgrade |
| --- | --- | --- | --- |
| **Offizielles Linux-x64-Paket (Vordergrund)** | ✅ | ✅ | Version bestätigen und direkt über `/admin` installieren |
| **Linux x64 unter systemd / PM2 / Supervisor** | ✅ | ❌ Deaktiviert | Dienst stoppen, Anwendungsdateien ersetzen (`data/`, `config.json`, `certs/` behalten), anschließend neu starten |
| **Linux-ARM64- / Windows-x64-Pakete** | ✅ | ❌ Deaktiviert | Prozess stoppen, Anwendungsdateien manuell aus dem neuen Archiv ersetzen (Daten behalten), anschließend neu starten |
| **Docker** | ✅ | ❌ Deaktiviert | `docker compose pull && docker compose up -d` auf dem Host ausführen |
| **Aus dem Quellcode** | ✅ | ❌ Deaktiviert | Neuesten Quellcode abrufen und neu bauen |

### Integritätsprüfung & Wiederherstellung

- **Offizielle Releases & SHA-256-Prüfung**: Der Updater liest ausschließlich offizielle GitHub Releases und verweigert die Installation, wenn kein passender Eintrag in `SHA256SUMS.txt` vorliegt (Hinweis: `SHA256SUMS.txt` ist eine Integritätsprüfsumme, keine digitale Signatur).
- **Datenerhalt**: Updates ersetzen nur Programmdateien und behalten `data/`, `config.json`, `certs/` sowie installierte Skins und Plugins bei. Vor Beginn dennoch ein Backup exportieren.
- **Gesundheitsprüfung & Rollback**: Der Prozess startet während der Installation kurz neu, wodurch aktive Sitzungen getrennt werden. Fehlgeschlagene Gesundheitsprüfungen oder unterbrochene Updates stellen automatisch den vorherigen Stand über eine gemeinsame Update-Sperre wieder her.
- **Einschränkung bei Dienstmanagern**: Instanzen unter systemd, PM2 oder Supervisor können nicht über die Konsole aktualisiert werden, da selbst ein abgekoppelter Updater-Kindprozess an den Lebenszyklus des Dienstmanagers gebunden bleibt.

## Aus dem Quellcode bauen & lokal entwickeln

### Voraussetzungen

- **Node.js `22.12` oder neuer** (CI prüft mit `22.22.2`)
- **Git**
- **Native Build-Werkzeuge**: Python 3, Make und ein C/C++-Compiler zum Bauen von `@discordjs/opus`

### Installation & Produktions-Build

Backend-Abhängigkeiten im Wurzelverzeichnis und Frontend-Abhängigkeiten unter `web/` werden getrennt installiert. Das Upstream-TeamSpeak-SDK kommt direkt über npm; nur natives Opus muss nach der Installation mit deaktivierten Skripten neu gebaut werden:

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak

npm ci --ignore-scripts --no-audit --no-fund
npm rebuild @discordjs/opus --foreground-scripts --no-audit --no-fund
npm --prefix web ci --no-audit --no-fund

npm run build
npm run web:build
npm start
```

### Lokale Entwicklung & Verifikation

```bash
# Terminal 1: Backend-Gateway (tsx)
npm run dev

# Terminal 2: Vue-Frontend (Vite)
npm run web:dev
```

Führe vor dem Einreichen `npm run verify` im Hauptverzeichnis des Repositorys aus. Der Befehl startet die Tests, kompiliert das Backend, prüft die Typen und baut den Webclient.

```bash
npm run verify
```

### Nützliche Skripte

- `npm run plugin:build` — baut ein `.wplugin`-Archiv über `scripts/build-plugin.mjs`
- `npm run skin:modern:build` / `npm run skin:classic:build` / `npm run skin:kaak:build` / `npm run skin:illusia:build` / `npm run skin:stage:build` — baut mitgelieferte oder Referenz-Skin-Pakete neu
- `npm run acceleration:relay` — startet den Relay-Einstiegspunkt
