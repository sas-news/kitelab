# PHYSICS — モデル・数式・仮定

更新日: 2026-12-24

対象: `packages/kpe/src` の現行プロトタイプ。実装と異なる場合はコードとテストを優先してこの文書を修正する。

> ここでの「実装済み」は数式をコード化したという意味です。数値安定性、実機との一致、特定機体のパラメータ同定を意味しません。係数は仮定値です。

## 1. 座標・状態・単位

- World: 右手系、+X east、+Y up、+Z south。重力加速度は `(0, -g, 0)`。
- Body: +X forward／leading edge、+Y right、+Z down。
- `R(q)` はbody→worldの回転、`R(q)^T` はworld→body。quaternionは正規化する。
- 単位は m、kg、s、rad、N、N·m。
- 並進状態は COM位置 `r` と速度 `v`、姿勢は `q`、角速度 `ω` はbody frame。
- 慣性はbody対角 `(I_x, I_y, I_z)`。ジャイロ項 `ω × (I ⊙ ω)` を含む。

## 2. 固定時間積分

既定は `dt = 1/120 s`、`N_sub = 2`、`h = dt/N_sub`、XPBD反復8回。

並進にはsemi-implicit Eulerを使う。

\[
\mathbf v \leftarrow \mathbf v + \frac{h}{m}
(\mathbf F_g+\mathbf F_a+\mathbf F_{tail}+\mathbf F_{damp}),
\qquad
\mathbf r \leftarrow \mathbf r + h\mathbf v .
\]

姿勢はbody角速度によるquaternion exponential mapで更新する。

\[
q \leftarrow \operatorname{normalize}\left(q \otimes
\Delta q(\boldsymbol\omega,h)\right).
\]

空力のrate dampingのうち `ω` に線形な部分は、高動圧での刻み依存を抑えるため陰的に更新する。

\[
\omega_{new,i}=
\frac{I_i\omega_i+h(M_{explicit,i}-G_i)}{I_i+h d_i},
\qquad
\mathbf G=\boldsymbol\omega\times(I\odot\boldsymbol\omega).
\]

ブライドルの張力モーメントは、現行のlinear-effective-mass近似では制約解の後に陽へ適用する。

\[
\boldsymbol\omega \leftarrow \boldsymbol\omega +
 h I^{-1}\left(\mathbf r_b\times\mathbf F_T\right)_{body}.
\]

これは完全連成剛体・ケーブルではない。特に大張力・急姿勢変化では近似誤差と陽的トルクの安定性制約が残る。

### Frame accumulatorと描画補間

`advance(frameSeconds)` は `min(frameSeconds, maxFrameSeconds)` だけを消費する。既定 `maxFrameSeconds=0.1 s` で、超過分は捨てる。これにより suspend 後のspiral of deathを防ぐ。固定step後の状態と前stepの状態を、`alpha = accumulator / fixedDt` で線形補間／quaternion slerpする。描画FPSと物理FPSは独立である。

## 3. 中心圧力点の見かけ風

CPのbody offsetを `r_cp`、world回転後の角速度を `ω_w` とする。

\[
\mathbf v_{cp}=\mathbf v+\boldsymbol\omega_w\times\mathbf r_{cp},\qquad
\mathbf V=\mathbf v_{cp}-\mathbf w(\mathbf r_{cp},t).
\]

`V` は「凧が空気に対して進む速度」で、snapshotの `apparentWind` はその符号を反転した `w-v_cp` である。

\[
\mathbf V_b=R^T\mathbf V,\qquad U=\|\mathbf V\|,\qquad
\bar q=\frac12\rho U^2 .
\]

\[
\alpha=\operatorname{atan2}(-V_{b,z},V_{b,x}),\qquad
\beta=\operatorname{atan2}(V_{b,y},\sqrt{V_{b,x}^2+V_{b,z}^2}).
\]

風はCOMではなくCP位置でsampleする。Tailも `v_tail=v+ω_w×r_tail` を使う。

## 4. 準定常空力と失速

Attached／separatedのlift coefficient:

\[
C_{L,att}=C_{L0}+C_{L\alpha}\alpha,\qquad
C_{L,sep}=C_{L,flat}\sin(2\alpha).
\]

