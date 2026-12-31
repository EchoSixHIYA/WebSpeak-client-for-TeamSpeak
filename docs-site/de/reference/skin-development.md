# Vollständige Entwicklungs- & Beispielreferenz: Skin-System (`.wskin`)

Vollständige Spezifikation aus `docs/SKIN_DEVELOPMENT.md`, allen Referenz-Skin-Anleitungen im Repository sowie dem Agent Skill `webspeak-skin-development`.

## 1. Portabilität & Paketaufbau

Ein `.wskin` ist ein reguläres ZIP-Archiv mit CSS, lokalisierten Texten, Layouts, Bildern, Schriften und optionaler begrenzter Wasm-Logik – **ohne jede Änderung am WebSpeak-Kerncode**. `/admin/**` ist vom Skinning grundsätzlich ausgeschlossen.

```text
manifest.json                   # Erforderlich: Identität, Version, schemaVersion & Einstiege
skin.css                        # Erforderlich: automatisch gescoptes Skin-Stylesheet
content.json                    # Optional: Texte der Startseite & lokalisierte Überschreibungen
layout.json                     # Erforderlich in v2 / optional in v3-v4: Standardlayout
components.json                 # Optional in v3: deklarative Widgets oder volle Oberflächen
chrome.json                     # Optional in v3/v4: Host-Dekorationen, Bitmap-Icons & Wiederherstellungs-Slots
theme.json                      # Optional in v3/v4: begrenzte semantische Theme-Tokens
assets/                         # Gepackte Bilder (PNG/JPG/WebP/AVIF/GIF; kein SVG) & WOFF2-Schriften
plugins.json                    # Erforderlich in v4: 1–64 Plugin-Deskriptoren
plugins/<id>/index.wasm         # v4 begrenzter Wasm-Einstieg (.js nur validiert/gecacht, nie ausgeführt)
plugins/<id>/style.css          # Optionales v4-Plugin-Stylesheet
plugins/<id>/assets/            # Private Bilder / Schriften des v4-Plugins
```

- Pfade verwenden `/`, unterscheiden Groß-/Kleinschreibung und sind relativ zum Archiv-Wurzelverzeichnis; externe URLs, Symlinks und nicht deklarierte Dateien (`README.md`) werden abgelehnt.
- **Workspace-API v1**: v3/v4-Skins können `"workspace": { "apiVersion": 1, "mode": "persistent" }` (hält Besucher nach Trennung/Neuladen mittels `voice.connection-status` + `voice.connect` im Arbeitsbereich) sowie `"stage": "tabs"` für gemeinsame Fenster-Tabs deklarieren.

### Geteilter Arbeitsbereich und kompaktes Formular

Dieser Ausschnitt gilt für v3/v4. Für `layout` muss `stage` auf `tabs` stehen. Das kompakte Formular lässt sich separat aktivieren. Ohne beide Optionen bleibt das bisherige Layout erhalten. Prüfe die Unterstützung im Zielclient.

```json
{ "workspace": { "apiVersion": 1, "stage": "tabs", "layout": "split", "joinForm": "compact" } }
```

### Regeln für `manifest.json`

- `id`: max. 80 Zeichen (Kleinbuchstaben, Ziffern, `.`, `-`), darf nicht mit `builtin.` beginnen und nicht mit geschützten IDs kollidieren (`builtin.light`, `builtin.dark`, `builtin.pro-light`, `builtin.pro-dark`, `community.illusia-voice`, `community.kaak-voice`, `community.ts3-classic-console`).
- Pflichtfelder: `schemaVersion` (`1` / `2` / `3` / `4`), `id`, `name`, `author`, `license`, `version`, `minAppVersion`, `entry`; `packageType` ist `"layout-skin"` für v2 und `"open-skin"` für v3/v4.
- Mindest-Laufzeitversionen: `voice.plugin-launcher` (`≥ 0.3.2`), `chrome.json` `mode: "toolbar"` & `voice.plugin-rail` (`≥ 0.3.4-dev`), `theme.json` & `voice.stage*` (`≥ 0.3.6`).

## 2. Schema-Entwicklung (v1 – v4) & harte Grenzen

