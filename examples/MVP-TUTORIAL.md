# three-js-cli MVP Tutorial

這份教學用現有 MVP 能力帶你完成五種驗證：

1. 基本 declarative 場景驗證
2. 進階 scene 能力驗證
3. 貼圖與 workspace 流程驗證
4. 互動畫布與查詢流程驗證
5. 第二期 history / checkpoint / recipe 驗證

## 0. 安裝與編譯

```bash
npm install
npm run build
```

開發模式也可以直接跑：

```bash
npm run dev -- --help
```

如果你要直接啟動本機畫布預覽：

```bash
npm run preview
```

## 1. 驗證基本場景

```bash
3dcli validate --input examples/basic-scene.yaml
3dcli render --input examples/basic-scene.yaml --out output/basic-scene.gltf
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
3dcli validate --input examples/orthographic-fog-scene.yaml
3dcli render --input examples/orthographic-fog-scene.yaml --out output/orthographic-fog-scene.gltf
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
3dcli validate --input examples/textured-panel.yaml
3dcli render --input examples/textured-panel.yaml --out output/textured-panel.gltf
```

驗證點：

- 若貼圖路徑錯誤，`validate` 會直接失敗
- 成功時 `.gltf` 會輸出，並可在 viewer 中看到 panel 的貼圖表面

注意：

- `gltf` 保留材質與貼圖
- `stl` 只輸出幾何，會忽略材質與貼圖

## 4. 驗證 workspace 流程

```bash
3dcli init --force
3dcli add primitive --id floor --type plane --width 12 --height 12 --color "#e5e7eb"
3dcli transform --id floor --rotate-x -90
3dcli add primitive --id tower --type box --width 2 --height 5 --depth 2 --color "#1f2937" --cast-shadow --receive-shadow
3dcli transform --id tower --translate-y 2.5
3dcli add primitive --id halo --type torus --radius 2.6 --tube 0.25 --color "#f59e0b" --material-type phong --wireframe
3dcli transform --id halo --translate-y 5.5 --rotate-x 90
3dcli export --out output/workspace-scene.gltf
```

驗證點：

- `.3d-workspace.json` 被建立並逐步更新
- `output/workspace-scene.gltf` 匯出成功

## 5. 驗證互動畫布流程

先建立或重置 workspace：

```bash
3dcli init --force
```

接著啟動 preview server：

```bash
3dcli preview
```

CLI 會輸出一個本機 URL。打開後，你會看到瀏覽器 canvas 與目前 scene summary。

接著在另一個終端機逐步修改場景：

```bash
3dcli query summary
3dcli add primitive --id plinth --type box --width 2 --height 1 --depth 2 --color "#cbd5e1"
3dcli transform --id plinth --translate-y 0.5
3dcli set material --id plinth --color "#f97316" --roughness 0.35 --metalness 0.1
3dcli set camera --position-x 10 --position-y 7 --position-z 10 --target-y 1
3dcli query object --id plinth
```

驗證點：

- `query` 指令會輸出結構化 JSON
- 加入或修改物件後，瀏覽器畫布會自動刷新
- 調整 camera 後，畫面構圖會改變

如果你要移除某個物件：

```bash
3dcli remove object --id plinth
```

## 6. 驗證第二期 history / checkpoint / recipe

在互動流程跑起來之後，可以繼續驗證第二期能力：

```bash
3dcli checkpoint save --name baseline --description "before second-pass tweaks"
3dcli set visibility --id plinth --visible false
3dcli query recent-change
3dcli undo
3dcli redo
3dcli recipe focus-camera --id plinth --distance 8 --height 4
3dcli recipe apply-lighting-preset --preset warm
3dcli query history --limit 5
3dcli checkpoint restore --name baseline
3dcli query checkpoints
```

驗證點：

- `query recent-change` 會回傳最近一次 mutation 與 diff
- `undo` / `redo` 會改回先前的畫布狀態
- `focus-camera` 會把 camera target 對齊到指定物件
- `apply-lighting-preset` 會替換目前 scene 的燈光組合
- `checkpoint restore` 後，畫布與 summary 會回到 baseline

## 7. 驗證 STL 降級行為

```bash
3dcli render --input examples/textured-panel.yaml --out output/textured-panel.stl
```

驗證點：

- `.stl` 仍可輸出
- 幾何存在，但材質、光與貼圖不會保留

## 8. 執行 smoke test

如果你要一次驗證 build、三個 declarative 範例、texture 匯出、以及 workspace 流程，可以直接執行：

```bash
npm run smoke
```

補充：

- glTF 匯出時若同時使用 `roughnessMap` 與 `metalnessMap`，可能看到 exporter 提它們被合併，這是正常訊息，不代表失敗。
