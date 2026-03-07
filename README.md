# three-js-cli

一個把 YAML/JSON 場景描述轉成 Three.js scene graph，再匯出成 3D 檔案的 CLI。它的設計目標是讓人類或 LLM 只需要產生結構化資料，不必直接寫 imperative Three.js 程式。

## MVP 能做什麼

- 用 declarative YAML/JSON 描述靜態場景
- 在匯出前先做 schema 與 semantic validation
- 建立 primitive 場景、階層關係、相機、燈光、fog、材質與貼圖
- 支援 declarative render 流程與 stateful workspace 流程
- 匯出 `gltf` 與 `stl`

目前的 MVP 是「靜態場景輸出工具」，不是完整的 three.js runtime，也不包含動畫、互動控制或 preview server。

## 安裝

```bash
npm install
npm run build
```

開發模式：

```bash
npm run dev -- --help
```

回歸驗證：

```bash
npm run smoke
```

## 5 分鐘 Quickstart

先驗證基本 declarative 場景：

```bash
3d-cli validate --input examples/basic-scene.yaml
3d-cli render --input examples/basic-scene.yaml --out output/basic-scene.gltf
```

如果你想直接看進階 MVP 能力：

```bash
3d-cli validate --input examples/orthographic-fog-scene.yaml
3d-cli render --input examples/orthographic-fog-scene.yaml --out output/orthographic-fog-scene.gltf
```

如果你要驗證 texture：

```bash
3d-cli validate --input examples/textured-panel.yaml
3d-cli render --input examples/textured-panel.yaml --out output/textured-panel.gltf
```

完整逐步教學見 [examples/MVP-TUTORIAL.md](examples/MVP-TUTORIAL.md)。

## 兩種工作流

### 1. Declarative 流程

適合：

- 直接從 YAML/JSON 匯出
- 與 LLM structured output 串接
- 希望 validation 與匯出一步完成

```bash
3d-cli validate --input examples/basic-scene.yaml
3d-cli render --input examples/basic-scene.yaml --out output/basic-scene.gltf
3d-cli schema --out output/scene-schema.json
```

### 2. Workspace 流程

適合：

- 逐步建立場景
- 用 CLI 原子操作迭代 primitive、transform 與群組

```bash
3d-cli init --force
3d-cli add primitive --id floor --type plane --width 12 --height 12 --color "#e5e7eb"
3d-cli transform --id floor --rotate-x -90
3d-cli add primitive --id tower --type box --width 2 --height 5 --depth 2 --color "#1f2937" --cast-shadow --receive-shadow
3d-cli transform --id tower --translate-y 2.5
3d-cli export --out output/workspace-scene.gltf
```

更完整的 workspace 範例見 [examples/MVP-TUTORIAL.md](examples/MVP-TUTORIAL.md)。

## 支援矩陣

### Geometry / Object

- Primitive: `Box`, `Sphere`, `Cylinder`, `Cone`, `Plane`, `Torus`, `Group`
- Hierarchy: `parentId`
- Transform: `position`, `rotation`, `scale`
- Object flags: `visible`, `castShadow`, `receiveShadow`, `renderOrder`, `lookAt`

### Camera

- `perspective`
- `orthographic`

Perspective 常用欄位：

- `fov`, `near`, `far`, `position`, `target`

Orthographic 常用欄位：

- `left`, `right`, `top`, `bottom`, `near`, `far`, `zoom`, `position`, `target`

### Light

- `Ambient`
- `Directional`
- `Point`

目前支援欄位：

- `intensity`, `color`, `position`
- `target` for directional light
- `castShadow` for directional / point light
- `distance`, `decay` for point light

### Material

- `Standard`
- `Basic`
- `Lambert`
- `Phong`

目前支援欄位：

- `color`, `opacity`, `transparent`
- `metalness`, `roughness`
- `emissive`, `emissiveIntensity`
- `shininess`
- `wireframe`, `flatShading`
- `depthWrite`, `depthTest`
- `texture.map`, `texture.normalMap`
- `texture.roughnessMap`, `texture.metalnessMap`

匯出建議：

- `gltf` 最穩定的材質路徑是 `Standard` 與 `Basic`
- `Lambert` / `Phong` 仍可用，但匯出後的表現不一定與原始 Three.js 完全一致

### Scene

- `background`
- `fog.type = linear | exp2`

### Export

- `gltf`: 保留 scene、相機、燈光、材質、貼圖
- `stl`: 只保留幾何，會忽略燈光、材質、貼圖與 fog

補充：

- glTF 匯出時若同時提供 `roughnessMap` 與 `metalnessMap`，GLTFExporter 可能提示它們被合併，這是正常行為。

## 範例索引

- [examples/basic-scene.yaml](examples/basic-scene.yaml): 最短成功路徑，驗證基本 primitive / light / material / glTF 匯出
- [examples/orthographic-fog-scene.yaml](examples/orthographic-fog-scene.yaml): 驗證 fog、orthographic camera、object flags、wireframe、lookAt
- [examples/textured-panel.yaml](examples/textured-panel.yaml): 驗證相對路徑 texture 與 glTF 匯出
- [examples/sample-scene.yaml](examples/sample-scene.yaml): 舊版示範場景，仍可作為參考
- [examples/MVP-TUTORIAL.md](examples/MVP-TUTORIAL.md): 從安裝到驗證的逐步教學

## 場景文件範例

```yaml
scene:
  background: "#f8fafc"
  fog:
    type: linear
    color: "#e2e8f0"
    near: 8
    far: 24
  camera:
    type: orthographic
    left: -7
    right: 7
    top: 6
    bottom: -6
    near: 0.1
    far: 100
    zoom: 1.1
    position: [8, 10, 8]
    target: [0, 1, 0]
  lights:
    - type: directional
      intensity: 1.1
      color: "#ffffff"
      position: [10, 14, 6]
      target: [0, 0, 0]
      castShadow: true
  objects:
    - id: panel
      type: Box
      parameters:
        width: 3
        height: 3
        depth: 0.4
      transform:
        position: [0, 1.6, 0]
        rotation: [0, 20, 0]
      castShadow: true
      receiveShadow: true
      material:
        type: Standard
        color: "#ffffff"
        roughness: 0.65
        texture:
          map: ./textures/checker.png
          normalMap: ./textures/panel-normal.png
```

## 驗證建議

每次新增或修改場景時，建議固定走這個循環：

1. `validate` 先確認 schema 與語意正確
2. `render` 輸出 `gltf`
3. 用 glTF viewer 開啟檔案做人工驗證
4. 若要給製造或幾何流程，額外輸出 `stl` 檢查降級結果

## 限制與非目標

- 目前不支援動畫、骨架、後處理、instancing、custom geometry
- 目前只支援常用 PBR texture 子集：`map`、`normalMap`、`roughnessMap`、`metalnessMap`
- 目前 texture 路徑以場景檔案所在目錄為基準解析
- 目前 `gltf` 是主要交付格式；`stl` 只作幾何輸出
- 目前沒有內建 preview server 或截圖輸出

## 下一步延伸

- 更多 PBR texture 支援，例如 roughness / metalness maps
- `glb` 匯出
- 自動化 smoke tests
- preview / screenshot 工作流
