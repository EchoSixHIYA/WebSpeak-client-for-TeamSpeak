# Audioeinstellungen und Wiederverbindung

Bei Hintergrundgeräuschen hilft die Rauschunterdrückung. Schwankt die Lautstärke, prüfe die automatische Verstärkungsregelung (AGC). Bei Tonausfällen nach dem Sperren des Bildschirms oder einem App-Wechsel prüfe die Hintergrundverbindung.

## Signalkette des Mikrofons

```text
getUserMedia (EC=on, AGC=off, NS=mode-exclusive)
  → MediaStreamSource
  → [Neural modes] BiquadFilter (80 Hz high-pass, Q=0.707)
  → [Neural modes] GTCRN / RNNoise (AudioWorklet, 48 kHz)
  → mic-agc-worklet (adaptive digital gain targeting -20 dBFS)
  ├→ MediaStreamDestination (WebRTC sender + level meter)
  └→ GainNode (manual input volume) → mic-capture-worklet (20 ms compat PCM)
```

## Vierstufige Mikrofon-Rauschunterdrückung (GTCRN / RNNoise) {#_1-vierstufige-mikrofon-rauschunterdruckung-gtcrn-rnnoise}

| Modus | Modell & Größe | Frame & Zusatzlatenz | Hinweise |
| --- | --- | --- | --- |
| **GTCRN (Standard, Stark)** | 23,7K Parameter, `gtcrn.wasm` ≈ 197 KB (≈ 116 KB gzip) | 768 Samples ≈ `16 ms` @48 kHz | Leichtgewichtiges neuronales Modell (ICASSP 2024); höhere Qualität als RNNoise bei ähnlichem Bedarf |
| **RNNoise (Leicht)** | ≈ 85 KB (≈ 157 KB SIMD) | 480 Samples ≈ `10 ms` @48 kHz | Ideal für leistungsschwächere Geräte und als Fallback |
| **Browser-APM (Standard)** | Im Browser integriert | Vom Browser gesteuert | Verwendet `noiseSuppression: true` |
| **Aus** | — | `0 ms` | Unverarbeitete Aufnahme |

Wichtige Eigenschaften:

- **Gegenseitiger Ausschluss**: Neuronale Modi schalten die Browser-Rauschunterdrückung ab, um Verzerrungen durch doppelte Verarbeitung zu vermeiden, und schalten einen `80 Hz`-Hochpassfilter vor, um Lüfter- und Tischbrummen zu entfernen.
- **Vorab geladenes Fallback**: Beide neuronalen Engines benötigen `AudioWorklet` und einen `48 kHz`-AudioContext. Modelle werden **vor** der Mikrofonabfrage vorgeladen, sodass Fehler sauber auf Browser-Rauschunterdrückung zurückfallen, ohne einen zweiten Berechtigungsdialog auszulösen; die Audioeinstellungen zeigen stets die **tatsächlich aktive Engine samt Fallback-Grund**.
- **Original vs. Verarbeitet (A/B-Mikrofontest)**: Zeichnet eine 5-Sekunden-Probe auf und bietet sowohl das Rohsignal als auch die Spur mit Rauschunterdrückung + AGC direkt im Vergleich zum Abhören an.
- **CSP-Hinweis bei Reverse Proxys**: Setzt ein Proxy eine strenge `Content-Security-Policy`, müssen `wasm-unsafe-eval` und `worker-src 'self' blob:` erlaubt sein.

Vollständige technische Parameter & manuelle Prüfung: [Rauschunterdrückung und Mikrofonverstärkung](/de/reference/microphone-processing).

## Automatische Mikrofonverstärkung (AGC) {#_2-automatische-mikrofonverstarkung-agc}

Seit `v0.3.6` standardmäßig über ein eigenständiges `mic-agc-worklet` aktiv (in den Audioeinstellungen abschaltbar), gleicht die Uplink-Lautstärke jedes Sprechers auf etwa **`-20 dBFS`** an:

- **Null zusätzliche Frame-Latenz**: Arbeitet direkt im 128-Sample-Render-Quantum ohne Lookahead-Puffer; Spitzen werden durch einen Soft-Knee-Limiter bei `-3 dBFS` abgefangen.
- **Grundrauschen-bewusst**: Spektrale Flachheit erkennt rauschartige Abschnitte und begrenzt die Verstärkung gegen eine `-50 dBFS`-Rauschgrenze; in Sprechpausen klingt die Verstärkung sanft ab, damit Raumrauschen nicht hochgezogen wird.
- **Respektiert manuellen Regler**: Sitzt vor dem manuellen Eingangsregler (`0 %` bleibt vollständig stumm).
- **Fehlertolerant**: Schlägt das Laden des Worklets fehl oder tritt ein Laufzeitfehler auf, wird AGC sauber umgangen, während Rauschunterdrückung und Sprachübertragung weiterlaufen.

