# three-js-cli

一個讓 LLM 輸出結構化場景資料，再由 CLI 轉成 Three.js 場景與 3D 匯出格式的工具。

## 核心設計

- AI 只產生 JSON 或 YAML，不直接寫 Three.js imperative 程式碼。
- CLI 先做 schema 與語意驗證，再建構場景。
- 支援宣告式 render 流程與原子式 workspace 流程。

## 安裝

```bash
npm install
npm run build
```

開發模式：

```bash
npm run dev -- --help
```

## 指令

### 宣告式流程

```bash
3d-cli validate --input examples/sample-scene.yaml
3d-cli render --input examples/sample-scene.yaml --out output/sample.gltf
```

### 原子式流程

```bash
3d-cli init
3d-cli add primitive --id base_plate --type box --width 10 --height 2 --depth 6
3d-cli transform --id base_plate --translate-x 5 --rotate-y 90
3d-cli group --name motor_assembly --items base_plate
3d-cli export --format stl --out output/assembly.stl
```

## 場景文件格式

```yaml
scene:
  background: "#f5f7fb"
  camera:
    type: perspective
    fov: 50
    near: 0.1
    far: 1000
    position: [8, 6, 12]
    target: [0, 0, 0]
  lights:
    - type: ambient
      intensity: 0.5
    - type: directional
      intensity: 1.2
      position: [10, 12, 8]
  objects:
    - id: base_cylinder
      type: Cylinder
      parameters:
        radiusTop: 2
        radiusBottom: 2
        height: 6
        radialSegments: 32
      transform:
        position: [0, 3, 0]
        rotation: [90, 0, 0]
      material:
        type: Standard
        color: "#888888"
        metalness: 0.8
        roughness: 0.35
```

## 目前支援

- Primitive: Box, Sphere, Cylinder, Cone, Plane, Torus
- Light: Ambient, Directional, Point
- Material: Standard, Basic, Lambert, Phong
- Export: gltf, stl

## 下一步延伸

- Boolean / CSG 流程
- serve / live preview
- macro / component registry
- glb 與截圖輸出
