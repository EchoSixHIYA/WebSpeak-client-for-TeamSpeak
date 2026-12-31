# Änderungsprotokoll

## Noch nicht veröffentlicht {#unreleased}

Diese Änderungen sind im [Hauptzweig](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master) enthalten und folgen auf Version 0.3.9. Veröffentlichte Pakete und Prüfsummen findest du bei [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases).

- [Beide Pro-Skins](/de/extensions/skins) stehen in Version 1.0.3 oben in der Auswahl. IDs, persönliche Auswahl und Standard der Instanz bleiben erhalten.
- In beiden Pro-Skins stehen deine Statussymbole am Desktop und auf dem Smartphone bündig mit denen anderer Mitglieder. Bei wenig Platz erscheinen die Symbole unter dem Namen. ([#98](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/98))
- Beim Build entstehen aus den `.wskin`-Paketen [bei Bedarf geladene Dateien](/de/reference/skin-development#startup). So blitzen beim Neuladen die Grundfarben nicht mehr auf.
- Runde Ecken an Skin- und Sprachmenüs, Mitgliederkennzeichen, Sprechanzeigen und angedockten Apps wurden wiederhergestellt. Schriftgröße und Abstände der englischen und deutschen Startseite wurden korrigiert.
- Bei eingeklappter rechter Spalte ist die [App-Bibliothek](/de/extensions/skins#apps) über die obere Symbolleiste erreichbar. Beim Öffnen des Sprachstatus erscheint keine zweite Schaltfläche mehr.

## [v0.3.9](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.9) · 2026-12-31

**Die TeamSpeak-UID bleibt beim Neuladen auch mit der voreingestellten Identitätsspeicherung erhalten**

- Beim erneuten Öffnen derselben Website werden gespeicherte und importierte Identitäten auch dann wiederverwendet, wenn das Kontrollkästchen nie geändert wurde. Wer es deaktiviert, verwendet weiterhin eine temporäre Identität.
- **Update** · Eine noch im Browser vorhandene Identität wird automatisch wiederhergestellt. Lassen Sie das Kontrollkästchen bis zum Update aktiviert und behalten Sie die Websitedaten. Wurde die Identität bereits überschrieben, importieren Sie eine zuvor exportierte Sicherung.

[Issue #96](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues/96) · [halcyonmage](https://github.com/halcyonmage)

## [v0.3.8](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.8) · 2026-12-31

**Tagesmodus Pro als Standard und TeamSpeak-Floodschutz in der Verwaltung**

- **Skins** · Tagesmodus Pro und Nachtmodus Pro bieten verstellbare Seitenleisten, austauschbare Chat- und Sprachbereiche sowie Serverwechsel auf Mobilgeräten. Die bisherigen Modi, persönliche Einstellungen und Instanzvorgaben bleiben erhalten.
- **Dunkle Farben** · KAAK und die Pro-Skins zeigen Sprachstatistik, Diagnose, Mikrofonstatus und automatische Verstärkung ohne helle Flecken.
- **Verwaltung** · Beim ersten Aufruf erscheint ein Hinweis zur gemeinsamen Gateway-IP. Bei festem Ziel und passenden Query-Schreibrechten lassen sich Punkteabbau sowie Befehls- und IP-Grenzwerte in der TS-Verwaltung anpassen. Das Update ändert keine TeamSpeak-Einstellungen.
- **Sprache** · Verbesserter Sprachbeginn, Vorrang für Live-Audio bei Überlastung, zuverlässigere WebRTC-Wiederverbindung und TS6-Kanalwechsel. Sprechpausen erzeugen keine RTP-Sequenzlücken mehr. Der Kompatibilitätsmodus unterstützt den v5-Downlink mit Sequenznummern.
- **Betrieb und Dokumentation** · Weboberfläche und vertrauenswürdiges Gateway können getrennt betrieben werden. Android verwendet weiterhin das integrierte Gateway. Neue Screenshots aus echten Sprachräumen und aktualisierte Anleitungen in fünf Sprachen.

## [v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7) · 2026-12-27

**Automatisches Zuschauer-Relay & Gateway-SFU-Fallback für die Bildschirmfreigabe**

- **Zuschauer-Relay standardmäßig aktiv**: Sobald das Video ankommt, nutzen direkt verbundene Zuschauer automatisch ihre Upload-Bandbreite, um bis zu zwei weitere Zuschauer im selben Kanal zu versorgen. Die Schaltfläche mit dem Personensymbol zeigt die aktive Relay-Anzahl an und schaltet das Relay dauerhaft im Browser aus oder ein.
- **Adaptive Videoqualität**: Neue Profile starten mit `1080p @ 60 FPS`, wählbaren Codecs (H.264 / VP8 / AV1) sowie Live-Anzeige von Übertragungsweg und Bildrate. Bei anhaltender Encoder-Überlastung reduziert die Automatik die Qualität einmalig, ohne dass das Fenster erneut ausgewählt werden muss.
- **Automatisches SFU-Fallback**: Bei aktiviertem WebRTC und erreichbarem Medienpfad leitet das Gateway automatisch VP8/Opus-Streams an bis zu 8 Zuschauer weiter (maximal 24 SFU-Endpunkte pro Prozess), falls Direkt- und Zuschauer-Wege scheitern. Zum Deaktivieren `WEBSPEAK_SCREEN_SFU=0` setzen und neu starten.
- **Sprache & Konnektivität**: Transport lässt sich live im Sprachstatus umschalten; verbesserte Wiederherstellung von Mikrofonberechtigungen, Kompatibilitäts-Downlink und Cloudflare-Tunnel-Ingress; ein Verlust des Eingabegeräts unterbricht nicht mehr das Zuhören.
- **Raumsteuerung**: Gespeicherte Server lassen sich sortieren, angeheftete Plugin-Verknüpfungen werden pro Server gespeichert, mobiles Scrollen und Kanalwechsel wurden korrigiert, der Chat wechselt erst nach Beitrittsbestätigung und Verbindungshinweise erscheinen als schwebende Overlays.

## [v0.3.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.6) · 2026-12-21

**Skalierbarer Arbeitsbereich, automatische Mikrofonverstärkung (AGC) & Plugin-API v3**

- **Arbeitsbereich (#81)**: Trennlinien verschieben, um Bereiche anzupassen, Chat für größere Bildschirmfreigaben einklappen und über gemeinsame Arbeitsbereichs-Tabs zwischen Sprachraum und Apps wechseln.
- **Bildschirmfreigabe & Mitglieder**: Vollbildvorschau mit automatischer Decoder-Freigabe beim Ausblenden; Fehler bei Kanalverschachtelung, Avataren und Serverbannern behoben.
- **Automatische Mikrofonverstärkung (#79)**: Standardmäßig aktiv über ein eigenes AudioWorklet (`-20 dBFS`-Ziel), um Lautstärkeunterschiede zwischen Sprechern auszugleichen; in den Audioeinstellungen abschaltbar.
- **Store-Robustheit**: Fallback auf die GitHub Contents API, falls GitHub Raw abbricht oder gedrosselt wird; unterstützt versionierte `.wplugin`-Dateinamen bei voller SHA-256- und Manifest-Prüfung.
- **Erweiterungs-API v3**: Behält API-v2-Kompatibilität bei und ergänzt v3-Apps mit deklarierten Fähigkeiten sowie Bestätigungsabfrage beim Öffnen für `host.audio.control` und `host.chat.send`; neues Skin-Beispiel `Stage Surface` hinzugefügt.

::: tip Upgrade-Erinnerung
Vor jedem Upgrade `webspeak.db` und `master.key` sichern. Nach der Aktualisierung eines Plugins den Code unter `/admin/plugins` erneut prüfen, als vertrauenswürdig markieren und wieder aktivieren.
:::

## [v0.3.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.5) · 2026-12-15

**SRV-Auflösung, intelligente Wiederverbindung & Kanaltöne**

- **Serverauflösung (#78)**: Bei leerem Sprachport fragt das Gateway `_ts3._udp`-SRV-Einträge ab und fällt auf `9987` zurück; explizites `host:port` / `host#port` hat Vorrang. `@honeybbq/teamspeak` auf `1.0.0-beta.24` aktualisiert.
- **Wiederverbindung (#77)**: Das Gateway berücksichtigt aktuellen Audio-Uplink in der Kulanzzeit, damit laufende Gespräche bei verzögerten Pings nicht abbrechen; der Browser verbindet sich nach unerwarteten Abbrüchen automatisch neu und behält das Einladungsziel bei.
- **Desktop-Hintergrundaudio (#75)**: Minimierte Desktop-Browser behalten Rauschunterdrückung, Eingangsverstärkung und VOX bei; mobile Browser wechseln für Gespräche im Sperrbildschirm weiterhin auf die rohe Mikrofonspur.
- **Kanaltöne (#74)**: Chinesische oder englische Standardansagen wählen oder eigene Töne für Beitritt, Verlassen und Verbindungsabbruch unter `/admin/sounds` hochladen.
- **Plugin-Einstellungen & Classic (#73 / #76)**: Verbesserte Prüfungen im generischen Konfigurationseditor und mitgeliefertes offizielles Classic `4.1.22` mit App-Menü.

## [v0.3.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.4) · 2026-12-09

**Automatische Sperrbildschirm-Gespräche, Tunnel-Sprachoptimierung & GTCRN-Rauschunterdrückung**

- Automatische Hintergrund-/Sperrbildschirm-Gespräche aktiviert und Problem behoben, bei dem automatisches TeamSpeak-„Abwesend“ Sprache verwarf (#55).
- Sprache über Cloudflare Tunnel und eingeschränkte Netze durch konsolenverwaltetes TURN-Fallback, automatischen Relay-Neuversuch und adaptive Pufferung verbessert.
- Neuronale **GTCRN**-Rauschunterdrückung neben RNNoise hinzugefügt, plus zweispurigen Original-/Entrauscht-Mikrofontest.
- Andockbare angeheftete Plugin-Leisten (`voice.plugin-rail`) und integrierten Classic-Skin ergänzt.

## [v0.3.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.3) · 2026-11-26

**Release-Prüfung in der Konsole & Ein-Klick-Updates**

- Versionsprüfung über GitHub Releases sowie SHA-256-verifizierte Ein-Klick-Updates mit Gesundheitsprüfung und Rollback für im Vordergrund laufende offizielle Linux-`x64`-Pakete ergänzt.
- Skins können Host-Bedienelemente und Wiederherstellungs-Slots über geschützte Tokens gestalten (#60 / #61 / #62).

## [v0.3.2](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.2) · 2026-11-14

- Gestaltung von Host-Chrome-Dekorationen und geschützte Skin-Wiederherstellung geöffnet (#57); TS3-Versionserkennung verbessert (#46).
- Generischen Plugin-Feldeditor sowie eigene Formulare für P2P-Dateitransfer, gemeinsames Anschauen und TSMusicBot ergänzt.

## [v0.3.1](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.1) · 2026-11-13

- Opus-Kanalzahl bei der WebSocket-Wiedergabe und Stereo-Downlink-Mix in WebRTC erhalten (#54).
- Starke RNNoise-Rauschunterdrückung (#53), exportierbare 2-Minuten-Sprachdiagnose (#49 / #55), Plugin-Starter in der Werkzeugleiste (#56) und ablaufende Arbeitsbereichs-Einladungen hinzugefügt.

## [v0.3.0](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.0) · 2026-11-03

- **Funktionale Plugin-API v2** mit separatem Anwendungs-Origin (Standard `:3042`), optionalen Node-Backends, schwebenden Fenstern, App-Bibliothek und Agent Skill eingeführt.
- Einheitliche instanzweite Freigabe für Drittanbieter-Skins/-Plugins ergänzt und Problem behoben, bei dem native TS-Clients reine Video-Angebote bei Bildschirmfreigaben ignorierten.

## Frühere Versionen (v0.1.3 – v0.2.9)

- **v0.2.9 (2026-10-24)**: Live-Clientverzeichnis ohne Query-Berechtigungen, GitHub-Skin-Store, optionales `/admin/ts-admin`-Panel, direktes Relay-Sprach-Gateway und TS-Kanaltrenner.
- **v0.2.7 – v0.2.8 (2026-10-13 bis 10-17)**: Offener Skin-Editor, mitgeliefertes KAAK-Beispiel, SRV-/Nickname-Auflösung, Multi-Server-Tabs, persistenter lokaler Chat und Korrekturen bei der plattformübergreifenden Freigabe.
- **v0.2.5 (2026-09-27)**: `.wskin`-Pakete, geschützte Skins Tag/Nacht/ILLUSIA und offizieller Skin Agent Skill eingeführt.
- **v0.2.4 (2026-09-22)**: Plattformübergreifende P2P-Bildschirmfreigabe zwischen Browsern und nativen TeamSpeak-6-Clients.
- **v0.2.0 – v0.2.3 (2026-09-10 bis 09-19)**: Offizieller Relay-Modus, IPv6-Ziele, Verschieben von Mitgliedern & Avatare, Browser-Rauschunterdrückung und 5-Sprachen-Lokalisierung.
- **v0.1.3 – v0.1.8 (2026-09-03 bis 09-08)**: Integriertes WebRTC, Migration auf `@honeybbq/teamspeak`, Desktop-Begleitton, Netzwerk-Panel und vereinfachte Docker-Bereitstellung.
