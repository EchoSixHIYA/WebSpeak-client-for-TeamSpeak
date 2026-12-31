# Verwaltung und TeamSpeak-Einstellungen

Unter `/admin` kannst du das Gateway konfigurieren, den Gastzugriff verwalten und aktive Sitzungen prüfen. Sichere vor einem Umzug das gesamte Datenverzeichnis einschließlich `webspeak.db` und `master.key`.

## Konsolen-Routen

| Route | Zuständigkeit |
| --- | --- |
| `/admin` | Übersicht, Server und Zugriffsregeln, WebRTC-, Netzwerk-, Sprach- und Relay-Einstellungen, Einladungen, aktive Sitzungen, Protokolle, Diagnosen, Backups und Release-Prüfung |
| `/admin/sounds` | Verwaltung von Kanaltönen (chinesische / englische Standardansagen oder eigene Audiodateien für Beitritt, Verlassen und Verbindungsabbruch) |
| [`/admin/skins`](/de/extensions/skins#manage) | Integrierte und installierte Skins, Standard-Skin-Auswahl sowie GitHub-Skin-Store |
| [`/admin/plugins`](/de/extensions/plugins#setup) | Installation funktionaler Plugins, Codeprüfung, Vertrauen/Aktivierung, öffentliche/private Konfiguration, angeheftete Verknüpfungen und Anwendungs-Origin |
| `/admin/ts-admin` | Optionale TeamSpeak-Verwaltungsverbindung (nur im Modus mit festem Server) |

## Zugriffsmodi & Zielauflösung

Unter **Server** stehen zwei Zugriffsmodi zur Wahl:

1. **Modus mit festem Server**: Besucher verbinden sich ausschließlich mit dem einen administrativ hinterlegten TeamSpeak-Ziel. **Erforderlich**, wenn der TeamSpeak-Server auf demselben Host oder im privaten Netzwerk läuft.
2. **Offener Modus**: Besucher können öffentliche TeamSpeak-Adressen eingeben und mehrere Server-Tabs verwalten; Loopback- (`127.0.0.1` / `::1`) und private Ziele werden zum Schutz vor SSRF standardmäßig blockiert.

Unterstützte Formate für Zieladressen:

- **SRV-Auflösung**: Nur den Hostnamen eingeben (z. B. `voice.example.com`) und den Port leer lassen, um `_ts3._udp`-SRV-Einträge aufzulösen; ohne Eintrag gilt `9987`.
- **Expliziter Port**: `voice.example.com:12345` oder `voice.example.com#12345` eintragen (hat Vorrang vor SRV).
- **TeamSpeak-Nickname**: Unterstützt die Auflösung registrierter TeamSpeak-Server-Nicknamen.
- **IPv6-Literal**: Im Format `[2001:db8::1]#9987` eintragen.

Administratoren können außerdem **zeitlich begrenzte private Arbeitsbereichs-Einladungslinks** für den Beitritt mit einem Klick erzeugen.

## Kanaltöne (`/admin/sounds`)

Chinesische oder englische Standardansagen auswählen oder eigene Audiodateien getrennt hochladen für:

- Mitglied hat den Kanal betreten
- Mitglied hat den Kanal verlassen
- Verbindung getrennt

Beim Zurücksetzen eines Tons wird wieder die gewählte Standardsprache verwendet. Besucher können zudem in den Audioeinstellungen ihres Browsers sämtliche Benachrichtigungs- und Kanaltöne gemeinsam stummschalten.

## Optionale TeamSpeak-Verwaltung (`/admin/ts-admin`)

::: info Unabhängig von der normalen Sprache
WebSpeak-Administration und normale Sprachsitzungen von Besuchern benötigen **keine** Query-Zugangsdaten.
:::

Im **Modus mit festem Server** lässt sich unter `/admin/ts-admin` eine optionale Verwaltungsverbindung über drei Protokolle einrichten:

1. **WebQuery (Empfohlen, TS3 ab 3.12 & TS6)**
   - WebQuery auf dem TeamSpeak-Server aktivieren und von einem berechtigten TS-Administrator einen API-Schlüssel erstellen lassen.
   - HTTP-/HTTPS-URL des TS-Query-Dienstes und API-Schlüssel eintragen (gemeint ist der TS-Query-Endpunkt, nicht die WebSpeak-Webseite).
   - Die virtuelle Server-ID `0` wählt den Sprachport des festen Ziels aus; bei eingeschränkten Schlüsseln die freigegebene virtuelle Server-ID angeben.
   - Leseschlüssel dienen zur Ansicht; Änderungen erfordern einen schreibbaren Geltungsbereich und entsprechende TS-Rechte.
2. **ServerQuery SSH**
   - Query-Host (leer übernimmt das feste Ziel), Port, Benutzername, Passwort sowie einen **vertrauenswürdigen Hostschlüssel-Fingerabdruck** eintragen.
   - Hinweis: Gemeint ist der Query-SSH-Dienst von TeamSpeak, kein SSH-Zugang zum Betriebssystem.
3. **ServerQuery TCP (nur TS3)**
   - Unverschlüsselt; ausschließlich in vollständig vertrauenswürdigen internen Netzen verwenden.

Nach erfolgreicher Verbindung lassen sich Servereinstellungen, Kanäle (erstellen/umbenennen/löschen), Mitglieder (verschieben/ausschließen/sperren), Servergruppen und Sperren einsehen und verwalten:

- Jede Schreibaktion verlangt eine Bestätigung, prüft TS-Serverrechte und wird niemals automatisch wiederholt.
- Sperren gelten anhand der **UID** des Mitglieds – WebSpeak sperrt niemals die gemeinsame Gateway-IP.
- Zugangsdaten werden serverseitig verschlüsselt und nie an den Browser zurückgegeben.

### TeamSpeak-Floodschutz für Clients {#client-antiflood}

Bei der ersten Anmeldung erscheint ein Hinweis zur gemeinsamen Gateway-IP. Nach Bestätigung wird er in diesem Browser ausgeblendet. Der Aufruf der Konsole ändert keine Serverwerte.

1. Öffnen Sie bei festem Ziel `/admin/ts-admin`. Verbinden Sie ein Query-Konto mit Schreibrechten für den Floodschutz und wählen Sie in der Übersicht **TeamSpeak-Floodschutz für Clients**.
2. Notieren Sie die aktuellen Werte. Pro Tick werden Punkte abgebaut. Die Grenzwerte regeln Befehle und neue IP-Verbindungen. Lassen Sie den Schutz auf öffentlichen Servern aktiv und erhöhen Sie den IP-Grenzwert bei Fehlalarmen schrittweise.
3. Nach der Bestätigung gelten nur die geänderten Werte für den gesamten virtuellen Server. Bei unvollständigen Daten ist die Bearbeitung gesperrt. Laden Sie nach fremden Änderungen die Ansicht neu. ServerQuery-Limits und Ausnahmelisten bleiben unverändert.

## Referenz der Umgebungsvariablen

In SQLite gespeicherte Konsoleneinstellungen haben für die meisten Optionen Vorrang vor Umgebungsvariablen. Wichtige Startvariablen sind:

| Variable | Beschreibung | Standard |
| --- | --- | --- |
| `WEBSPEAK_DATA_DIR` | Persistentes Verzeichnis für `webspeak.db`, `master.key` usw. | `data/` (Docker: `/data`) |
| `WEBSPEAK_TRUSTED_PROXIES` | Kommagetrennte IPs/CIDRs, deren Weiterleitungs-Header (`X-Forwarded-For` / `CF-Connecting-IP`) vertraut wird | Nur Loopback |
| `WEBSPEAK_VOICE_INGRESS_MODE` | Sprach-Ingress-Modus: `auto` / `cloudflare-tunnel` / `direct-dns` | `auto` |
| `WEBSPEAK_VOICE_PROFILE` | Audio-Timing-Profil: `auto` (adaptiv) / `adaptive` / `legacy` | `auto` |
| `WEBSPEAK_VOICE_OPUS_WS` | Auf `0` setzen, um PCM auf dem kompatiblen WebSocket-Pfad zu erzwingen | Im adaptiven Modus aktiv |
| `WEBSPEAK_TURN_REST_URLS` | Kommagetrennte `turn:`- / `turns:`-Endpunkte | Leer |
| `WEBSPEAK_TURN_REST_SECRET` | Gemeinsames `static-auth-secret` passend zu coturn | Leer |
| `WEBSPEAK_TURN_REST_TTL_SECONDS` | Gültigkeitsdauer temporärer TURN-Zugangsdaten in Sekunden | `21600` |
| `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY` | `all` (direktes UDP zuerst) oder `relay` (nur zur Fehlersuche) | `all` |
| `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` | JSON-Array externer ICE-/TURN-Server für die Bildschirmfreigabe | TeamSpeak-STUN |
| `WEBSPEAK_SCREEN_SFU` | Auf `0` setzen und neu starten, um das automatische Gateway-SFU-Fallback abzuschalten | Mit WebRTC aktiv |
| `WEBSPEAK_PLUGIN_PORT` / `WEBSPEAK_PLUGIN_HOST` | Listen-Port und Host der Laufzeit für funktionale Plugins | `3042` / `0.0.0.0` |
| `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` | Anfänglicher separater HTTPS-Origin für Plugins | Leer |
| `WEBSPEAK_MODE` | Auf `relay` setzen, um einen verteilten Relay-Knoten zu starten | Gateway-Modus |

::: tip Veraltete Felder
Eine bestehende `config.json` importiert beim ersten Start einmalig `tsHost`, `tsPort` und `tsServerPassword`. Historische Felder wie `voiceToken`, `tsApiKey`, `tsQueryPort`, `port` und `maxClients` werden nicht mehr verwendet.
:::
