# Skins auswählen und verwalten

Skins bestimmen das Aussehen der Startseite, des Sprachraums und der Demo. Jede Person im Raum kann einen eigenen Skin wählen. Die Verwaltungskonsole behält ihr eigenes Design.

## Skin wechseln {#choose}

1. Öffne auf der Startseite oder im Raum das Skin-Menü in der Kopfzeile. Tippe auf dem Smartphone im Raum zuerst auf **Mehr**.
2. Wähle **Tagesmodus Pro** oder **Nachtmodus Pro**. Für das ursprüngliche Layout wähle den Tages- oder Nachtmodus ohne den Zusatz Pro.
3. Lade die Seite neu. Deine Auswahl bleibt erhalten, solange der Browser Websitedaten speichern kann und der Skin verfügbar ist.

![Skin-Menü mit den beiden Pro-Skins vor den ursprünglichen Modi](/screenshots/webspeak-de-menu.png)

_Die Abbildung zeigt die Reihenfolge im Entwicklungsstand von `master`. In Version 0.3.9 kann sie abweichen._ [Änderungen im Hauptzweig](/de/guide/changelog#unreleased)

## Welcher Skin wird beim Start verwendet? {#default}

Deine im Browser für diese Website gespeicherte Auswahl hat Vorrang, solange der Skin verfügbar ist. Andernfalls gilt der Standard der Instanz. Ohne Vorgabe wird **Tagesmodus Pro** verwendet.

Legt die Administration den Nachtmodus Pro als Standard fest, sehen neue Gäste diesen Modus. Wer schon Classic gewählt hat, behält Classic.

## Apps im Pro-Arbeitsbereich {#apps}

Wähle bei geöffneter rechter Spalte **Angeheftete Apps verwalten** und dann **App-Bibliothek öffnen**. Bei eingeklappter Spalte findest du die Bibliothek oben in der Symbolleiste.

Nach dem Öffnen einer aktivierten App kannst du zum Chat wechseln. Beim Ein- und Ausklappen der Seitenleiste bleibt die angedockte App geladen.

[Bibliothek oder Skin-Menü fehlt?](/de/faq/#skins)

## Skins für eine Instanz installieren {#manage}

1. Öffne unter `/admin/skins` den Skin-Store und wähle einen Skin aus dem [Community-Katalog](https://github.com/Huddle-Up-Forge/webspeak-skins). Alternativ kannst du eine `.wskin`-Datei bei den Skins der Instanz hochladen.
2. Aktiviere den installierten Skin. Soll er neuen Gästen angezeigt werden, lege ihn als Standard fest. Prüfe die Startseite in einem neuen Browserprofil.

**Geschützt** sind beide Pro-Modi, der ursprüngliche Tages- und Nachtmodus, ILLUSIA, Classic und KAAK. Sie lassen sich weder deaktivieren noch ersetzen oder entfernen. KAAK wird mitgeliefert und benötigt die Zustimmung zu Drittanbieterinhalten. Gäste können diese im Skin-Menü ändern.

## Eigenen Skin erstellen {#author}

Beginne mit dem [Beispiel für den geteilten Arbeitsbereich](/de/reference/skin-development#workspace) und wähle eine Manifestversion. Verwende eine eigene ID. Hinweise zur Veröffentlichung findest du im [Entwicklungsleitfaden](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md) und im [Agent Skill für Skins](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md).
