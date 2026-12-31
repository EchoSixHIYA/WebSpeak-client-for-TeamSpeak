# マイクのノイズ抑制と自動ゲイン制御

ブラウザーは送信前にマイク音声を処理します。ノイズ抑制の選択と切り替え条件、自動ゲイン制御（AGC）が音量と遅延に与える影響を説明します。

[MICROPHONE_DENOISE.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/MICROPHONE_DENOISE.md) · [MICROPHONE_AGC.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/MICROPHONE_AGC.md)

## 統合信号処理チェーン

```text
getUserMedia (EC=on, AGC=off, NS=mode-exclusive)
  → MediaStreamSource
  → [Neural modes] BiquadFilter (highpass, 80 Hz, Q=0.707)
  → [Neural modes] GTCRN / RNNoise (AudioWorklet, 48 kHz)
  → mic-agc-worklet (128-sample quantum, 10 ms control window, -20 dBFS target)
  ├→ MediaStreamDestination (WebRTC sender + level meter)
  └→ GainNode (manual input volume) → mic-capture-worklet (20 ms compat PCM)
```

- **排他制御**：ニューラルモードは二重処理による音質劣化を防ぐためブラウザー標準のノイズ抑制を無効化し、ファン騒音や机の振動を抑える `80 Hz` ハイパスフィルターを挿入します。
- **ドライ／ウェット混合や追加ノイズゲートなし**：GTCRN には減衰上限 API がなく（ドライ整合には厳密な 768 サンプル遅延が必要）、ゲーティングは既存の VOX が担います。
- **AGC の配置**：WebRTC / 互換分岐の前、かつ手動 `inputVolume`（`0%` で完全無音）の前に配置します。`dryStream` はハイパス／ノイズ抑制／AGC の前段から分岐するため、マイクテストの「原音」は無加工のまま、「処理後」にはノイズ抑制と AGC の両方（手動音量調整と伴奏は除外）が含まれます。

## 4 モードのマイクノイズ抑制とフォールバック {#_1-4-モードのマイクノイズ抑制とフォールバック}

| エンジン | モデルとサイズ | フレーム長と追加遅延 | 特徴 |
| --- | --- | --- | --- |
| **GTCRN（既定・強）** | 23.7K パラメーター、`gtcrn.wasm` ≈ 197 KB（gzip 約 116 KB） | 768 サンプル ≈ `16 ms` @48 kHz | ICASSP 2024、MIT。同等の軽量サイズで RNNoise より高品質 |
| **RNNoise（軽量）** | 85 KB（SIMD 版 ≈ 157 KB） | 480 サンプル ≈ `10 ms` @48 kHz | 低消費電力端末向けの軽量フォールバック |
| **ブラウザー APM（標準）** | ブラウザー内蔵 | ブラウザー管理 | `noiseSuppression: true`（Chrome で約 12 dB 抑制） |
| **オフ** | — | `0 ms` | 未処理のまま収音 |

### 事前読み込みフォールバック表

ニューラルモデルは `getUserMedia` の**前**に事前ロードされるため、失敗しても 2 度目のマイク権限ダイアログを出さずにフォールバックし、音声設定画面に実際に有効なエンジンと理由を表示します：

| 条件 | 有効エンジン | フォールバックコード | 動作 |
| --- | --- | --- | --- |
| `AudioWorklet` 非対応 | `browser` | `no-worklet` | ブラウザー APM にフォールバック |
| `AudioContext` が `48 kHz` 以外 | `browser` | `sample-rate` | 両ニューラルエンジンとも 48 kHz 前提 |
| WASM / worklet 事前ロード失敗 | `browser` | `load-failed` | ブラウザー APM 経由でマイクを継続利用可能 |
| 事前ロード成功後にノード初期化失敗 | `off` | `load-failed` | 今回の通話ではモデルをスキップし、再接続時に再試行 |
| ブラウザー／OS が `noiseSuppression:false` を無視 | 選択モード | 重複警告 | OS 音声拡張機能が AEC/NS/AGC を一括適用している環境でよく発生 |

## クライアント側 AGC 仕様（WebRTC AGC2 着想） {#_2-クライアント側-agc-仕様-webrtc-agc2-着想}

`mic-agc-worklet` は送信側で各話者の 10 ms 短期 RMS を概ね **`-20 dBFS`** へ揃えます（既定で有効、音声設定でオフ可能）。プロトコルや受信側の変更は不要です：

