# VALIDATION — 検証方法と結果

最終実行: 2026-12-24

実行対象: このworking tree。Commit hashは `git log -1` で確認。

## 1. 証拠の区分

| 区分 | 今回確認できたこと | 確認できないこと |
|---|---|---|
| 数学的に実装されている | qS力、body／world変換、重力、quaternion、解析的な単segment impulse、`T≥0` をテスト | 係数が実機を表すこと |
| 数値計算が安定している | 50 tests、30秒regression、60秒benchmark、刻み細分化、有限状態 | あらゆる入力・機体・刻みで安定であること |
| モデルが物理的に妥当 | 仮定と近似を文書化し、文献の適用範囲と比較 | 準定常・剛体・集中尾・linear attachment近似の誤差を定量化したこと |
| 実際の凧と一致する | **未検証** | 実測・風洞・飛行dataとの一致、較正済み係数 |
| VRで快適に動作する | Headless ChromiumでWebGL起動、production build、XRift security check | 実ヘッドセット、90 Hz持続、controller／haptics、発熱、GPU性能 |

## 2. 実行環境

- OS / CPU: Linux x64、AMD Ryzen 7 4700U、8 logical CPUs、30.8 GiB RAM
- Node: 26.12.1、npm: 11.20.0
- TypeScript strict、Vitest 4.1.12、Playwright 1.66.1
- XRift CLI 0.27.0、SDK 0.2.1、world-components 0.77.4
- Browser: cached Chromium 1248、headless、SwiftShader

Nodeの結果をQuest等のVR実機性能へ外挿しない。

## 3. 自動テスト（成功）

最終 `npm run validate`:

- Strict typecheck: **pass**（World + KPE）
- KPE: **4 files / 37 tests / all passed**
- WebXR・haptics・controls・self-test adapter: **4 files / 13 tests / all passed**
- 合計: **50 tests passed**
- Production build: **pass**（834 modules）

### KPEの主な検証項目

- Vec3／quaternionの右手系、回転、合成、指数map、slerp
- Semi-implicit Eulerの重力のみの解析解
- 無風・定常風・外部風源の変化
- 動圧 `qS` からの力と加速度
- 非単位quaternionでも抗力をbodyで計算してworldへ回転すること（Lead reviewで追加した回帰test）
- CPの `v+ω×rCP` による局所見かけ風
- Weathervaneの符号とrate damping
- Attached／post-stallの連続ブレンド、brake
- Tailの二次抗力
- Slackで押さないこと、tautな単segmentの解析impulse、非負張力
- 糸の分布質量・節点抗力・地面clamp
- Reel速度とrest lengthの上下限
- Bridle torqueと直接姿勢指定しないこと
- Seed／入力履歴のdeterminismとreset再現性
- Fixed-step accumulator、描画補間、防御的snapshot copy、anchor移動
- 過大なwall timeを捨てるmax-frame処理
- Kite COMの地面clearanceと非反発
- デフォルト結合系の有限状態と30秒数値regression envelope
- Linear dampingの解析軌道への一次収束
- 定常風軌道の刻み細分化による誤差減少

テストは `packages/kpe/test` にあり、期待値は可能な範囲で Snapshot ではなく方程式から導出している。30秒regressionは選択した仮定パラメータを守るtestであり、実世界validationではない。

### Adapter tests

- Standard `dual-rumble` の優先、legacy `pulse()` fallback
- 張力など物理状態から振動強度を生成する決定性
- 90 msの再呼び出し制限、slack遷移、pause、hardware不在
- `xr-standard` button／axis／handedness／grip pose
- stale XR spaceの例外を入力全体の停止にしないこと
- click 0.5 m pulse、春戻りarrows、VR stick／trigger mapping、deadzone、STOP
- 機内SELF TESTの10項目すべてがpassし、3D表示可能な詳細を返すこと

## 4. 長時間benchmark（成功、ただしNodeのみ）

コマンド:

```bash
KPE_BENCHMARK_STEPS=7200 npm run benchmark
```

単回の実測値:

| Metric | Result |
|---|---:|
| Fixed steps | 7,200 |
| Simulated time | 60.0 s |
| Elapsed | 289.558 ms |
| Steps / second | 24,865.5 |
| Realtime factor | 207.21× |
| Minimum altitude after 5 s | 9.074 m |
| Maximum tension estimate after 5 s | 48.932 N |
| Maximum angular speed after 5 s | 0.613 rad/s |
| Final position | (-13.319, 23.517, 9.319) m |
| Final tension estimate | 13.423 N |

診断snapshotは30 stepsごとで、全snapshotのdeep cloneを毎stepの計測に含めない。単一CPU・単一実行であり、分散や信頼区間は未計測。Browser、WebWorker、WASM、VR GPU、90 Hz持続とは別の結果である。張力はXPBD推定値で実測ではない。

## 5. Headless browser / preview（成功）

