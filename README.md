# KiteLab

リールを持つだけで凧が揚がる、[XRift](https://xrift.net) 用の凧あげワールドです。PC・スマホ・VRで同じ操作で遊べます。

![スマホで歩きながら凧を見ているところ](docs/assets/mobile.png)

## 遊び方

| したいこと | PC | スマホ | VR |
|---|---|---|---|
| リールを持つ（凧が揚がる） | `G` | 「掴む」 | グリップを握る |
| 糸を巻く | クリック長押し | 「使う」長押し | トリガー長押し |
| 糸を出す／止める | 短くクリック | 「使う」を短く押す | トリガーを短く引く |
| リールを置く | `G` | 「離す」 | グリップを離す |

- 置いたリールはその場に立ち、凧は飛びつづけます。
- 凧が落ちても、自動で揚げなおします。
- PCとスマホでは、凧が画面の外に出ると望遠の小窓に映ります。三角は凧のある方向です。
- 風の強さと揚げなおしは看板のボタンで変えられます。掴めない環境（ハンドトラッキングなど）でも、看板のボタンだけで遊べます。

## 開発

Node.js 20.19+ または 22.12+ が必要です。

```bash
npm install
npm run dev        # http://localhost:5173
npm run validate   # 型検査・テスト・ビルド
```

実際に遊ぶ流れをブラウザで確かめるテスト（開発サーバーを起動した状態で）:

```bash
npm run test:e2e -- desktop   # mobile / vr も同様
```

`KITELAB_URL`、`CHROME_PATH`、`SHOTS`（スクリーンショットの保存先）で環境に合わせられます。
日本語の文言を変えたら `scripts/subset_font.py` でフォントを作りなおしてください（`public/fonts/README.md`）。

## 構成

```text
packages/kpe/     凧・糸・風の物理と、飛行の進行（React／Three／XRiftに非依存）
src/rig.ts        1フレームごとの共有状態
src/components/   リール、凧、糸、画面表示、看板、景色
src/platform/     機器の判別、振動、音
tests/            単体テストとブラウザテスト
docs/             PHYSICS（モデルの説明）、RESEARCH（調査記録）
```

## わかっている限界

- 空力係数などは仮の値で、実物の凧の測定値とは照合していません。
- スマホとVRはエミュレーターでの確認だけです。実機での操作感・振動・描画速度は未確認です。
- 凧は自分の画面だけのものです。同じワールドにいる他の人とは共有されません。
- `npm audit` に開発用依存の警告があります。解決までは `dev:vr` などでLANに公開しないでください。

## ライセンス

- XRift world template: MIT（Copyright WebXR-JP）
- KiteLab JP Sans は Noto Sans CJK JP のサブセットです。SIL Open Font License 1.1（`public/fonts/Noto-CJK-LICENSE.txt`）
