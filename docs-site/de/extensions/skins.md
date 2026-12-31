# Skins & `.wskin`-Entwicklung

Das portable Skin-Paketsystem (`.wskin`) von WebSpeak ermöglicht die Anpassung von Aussehen, Layout und zugehörigen Widgets auf öffentlichen Seiten ohne Änderungen am WebSpeak-Quellcode – während das TeamSpeak-Kernprotokoll und alle Sicherheitsgarantien im Host verbleiben.

## Integrierte Skins & Instanzverwaltung

Ab 0.3.8 gilt **Tagesmodus Pro**, wenn kein Instanzstandard festgelegt wurde. Die persönliche Auswahl hat Vorrang. Beide bisherigen Modi bleiben in der Skin-Auswahl verfügbar.

![Skin-Auswahl](/screenshots/webspeak-de-menu.png)

Skins werden unter `/admin/skins` verwaltet:

- Tag, Nacht, ILLUSIA, Classic, Tagesmodus Pro, Nachtmodus Pro und KAAK sind geschützte integrierte Skins. Sie lassen sich weder ersetzen noch deaktivieren oder löschen. KAAK erfordert die Zustimmung zu Drittanbieterinhalten.
- **GitHub-Skin-Store**: Community-Pakete aus dem offiziellen Katalog [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) (wie [Discord Voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice)) durchsuchen und installieren. Der Store liest zuerst über GitHub Raw, weicht bei Abbrüchen oder Ratenlimits auf die GitHub Contents API aus und prüft vor der Installation `SHA-256`-Prüfsummen sowie Paket-Manifeste.
- **Standard-Skin vs. Besucherauswahl**: Administratoren legen den Standard-Skin für Erstbesucher fest; eine ausdrückliche Wahl des Nutzers wird lokal gespeichert und nicht durch spätere Standardänderungen überschrieben.
- **Instanzweite Zustimmung**: Erstbesucher bestätigen Drittanbieter-Skins und -Plugins einmal pro Origin (Verbindungszugangsdaten werden niemals offengelegt). Bei Ablehnung stehen nur die geschützten offiziellen Skins zur Verfügung; die Zustimmung lässt sich jederzeit über **Berechtigung** im Skin-Menü ändern.
- **Geschützte Wiederherstellung**: WebSpeak behält stets eine hostgesteuerte Schaltfläche sowie ein Tastenkürzel bei, um zu einem integrierten Skin zurückzukehren. `/admin/**` ist vom Skinning grundsätzlich ausgeschlossen.

## Skin-Protokollstufen (v1 – v4)

| Stufe | Möglichkeiten | Zentrale Dateien |
| --- | --- | --- |
| **v1 (Erscheinungsbild)** | Eigenes CSS, Farb-Tokens und gepackte Grafiken/Schriften bei Wiederverwendung von WebSpeaks Struktur und 5-Sprachen-Übersetzungen | `manifest.json`, `skin.css`, `assets/` |
| **v2 (Layout)** | Ergänzt validiertes Layout-JSON zum Umordnen von Standard-Arbeitsbereichsblöcken | `+ layout.json` |
| **v3 (Deklarative offene Skins)** | Baut komplette Oberflächen aus freigegebenen HTML-/SVG-Elementen und berechtigten Bindings neu auf, gestaltet `Host Chrome`, dockt `voice.plugin-rail` an und aktiviert `Stage Surface` | `+ components.json`, `content.json`, `chrome.json` |
| **v4 (Begrenzte Wasm-Erweiterungen)** | Führt begrenzte Wasm-Logik in kontrollierten Workern mit 48-KiB-berechtigten Datenprojektionen, dynamischem DOM-/SVG-Rendering und isoliertem lokalem Einstellungsspeicher aus; **Skin-JavaScript wird nur validiert und gecacht, niemals ausgeführt** | `+ plugins.json` + `.wasm` |

::: tip Visueller Live-Skin-Editor
Während du dich in einem Sprachraum befindest, in einem anderen Tab desselben Browsers bei `/admin` anmelden, um den integrierten Skin-Editor zu aktivieren und Komponentenlayouts direkt per Ziehen anzupassen.
:::

## Entwicklungsressourcen & Referenz-Skins

- **Vollständige Spezifikation (auf dieser Seite)**: [Vollständige Entwicklungs- & Beispielreferenz zum Skin-System (`.wskin`)](/de/reference/skin-development) (Repository-Quelle: [docs/SKIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md))
- **Agent Skill**: [.agents/skills/webspeak-skin-development/SKILL.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md)
- **Referenzpakete im Repository**:
  - [Classic 4.1.22 (`ts3-classic-console`)](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/examples/ts3-classic-console) — helles klassisches Layout, App-Menü und angeheftete Plugin-Leiste (`npm run skin:classic:build`)
  - [ILLUSIA Voice](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/ILLUSIA-VOICE.md) — umfassende Grafik- & visuelle Styling-Referenz
  - [KAAK Voice](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/KAAK-VOICE.md) — linke Symbolleiste und Beispiel für persistenten Arbeitsbereich
  - [Host Chrome Toolbar](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/HOST-CHROME-TOOLBAR.md) — Minimalbeispiel für Toolbar-Chrome & Andocken von Wiederherstellungs-Slots
  - [Stage Surface](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/examples/stage-surface) — eigener Skin, der Plugin-Tab-Leiste und aktive App-Stage in getrennten Bereichen platziert

## Im Skin-Store veröffentlichen

1. Das `.wskin`-Archiv in einem eigenen öffentlichen GitHub-Repository entwickeln, paketieren und sowohl mit dem Client- als auch dem Server-Importer validieren.
2. Im Repository-Wurzelverzeichnis (außerhalb des `.wskin`-Archivs) eine `skin.json` mit übereinstimmender `id`, `version`, `minAppVersion`, `package.ref` (unveränderlicher Tag oder vollständiger 40-stelliger Commit-SHA), `package.path` und **64-stelligem SHA-256 in Kleinbuchstaben** ablegen.
3. Einen PR einreichen, der das Repository in `index.json` von [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) ergänzt. Für künftige Releases muss nur noch `skin.json` im eigenen Repository aktualisiert werden.
