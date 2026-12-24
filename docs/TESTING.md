# TESTING — KiteLabのテスト手順

更新日: 2026-12-24

KiteLabのテストは4層に分けます。**式の一致、数値安定性、操作性、実測との一致**は別です。機内SELF TESTとbenchmarkが成功しても、実凧や実機VRの検証にはなりません。

## 1. まず自動テストを実行

```bash
npm test                 # KPE 37 + adapter 13 = 50 tests
npm run validate         # typecheck + 50 tests + production build
KPE_BENCHMARK_STEPS=7200 npm run benchmark
npx xrift check --build # XRift static security check。uploadではない
```

Headless WebGL / HELP / WIND VIEW / SELF TESTの描画確認:

```bash
npm run dev -- --port 7180 --strictPort --host 127.0.0.1

# 別ターミナル。既存のChromiumを指定
CHROME_PATH=/path/to/chromium \
KITELAB_URL=http://127.0.0.1:7180/ \
  npm run test:e2e
```

E2Eはmain・FLOW・WIND OFF・HELP・SELF TEST・mobileのスクリーンショットを `test-results/` に保存し、console／page／HTTP errorsを検査します。Mountされたpreviewでは `KITELAB_URL` とVite `--base` を実行時に同じbase pathへ合わせます。保存例: [main](assets/kitelab-preview.png)、[FLOW](assets/kitelab-flow.png)、[HELP](assets/kitelab-help.png)、[SELF TEST](assets/kitelab-selftest.png)、[mobile](assets/kitelab-mobile.png)。

## 2. 機内SELF TEST（約1分）

1. 3Dパネルの「表示・テスト」→「SELF TEST」を押す。Desktopでは `U` も使える。
2. **10 / 10 PASS** を確認する。NGがあれば詳細を記録して開発者へ渡す。
3. 以下の数値スモークテストが実行される。

| ID | 確認内容 | 期待値の例 |
|---|---|---|
| gravity | 重力のみのsemi-implicit Euler | 10 steps後の速度・位置が解析式と一致 |
| zero-wind | 無風の空力 | airSpeed=0、空力=0 |
| slack | たるんだ糸 | 張力0、凧を押さない |
| taut | 張った単segment | m=2 kg、v=3 m/s、dt=0.01 sでT=600 N、補正後速度0 |
| wind-shear | 高度power law | 基準10 m/s、指数0.5で40 mは20 m/s |
| reel-limits | Reel速度・糸長 | ±2 m/s clamp、糸長8–12 m |
| determinism | 同じseedと入力 | 60 stepsのsnapshotが完全一致、resetも確認 |
| max-frame | 長いframe | 5秒入力を0.1秒・12 stepsに制限 |
| ground | 凧の地面接触 | clearance=0.1 m、下向き突き抜け・反発なし |
| default-stability | 既定構成5秒 | 有限状態、高度>1 m、張力≥0 |

これは**数値スモークテストのみ**です。空力係数の実測較正ではありません。

## 3. 操作の受け入れテスト

### 共通（desktop / mobile / VR panel）

| 操作 | 期待する結果 |
|---|---|
| OUTを1回押す | `restLength` が約+0.5 m。押しっぱなしにしなくても約0.25秒で停止 |
| INを1回押す | `restLength` が約-0.5 m。下限ではそれ以上巻き込まない |
| TUG | 短い巻取パルスだけ発生し、姿勢を直接指定しない |
| BRAKE | 表示がON / OFFに変わり、物理inputのbrakeも一致 |
| STOP | reel速度0＋BRAKE ON。意図しない糸の流出を止める |
| RESET | 初期位置・糸長・風・入力に戻る |
| PAUSE / RESUME | 物理timeが停止／再開し、描画だけが止まらない |
| HELP | そのデバイス用の操作説明が日本語で表示される |

### Desktop

- `↑` を押している間だけ巻取、`↓` を押している間だけ放出。離すとreel速度0。
- `B` を押している間だけBRAKE、`T` でTUG。
- `M` でWIND VIEWのON / OFF、`F` でoptional FLOW、`C` でHELP、`U` でSELF TEST。
- `V` で力ベクトル、`P` でpause、`[` / `]` で風速。
- マウスで3Dボタンを狙ってクリックし、keyboardと同じ結果になることを確認。

