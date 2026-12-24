# KiteLab

VR-native / realistic kite flying simulator — **physical prototype**

XRift + React Three Fiber + Three.js + 独立したTypeScript物理エンジン `@kitelab/kpe`

KiteLabは、見た目だけを動かす凧ゲームではなく、凧の6自由度運動、準定常空力とモーメント、失速ブレンド、ブライドル／尾、質量と空気抵抗を持つ張力のみの糸、高度風・突風・乱流、リール操作を同一の固定ステップ物理で扱うプロトタイプです。

> **重要**: 空力係数・慣性・糸パラメータは現時点では仮定値です。実機の凧との一致、VR実機での操作性、ハプティクスの互換性は未検証です。「数式を実装した」「数値が安定した」「実物と一致する」を区別してください。最新の証拠は [docs/VALIDATION.md](docs/VALIDATION.md) を参照してください。

![KiteLab headless WebGL preview](docs/assets/kitelab-preview.png)

## 現在のプロトタイプでできること

- XRift非依存のKPEをNode／Vitestで単体実行・テスト
- 剛体6自由度、quaternion、角速度、慣性テンソル、ジャイロ項
- 見かけ風による揚力・抗力・側力、空力モーメント、連続的な失速ブレンド
- ブライドル点の力とモーメント、尾の二次抗力
- 伸びにのみ抵抗する分割ケーブル。たるみでは圧縮力・張力を発生させない
- 糸の分布質量、節点の空気抵抗、地面高さ制限、放出／巻取と長さ制限
- 高度power law、風向veer、周期gust、seeded turbulence（垂直成分を含む）
- 固定120 Hz物理、内部substep、描画補間、長時間frameの追いつき制限
- 凧・風パラメータを外部JSONから読み込み
- Desktop／mobile／VRで共通の3D telemetryと操作ボタン、デバイス別の日本語HELP
- クリック0.5 m単位のreel、春戻りのkeyboard／VR stick、明示的なSTOP / BRAKE / REEL MODE
- 風向矢印・速度色・ウィンドソックのWIND VIEW、オプションFLOWの流跡
- 機内SELF TEST（10項目）と期待値付きの [テスト手順](docs/TESTING.md)
- 風・空力・重力・張力ベクトル、糸節点、張力分布のdebug表示
- WebXR controller inputと物理状態駆動の振動adapter（実験的・実機未検証）

未実装: 連凧、KAP／Picavet、柔翼FEM、非定常空力、詳細な地形・障害物、多人数の物理同期、2本／4本糸スポーツカイトの専用モデル。

## 要件

- Node.js **20.19+ または 22.12+**（Vite 7の要件。XRift CLI単体のNode 18+とは別）
- npm
- VR実機確認にはWebXR対応ヘッドセット／browserとHTTPS環境

確認済み開発環境: Node 26.12.1、npm 11.20.0、XRift CLI 0.27.0、`@xrift/world-components` 0.77.4。

## Setup / run

```bash
npm install
npm run dev
```

ブラウザで <http://localhost:5173> を開きます。公式 `DevEnvironment` がCanvas、Rapier、desktop controls、VR emulatorを提供します。

dependency auditの解決まではlocalhost限定です。`--host` や `dev:vr` によるLAN公開は行わないでください。解決後に実機確認を再開します。

localhostの「Enter VR」では、ヘッドセットがなくてもQuest 3相当のemulatorを試せます。これは実機検証の代替ではありません。

## 操作

すべての必須操作は3D panelのボタンからも実行できます。keyboard shortcutだけに依存しない設計です。

| 操作 | 3D panel | Desktop shortcut | VR（実験的mapping） |
|---|---|---|---|
| 糸を出す | OUT +0.5m（1 click） | `↓`（押している間） | 左stickを前へ（離すと停止） |
| 巻き取る | IN -0.5m（1 click） | `↑`（押している間） | 左stickを手前へ（離すと停止） |
| Reel停止＋BRAKE ON | STOP | — | 同ボタン |
| Brake ON / OFF | BRAKE | `B`（押している間） | 左trigger |
| 短い線引き | TUG | `T` | 右trigger |
| Reelを手に追従 | REEL: FIXED / HAND | — | 同ボタン（VRのみ） |
| 風を弱く／強く | 風- / 風+ | `[` / `]` | 同ボタン |
| WIND VIEW | WIND VIEW | `M` | 同ボタン |
| 流跡（オプション） | FLOW | `F` | 同ボタン |
| HELP | HELP | `C` | 同ボタン |
| SELF TEST | SELF TEST | `U` | 同ボタン |
| 一時停止／再開 | PAUSE / RESUME | `P` | 同ボタン |
| 力ベクトル | FORCES | `V` | 同ボタン |
| Reset | RESET | — | 同ボタン |

