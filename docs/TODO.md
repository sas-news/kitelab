# TODO — 未実装機能と課題

更新日: 2026-12-24

## Phase 0–2（現在のプロトタイプ）

- [x] KPEの全テストを実行し、失敗を修正する（37 tests）。
- [x] 時間刻み変更時の収束性と計算時間を記録する（60秒benchmark）。
- [x] XRift DevEnvironmentでdesktop描画とWebGL起動を確認する（Headless Chromium、error 0）。
- [x] keyboardのHELP / WIND / FLOW / SELF TESTをHeadless browserで確認する。
- [ ] 3Dボタン・reel連続操作を実browser／実機で一つずつ操作確認する。
- [x] Desktop・mobile・VRの操作mappingを統一し、日本語HELPとREEL MODEを追加する。
- [x] WIND VIEW（instanced arrows＋windsock）とoptional FLOWを追加し、暖機後の性能を測定する。
- [x] 機内SELF TEST（10項目）と `docs/TESTING.md` を追加する。
- [x] mobile touch context（390×844）のcanvasと日本語HELPを確認する。実機touchは未実施。
- [ ] localhostのVR emulatorで3D UIと標準WebXR input adapterを確認する。
- [ ] 実ヘッドセット／browserでcontrollerとhapticsを確認する（未実施）。
- [x] `npm run build` とXRiftのsecurity checkを実行する（18 files approve）。uploadはしていない。
- [ ] dependency auditのcritical／highを個別確認し、修正版へ更新する。解決までLAN公開しない（現在48件報告）。
- [x] Headless browserのsmoke testを `npm run test:e2e` として再実行可能にする。

## Phase 3: 操作と触覚

- [ ] reelの物理的な回転角、drag、brake、line remainingを独立状態として詳細化する。
- [ ] 右手による近距離launch／landing grabを実機で検証する。
- [ ] 突風・たるみ・失速ごとのhaptic patternを実機で調整する。力覚と誤認させない。
- [ ] mobileの必須操作を3D UIだけで完結することを確認する。

## Phase 4: 物理品質

- [ ] 実測値または公開データとの比較対象を選定し、パラメータ同定を行う。
- [ ] 準定常空力の適用範囲と非定常効果の誤差を評価する。
- [ ] ブライドルの複数legと尾の分布質量を追加する。
- [ ] 地面接触を節点clampから摩擦・反発のある接触へ改善する。
- [ ] 平面凧・六角凧・delta・parafoil・sport kiteで必要なモデル差を検証する。
- [ ] 風の高度則、 gust front、地形・障害物の影響を実データと比較する。

## Phase 5: 拡張

- [ ] 連凧・多連凧: 複数剛体と接続糸の全体力学。
- [ ] KAP:カメラ質量、重心、吊り構造、Picavet suspension、jitter、shutter、画像保存。
- [ ] 地形・樹木・建物・電線と安全な飛行場所の判断。
- [ ] 多人数のhost authority、snapshot同期、遅延補償。
- [ ] 計測に基づいてRust/WASM化を再評価。スレッド化する場合はCOOP／COEPとSharedArrayBufferを検証。

## 既知の制約

- 初期の空力係数と慣性は仮定値で、実測・同定済みではない。
- 失速は現象論的な係数ブレンドであり、特定機体を再現しない。
- 糸の張力は制約から推定する値で、load cellによる実測ではない。
- 糸endpointはlinear-effective-mass近似で、constraint solveに回転 inverse massを含めない。Bridle torqueは別途陽に適用する。
- 糸と凧の地面接触は高さ制限と粘性減衰の簡略モデル。
- 布・フレームの変形、非定常空力、糸の曲げ剛性とねじれは未実装。
- VRハプティクスは振動であり、張力そのものやforce feedbackではない。
- 現時点で実機VRと実測凧による検証は未実施。Headless SwiftShaderのFPSを実機性能とみなさない。
- 3Dボタンの実クリック、mobile実機touch、VR emulator／実機の操作性は未確認。