### Mobile

- Chrome DevToolsのtouch mode、または実機で、OUT / IN / BRAKE / STOP / WIND / HELP / SELF TESTをタップ。
- 連続入力がないため、指を離した後に糸が流れ続けないことを確認。
- 縦向き・横向きで文字とボタンが重ならず、platformのvirtual joystickに隠れないことを確認。

### VR emulator / 実機

- 左スティック上=放出、下=巻取。中央に戻すと停止。デッドゾーン付近のdriftがないこと。
- 左トリガー=BRAKE、右トリガー=TUG。squeezeは基本操作に必要ないこと。
- REEL MODE: FIXEDではanchor固定、HANDでは左手に追従。モード表示と実際のanchorが一致。
- コントローラーのレイで3Dボタンを操作し、スティック操作と同じ結果になること。
- 凧の姿勢や角速度を直接書き換える操作がないこと。
- 実機では振動の強さ・遅延・不快感を確認。これは力覚ではない。

## 4. 風と物理の目視テスト

| 条件 | 確認する見た目・数値 |
|---|---|
| 既定風 | WIND VIEWの矢印が下流を向き、ウィンドソックも下流へ伸びる |
| `M` | 矢印とウィンドソック（FLOW有効なら流跡も）が消え、もう一度で戻る |
| `F` | optionalの流跡だけがON / OFF。負荷が高い環境ではOFFのまま使う |
| 風+ / 風- | 矢印の長さと色、（FLOW有効なら）流跡の速さ、 telemetryの風速が変化 |
| 無風まで風- | 揚力が減り、最終的に糸がslackで張力0。凧は地面clearanceより下へ行かない |
| 一定風へ戻す | 揚力と張力が回復し、有限の軌道を続ける |
| 突風 | 矢印、（FLOW有効なら）流跡・張力・（対応機器なら）振動が物理timeに同期して変化 |
| BRAKE ON | 揚力低下と抗力増加の方向。姿勢を直接固定しない |
| 急な放出 | 糸がslackになり、高度が下がることがある |
| 巻取 | 凧との距離が縮み、糸長の下限で停止 |

矢印の長さと流跡の移動量は見やすさのための表示scaleです。物理の風ベクトルそのものを縮尺どおりに表示した図ではありません。

## 5. 数値安定性と性能

- `npm test` の刻み細分化テストで、linear dampingと定常風の誤差が細かい刻みで減ることを確認。
- `KPE_BENCHMARK_STEPS=7200 npm run benchmark` で60秒を実行し、非有限値・地面突き抜け・異常張力がないことを確認。
- Nodeのrealtime factorをVR性能と混同しない。実機では90 Hz描画を維持しながら、物理120 HzのCPU時間、GPU、発熱、長時間soakを測る。
- WIND VIEWのON / OFFでframe timeを比較し、必要なら矢印・流跡の数を減らす。
- 暖機後の交互測定を3回実施。中央値の範囲はdefault 19.5–24.3、FLOW 20.5–25.0、WIND OFF 22.1–24.7 FPSで、実行変動が大きい。全生データは `VALIDATION.md` に記録し、よい結果だけを選ばない。SwiftShaderの結果であり実機FPSではない。

## 6. 実測との比較（別フェーズ）

1. 凧の質量、面積、重心、慣性、bridle位置、糸の密度と直径を測る。
2. 2高度以上の風速・風向、突風、張力（load cell）、凧の位置・姿勢（GPS / IMU / 動画）を同時記録する。
3. 同じ初期条件でシミュレーションし、高度・距離・迎角・張力の時系列を比較する。
4. bias / RMSE / 最大誤差と不確かさを報告する。一致しないパラメータだけを隠れて調整しない。
5. Attached flowとpost-stall、剛体scale modelとfull-scale柔翼を分けて評価する。

## 現在の確認状況

- 自動50 tests、production build、XRift static check、Headless desktop／mobile touch contextとkeyboard overlay：実施。
- 3Dボタンの実クリック、mobile実機touch、VR emulator、実ヘッドセット、haptics：未実施。
- 実凧・風洞・飛行dataとの比較：未実施。
- Dependency auditは48件（critical 5）。解決まで `dev:vr` の `--host` や未信頼LANへの公開をしない。
