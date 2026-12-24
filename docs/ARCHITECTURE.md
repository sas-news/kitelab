# ARCHITECTURE — KiteLab

更新日: 2026-12-24

## モジュール境界

```mermaid
flowchart LR
  subgraph World["XRift World (src/)"]
    Input["Desktop / WebXR input adapter"]
    Controls["ControlMapper / device help"]
    Render["R3F / Three.js rendering"]
    WindView["WIND VIEW / optional FLOW"]
    UI["3D UI / Interactable / SELF TEST"]
    Haptic["WebXR haptics adapter"]
  end

  subgraph KPE["@kitelab/kpe (packages/kpe/)"]
    Sim["Fixed-step simulation"]
    Kite["6DOF rigid kite"]
    Aero["Aerodynamic forces / moments"]
    Tether["Tension-only cable"]
    Wind["Wind field"]
    Config["Plain TS interfaces"]
  end

  JSON["External kite / wind JSON"] --> Config
  Input --> Controls
  Controls --> Sim
  Sim --> Render
  Sim --> WindView
  Sim --> UI
  Sim --> Haptic
  Wind --> Kite
  Wind --> Tether
  Aero --> Kite
  Tether --> Kite
  Kite --> Tether
  Render -. "Rapier: player / environment only" .-> Ground["Ground / obstacles"]
```

## ディレクトリ

```text
kitelab/
├── packages/kpe/          # XRift非依存の物理核心（runtime dependenciesなし）
│   ├── src/               # math, types, wind, aerodynamics, tether, simulation
│   └── test/              # Node / Vitestによる方程式・安定性テスト
├── src/
│   ├── World.tsx          # XRift worldのcomposition root
│   ├── components/        # 凧・糸・WIND VIEW・3D UIの描画
│   ├── platform/          # ControlMapper / WebXR / haptics / self-test
│   ├── dev.tsx            # DevEnvironment（本番bundleに含めない）
│   └── index.tsx          # XRift production export
├── public/config/         # 凧・風の外部JSON
├── public/fonts/          # Noto / KiteLab JP Sans + OFL
├── scripts/               # 日本語font subset生成
├── docs/                  # RESEARCH / PHYSICS / VALIDATION / TESTING等
├── tests/                 # adapter / control / self-test / E2E
└── xrift.json             # XRift world設定
```

## 実行サイクル

1. DesktopまたはWebXR adapterが操作を読み、`ControlMapper` がclick pulse／春戻り連続入力を `ControlInput` に変換する。
2. `KiteSimulation.advance(frameDt)` が固定刻みを0回以上実行する。
3. 各固定刻みで風をsampleし、凧の空力・重力、糸の重量・空気抵抗を計算する。
4. 糸の不等式距離制約を反復し、凧のブライドル点と双方向に結合する。
5. 描画は物理刻みとは独立に、前回／現在スナップショットを補間してmeshを更新する。WIND VIEWは同じ物理timeで風をsampleし、FLOWはオプションの30 Hz表示に分離する。
6. 3D UIとハプティクスは同じスナップショットから読み取る。ハプティクスは力覚ではない。
7. SELF TESTは現在の飛行状態を変えず、isolatedなKPE instanceで10項目の数値チェックを実行する。

## 座標と単位

- KPE world: 右手系、+X east、+Y up、+Z south、単位はm、kg、s、N。
- KPE body: +X forward / leading edge、+Y right、+Z down。quaternionはbody→world。
- Three.jsも+Y upの右手系なので、初版はworld axisをそのまま描画へ対応付ける。
- VR poseはWebXR reference spaceからworld groupのlocal spaceへ変換してからKPEへ渡す。

## データ所有と同期

- KPEが凧・糸・風の時刻と状態を所有する。React stateを毎物理刻みで更新しない。
- React stateはpause、debug／wind mode、device help、self-test報告など低頻度UIに限定する。
- 初版の物理権威はローカル単独プレイヤー。多人数の状態同期は未実装。
- 将来の連凧・KAPでは、`KiteBody` とconnection interfaceを追加し、単一凧の描画を複製するだけの実装にしない。

## 拡張ポイント

- `WindField.sample(position, time)`: 気象データ・実測風へ置き換え可能。
- `KiteConfig`: 質量、慣性、面積、空力係数、ブライドル、尾を外部化。
- Cable connection interface: 連凧やKAPの吊り荷を同じ制約ソルバーへ接続可能。
- Haptic output interface: コントローラー振動から、将来のmotorized reel / tension sensorへ置き換え可能。
