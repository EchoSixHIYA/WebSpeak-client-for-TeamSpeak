# Funktionale Plugins (`.wplugin`)

Funktionale Plugins (`.wplugin`) sind eigenständige, von Skins entkoppelte Anwendungen. Sie bestehen aus regulären HTML-/CSS-/JS-Frontends und optionalen Node.js-Backends und ermöglichen beispielsweise Musiksteuerungen, P2P-Dateiübertragungen, gemeinsames Videoschauen oder kollaborative Whiteboards.

## 1. Betriebsvoraussetzung: Separater HTTPS-Anwendungs-Origin

Die Plugin-Laufzeit lauscht standardmäßig auf `0.0.0.0:3042`. **Öffentliche Bereitstellungen müssen Plugins zwingend über einen separaten HTTPS-Origin ausliefern** – niemals über denselben Origin wie die WebSpeak-Hauptseite – damit Cookies, Speicher und DOM sauber isoliert bleiben.

```txt
# WebSpeak-Hauptseite
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}

# Separater Plugin-Origin (alle Pfade, WebSocket-Upgrades & ungepuffertes SSE weiterleiten)
apps.example.com {
  reverse_proxy 127.0.0.1:3042
}
```

Den öffentlichen Origin (z. B. `https://apps.example.com`) unter `/admin/plugins` → **Anwendungslaufzeit** speichern; Konsoleneinstellungen überschreiben `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` und widerrufen bei Änderung bestehende Plugin-Sitzungen. Lokal koppelt sich `127.0.0.1` automatisch mit `localhost:3042` (und umgekehrt), um die Origin-Isolation beizubehalten.

::: danger Vertrauens- & Sicherheitsgrenzen
- **Frontend**: Läuft in einem Iframe mit isoliertem Origin und regulären Browserfunktionen.
- **Optionales Node-Backend**: Läuft in einem Kindprozess mit den **Betriebssystemrechten des WebSpeak-Dienstkontos**. Getrennte Verzeichnisse und das 256-MiB-JS-Heap-Limit dienen der Fehlerisolation und sind **keine Sicherheits-Sandbox gegen nicht vertrauenswürdigen Code**.
- **Manuelle Codeprüfung**: Administratoren müssen Code und Abhängigkeiten prüfen, einen Geltungsbereich festlegen und das Plugin ausdrücklich als **Vertrauenswürdig** markieren, bevor es aktiviert wird. **Jedes Plugin-Update entzieht das Vertrauen und deaktiviert die App** bis zur erneuten Prüfung.
:::

## 2. Apps installieren, konfigurieren & starten

1. `/admin/plugins` öffnen und eine App aus [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) installieren oder ein lokales `.wplugin`-Archiv hochladen.
2. Repository und deklarierte Fähigkeiten prüfen, anschließend den Geltungsbereich wählen:
   - **Bereich `server`**: Gruppiert Teilnehmer nach dem tatsächlichen TeamSpeak-`host:port` und Kanal (wird beim Kanalwechsel neu geöffnet).
   - **Bereich `instance`**: Teilt den Kontext über alle verbundenen Besucher desselben Sprach-Gateways hinweg und aktualisiert Kanalwechsel live.
3. Öffentliche Einstellungen sowie optionale **private Einstellungen** konfigurieren (mit `master.key` verschlüsselt und ausschließlich an das aktivierte Node-Backend übergeben):
   - Erweiterte Einstellungen aufklappen und **Private Einstellungen ersetzen** (Wurzeltyp `object`) wählen, um Schlüssel wie `baseUrl` oder API-Tokens anzulegen. Beim Ersetzen alle benötigten privaten Felder erneut ausfüllen; auf **Beibehalten** belassen, wenn nur öffentliche Werte geändert werden.
   - Für P2P-Dateitransfer, gemeinsames Anschauen und TSMusicBot sind eigene Formulare integriert; alle übrigen Apps nutzen den generischen Feldeditor.
4. Optional **An Sprach-Werkzeugleiste anheften** aktivieren, das Plugin als **Vertrauenswürdig** markieren und einschalten.
5. In einem Sprachraum innerhalb dieses Geltungsbereichs die App über die App-Bibliothek oder die angeheftete Leiste öffnen:
   - **Gemeinsame Arbeitsbereichs-Stage**: Die integrierten Skins Tag/Nacht sowie unterstützende offene Skins öffnen die App in einem Tab über die gesamte Mittelspalte. Der Wechsel zurück zum Sprach-Tab erhält Iframe und Sitzung live; das Schließen des Tabs beendet sie.
   - **API-v3-Bestätigungsabfragen**: Apps, die `host.audio.control` oder `host.chat.send` deklarieren, verlangen bei jedem Öffnen eine ausdrückliche Zustimmung des Nutzers.