| 処理段階 | ルールとパラメーター |
| --- | --- |
| **制御ウィンドウ** | 128 サンプルのクォンタムに整合した約 `10 ms`：48 / 44.1 kHz では 512 サンプル（`10.67 ms`）、96 kHz では 1024、8 kHz では 128 |
| **ノイズフロア推定** | 無音（`≤ -80 dBFS`）またはスペクトル平坦度 `≥ 0.35` のときのみ更新。下限 `-84 dBFS` にクランプ。5 秒最小統計（初回サイクル即収束、下降は即時、上昇は 0.5 重み付け） |
| **目標ゲイン** | `clamp(-20 - rmsDb, -12, +30)` dB（小さい声に最大 `+30 dB` ブースト、大声に最大 `-12 dB` 減衰） |
| **ノイズ上限キャップ** | ブーストを `max(0, -50 - noiseFloorDb)` dB に制限し、騒がしい部屋で背景ノイズを増幅させない |
| **音声信頼度判定** | ノイズフロアを `6 dB` 超上回る状態が **3 ウィンドウ連続**して初めてブーストを許可し、単発クリック音を除外 |
| **追従速度とハングオーバー** | 上昇 `12 dB/s`、下降 `60 dB/s`（大声は数十 ms で抑え、通常発話は 2 ～ 3 秒で収束）。発話終了後は約 `320 ms` のハングオーバー後に約 `16 dB/s` で正のブーストを `0 dB` へ減衰 |
| **ピーク保護とソフトニー** | 現在の 128 サンプルブロックのピークが `-3 dBFS` を超える場合、目標を `ceiling / peak` へ制限。アタック `(1-t)^8`、リリースはサンプルあたり `120 dB/s` 上限、`0.6 × ceiling` 以上に `tanh` ソフトニーを適用し出力 `< -3 dBFS` を保証 |

### 遅延予算

| コンポーネント | 追加遅延 |
| --- | --- |
| AGC worklet | **`0` フレーム**（先読みなしでクォンタム内処理） |
| AGC 制御ウィンドウ | `10.67 ms` はゲイン更新周期のみで音声遅延ゼロ |
| ピークリミッター | `0` サンプル（現ブロック + ソフトニー） |
| GTCRN / RNNoise | `16 ms` / `10 ms`（ニューラルモードのみ） |
| 互換 PCM / WebRTC | 既存の `20 ms` 集約／ミキサーティック変更なし |

### 耐障害性と注意点

- `AudioWorklet` 欠如、モジュール読み込み失敗、プロセッサー例外が起きても、ノイズ抑制と手動ゲインを維持したまま AGC だけを安全にバイパスします。
- 人間の発話向けに設計されているため、マイク越しに連続した音楽を流すとわずかなポンピングが起きる場合があります。アコースティック楽器などをマイク共有する際は AGC をオフにしてください。
- モバイルのバックグラウンド原音トラック切替ではノイズ抑制と AGC の両方を一時バイパスし、前面復帰時に元のオン／オフ設定を復元します。

## アーキテクチャ上の参考プロジェクト {#_3-アーキテクチャ上の参考プロジェクト}

| プロジェクト | 採用した設計・トレードオフ |
| --- | --- |
| **WebRTC AGC2 / APM** | 10 ms ウィンドウ、最小統計ノイズフロア、`-50 dBFS` 上限、連続発話信頼度、80 Hz ハイパス、サンプル単位ソフトニー |
| **Jitsi Meet / Element Call** | オフメインスレッド AudioWorklet、`@sapphi-red/web-noise-suppressor` のライフサイクル管理、ブラウザー NS との排他制御 |
| **Mumble / OBS Studio** | エンジン選択＋ループバック A/B テスト、RNNoise 軽量階層、ノイズ抑制とノイズゲートの分離 |
| **WorkAdventure / DeepFilterNet3** | デュアルエンジンと 48 kHz 契約。DFN3 は約 11 MB のサイズと 30–71 ms の遅延のため見送り |
| **LiveKit / Krisp** | 商用ライセンスおよびサイズの観点からセルフホストに不向き |

## デプロイと手動検証チェックリスト {#_4-デプロイと手動検証チェックリスト}

- **静的アセット**：`gtcrn-*.wasm` と `workletProcessor-*.js` は `web/dist/assets` に、`mic-agc-worklet.js` は `web/public` に同梱されます。追加の環境変数は不要です。
- **リバースプロキシの CSP**：厳格な `Content-Security-Policy` を挿入している場合は、`wasm-unsafe-eval` と `worker-src 'self' blob:` を許可してください。
- **手動チェック**：
  1. 音声設定画面に実際に有効なエンジン（`GTCRN`）が表示され、通話中に 4 モード間を切り替えても通話が途切れないこと。
  2. デュアルトラックの 5 秒マイクテストで定常ノイズが `≥ 12 dB` 減衰し、発話音量変動が `≤ 3 dB` 以内かつ語頭切れがないこと。
  3. `gtcrn.wasm` をブロックしてもブラウザーノイズ抑制へフォールバックし、マイクが正常に使えること。
  4. AGC 有効時、近接マイクと遠距離マイクの話者間で音量が明確に近づき、VOX の誤動作が起きないこと。