- localhost preview gateway: **ready、preserve mode**。mount base pathは起動時環境から注入し、repositoryへ環境固有pathをcommitしていない。
- Page HTTP status: **200**
- Title: **KiteLab — Physical Kite Simulator**
- WebGL canvas: **1個、1280×720**
- SuspenseのJSON／font読み込み、Rapier初期化、数秒間のphysics frame後もcanvasを維持
- Console errors: **0**
- Page errors: **0**
- HTTP errors: **0**
- Screenshot: [assets/kitelab-preview.png](assets/kitelab-preview.png)
- Mobile touch context: **390×844 canvas、HTTP 200、errors 0**（実機touchではない）
- Keyboard操作でWIND OFF / FLOW / HELP / SELF TESTのoverlayを確認、errors 0
- Screenshots: [FLOW](assets/kitelab-flow.png)、[HELP](assets/kitelab-help.png)、[SELF TEST](assets/kitelab-selftest.png)、[mobile](assets/kitelab-mobile.png)、[mobile HELP](assets/kitelab-mobile-help.png)
- 暖機後の交互測定は3回実施。中央値の範囲はdefault **19.5–24.3**、FLOW **20.5–25.0**、WIND OFF **22.1–24.7 FPS**
- 1回目: default [23.2, 25.3]、FLOW [22.4, 27.3]、OFF [22.8, 26.6]。2回目: default [21.9, 24.9]、FLOW [23.1, 26.9]、OFF [22.2, 24.4]。3回目: default [16.3, 22.8]、FLOW [21.4, 19.7]、OFF [24.1, 20.1]
- 実行変動が大きいため、現時点でモード間の優劣や実機FPSを断定しない。SwiftShaderの結果である

このtestで `DevEnvironment` が `baseUrl='/'` を再提供することによる資産404を発見し、dev entryで既存のinteraction contextを保ったままVite baseを再提供するよう修正した。Favicon 404も修正した。Headless／SwiftShaderは実GPU・実VRの証明ではない。

再実行には起動済みserverと既存Chromiumを使う。

```bash
npm run dev -- --port 7180 --strictPort --host 127.0.0.1
CHROME_PATH=/path/to/chromium \
KITELAB_URL=http://127.0.0.1:7180/ \
  npm run test:e2e
```

Mountされたpreviewでは `KITELAB_URL` とVite `--base` を同じ実行時base pathに合わせる。FPSは全modeを暖機後、default／FLOW／WIND OFFを交互に測定した中央値で、単発の起動直後の値は比較に使っていない。

## 6. XRift build / security check（成功）

```bash
npx xrift check --build
```

- Build: **passed**
- Scan: **18 JS files / APPROVE 18**
- Result: **Security check passed**

これはXRiftの静的checkであり、依存vulnerabilityがないこと、実機で安全であること、公開してよいことを保証しない。**upload・公開は実行していない。**

## 7. Dependency audit（未解決のリスク）

最終 `npm audit --json` はexit 1で、以下を報告した。

| Severity | Count |
|---|---:|
| Critical | 5 |
| High | 17 |
| Moderate | 23 |
| Low | 3 |
| **Total** | **48** |

Vite dev server、cross-spawn／cross-env、world-components／Drei等のdependency chainを含む。`npm audit fix --force` は実行していない。破壊的なmajor updateやXRift shared dependencyの不整合を避けるため、アドバイザリと修正版を個別確認する。

**当面の制限:** dev serverは `127.0.0.1` のlocalhost限定で使用した。audit解決まで `dev:vr` の `--host` や未信頼LANへの公開を行わない。本番静的buildのXRift check通過と、dev serverのvulnerabilityは別問題である。

## 8. 途中で失敗し、修正した事項

- 初期defaultは有限でも地面下へ進み、別条件では糸と姿勢が発散した。抗力のbody／world誤り、CP局所速度、Kite地面接触、糸質量／直径、初期slack／迎角を修正した。
- 回転有効質量をendpoint constraintへ入れる試験は、overshoot／slack処理と安定性を満たせず不採用。現行はlinear-effective-mass近似と陰的空力dampingを明示する。
- 浮動小数点の厳しすぎるexact比較は、方程式の誤差を隠さない範囲で適切なtoleranceにした。実際の発散をtoleranceで隠していない。
- Previewで資産pathとfaviconの404を検出し、headless testで再現／修正を確認した。

## 9. 未実施の検証

- 実凧の寸法・質量・慣性・空力係数の測定と同定
- 風洞六分力、GPS／IMU／Pitot／荷重計／写真測量／LiDARとの比較
- Post-stallと空力モーメントの実測誤差、RMSE／bias／不確かさ
- 実ヘッドセット・実browserでのcontroller、haptics、デバイス互換性、遅延
- 90 Hz / 120 Hz持続、GPU・CPU温度、長時間soak、mobile実機
- 多人数のauthority・ネットワーク遅延・途中参加
- 連凧、KAP／Picavet、柔翼、地形・障害物

公開dataの候補は [RESEARCH](RESEARCH.md) に記録している。これらを実施するまで、「正確」「実物と同じ」「VR検証済み」とは表現しない。