\[
s=\operatorname{smoothstep}(\alpha_0,\alpha_1,|\alpha|),\qquad
C_L=[(1-s)C_{L,att}+sC_{L,sep}]
\max(0,1-b\,C_{L,brake}).
\]

\[
C_D=C_{D0}+k_iC_L^2+C_{D,stall}s\sin^2\alpha+b\,C_{D,brake},
\qquad C_Y=-C_{Y\beta}\beta .
\]

`s` は0–1のC1 smoothstep。動的失速、唸り、added mass、Re依存、柔翼変形は含まない。

抗力はbody frameで `V_b` と逆向き、揚力はbody x/z平面内で `V_b` と垂直:

\[
\mathbf F_{D,b}=-\bar q S C_D\frac{\mathbf V_b}{U},\qquad
\hat e_L=\operatorname{normalize}\left(\hat e_y\times(V_{b,x},0,V_{b,z})\right),
\]
\[
\mathbf F_{L,b}=\bar q S C_L\hat e_L,\qquad
\mathbf F_{Y,b}=(0,\bar q S C_Y,0),\qquad
\mathbf F_a=R(\mathbf F_{D,b}+\mathbf F_{L,b}+\mathbf F_{Y,b}).
\]

U≈0では方向を零ベクトルにして数値破綻を避ける。

### 空力モーメント

参考長 `l_ref` として、

\[
M_{roll}=\bar q S l_{ref}C_{l\beta}\beta,\quad
M_{pitch}=\bar q S l_{ref}C_{m\alpha}\alpha(1-0.5s),\quad
M_{yaw}=\bar q S l_{ref}C_{n\beta}\beta .
\]

Rate damping係数は、例えばpitchについて

\[
d_y=\max\left(0,d_{y,0}-\bar q S l_{ref}C_{mq}
\frac{l_{ref}}{2\max(U,0.5)}\right),
\]

であり、roll／yawも同様。`M_damp=-d⊙ω`。CP offsetによる `r_cp×F_b` を加えるが、純粋モーメントとCP力を二重計上しないよう項目を分離している。

## 5. 尾

尾の面積 `A_t` と抗力係数 `C_{D,t}` による集中二次抗力:

\[
\mathbf F_{tail}=\frac12\rho C_{D,t}A_t
\|\mathbf w-\mathbf v_{tail}\|(\mathbf w-\mathbf v_{tail}),
\qquad
\mathbf M_{tail,b}=\mathbf r_{tail,b}\times R^T\mathbf F_{tail}.
\]

分布質量を持つ紐状の尾ではなく、集中抗力要素の安定化proxyである。

## 6. 張力のみのテザー

### 節点と質量

- node 0: reel anchor、逆質量0。
- node 1…N-1: 自由質点。
- node N: 凧のbridle attachment。
- segment rest length: `L_0 = restLength/N`。
- 自由節点の集中質量: `m_n = μ L_0`（`μ` はkg/m）。

放出／巻取で `restLength` と節点質量を変更する。Endpoint segmentの質量配分は完全ではなく、自由節点への集中近似である。

自由節点には重力と、現行では等方的な集中二次抗力を書く。

\[
\mathbf F_{D,n}=\frac12\rho C_{D,c}dL_0
\|\mathbf w-\mathbf v_n\|(\mathbf w-\mathbf v_n).
\]

円柱の法線成分だけを取り出す詳細モデルではない。

### XPBD不等式制約

各segmentについて

\[
C_i=\|\mathbf r_{i+1}-\mathbf r_i\|-L_0 .
\]

`C_i<=0` のslackでは位置補正を行わず、圧縮力も発生させない。`C_i>0` のみ、

\[
\Delta\lambda=\frac{C_i-\tilde\alpha\lambda_{old}}
{w_A+w_B+\tilde\alpha},\qquad
\lambda_{new}=\max(0,\lambda_{old}+\Delta\lambda),
\qquad \tilde\alpha=\frac{compliance}{h^2}.
\]

をGauss–Seidel反復する。`w` は逆質量で、anchorは0、自由節点は `1/m_n`、凧endpointは現行近似では `1/m`。回転 inverse massはconstraint solveに含めない。

