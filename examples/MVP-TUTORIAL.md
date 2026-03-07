# three-js-cli MVP Tutorial

這份教學用現有 MVP 能力帶你完成三種驗證：

1. 基本 declarative 場景驗證
2. 進階 scene 能力驗證
3. 貼圖與 workspace 流程驗證

## 0. 安裝與編譯

```bash
npm install
npm run build
```

開發模式也可以直接跑：

```bash
npm run dev -- --help
```

## 1. 驗證基本場景

```bash
3d-cli validate --input examples/basic-scene.yaml
3d-cli render --input examples/basic-scene.yaml --out output/basic-scene.gltf
```

驗證點：

- CLI 應輸出 `Valid scene`
- `output/basic-scene.gltf` 應被建立
- 用任何 glTF viewer 開啟後，可看到地板、底座與球體

## 2. 驗證進階 MVP 場景能力

這個範例覆蓋：

- `fog`
- `orthographic` camera
- `DirectionalLight.target`
- `PointLight.distance / decay`
- object `visible`
- object `castShadow / receiveShadow / renderOrder / lookAt`
- material `wireframe / flatShading / emissiveIntensity`

```bash
3d-cli validate --input examples/orthographic-fog-scene.yaml
3d-cli render --input examples/orthographic-fog-scene.yaml --out output/orthographic-fog-scene.gltf
```

驗證點：

- `validate` 成功
- `.gltf` 可正常匯出
- glTF viewer 內看不到 `hidden_helper`
- 可看到線框 torus 與正交視角構圖

## 3. 驗證 texture MVP

這個範例使用相對路徑 texture：

- `./textures/checker.png`
- `./textures/panel-normal.png`
- `./textures/panel-roughness.png`
- `./textures/panel-metalness.png`

```bash
3d-cli validate --input examples/textured-panel.yaml
3d-cli render --input examples/textured-panel.yaml --out output/textured-panel.gltf
```

驗證點：

- 若貼圖路徑錯誤，`validate` 會直接失敗
- 成功時 `.gltf` 會輸出，並可在 viewer 中看到 panel 的貼圖表面

注意：

- `gltf` 保留材質與貼圖
- `stl` 只輸出幾何，會忽略材質與貼圖

## 4. 驗證 workspace 流程

```bash
3d-cli init --force
3d-cli add primitive --id floor --type plane --width 12 --height 12 --color "#e5e7eb"
3d-cli transform --id floor --rotate-x -90
3d-cli add primitive --id tower --type box --width 2 --height 5 --depth 2 --color "#1f2937" --cast-shadow --receive-shadow
3d-cli transform --id tower --translate-y 2.5
3d-cli add primitive --id halo --type torus --radius 2.6 --tube 0.25 --color "#f59e0b" --material-type phong --wireframe
3d-cli transform --id halo --translate-y 5.5 --rotate-x 90
3d-cli export --out output/workspace-scene.gltf
```

驗證點：

- `.3d-workspace.json` 被建立並逐步更新
- `output/workspace-scene.gltf` 匯出成功

## 5. 驗證 STL 降級行為

```bash
3d-cli render --input examples/textured-panel.yaml --out output/textured-panel.stl
```

驗證點：

- `.stl` 仍可輸出
- 幾何存在，但材質、光與貼圖不會保留

## 6. 執行 smoke test

如果你要一次驗證 build、三個 declarative 範例、texture 匯出、以及 workspace 流程，可以直接執行：

```bash
npm run smoke
```

補充：

- glTF 匯出時若同時使用 `roughnessMap` 與 `metalnessMap`，可能看到 exporter 提示它們被合併，這是正常訊息，不代表失敗。