# Rauschunterdrückung und Mikrofonverstärkung

Der Browser verarbeitet das Mikrofonsignal vor dem Senden. Hier erfährst du, wie die Rauschunterdrückung ausgewählt wird, wann sie umschaltet und wie die automatische Verstärkungsregelung (AGC) Lautstärke und Latenz beeinflusst.

[MICROPHONE_DENOISE.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/MICROPHONE_DENOISE.md) · [MICROPHONE_AGC.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/MICROPHONE_AGC.md)

## Einheitliche Signalkette

```text
getUserMedia (EC=on, AGC=off, NS=mode-exclusive)
  → MediaStreamSource
  → [Neural modes] BiquadFilter (highpass, 80 Hz, Q=0.707)
  → [Neural modes] GTCRN / RNNoise (AudioWorklet, 48 kHz)
  → mic-agc-worklet (128-sample quantum, 10 ms control window, -20 dBFS target)
  ├→ MediaStreamDestination (WebRTC sender + level meter)
  └→ GainNode (manual input volume) → mic-capture-worklet (20 ms compat PCM)
```

- **Gegenseitiger Ausschluss**: Neuronale Modi schalten die Browser-Rauschunterdrückung ab, um Verzerrungen durch doppelte Filterung zu vermeiden, und setzen einen `80 Hz`-Hochpassfilter gegen Lüfter- und Tischbrummen davor.
- **Kein Wet/Dry-Mix und kein zusätzliches Noise Gate**: GTCRN besitzt keine API für eine Dämpfungsobergrenze (eine phasenrichtige Trockenmischung bräuchte eine exakte 768-Sample-Verzögerung), und das bestehende VOX übernimmt bereits das Gating.
- **Position von AGC**: Sitzt vor der Aufteilung in WebRTC/Kompatibilität und vor dem manuellen `inputVolume`-Regler (`0 %` bleibt stumm). `dryStream` greift vor Hochpass/Rauschunterdrückung/AGC ab, sodass die „Original“-Spur im Mikrofontest unbearbeitet bleibt, während „Verarbeitet“ sowohl Rauschunterdrückung als auch AGC enthält (ohne manuelle Lautstärke und ohne Begleitton).

## Vierstufige Mikrofon-Rauschunterdrückung & Fallback {#_1-vierstufige-mikrofon-rauschunterdruckung-fallback}

| Engine | Modell & Größe | Frame & Zusatzlatenz | Hinweise |
| --- | --- | --- | --- |
| **GTCRN (Standard, Stark)** | 23,7K Parameter, `gtcrn.wasm` ≈ 197 KB (≈ 116 KB gzip) | 768 Samples ≈ `16 ms` @48 kHz | ICASSP 2024, MIT; höhere Sprachqualität als RNNoise bei ähnlichem Umfang |
| **RNNoise (Leicht)** | 85 KB (≈ 157 KB SIMD) | 480 Samples ≈ `10 ms` @48 kHz | Ressourcensparende Fallback-Option |
| **Browser-APM (Standard)** | Im Browser integriert | Vom Browser gesteuert | `noiseSuppression: true` (~12 dB in Chrome) |
| **Aus** | — | `0 ms` | Unverarbeitete Aufnahme |

### Preload-Fallback-Matrix

Neuronale Modelle werden **vor** `getUserMedia` vorgeladen, damit Fehler sauber ohne zweite Berechtigungsabfrage abgefangen werden und die Audioeinstellungen die tatsächlich aktive Engine samt Ursache melden:

| Bedingung | Aktive Engine | Fallback-Code | Verhalten |
| --- | --- | --- | --- |
| Kein `AudioWorklet` | `browser` | `no-worklet` | Fällt auf Browser-APM zurück |
| `AudioContext` nicht auf `48 kHz` | `browser` | `sample-rate` | Beide neuronalen Engines arbeiten fest mit 48 kHz |
| WASM-/Worklet-Preload fehlgeschlagen | `browser` | `load-failed` | Mikrofon bleibt über Browser-APM nutzbar |
| Preload erfolgreich, aber Knoten-Init fehlgeschlagen | `off` | `load-failed` | Überspringt das Modell für das laufende Gespräch; neuer Versuch bei Reconnect |
| Browser/OS ignoriert `noiseSuppression:false` | Gewählter Modus | Überlappungswarnung | Typisch, wenn OS-Audioverbesserungen AEC/NS/AGC bündeln |

## Clientseitige AGC-Spezifikation (inspiriert von WebRTC AGC2) {#_2-clientseitige-agc-spezifikation-inspiriert-von-webrtc-agc2}

`mic-agc-worklet` gleicht den 10-ms-Kurzzeit-RMS jedes Sprechers senderseitig auf rund **`-20 dBFS`** an (standardmäßig aktiv, in den Audioeinstellungen abschaltbar), ohne Protokoll- oder Empfängeränderungen:

