# 物理パラメータJSON

- `kites/delta.json`: 小型delta kiteの**仮定値**。特定製品の実測・同定済みモデルではない。
- `wind/breeze.json`: 高度power law、方向veer、周期gust、seeded value-noise turbulenceの設定。

世界座標は+X east、+Y up、+Z south。`direction` は空気が向かう方向です。角度はradians、速度はm/s、質量はkg、力はNです。

実行時は `useXRift().baseUrl` とThree.js `FileLoader` (`responseType='json'`) で読み込みます。値を変更して挙動を比較できますが、実物との一致を意味しません。較正済みデータに置き換える場合は `docs/VALIDATION.md` に出典、対象機体、測定方法、誤差を記録してください。