| Schema | Möglichkeiten | CSS-Bereich & Regeln | Wichtige Grenzen |
| --- | --- | --- | --- |
| **v1** | Visuelles Styling & Grafiken | Nur visuelle Deklarationen; blockiert Änderungen an Layout, Positionierung, Größe, Display und Pointer-Events | ZIP ≤ 20 MiB, entpackt ≤ 50 MiB, Dateien ≤ 128 |
| **v2** | v1 + deklarative `layout.json` | Gleiche CSS-Leitplanken wie v1; gerätespezifische (`desktop`/`tablet`/`mobile`) Offsets, Größen, Sichtbarkeit und `order` (`-100..100`) liegen in `layout.json` | Darf `home.security-note`, Verbindungsstatus oder Fehler-UI nicht ausblenden |
| **v3** | Offener Skin (`components.json`) | Volles CSS-Layout & responsive Media Queries auf öffentlichen Seiten; geschützte Steuerelemente dürfen weder versteckt noch aus dem Sichtfeld geschoben oder deaktiviert werden | `components.json` ≤ 256 KiB; v3-Grenzen: 128 Komponenten / 2.048 Knoten / Tiefe 32 / 250 Repeat-Zeilen / 8.192 gerenderte Knoten / 64 lokale Zustände & Aktionen |
| **v4** | v3 + `plugins.json` mit begrenztem Wasm | Wie v3 + gescoptes Plugin-CSS (je ≤ 512 KiB) | 1–64 Plugins; Wasm ≤ 256 KiB; Datenprojektion ≤ 48 KiB; UI-Ausgabe ≤ 256 KiB; max. 2 parallele Wasm-Worker / 64 gequeuete Jobs je Seite; **JS wird nie ausgeführt** |

### Semantische Tokens in `theme.json` (v3 / v4)

Akzeptiert `color` (`canvas`, `surface`, `surfaceRaised`, `field`, `textPrimary`, `textSecondary`, `textTertiary`, `border`, `borderStrong`, `accent`, `accentHover`, `onAccent`, `accentSoft`, `success`, `warning`, `danger`, `info`), `dimension` (`radiusControl`, `radiusCard`, `radiusOverlay`, `spaceBase`) und `fontFamily` – wird neben älteren CSS-Variablen-Aliasen direkt auf der Skin-Wurzel kompiliert.

### Öffentliche Host-Widgets (v3 `components.json`)

- **Startseite**: `home.connection-form`, `home.connection-status`, `home.visitor-count`, `home.server-announcement`, `home.social-links` (`options.communityLinks: false`), `home.identity-provider`, `app.skin-switcher`, `app.language-switcher`.
- **Sprachbereich**: `voice.channel-panel`, `voice.channel-tree` (`layout: "server-sidebar"`, `options.memberActions`, `options.memberDragDrop`, TeamSpeak-Kanaltrenner über `voice.channel-spacer`), `voice.member-cards` (`options.memberActions`, `options.screenShare`), `voice.chat-panel`, `voice.audio-controls`, `voice.screen-share-player`, `voice.screen-share-start` (muss Aufnahme per vertrauenswürdigem Klick starten), `voice.whisper-controls`, `voice.performance-panel`, `voice.connection-controls`, `voice.disconnect-control`, `voice.server-header`, `voice.server-banner`, `voice.server-switcher`.
- **Plugins & Stage**: `voice.plugin-launcher` (`options.pluginPresentation`: `dialog` / `drawer-below` / `drawer-side`), `voice.plugin-rail`, kombiniertes `voice.stage` oder getrenntes `voice.stage-tabs` + `voice.stage-content` (nur eine Stage je Sprachoberfläche einbinden; niemals mit einem zusätzlichen `voice.screen-share-player` kombinieren).

## 3. Datenberechtigungen, lokaler Speicher & Host-Aktionen

Serveradressen, Passwörter, Identitätsschlüssel, Cookies, private Nachrichten, Rohaudio und Bildschirmstreams **gelangen niemals in Skin-Daten**. Freigaben sind an Skin-/Plugin-Version, Seite und Prüfsumme gebunden:

| Berechtigung | Freigegebene Daten / Fähigkeit |
| --- | --- |
| `session.status.read` | Verbindungsstatus, Kanal und bereinigtes `serverLabel` (entfernt IP-/Hostname-Muster) |
| `session.channels.read` | Kanalbaum, Mitgliederzahlen, `maxClients`, `displayName` / `isSpacer` / `spacerAlignment` / `spacerStyle` |
| `session.members.read` | Sichtbare Mitgliedsnamen, Kanäle, Sprech-/Stumm-/Abwesend-Status, `screenSharing` / `screenShareStreamId` |
| `session.memberAvatars.read` | Ermöglicht vertrauenswürdigen Host-Widgets die Darstellung gecachter Avatare, ohne Bytes/URLs an Skins offenzulegen |
| `chat.channel.read` / `chat.channel.send` | Nur öffentliche Nachrichten des aktuellen Kanals (keine Privatchats) |
| `favorites.read` / `servers.quickList.read` | Namen und opake lokale Tokens (gepaart mit `favorites.switch` / `servers.quickList.switch`) |
| `audio.status.read` / `audio.noise.control` / `audio.microphone.control` / `audio.output.control` | Stummschaltung, Rauschunterdrückung, Begleitton und Ausgabelautstärke |
| `voice.whisper.status.read` / `voice.screenShare.status.read` / `voice.screenShare.read` / `voice.screenShare.control` | Zustand, Anzeige und Steuerung von Flüstern und Bildschirmfreigabe |
| `session.channel.join` / `session.invite.copy` / `voice.connect` / `voice.disconnect` | Kanal betreten, Dialog für ablaufende Einladungen öffnen (1–43.200 Min.), verbinden und trennen |
| `member.volume.control` / `ui.toast.show` / `diagnostics.export` | Lokale Lautstärke je Mitglied, Klartext-Toast und bereinigter Diagnoseexport |
| `ui.surface.replace` / `ui.input.read` | Vollständiger Seitenersatz / Auslesen Skin-eigener Eingabefelder (Passwort-/Datei-/Hidden-Felder stets abgelehnt) |
| `plugin.storage.local` | Isolierter kleiner Speicher für UI-Einstellungen (max. 64 Schlüssel, 4 KiB/Wert, 16 KiB gesamt je Namespace) |