| Stufe | Regeln & Parameter |
| --- | --- |
| **Steuerfenster** | ~`10 ms`, ausgerichtet an 128-Sample-Quanta: 512 Samples (`10,67 ms`) bei 48 / 44,1 kHz, 1024 bei 96 kHz, 128 bei 8 kHz |
| **Grundrauschen** | Wird nur bei Stille (`≤ -80 dBFS`) oder spektraler Flachheit `≥ 0,35` aktualisiert; Untergrenze `-84 dBFS`; 5-Sekunden-Minimum-Statistik (sofortige Konvergenz im ersten Zyklus; sofortiges Absinken, 0,5-gewichteter Anstieg) |
| **Zielverstärkung** | `clamp(-20 - rmsDb, -12, +30)` dB (bis zu `+30 dB` Anhebung für leise Mikrofone, `-12 dB` Absenkung bei lautem Rufen) |
| **Rauschdecke** | Anhebung begrenzt auf `max(0, -50 - noiseFloorDb)` dB, damit in lauten Räumen kein Hintergrundrauschen hochgezogen wird |
| **Sprachkonfidenz** | Verlangt `> 6 dB` über dem Grundrauschen für **3 aufeinanderfolgende Fenster** vor dem Anheben, um einzelne Klicks zu ignorieren |
| **Regelraten & Nachlauf** | Anstieg `12 dB/s`, Abfall `60 dB/s` (fängt Schreie in wenigen zehn ms ab, konvergiert normale Sprache in 2–3 s); ~`320 ms` Nachlaufzeit nach Sprache, danach Rückgang positiver Verstärkung auf `0 dB` mit ~`16 dB/s` |
| **Spitzenschutz & Soft Knee** | Überschreiten Spitzen im aktuellen 128-Sample-Block `-3 dBFS`, wird das Ziel auf `ceiling / peak` begrenzt; Attack `(1-t)^8`, Release gedeckelt auf `120 dB/s` pro Sample; `tanh`-Soft-Knee ab `0,6 × ceiling` garantiert Ausgang `< -3 dBFS` |

### Latenzbudget

| Komponente | Zusatzlatenz |
| --- | --- |
| AGC-Worklet | **`0` Frames** (Verarbeitung direkt im Quantum ohne Lookahead) |
| AGC-Steuerfenster | `10,67 ms` aktualisiert nur die Verstärkungsrate, fügt keine Audioverzögerung hinzu |
| Spitzen-Limiter | `0` Samples (aktueller Block + Soft Knee) |
| GTCRN / RNNoise | `16 ms` / `10 ms` (nur in neuronalen Modi) |
| Kompatibles PCM / WebRTC | Bestehende `20 ms`-Aggregation / Mixer-Tick unverändert |

### Fehlertoleranz & Hinweise

- Fehlendes `AudioWorklet`, Ladefehler beim Modul oder Laufzeitfehler im Prozessor umgehen AGC sauber, während Rauschunterdrückung und manuelle Verstärkung erhalten bleiben.
- Für Sprache entworfen; durchgehende Musik über ein Mikrofon kann leicht pumpen – AGC beim Übertragen akustischer Instrumente per Mikrofon abschalten.
- Der mobile Hintergrundwechsel auf die Rohspur umgeht sowohl Rauschunterdrückung als auch AGC und stellt die Einstellung bei Rückkehr in den Vordergrund wieder her.

## Architektur-Referenzen {#_3-architektur-referenzen}

| Projekt | Übernommene Konzepte / Abwägungen |
| --- | --- |
| **WebRTC AGC2 / APM** | 10-ms-Fenster, Minimum-Statistik für Grundrauschen, `-50 dBFS`-Grenze, aufeinanderfolgende Sprachkonfidenz, 80-Hz-Hochpass und Sample-weises Soft Knee |
| **Jitsi Meet / Element Call** | AudioWorklets außerhalb des Main-Threads, Lebenszyklus von `@sapphi-red/web-noise-suppressor` und gegenseitiger Ausschluss zur Browser-NS |
| **Mumble / OBS Studio** | Engine-Auswahl + Loopback-A/B-Test, leichte RNNoise-Stufe und Trennung von Rauschunterdrückung und Noise Gate |
| **WorkAdventure / DeepFilterNet3** | Dual-Engines & 48-kHz-Vertrag; DFN3 wegen ~11 MB Größe und 30–71 ms Latenz zurückgestellt |
| **LiveKit / Krisp** | Kommerzielle Lizenzierung/Größe ungeeignet für Self-Hosting |

## Bereitstellung & manuelle Prüfcheckliste {#_4-bereitstellung-manuelle-prufcheckliste}

- **Statische Assets**: `gtcrn-*.wasm` und `workletProcessor-*.js` liegen in `web/dist/assets`; `mic-agc-worklet.js` liegt in `web/public`. Keine zusätzlichen Umgebungsvariablen erforderlich.
- **Reverse-Proxy-CSP**: Bei einer strengen `Content-Security-Policy` müssen `wasm-unsafe-eval` und `worker-src 'self' blob:` zugelassen werden.
- **Manuelle Prüfungen**:
  1. Die Audioeinstellungen melden die tatsächlich aktive Engine (`GTCRN`), und Live-Wechsel zwischen allen 4 Modi unterbrechen das Gespräch nicht.
  2. Der zweispurige 5-Sekunden-Mikrofontest zeigt `≥ 12 dB` Dämpfung bei konstantem Rauschen, `≤ 3 dB` Schwankung bei Sprache und keine abgeschnittenen Wortanfänge.
  3. Das Blockieren von `gtcrn.wasm` führt zum Fallback auf Browser-Rauschunterdrückung bei funktionierendem Mikrofon.
  4. Nah- und Fernmikrofon-Sprecher nähern sich mit aktiviertem AGC spürbar in der Lautstärke an, ohne Fehl-Auslösungen von VOX.