張力のdebug推定値は `T_i=max(0,λ_i/h²)`。load cell実測ではなく、刻み・反復・complianceに依存する。最終形状がslackになったsegmentのlambdaはクリアする。

Endpointの蓄積impulseから `F_T` を求め、`r_b×F_T` を姿勢へ適用する。並進は双方向だが、回転有効質量を省略した近似である。

### Reel

\[
L_{new}=\operatorname{clamp}(L_{old}+v_{reel}dt,L_{min},L_{max}).
\]

正の `reelSpeed` が放出、負が巻取。入力は `±maxReelSpeed` に制限する。現行はrest lengthの状態であり、reel回転慣性・motor・dragの詳細な独立剛体ではない。

### 地面接触

- Cable node: `y>=groundHeight` にclamp。接地時は垂直速度0、水平速度に `exp(-groundFriction*h)` を乗じる。
- Kite COM: `y>=groundHeight+groundClearance`。反発させず、水平速度に `exp(-8h)`、角速度に `exp(-10h)` を乗じる。

詳細な形状接触・摩擦円錐・糸と地面の連続接触ではない。接触impulseは `forces.total` のdebug合計に含めない。

## 7. ブライドルと操作入力

\[
\mathbf r_b=\mathbf r_{b,0}+
(\mathrm{trim}\cdot\mathrm{trimOffset},\;
\mathrm{lineGuide}\cdot\mathrm{lineGuideOffset},\;0).
\]

`trim` と `lineGuide` は態度や角速度を直接書き換えず、物理的なtow pointを動かす。現在のXRift Worldでは両方を0に固定し、空中の魔法的な直接操縦を避けている。Brakeは上記の `C_L`／`C_D` を変更する。右triggerのtugはreel速度へ変換する。

## 8. 風場

`Wind.sample(position,time)` は純関数interface。現行 `ProfileWind` は、

\[
U(z)=U_{ref}\left(\frac{\max(z,0.1)}{z_{ref}}\right)^{p}.
\]

高度 `(z-z_ref)` に比例して世界+Yまわりに風向をveerさせる。Gustは

\[
g(t)=1+A_g\sin(2\pi t/T_g+\phi_g).
\]

Turbulenceはseed付きtrilinear value noiseを3成分に適用し、Local mean speedと `turbulenceIntensity` でscaleする。垂直成分は水平成分の0.35倍のnoise係数を持つ。乱数stateを進めないため、同じseed・位置・時刻なら完全に再現する。

対数則、Mann／Kaimal spectrum、地形・建物・樹木の影響、実測LiDAR時系列は未実装。`Wind` interfaceを置き換えて追加する。

## 9. 初期デフォルト（仮定値）

| Parameter | Value |
|---|---:|
| Kite mass / area | 0.45 kg / 0.65 m² |
| Body inertia | (0.035, 0.055, 0.025) kg·m² |
| Initial position | (-5, 15, 0) m |
| Initial angle of attack | 約8° |
| Tether segments / initial length | 16 / 25 m |
| Line mass / diameter | 0.0015 kg/m / 0.001 m |
| XPBD compliance | 0.001 m/N |
| Wind base speed | 5 m/s |
| Air density / gravity | 1.225 kg/m³ / 9.81 m/s² |
| Kite ground clearance | 0.08 m |

これらは30秒の数値regression envelopeを選ぶために調整した値であり、実機から同定した値ではない。`public/config/kites/delta.json` と `public/config/wind/breeze.json` が実行時に使う値である。

## 10. 検証の範囲

1. **数学的実装**: qS力、座標変換、重力、解析的な単segment impulse、`T≥0`、quaternion正規化をテストする。
2. **数値検証**: determinism、有限状態、slack／taut、reel限界、30秒regression、刻み細分化、計算時間を測る。
3. **物理モデルの妥当性**: 仮定と適用範囲をレビューする。数値が安定してもモデル誤差は残る。
4. **実世界検証**: 風洞六分力、GPS／IMU／荷重計／写真測量／LiDARと比較する。**KiteLabでは未実施**。

実際の結果は [VALIDATION](VALIDATION.md)、将来の較正候補と出典は [RESEARCH](RESEARCH.md) を参照。
