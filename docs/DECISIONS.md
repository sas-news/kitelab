# DECISIONS — 技術選定と設計判断

更新日: 2026-12-24

状態: Phase 0–2 のプロトタイプ。性能実測と実機検証後に見直す。

## D-001: KPEはTypeScriptで実装する

| 候補 | 利点 | 採用しなかった／保留する理由 | 判断 |
|---|---|---|---|
| TypeScript | XRift／R3Fと同じ言語、Nodeで単体テスト可能、型とデバッグが容易、依存ゼロの核心部を作れる | 大量節点・多連凧ではCPUコストが問題になりうる | **初版採用** |
| Rust + WebAssembly | 数値計算性能、既存AWE資産との親和性、将来的なネイティブ共有 | wasm-bindgen等ビルドと境界型、ブラウザデバッグ、XRift統合の複雑さが増す。スレッド化にはCross-Origin Isolation等の追加条件 | 計測で不足した場合の移行候補 |
| C++ + Emscripten | 既存物理ライブラリと高性能 | Web／XRift統合と保守コストが最も高い | 現時点不採用 |

判断根拠は推測ではなく、1凧＋数十節点という初版の計算規模とXRiftとの統合容易性です。**性能要件を満たすことは未検証**で、`npm run benchmark` と実機プロファイラで再評価します。JavaScriptの浮動小数点演算は決定論的テストを助けますが、多クライアントの完全なビット一致を保証したものではありません。

## D-002: 凧は剛体6自由度＋準定常空力から始める

- 3自由度の質点＋見た目だけの姿勢では、ブライドルによるモーメント、迎角、失速、尾の安定化を説明できないため不採用。
- 剛体6自由度なら、並進3自由度、姿勢クォータニオン、角速度、慣性テンソル、空力モーメントを統一的に扱える。
- 準定常空力は実装とパラメータ同定が現実的。非定常空力、布の変形、フレームの弾性は初版では扱わない。
- 失速は高迎角で揚力係数を滑らかに低下させる現象論的モデル。特定の実機の失速迎角を再現したとは主張しない。

## D-003: 糸は張力のみの位置ベース距離制約を使う

| モデル | 利点 | 問題 | 判断 |
|---|---|---|---|
| 解析的なカテナリ | 静的形状が軽い | 突風、糸の慣性、巻取、動的なたるみを扱いにくい | 初版不採用 |
| 陽的な硬いばね | 実装が単純 | 剛性と質点数に対して時間刻みが厳しく、VRで安定させるための極小刻みが必要になりうる | 初版不採用 |
| PBD／XPBD型の距離制約 | 伸びだけを制約でき、反復で剛性を調整できる | 張力は制約から推定する近似で、実測張力ではない | **初版採用** |
| 有限要素の連続体ロッド | 曲げ・ねじれまで表現できる | パラメータと計算コストが大きく、検証データも不足 | 将来拡張 |

圧縮側の補正を行わない不等式制約なので、たるんだ糸が凧を押すことはありません。地面接触は初期版では節点の高さ制限と速度減衰の近似です。

## D-004: RapierをKPEの核心に使わない

XRift公式テンプレートは `@react-three/rapier` を提供しますが、風場、凧の空力係数、張力のみのケーブル、外部JSON、Nodeのみのテストを同一モジュールで扱うには独自KPEの方が明確です。Rapierはプレイヤーと地面・環境の衝突に限定し、KPEの状態をRapierの剛体へ二重に力として加えません。

## D-005: 物理120 Hzと描画を分離する

- 既定の固定刻みは1/120 s、内部ソルバーのサブステップと反復回数を設定可能にする。
- `advance(frameSeconds)` はaccumulatorで固定刻みを実行し、描画は前回／現在状態を補間する。
- 長いフレームの無制限な追いつきを避けるため最大フレーム時間を設ける。
- 90 Hz描画と90 Hz物理を同一視しない。刻み変更テストと実測を `VALIDATION.md` に記録する。

## D-006: XRift固有機能をadapterに閉じ込める

`packages/kpe` はReact、Three.js、XRift、Rapierをimportしません。`src/platform` と `src/components` がWebXR／XRift／描画への変換を担当します。

公式調査ではワールド作者向けのハプティクスAPIを確認できませんでした。そのため生入力は内部の `@react-three/xr` フックではなく、Three.jsのWebXRManagerから標準の `XRSession.inputSources` を読む**実験的adapter**に限定します。標準 `playEffect()` を優先し、非標準・deprecatedの `pulse()` は能力検出時のfallbackです。対象実機での動作は未検証です。

## D-007: 単独糸の右手は直接操縦桿にしない

A Wind Of Changeの操縦資料では、単独糸の起動時に片手で凧を持ち、糸は制御された速度で出し、着地時は巻き取って凧またはブライドルを保持する操作が説明されています。これに基づき、初版の右手は次を担当します。

1. 近距離での起動・着地時の凧／ブライドル保持
2. 糸のガイド、ブレーキ、短い線引き（tug）
3. 地上・一時停止中のブライドル調整UI

空中で凧の姿勢を直接指定する「魔法の操縦」は実装しません。2本糸スポーツカイトの左右差動操縦、4本糸の迎角操作は別モデルとして追加します。

## D-008: 初版はローカル単独プレイヤーの物理権威