v4-Wasm-KV-ABI: Synchrones `storage_get` / `storage_set` / `storage_delete` arbeitet gegen einen Job-Snapshot und committet atomar bei sauberem Ende (`ui-state:`-Schlüssel bleiben für deklarativen Zustand reserviert).

## 4. Host-Chrome-Theming, geschützte Steuerelemente & `chrome.json`

### Geschlossenes Shadow DOM & unblockierbare Wiederherstellung

- `host.recovery`, `app.skin-load-recovery` und der Berechtigungsdialog rendern in einem **geschlossenen Shadow DOM + Browser-Top-Layer** (`popover="manual"` / `<dialog>.showModal()`), immun gegen `z-index: 2147483647` oder `:root ~ *`-Geschwisterselektoren.
- Mit **`Strg+Alt+Umschalt+R`** (`⌘+⌥+⇧+R` unter macOS, in der Capture-Phase über physisches `KeyR` erkannt) wird sofort die vollständige Wiederherstellungskapsel in den Top-Layer geholt.
- Nicht angedockte schwebende Kapseln weichen sichtbaren interaktiven Steuerelementen automatisch aus, lassen Toasts durchblicken und respektieren Safe-Area-Insets.

### Spezifikation von `chrome.json` (Max. 32 KiB)

```json
{
  "schemaVersion": 1,
  "visibleParts": ["host.watermark", "host.hint", "host.voice-status-decoration"],
  "hiddenParts": ["home.footer.decoration"],
  "icons": {
    "language.trigger": "assets/icons/language.png",
    "skin.trigger": "assets/icons/skin.png",
    "host.plugins.launcher": "assets/icons/apps.png"
  },
  "slots": {
    "host.recovery": {
      "mode": "toolbar",
      "appearance": "icon",
      "anchor": ["home.header", "voice.header"],
      "align": "end"
    }
  }
}
```

- **`visibleParts` / `hiddenParts`**: Auf die 28 Elemente umfassende dekorative Allowlist beschränkt (`host.watermark`, `host.hint`, `host.voice-status-decoration`, `host.plugins.launcher`, `home.footer.decoration`, `home.features`, `voice.activity.artwork` usw.); die 30 geschützten Steuerelemente lassen sich niemals ausblenden. Instanzweite Vorgaben lassen sich über `WEBSPEAK_HOST_CHROME_HIDDEN_PARTS` setzen.
- **`icons`**: Max. 16 Einträge über 5 Icon-Slots (`host.plugins.launcher`, `language.trigger`, `skin.trigger`, `home.toolbar.settings`, `voice.performance`), ausschließlich Rastergrafiken unter `assets/icons/` (je ≤ 64 KiB, gesamt ≤ 512 KiB, kein SVG).
- **`slots`**: Entweder gruppiertes `host.recovery` (`capsule` oder `toolbar`) oder gegenseitig exklusiv `host.recovery.built-in` + `host.recovery.library` (nur `toolbar`) deklarieren; `anchor` akzeptiert ein einzelnes Element oder ein Array aus 1–8 Kandidaten; `mode: "toolbar"` unterstützt `appearance: "label" | "icon" | "icon-and-label"` und dedupliziert den Standard-`host.plugins.launcher`; fehlende oder verdeckte Anker fallen sofort auf die vollständige schwebende Kapsel zurück.
- **Tokens für geschützte Steuerelemente**:
  - Global `--skin-host-{accent,background,foreground,border,radius,font,size}` mit steuerelementspezifischen Überschreibungen `--skin-recovery-*`, `--skin-permission-*`, `--skin-load-recovery-*` sowie Toolbar-Tokens `--skin-recovery-toolbar-*` / `--skin-host-toolbar-*` (`hover-background`, `hover-border`, `surface`, `font-size`, `padding`, `height`, `shadow`, `gap`, `icon-size`).
  - Der Host prüft WCAG-Kontraste (`≥ 4,5` Text, `≥ 3,0` Akzent/Rahmen) und ignoriert Skin-`@font-face`-Schriften auf geschützten Steuerelementen, um Spoofing durch leere Glyphen zu verhindern; bei Verstößen greifen sauber die Host-Standards.