## 3. Paketaufbau & API v2 / v3

Als Startpunkt dient die Vorlage unter [docs/templates/plugin-app/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/templates/plugin-app):

```text
my-app/
  manifest.json
  client/
    index.html
    main.js
    style.css
    assets/icon.png     # Optional: statisches PNG, 128×128 empfohlen, ≤ 64 KiB
  server/               # Optional: bei reinen Frontend-Apps weglassen
    main.mjs
    node_modules/       # Optional: geprüfte Laufzeitabhängigkeiten (Host führt nie npm install aus)
```

Minimale API-v3-`manifest.json`:

```json
{
  "apiVersion": 3,
  "id": "community.my-app",
  "name": "My Application",
  "version": "1.0.0",
  "author": "Author",
  "license": "MIT",
  "description": "An independently implemented WebSpeak application",
  "scopes": ["server", "instance"],
  "capabilities": ["host.theme.read", "host.window.control"],
  "client": { "entry": "client/index.html" },
  "server": { "entry": "server/main.mjs" }
}
```

### Stabile API-v3-Host-Fähigkeiten

Bestehende Pakete mit `apiVersion: 2` bleiben voll unterstützt. `apiVersion: 3` folgt dem Prinzip minimaler Rechte und deklariert bis zu 32 Fähigkeiten, die über `await webspeak.invoke(capability, args)` aufgerufen werden:

| Fähigkeit | Verhalten | Bestätigung beim Öffnen |
| --- | --- | --- |
| `host.theme.read` | Liest semantische CSS-Tokens `{theme, language, tokens}` und empfängt Live-Theme-Updates | Nein |
| `host.window.control` | Führt `{action: "minimize" \| "maximize" \| "close"}` auf dem Host-Fenster aus | Nein |
| `host.session.read` | Liest Verbindungszustand, eigene `id`/`nickname` und aktuelle `channelId` (keine Zugangsdaten oder Serveradresse) | Nein |
| `host.directory.read` | Ergänzt öffentliche Kanalmitglieder und Mitglieds-`uid` im Kontext | Nein |
| `host.audio.read` | Liest Verbindungs-, Mikrofon-Stumm- und Ausgabe-Stumm-Zustände | Nein |
| `host.audio.control` | Ruft `{action: "toggleMicrophone" \| "toggleOutputMute" \| "openSettings"}` auf | **Ja** |
| `host.chat.send` | Sendet eine Klartextnachricht `{text}` als aktiver Nutzer in den aktuellen Kanal | **Ja** |

### Frontend- & optionales Node-Backend-Beispiel

::: code-group

```js [client/main.js]
const ctx = await window.webspeak.ready
const unsubscribe = window.webspeak.onContextChange((next) => {
  // Auf Änderungen von Theme, Sprache, Kanal oder Mitgliedern reagieren
})

// Optionales Node-Backend aufrufen (ctx.serverUrl ist bei reinen Frontend-Apps null)
const res = await fetch(`${ctx.serverUrl}/ping`, {
  signal: window.webspeak.signal,
})

if (window.webspeak.capabilities.includes('host.window.control')) {
  await window.webspeak.invoke('host.window.control', { action: 'minimize' })
}
```

```js [server/main.mjs]
export default async function activate({ dataDir, config, publicConfig, events, signal, log }) {
  return {
    handle(req, res) {
      // req.webspeak wird vom Host verifiziert (self / connection / scope)
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ ok: true, user: req.webspeak.self.id }))
    },
    upgrade(req, socket, head) {
      // Eigener WebSocket-Handler
    },
    async stop() {
      // Persistente Daten sichern und aufräumen
    },
  }
}
```

:::

### Paketierung & Entwickler-Links

Paketierung mit dem eigenständigen Build-Skript (kann direkt ins eigene Plugin-Repository kopiert werden):

```bash
node scripts/build-plugin.mjs docs/templates/plugin-app /tmp/application.wplugin
```

- **Vollständige Spezifikation (auf dieser Seite)**: [Vollständige Entwicklungsreferenz für funktionale Plugins (`.wplugin`)](/de/reference/plugin-development) (Repository-Quelle: [docs/PLUGIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md))
- **Agent Skill**: [.agents/skills/webspeak-plugin-development/SKILL.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md)
- **Offizieller Katalog**: [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) (erfordert einen vollständigen 40-stelligen Commit-SHA als `package.ref` und 64-stelligen SHA-256)
