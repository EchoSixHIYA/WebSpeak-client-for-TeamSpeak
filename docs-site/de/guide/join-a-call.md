# Zum ersten Mal einem Sprachkanal beitreten

Öffne die WebSpeak-Einladung im Browser. Du brauchst einen Spitznamen und ein Mikrofon. Möchtest du eine eigene Instanz betreiben? Dann lies die [Installationsanleitung](/de/guide/getting-started).

## 1. Die richtige Adresse wählen {#address}

| Was du erhalten hast | So geht es weiter |
| --- | --- |
| Eine Einladung mit `https://` | Öffne den vollständigen Link einschließlich aller Einladungsparameter im Browser. |
| Eine WebSpeak-Adresse | Öffne die Startseite. Fragt sie nur nach Spitzname und Kanal, hat der Betreiber den Server bereits festgelegt. |
| Eine TeamSpeak-Adresse wie `voice.example.com:12345` | Öffne eine vertrauenswürdige WebSpeak-Instanz, bei der du den Server selbst wählen kannst. Gib dort Adresse und Sprachport ein. |

Lass den Port leer, damit das Gateway den SRV-Eintrag der Domain abfragt. Auch die Eingabe von `9987` überspringt diese Suche. Port `3040` gehört üblicherweise zum WebSpeak-Gateway.

## 2. Dem Kanal beitreten {#join}

![Startseite mit festem Server](/screenshots/webspeak-de-home.png)

1. Wähle einen Spitznamen und gib bei Bedarf das Serverpasswort ein. Geschützte Kanäle fragen separat nach einem Kanalpasswort.
2. Lass das Kanalfeld für den Standardkanal leer. Wähle **Sprachbereich betreten** und erlaube den Mikrofonzugriff.
3. Suche dich in der Mitgliederliste. Klicke auf den Namen eines anderen Kanals, um zu wechseln. Öffne auf dem Smartphone zuerst die Kanalliste.

![Sprachraum mit Kanälen, Mitgliedern und Audiosteuerung](/screenshots/webspeak-de.png)

## 3. Beide Richtungen testen {#test}

Setze Kopfhörer auf. Starte unter **Audiokonfiguration** den **Mikrofontest** und höre dir die Aufnahme an. Damit prüfst du Aufnahme und Wiedergabe auf deinem Gerät. Sprich dann abwechselnd mit jemandem im selben Kanal und beobachte die Sende- und Empfangswerte unter **Sprachstatus**.

- **Die Aufnahme bleibt stumm.** Prüfe die Mikrofonrechte im Browser und im Betriebssystem. Wähle den richtigen Eingang und beobachte den Pegel beim Sprechen.
- **Du hörst die Aufnahme, andere hören dich nicht.** Prüfe Stummschaltung und Kanal. Steigt der Sendewert beim Sprechen?
- **Du hörst andere nicht.** Bitte jemanden, ein paar Sekunden zu sprechen. Steigt der Empfangswert, prüfe Ausgabegerät, Lautsprecherschalter und die Lautstärke dieser Person. Andernfalls prüfe die [Sprachübertragung](/de/config/audio-and-calls).

Wähle vor dem Neuladen oder Verlassen unter **Sprachstatus** die Option **Audio- und Hintergrundanrufdiagnose exportieren**. Notiere Gerät, Browser und Uhrzeit. Weitere Schritte findest du in der [Fehlerbehebung](/de/faq/).

## 4. Die Identität behalten {#identity}

Um Serverrechte zu behalten, öffne vor dem Beitritt die Identitätsoptionen und wähle **Identität importieren**. Ziehe die TeamSpeak-Datei (`.ini`) hinein oder füge den Eintrag `identity=...` ein. Derselbe Spitzname allein reicht nicht. Exportiere die Identität vor einem Gerätewechsel oder dem Löschen der Browserdaten.

::: warning Die Identitätsdatei enthält einen privaten Schlüssel
Die ausgewählte Identität wird beim Anmelden an das WebSpeak-Gateway übertragen. Importiere sie nur auf vertrauenswürdigen Seiten. Veröffentliche weder Identitäten noch Einladungslinks oder Passwörter in Fehlermeldungen.
:::

Als Nächstes kannst du [deinen Bildschirm mit Ton teilen](/de/config/screen-sharing).

## Lite-Modus am Desktop {#lite}

Öffne am Computer das Skin-Menü und wähle **Lite-Modus**. Bestätigst du den Wechsel während eines Gesprächs, verlässt du den Raum. Verbinde dich auf der neuen Seite erneut. Über **Zurück zum normalen Modus** erreichst du wieder Skins, Plugins und alle Audioeinstellungen.

Lite unterstützt Sprachchat, Kanalwechsel, Textchat und [Bildschirmfreigabe](/de/config/screen-sharing#quality). Ein Serverwechsel ist möglich, wenn die Instanz ihn erlaubt. Im Hintergrund pausiert die Darstellung der Listen. Der Chat behält nur die jüngsten Nachrichten.

Unter `/lite/plain/` erfordert der Sprachchat WebRTC. Wenn die Verbindung scheitert, probiere den **Kompatibilitätsmodus** unter `/lite/`.