クリック／タップは0.5 mの短いパルスで、押し続けなくても停止します。連続操作はkeyboard／VR stickの春戻り入力だけです。初版の単独糸では、右手で凧の姿勢を直接指定しません。近距離でのlaunch／landing grab、地上でのbridle trimは今後実機検証しながら追加します。2本糸の左右差動、4本糸のhandle回転は別モデルです。

## 物理パラメータ

- `public/config/kites/delta.json`: 小型delta kiteの仮定値
- `public/config/wind/breeze.json`: 平均風・shear・veer・gust・turbulence

実行時は `useXRift().baseUrl` とThree.js `FileLoader` (`responseType='json'`) で読み込みます。座標は+X east、+Y up、+Z south、bodyは+X forward、+Y right、+Z downです。値を変更して感度を確認できますが、実測・同定済みという意味ではありません。

## Test / build / benchmark

```bash
npm run typecheck       # World + KPEのstrict TypeScript
npm test                # KPE 37 + adapter 13 = 50 tests
npm run benchmark       # KPEの固定ステップ計算時間
npm run build           # XRift production bundle
npm run validate        # typecheck + test + build
```

起動済みserverと既存Chromiumを使うHeadless WebGL smoke test（`validate` には含めない）:

```bash
CHROME_PATH=/path/to/chromium \
KITELAB_URL=http://127.0.0.1:7180/ \
  npm run test:e2e
```

Mountされたpreviewでは `KITELAB_URL` とVite `--base` を実行時に同じbase pathへ設定します。環境固有のmount pathはrepositoryに書き込みません。

物理と描画の周期は分離されています。90 Hz描画を90 Hz物理とみなさず、刻み変更時の差と1ステップあたりの計算時間を `docs/VALIDATION.md` に記録します。操作ごとの期待値と実機チェックリストは [TESTING](docs/TESTING.md) を参照してください。

XRiftのsecurity checkはローカルで実行できますが、uploadはしません。

```bash
npx xrift check --build
# 公開・外部デプロイは意図的に実行しない
# npx xrift upload world
```

## ディレクトリ

```text
packages/kpe/          # React／Three／XRift／Rapier非依存の物理核心
src/World.tsx          # composition root、固定stepと描画の接続
src/components/        # 凧・糸・力ベクトル・3D UI
src/platform/          # 標準WebXR input / haptics adapter
public/config/         # 外部物理JSON
public/fonts/          # Noto Sans / KiteLab JP Sans + SIL OFL
docs/                  # RESEARCH / PHYSICS / VALIDATION / TESTING等
tests/world/           # adapter tests
tests/e2e/             # Headless WebGL / console smoke test
```

詳細は [ARCHITECTURE](docs/ARCHITECTURE.md)、[PHYSICS](docs/PHYSICS.md)、[DECISIONS](docs/DECISIONS.md)、[RESEARCH](docs/RESEARCH.md)、[TESTING](docs/TESTING.md)、[TODO](docs/TODO.md) を参照してください。

## 検証の限界と安全上の注意

- 初期係数は実測・風洞試験・同定済みではありません。
- 失速は現象論的な連続ブレンドで、特定機体の動的失速を再現しません。
- 糸張力は制約から推定する値で、荷重計の実測ではありません。
- 糸と凧の地面接触は簡略化しています。
- コントローラーの振動は力覚ではありません。実際の糸張力やreelの機械インピーダンスを再現しません。
- 初版の物理権威はローカル単独プレイヤーです。多人数同期は未実装です。
- Dependency auditは48件（critical 5を含む）を報告しています。破壊的な自動修正は行わず、内容と修正版を個別確認中です。**解決まで `dev:vr` の `--host` や未信頼LANへの公開を行わず、dev serverはlocalhost限定にしてください。**
- 実際の凧揚げでは、電線・人・建物・樹木・雷雨を避け、現地のルールと安全指針に従ってください。

## Repository / license

GitHub: <https://github.com/sas-news/kitelab> （**private**）

- XRift world template: MIT、Copyright WebXR-JP。noticeを保持。
- Noto Sans / Noto Sans CJK JP: SIL Open Font License 1.1。`public/fonts/OFL.txt` と `public/fonts/Noto-CJK-LICENSE.txt` を保持。日本語subsetは KiteLab JP Sans へ改名。
- KITESIM / KiteModels.jl / MegAWES / ASKITEのコードは初版に流用していません。方程式と検証方法だけを参考にし、ライセンスと出典は [RESEARCH](docs/RESEARCH.md) に記録しています。
