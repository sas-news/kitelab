# RESEARCH — 調査結果と出典

調査日: 2026-12-24

方法: 公式ドキュメント、公式repository、npm packageとインストール済み `.d.ts`、論文DOI／publisher pageを優先。Web検索結果は出発点とし、本文を確認できた事項だけを採用した。実機VR・実測凧・XRift uploadは未実施。

## 1. XRift（現行仕様）

### 確認できた構成

| 項目 | 現行確認結果 | KiteLabへの適用 |
|---|---|---|
| CLI | `@xrift/cli` **0.27.0**。`create world`、`upload`、認証を提供 | 公式 `WebXR-JP/xrift-world-template` から生成 |
| SDK | `@xrift/sdk` **0.2.1**。platform操作・upload用で、飛行物理APIではない | templateの `xriftDev()` のみ使用 |
| World components | npm latest **0.77.4**。template lockの0.76.0から更新 | 公開componentとインストール済み型定義を優先 |
| 描画 | React Three Fiber + Three.js + Module Federation。React / Three / R3F / Drei / Rapier / UIKit / world-componentsをhostとshared | 公式templateの `vite.config.ts` を維持 |
| React | 公式は19.2系の新版を案内し、19.3はR3F未対応と注意 | `~19.2.8` を維持 |
| 物理 | `@react-three/rapier`。`fixed`／`dynamic`／`kinematicPosition` | player／environmentのみ。KPEには使わない |
| Asset | `public/` + `useXRift().baseUrl`。末尾`/`込み | JSONとfontも `${baseUrl}path` で読み込む |
| Desktop／mobile／VR | PCとmobileは必須、VRはできる範囲。DOM HUDはVRで見えない | 操作とtelemetryを3D UIに配置 |
| VR確認 | localhostのEnter VRでQuest 3「相当」のemulator、実機はHTTPSの `dev:vr` | emulatorと実機を区別して検証予定 |
| 公開 | `xrift upload world`。審査、限定公開、一覧公開は別段階 | **upload・公開は実行していない** |
| AI支援 | 公式 `xrift-skills`。repositoryにはworld・SDK・public APIのskill | raw fileとtemplateのAGENTS.mdを確認。旧例はd.tsで上書き |

公式の対応端末ページは網羅的なヘッドセット互換リストを示さない。Quest 3はemulatorの例であり、「Quest 3だけが対応」や「全Questでhapticsが動作する」とは解釈しない。

### Controllerとhapticsの境界

- 公開APIとして確認できたもの: `Interactable`、`Grabbable`、`Seat`／`Vehicle`、`useUsers().getLocalMovement()`。
- `useXRInputSourceState` はDevEnvironment内部実装で使われているが、`@xrift/world-components` の公開exportではない。templateのshared依存にも `@react-three/xr` はない。KiteLabはこの内部hookに依存しない。
- 代わりにThree.jsのWebXRManagerから標準の `XRSession.inputSources`、`XRFrame.getPose()`、`xr-standard` gamepad mappingを読む実験的adapterを `src/platform/webxr.ts` に隔離した。XRift公式がこの用途を保証したという意味ではない。
- ワールド作者向けのXRift haptics APIは確認できなかった。標準Gamepadの `vibrationActuator.playEffect('dual-rumble', ...)` を優先し、MDNがnon-standard／deprecatedとする `hapticActuators[0].pulse()` は能力検出時のfallbackである。
- `pulse(value, duration)` のvalueは一般に0–1、durationはms。繰り返し呼び出しは前のeffectを上書きする。`playEffect` も新しい呼び出しが前を上書きするため、KiteLabでは90 ms以上の間隔を設ける。
- 周波数をHzで直接指定する共通APIは確認していない。`dual-rumble` のstrong／weak magnitudeは低／高周波motorへの強さであり、正確な周波数指定ではない。デバイス別の最大強度・遅延・互換性は未検証。