XRiftは多ユーザー世界を提供しますが、全クライアントで同一物理を回す仕組みではありません。初版はローカル検証用に各クライアントでKPEを実行し、多人数同期を実装済みとはしません。共有版ではホスト権威、スナップショット送信頻度、補間、遅延、途中参加を別途設計・計測します。

## D-009: 設定は外部JSON、係数は較正済みとみなさない

凧と風のパラメータをJSONに分離し、KPEのintegratorに埋め込みません。初期値は妥当な大きさの仮定値であり、実測・風洞試験・同定済みパラメータではありません。利用者が値を変えた場合の挙動はテストできますが、実物との一致は別途検証が必要です。

## D-010: 公式テンプレートと依存を固定し、公開しない

- XRift CLI 0.27.0、公式 `WebXR-JP/xrift-world-template` を使用。
- `@xrift/world-components` はtemplateの0.76.0から、調査時点のlatest 0.77.4へ更新。
- Reactは公式の注意に従い19.2系を維持。
- GitHubリポジトリはprivate。XRiftへのupload、ワールド一覧への公開、外部サービスへのデプロイは実行しない。

## D-011: ライセンスと再利用範囲を明示する

XRift templateのMIT noticeを保持し、KiteLab contributorsのcopyrightをMIT LICENSEへ追記する。Noto SansはSIL OFL 1.1で同梱する。既存凧simulatorのコードは流用せず、研究・方程式の出典を `RESEARCH.md` に記録する。将来コードやデータを取り込む場合は、repository全体のlicense表示だけでなくファイル単位の条件を再確認する。

## D-012: Lead reviewで数値安定性と座標系を修正する

回転有効質量をXPBD endpointへ入れる試験は、overshoot／slack処理とdefault caseの発散が解消できず採用しなかった。最終版は文書化したlinear-effective-mass attachmentに戻し、空力rate dampingを陰的に積分する。別途 `r×F` のbridle torqueを適用する近似であり、完全連成ではない。

Leadの独立benchmarkで、有限でも凧が地面下へ進むことと、非単位quaternionで抗力のbody／world座標を取り違えることを確認した。そのため、以下を追加・修正した。

- 抗力は `bodyRelative` で計算してからworldへ回転する。非単位姿勢の回帰testを追加。
- CPとtailの局所速度 `v+ω×r` とCP位置の風sampleを追加。
- Cable nodeだけでなくKite COMにも簡易地面接触を追加。
- `advance()` に既定0.1 sの最大frame時間を追加。
- 小型凧へ過大だった糸を0.0015 kg/m・1 mmへ変更し、初期slackと迎角約8°のlaunch条件を設定。
- 30秒regressionと60秒benchmarkを追加。パラメータ調整は数値安定性のためであり、実測較正ではない。

## D-013: 全デバイスの操作を「clickは離散、連続入力は春戻り」に統一する

XRift `Interactable` は押下開始／終了を提供しないため、OUT / INを1 click＝0.5 mの短いpulseにした。連続操作はdesktop arrowsとVR stickだけに限定し、離すと停止する。以前の持続reel commandと隠れたsqueeze操作を基本操作から外した。

- Desktop: ↑ / ↓でreel、BでBRAKE、TでTUG、MでWIND、FでFLOW、CでHELP、UでSELF TEST。
- VR: 左stick上下でreel、左triggerでBRAKE、右triggerでTUG。REEL MODEはFIXED / HANDを画面に明示。
- Mobile: 大きな3Dボタンによる離散操作だけを基本にする。
- 全デバイス共通: STOPはreel停止＋BRAKE ON、HELPはdevice別の日本語説明、姿勢の直接指定はしない。

日本語UIにはNoto Sans CJK JPのsubsetを **KiteLab JP Sans** へ改名して同梱し、copyrightとSIL OFLを保持する。外部font CDNには依存しない。

## D-014: WIND VIEWとFLOWを分離し、描画負荷を測って最適化する

全域の風表示を力ベクトルのdebugから分離した。既定は18本の風向矢印とウィンドソック、オプションのFLOWは18個の流跡とする。矢印のshaft／headはそれぞれInstancedMeshにして合計2 draw calls、素材はunlit・opaque、流跡は30 Hz更新にした。

単発のFPSは暖機と実行順で大きく変動したため、全modeを暖機してdefault／FLOW／WIND OFFを交互に2回ずつ測定する方式に変更した。独立3回の中央値はdefault 19.5–24.3、FLOW 20.5–25.0、WIND OFF 22.1–24.7 FPSで、実行変動が大きく、モード間の優劣や実機性能は断定しない。全生データを `VALIDATION.md` に残す。これはSwiftShaderの結果であり、実機VRの性能保証ではない。

## D-015: 機内SELF TESTと期待値付き手順を用意する

重力、無風、slack、taut impulse、風shear、reel限界、determinism、max-frame、地面接触、既定構成5秒安定性の10項目をbrowserでも実行できる `runKiteLabSelfTests()` を追加した。3Dパネルに合格数と詳細を表示する。実測較正ではなく数値スモークテストであることをUIと `TESTING.md` に明示する。

## 変更時に更新すること

物理モデル、座標系、操作、同期方式、依存版本を変更した場合、このファイルと `PHYSICS.md`／`ARCHITECTURE.md`／`VALIDATION.md` を同じコミットで更新します。