## 5. Archivgrenzen & lokale Editoren

| Grenze | Limit | Grenze | Limit |
| --- | ---: | --- | ---: |
| `.wskin`-ZIP | `20 MiB` | Einzelnes Bild (inkl. Vorschau) | `16 MiB` |
| Entpackt gesamt | `50 MiB` | Einzelne WOFF2-Schrift | `4 MiB` |
| ZIP-Einträge | `128` | Einzelne CSS-Datei | `512 KiB` |
| `content.json` / `components.json` / `plugins.json` | `256 KiB` | Skins / Gesamtspeicher je Instanz | `50` / `200 MiB` |

- Die Anmeldung bei `/admin` im selben Browser schaltet auf öffentlichen Seiten die lokalen Layout- und Komponentenstruktur-Editoren frei; Änderungen bleiben lokal pro Skin-ID/Version und durchlaufen exakt denselben Schema- und Berechtigungsvalidator.

## 6. Referenz-Skin-Beispiele im Repository

| Beispiel-Skin | Schema & Mindestversion | Demonstrierte Funktionen | Build-Befehl |
| --- | --- | --- | --- |
| **Tagesmodus Pro / Nachtmodus Pro** | Integriert (`builtin.pro-light` / `builtin.pro-dark`) | Seitenbreiten anpassen, Chat und Sprache tauschen, mobil den Server wechseln | `web/src/styles/pro-ui.css` |
| **Classic (`ts3-classic-console`)** | v3 / integriert offiziell | Heller klassischer Stil, Header-Wiederherstellung `mode: "toolbar"`, `drawer-below`-Bibliothek & `voice.plugin-rail` | `npm run skin:classic:build` |
| **ILLUSIA Voice** | v3 / integriert offiziell | Transluzentes Glas-Design, lokale Maskottchen-Assets, Kanalstatus-Karte & Letterbox-Bildschirmplayer | `npm run skin:illusia:build` |
| **KAAK Voice** | v3 / integriertes Beispiel | 86-px-Serverleiste + 290-px-Kanalbaum + breite Teilnehmerbühne + einklappbarer Chat + grüne Palette | `npm run skin:kaak:build` |
| **Stage Surface** | v3 (`≥ 0.3.6`) | `theme.json` + getrennte `voice.stage-tabs` & `voice.stage-content` im dreispaltigen Arbeitsbereich | `npm run skin:stage:build` |
| **Host Chrome Toolbar** | v3 (`≥ 0.3.4-dev.0`) | Minimalbeispiel für `chrome.json` `mode: "toolbar"`, `appearance: "icon"`, Ankerkandidaten & Kapsel-Fallback | `npm run skin:host-chrome:build` |
| **Discord Voice** | v3 (`≥ 0.3.2`) | Eigenständige Community-Referenz (`Huddle-Up-Forge/webspeak-skin-discord-voice`) | `node web/scripts/build-discord-voice-skin.mjs` |
| **Open Voice Surface / Harbor Voice** | v3 | Vollständiges deklaratives Seitengerüst und reines Komponentenoberflächen-Testpaket | `npm run skin:open-voice:build` / `skin:harbor:build` |

## 7. Im Skin-Store veröffentlichen & Agent-Skill-Workflow

1. Das `.wskin` bauen und sowohl mit Client- als auch Server-Importer validieren (Desktop-/Mobil-Layouts, alle 5 Oberflächensprachen, Kontraste, Tastaturfokus, `prefers-reduced-motion` und `Strg+Alt+Umschalt+R` prüfen).
2. Das `.wskin` committen und pushen, seinen **64-stelligen SHA-256 in Kleinbuchstaben** über die Rohbytes berechnen und im Wurzelverzeichnis `skin.json` veröffentlichen (`schemaVersion: 1`, passende `id`, `name`, `version`, `author`, `license`, `description`, `minAppVersion` sowie `package: { ref, path, sha256 }` fixiert auf einen unveränderlichen Tag oder vollständigen 40-stelligen Commit-SHA).
3. Für eine Neuaufnahme einen PR eröffnen, der `{ id, repository }` in `index.json` von [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) ergänzt. Künftige Updates erfordern nur das Anpassen von `skin.json` im eigenen Repository. Mit `.agents/skills/webspeak-skin-development/SKILL.md` werden Validierung und Katalog-PR automatisiert erstellt.