出典:
- [XRift概要](https://docs.xrift.net/)
- [インストール](https://docs.xrift.net/getting-started/installation)
- [最初のWorld](https://docs.xrift.net/guides/create-first-world)
- [対応端末](https://docs.xrift.net/guides/multi-device)
- [Shared packages](https://docs.xrift.net/guides/shared-dependencies)
- [Component API](https://docs.xrift.net/world-components/components/)
- [AI agents](https://docs.xrift.net/guides/ai-agents)
- [xrift-skills](https://github.com/WebXR-JP/xrift-skills)
- [WebXR Gamepads Module](https://www.w3.org/TR/webxr-gamepads-module-1/)
- [MDN: pulse()](https://developer.mozilla.org/en-US/docs/Web/API/GamepadHapticActuator/pulse)
- [MDN: playEffect()](https://developer.mozilla.org/en-US/docs/Web/API/GamepadHapticActuator/playEffect)
- [Gamepad specification](https://www.w3.org/TR/gamepad/)

### 資料の不一致への対応

公式docs・skillsの一部に、`User.userIconUrl`、`socketId`、`getMovement()` が `null` を返す旧例が残っていた。公開0.77.4の `.d.ts` では `User` は `{ id, displayName, avatarUrl, isGuest }`、戻りは `PlayerMovement | undefined` である。実装では**インストールした版の型定義とtypecheckを正**とする。

CLI 0.27.0のdefault template名とAI guideのtemplate名も表記が統一されていない。本プロジェクトでは明示的に `WebXR-JP/xrift-world-template` を指定した。Tutorialが説明するDuck／Mirror／VideoScreen入りsampleと、現行の最小templateも一致しないため、生成後の実ファイルを確認した。

## 2. 既存凧シミュレーターの比較

指定URLのうち `luigiferrari/MegAWES` と `ASKITE/ASKITE` は404で、現行公式は `awegroup` 配下だった。`aenarete/KiteModels.jl` は旧forkで、現行upstreamは `OpenSourceAWE/KiteModels.jl` である。GitHub APIでdefault branchとlicense表示を再確認した。MegAWESは `master` と `newVersion` で構成が大きく異なるため、ブランチ間の実装・更新日時・性能値を混ぜない。以下は特に断らない限りdefault branchの構成を扱う。

| Project | Aerodynamics / attitude | Tether / wind / integration | Validation and cost | Portability and license decision |
|---|---|---|---|---|
| **kitesim** | 準定常2D polarsを6面に補間。quaternionだが `ω×(Jω)` を欠く簡略6DoF | Lumped-mass spring-damper、2点bridle、reelingなし。一様風または繰返し時系列。半implicit Euler、32 substeps | READMEはunit testを述べるが現行treeにtestsなし。実測比較・benchmarkが見つからず | TS移植性は高いが、**LICENSEはGPLv3、package.jsonはISCで矛盾**。保守的にGPLv3と扱い、コードを再利用しない |
| **KiteModels.jl** | CL/CD spline。KPS3は点＋steering、KPS4は複数質点・空力面・pitch damping | 動的spring-damper、reelで自然長・質量を変更。3D turbulence／vertical wind対応。Sundials IDA／implicit Euler／BDF | trim、steady state、orientation等のtestが豊富。実測elevation比較scriptがあるが必要な `system_v9.yaml` が現行repoになく、そのまま再現不可。報告値は版・条件が異なり横比較不可 | 方程式とtest vectorは参考になる。全文のJulia／Sundials移植は重い。現行はファイル単位でMIT／MPL-2.0、docs等CC-BY-4.0。KPS3/KPS4のtetherは圧縮時にも低剛性の力が残るため、そのまま「圧縮なしケーブル」には採用しない |
| **MegAWES** | Lookup tableの力・モーメント。3DoF kinematic attitudeまたはEuler角6DoF（gyro項あり） | **準静的**15粒子tether、CG単一attachment。Lidar mean shear。RK4 dt=0.005 + dogleg solve | 解析catenaryを長さ1%誤差で判定。実測Lidarはwind inputで、全機flight validationとは別。共通benchmarkなし | MATLAB／Simulink依存で移植性は低い。**Apache-2.0**、同梱一部BSD 2-Clause。方程式・検証方法のみ参考 |
| **ASKITE** | VSM + 2D viscous polars、変形形状とbridle空力を連成。全体剛体姿勢より節点変形が主 | Bridle spring／pulleyが中心で主tether／winchではない。一様流。VSM＋PSS／FEMの定常連成反復 | 力残差等の小test。Flight comparisonはrepo内で確認せず。入れ子反復で高cost、MLモデルは大容量 | Python科学計算・HDF5・ML依存でbrowser移植性は低～中。offline高fidelity reference向き。**MIT**、別配布MLはCC-BY-4.0。コードは再利用しない |

計算コストの公開値はCPU、モデル、刻み、版が揃っていないため、優劣を数値だけで比較しない。KiteLab自身のbenchmarkを別途測定する。

### 関連するが別プロジェクトのflight validation

2026年の「Coupled aerodynamic-structural simulation ... validating against flight test data」は、**ASKITEではなく** `OpenSourceAWE/V3Kite.jl` + `SymbolicAWEModels.jl` + `VortexStepMethod.jl` の検証だった。操舵感度とspanwise twist／turn dynamicsは飛行dataとよく一致した一方、drag過小評価によりAoA・速度・tether forceは不一致だった。Python VSMのJulia移植による30–50倍の高速化も、この論文の結果でありASKITE自体のbenchmarkではない。

V3Kite.jlはMPL-2.0、関連コード・dataにはLGPL-3.0やCC BY-NC 4.0を含むため、商用利用時にコードとdataを分けて再確認する必要がある。

主な一次ソース:
- [kitesim](https://github.com/kitextech/kitesim)、[LICENSE](https://github.com/kitextech/kitesim/blob/master/LICENSE)、[package.json](https://github.com/kitextech/kitesim/blob/master/package.json)
- [KiteModels.jl現行upstream](https://github.com/OpenSourceAWE/KiteModels.jl)、[REUSE.toml](https://github.com/OpenSourceAWE/KiteModels.jl/blob/main/REUSE.toml)、[elevation比較script](https://github.com/OpenSourceAWE/KiteModels.jl/blob/main/examples/plot_parking_test.jl)
- [MegAWES](https://github.com/awegroup/MegAWES)、[LICENSE](https://github.com/awegroup/MegAWES/blob/master/LICENSE.md)
- [ASKITE](https://github.com/awegroup/ASKITE)、[LICENSE](https://github.com/awegroup/ASKITE/blob/main/LICENSE.md)
- [V3Kite.jl](https://github.com/OpenSourceAWE/V3Kite.jl)、[flight-validation paper](https://doi.org/10.1088/1742-6596/3224/9/092025)

## 3. 学術・技術資料から採用した知見

| 資料 | 確認した知見 | KiteLabでの扱い |
|---|---|---|
| Schelbergen & Schmehl (2020), [DOI 10.1088/1742-6596/1618/3/032003](https://doi.org/10.1088/1742-6596/1618/3/032003) | 87連続pumping cycleの実飛行data。垂直風成分とtetherの直線化・slackを無視すると速度に大きな誤差。Drag係数の調整なしでは平均cycle power誤差-26.4%の報告 | 垂直風・slackを初期modelに含める。AWEのpower modelをrecreational kiteへそのまま適用しない |
| Oehler & Schmehl (2019), [DOI 10.5194/wes-4-1-2019](https://doi.org/10.5194/wes-4-1-2019) | 25 m²軟翼kiteの実測で、CL/CDは迎角だけでなくpower設定・操舵・飛行方向・空力弾性変形に依存 | 単一のCL(α)だけで実機を説明しない。柔翼・変形は未実装として明示 |
| de Groot et al. (2011), [DOI 10.2514/1.52686](https://doi.org/10.2514/1.52686) | 約400 DOFのmultibodyを6 DOF剛体へ縮約し、対称飛行・微小摂動で数値比較 | 剛体近似は微小摂動・対称飛行向き。大変形・急旋回への適用を主張しない |
| Terink et al. (2011), [DOI 10.2514/1.C031108](https://doi.org/10.2514/1.C031108) | 剛体・bridle制約・垂直尾翼の安定性を解析・数値検討 | bridle点の `r×F`、尾の抗力、角減衰を分離して実装 |
| Pastor-Rodríguez et al. (2017), [DOI 10.2514/1.G002550](https://doi.org/10.2514/1.G002550) | tetherの風荷重が安定化に重要で、計算便宜にばね定数を不当に下げると非物理的な不安定を生みうると警告 | 糸の抗力と剛性を独立parameterにし、速度のために物理値を根拠なく下げない |
| Poland et al. (2026), [DOI 10.5194/wes-11-911-2026](https://doi.org/10.5194/wes-11-911-2026)、[風洞data](https://doi.org/10.5281/zenodo.14288467) | 1:6.5剛体scale modelの六分力測定。代表nominal条件の揚力偏差は約10%以内だが、post-stallとmomentには不一致・大きな不確かさ | 将来の係数比較候補。scale modelとfull-scale柔翼を区別し、post-stallを過信しない |
| Sánchez-Arriaga et al. (2019), [DOI 10.1016/j.apm.2018.12.016](https://doi.org/10.1016/j.apm.2018.12.016) | LAKSAは剛体と柔らかい非伸張tetherを最小座標で扱い、解析的なつり合い・固有値でコード検証。`T<0` を非物理として例題を `T>0` に限定 | 単側制約 `T≥0`、complementarity、刻み収束を検証項目にする。slackには符号付きrodを使わない |
| van der Vlugt et al. (2019), [DOI 10.1016/j.renene.2018.07.023](https://doi.org/10.1016/j.renene.2018.07.023) | QSMは対数風速則・見かけ風・重力を含み実測と比較するが、直線非伸張tether・phase一定係数・定常高度profileを仮定 | AWEのQSMをそのまま使わず、風interfaceを対数則・実測時系列へ置き換え可能にする |
| [NASA: Kite Balance](https://www.nasa.gov/aeronautics/aeronautics-stem/bga/kite-balance/) | bridle／ tow pointと力のつり合いを説明する教育資料 | tow point offsetを外部parameter化。教育資料を実測validationと混同しない |
| V3Kite flight validation (2026), [DOI 10.1088/1742-6596/3224/9/092025](https://doi.org/10.1088/1742-6596/3224/9/092025) | 一部の上動は一致してもdrag不足で速度・AoA・張力が一致しない例 | 「一部が一致＝モデル全体が正しい」としない。力・姿勢・軌道を分けて検証 |

AWE向けの点質点・準定常model、pumping cycle、power最適化は、recreational single-line kiteの操作・安定性・失速へそのまま移植できない。初期modelは6DoF剛体＋準定常空力モーメント＋張力のみの離散cableとし、非定常空力・空力弾性・柔翼を適用範囲外とする。

## 4. 採用modelと採用しなかった案

### 採用

- **凧**: 並進3自由度、quaternion姿勢、body角速度、対角慣性、重力、見かけ風、動圧、lift／drag／side force、pitch／roll／yaw moment、angular damping。
- **失速**: attached liftとflat-plate近似をsmoothstepで連続ブレンド。brakeはliftを減じdragを増やす物理入力で、姿勢の直接指定ではない。
- **Bridle／tail**: tow-point offsetによる `r×F`、tail点の速度を `v + ω×r` として二次抗力。
- **Tether**: 質量と節点ごとの二次抗力を持つPBD／XPBD型距離制約。伸びたsegmentだけを補正し、slackでは修正も張力も0。Reelでrest lengthと分布質量を変更。
- **風**: 高度power law、方向veer、周期gust、seeded trilinear value-noise turbulence（垂直成分を含む）。純関数sampleでreset再現性を確保。中立表面層の対数則やMann／Kaimal spectrumを実装済みとはしない。初期の平坦地ではpower lawを使い、粗度長・実測profileへ置き換えられるinterfaceを維持する。
- **時間**: 固定120 Hz、内部substep、semi-implicit Euler、quaternion exponential map、描画補間。

### 採用しなかった案と理由

- 見た目だけの姿勢を付けた3DoF質点: 空力モーメント・失速・bridle安定性を説明できない。
- 陽的な硬いtether spring: 剛性に対して極小時間刻みが必要になりやすく、VRの計算予算と安定性を両立しにくい。
- 解析catenaryのみ: 動的slack・慣性・巻取・突風を表現できない。
- 全柔翼FEM／VSMをbrowserで最初から実装: パラメータ、同定data、計算コスト、検証工数が初期prototypeに不相応。offline referenceとして残す。
- RapierのjointだけでKPEを構成: XRift非依存のNode test、張力のみの不等式、外部風場、決定論的固定刻みを一つの核心にまとめにくい。
- 既存実装のコード流用: ライセンス条件、モデル前提、検証不足、移植コストを確認した結果、初版では行わない。

## 5. 不確実な点と実装リスク

1. **実機一致は未検証。** 質量・慣性・空力係数・失速迎角・線密度は仮定値。
2. **準定常空力の誤差。** CPとtailの回転による局所速度は考慮するが、wing表面の速度分布、非定常空力、回転派生係数の詳細な同定は未実施。
3. **Tether attachment近似。** Constraint solveはlinear effective massで、回転 inverse massを省略。得られたendpoint forceから `r×F` torqueを別途適用する。完全連成剛体cableではない。
4. **張力は推定値。** XPBD lambdaから換算した値で、load cell実測ではない。反復回数・刻みに依存する。
5. **地面接触は簡略。** Cable nodeと機体の高さ制限・減衰であり、機体・線・地面の詳細な摩擦接触ではない。
6. **数値安定と物理妥当性は別。** NaNがないこと、刻みへ収束すること、実機と一致することを分けて検証する。
7. **VR実機未検証。** WebXR input／haptics adapter、emulatorと実機の差、90 Hz描画時のCPU予算を確認する。
8. **多人数同期未実装。** 決定論的testがあっても、多clientのビット一致・ネットワーク遅延・権威管理を保証しない。
9. **依存vulnerability。** 公式template由来のdependency auditにcritical／highが含まれる。内容を確認し、breaking changeを伴う `audit fix --force` は使わない。
10. **ライセンス。** KiteLab代码は既存simulatorから流用していない。XRift templateのMIT noticeとNoto fontのOFLを保持する。将来データ・モデルを取り込む場合は個別に確認する。

## 6. 実際の凧操作の調査

[A Wind Of Changeのlaunching／landing資料](http://www.awindofchange.com/lessons/lesson2-2.html) は、単独糸では片手で凧を持って起動し、糸は制御された速度で出すこと、出し過ぎると凧が落ちること、着地時は巻き取って凧またはbridleを保持することを説明する。同じ資料は2本糸・4本糸が固定長や左右差・handle回転を使う点も区別している。

したがって初版の右手は、近距離launch／landing、line guide、brake、短いtugに限定する。空中で態度を直接設定する操作は採用しない。2本糸sport kiteの差動操縦と4本糸の迎角操作は、別の物理・入力modelとして追加する。