Vollständiger Verstärkungsalgorithmus & Latenzbudget: [Rauschunterdrückung und Mikrofonverstärkung](/de/reference/microphone-processing).

## Hintergrund- & Sperrbildschirm-Gespräche {#_3-hintergrund-sperrbildschirm-gesprache}

Seit `v0.3.4` automatisch aktiv (benötigt WebRTC; kein manueller Schalter) mit getrennter Strategie für Desktop und Mobilgeräte:

- **Minimierte Desktop-Browser**: Halten die vollständige Vordergrund-Verarbeitungskette aktiv (GTCRN/RNNoise, AGC, Eingangsverstärkung und VOX laufen weiter). Bei der Rückkehr in den Vordergrund vergleicht eine Gesundheitsprüfung RTP- und Aufnahmezähler und wechselt für den Rest des Gesprächs nur dann auf die rohe Mikrofonspur, wenn der Verarbeitungsgraph tatsächlich stehen geblieben ist. Auf dem Desktop gibt es zusätzlich die Option **Begleitton beim Minimieren beibehalten** (standardmäßig aus).
- **Mobile Browser, PWAs & Shells**: Schalten beim Ausblenden oder Sperren denselben WebRTC-Sender per `replaceTrack` nahtlos auf die rohe Mikrofonspur um (um angehaltene Web-Audio-Graphen zu umgehen) und stellen die Verarbeitung wieder her, sobald der Vordergrund-`AudioContext` wieder läuft. Der Wechsel fordert nie erneut Berechtigungen an, hebt nie die Stummschaltung auf und verhindert automatische TeamSpeak-„Abwesend“-Status, die Sprache verwerfen.

::: info Diagnoseexport
Hintergrundaufnahmen bleiben von Energiesparrichtlinien des Browsers und Betriebssystems abhängig; WebSpeak verwendet keine künstlichen Stille-Audio-Tricks. Zur Fehlersuche in den Vordergrund zurückkehren (ohne neu zu laden) und im Panel **Sprachstatus** auf **Audio- & Hintergrundgesprächs-Diagnose exportieren** klicken – der Export enthält nur Zähler und Lebenszyklusereignisse, niemals Tonaufnahmen oder Chattexte.
:::

Alle Details: [Anrufe im Hintergrund und bei gesperrtem Bildschirm](/de/reference/background-calls).

## Dreischichtige Heartbeats & Browser-Wiederverbindung {#_4-dreischichtige-heartbeats-browser-wiederverbindung}

WebSpeak kombiniert drei Liveness-Signale, damit kurzzeitige Aussetzer der WebSocket-Steuerebene laufende WebRTC-Gespräche nicht beenden:

| Schicht | Signal | Wovor sie schützt |
| --- | --- | --- |
| **Protokoll** | Gateway-WebSocket `ping` / `pong` alle `30 s` | Tote TCP-Verbindungen oder abgebrochene Proxy-Strecken |
| **Anwendung** | Browser-`clientPing` alle `20 s`, plus eine `4 s`-Vordergrund-Prüfung bei Rückkehr | Proxys, die `pong`-Frames verschlucken, oder vom OS eingefrorene Tabs |
| **Medien** | WebRTC-RTP- / kompatibler PCM-Uplink innerhalb der letzten `15 s` | Hält aktive Gespräche in der Kulanzzeit am Leben, solange Audio fließt |

Bei unerwarteten Gateway-Abbrüchen versucht der Browser eine Wiederverbindung mit begrenztem exponentiellem Backoff samt Jitter (`1s → 2s → 4s → 8s → 15s`, bis zu 10 Versuche) und behält Server, Kanal, Nicknamen sowie Einladungsziel bei. Endgültige Trennsignale – manuelles Trennen, `teamSpeak-kicked`, Beendigung durch Administratoren oder Konfigurations-/Richtlinienablehnungen – stoppen automatische Versuche sofort.

Vollständige Close-Code-Matrix, Vordergrund-Probes & Gateway-Logfelder: [Heartbeats, Zeitlimits und Wiederverbindung](/de/reference/heartbeat-and-reconnect).
