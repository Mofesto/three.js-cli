import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';

import {
  getRecentWorkspaceChange,
  listWorkspaceCheckpoints,
  loadWorkspace,
  resolveWorkspaceAssetBaseDir,
  resolveWorkspacePath,
  summarizeWorkspace,
} from './workspace.js';

const HTML_CONTENT = `<!doctype html>
<html lang="zh-Hant">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" href="/favicon.ico" />
    <title>three.js-cli Preview</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #f2eee6;
        --panel: rgba(255, 252, 247, 0.92);
        --ink: #1d2a34;
        --muted: #607080;
        --accent: #b85c38;
        --line: rgba(29, 42, 52, 0.14);
      }

      * { box-sizing: border-box; }

      body {
        margin: 0;
        min-height: 100vh;
        font-family: Georgia, "Times New Roman", serif;
        color: var(--ink);
        background:
          radial-gradient(circle at top left, rgba(184, 92, 56, 0.18), transparent 30%),
          radial-gradient(circle at bottom right, rgba(90, 122, 146, 0.18), transparent 32%),
          linear-gradient(160deg, #f7f1e6 0%, #ebe4d6 46%, #ddd8cc 100%);
      }

      .shell {
        display: grid;
        grid-template-columns: minmax(280px, 360px) 1fr;
        min-height: 100vh;
      }

      .sidebar {
        padding: 24px;
        background: var(--panel);
        border-right: 1px solid var(--line);
        backdrop-filter: blur(12px);
      }

      .eyebrow {
        margin: 0 0 8px;
        text-transform: uppercase;
        letter-spacing: 0.14em;
        font-size: 12px;
        color: var(--accent);
      }

      h1 {
        margin: 0 0 12px;
        font-size: 28px;
        line-height: 1.1;
      }

      p {
        margin: 0 0 18px;
        color: var(--muted);
        line-height: 1.5;
      }

      .status,
      .summary {
        margin-bottom: 18px;
        padding: 14px 16px;
        border: 1px solid var(--line);
        border-radius: 16px;
        background: rgba(255, 255, 255, 0.58);
      }

      .status strong,
      .summary strong {
        display: block;
        margin-bottom: 8px;
        font-size: 12px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }

      .summary dl {
        margin: 0;
        display: grid;
        grid-template-columns: auto 1fr;
        gap: 8px 12px;
      }

      .summary dt {
        color: var(--muted);
      }

      .summary dd {
        margin: 0;
        font-weight: 600;
      }

      .tips {
        padding-left: 18px;
        margin: 0;
        color: var(--muted);
      }

      .viewport {
        position: relative;
        overflow: hidden;
      }

      canvas {
        display: block;
        width: 100%;
        height: 100vh;
      }

      .hud {
        position: absolute;
        right: 20px;
        bottom: 20px;
        padding: 10px 14px;
        border-radius: 999px;
        background: rgba(29, 42, 52, 0.76);
        color: #f7f1e6;
        font-size: 13px;
        letter-spacing: 0.04em;
      }

      .error-banner {
        position: absolute;
        left: 20px;
        bottom: 20px;
        max-width: min(420px, calc(100vw - 40px));
        padding: 10px 14px;
        border-radius: 14px;
        background: rgba(146, 24, 24, 0.88);
        color: #fff7ed;
        font-size: 13px;
        line-height: 1.4;
        display: none;
        white-space: pre-wrap;
      }

      @media (max-width: 900px) {
        .shell {
          grid-template-columns: 1fr;
        }

        .sidebar {
          border-right: none;
          border-bottom: 1px solid var(--line);
        }

        canvas {
          height: 64vh;
        }
      }
    </style>
  </head>
  <body>
    <div class="shell">
      <aside class="sidebar">
        <div class="eyebrow">Interactive Preview</div>
        <h1>three.js-cli Canvas</h1>
        <p>這個頁面會讀取目前的 workspace 狀態，當 CLI 更新 scene 後，畫布會自動刷新。</p>
        <section class="status">
          <strong>Connection</strong>
          <div id="connection-status">Connecting...</div>
        </section>
        <section class="summary">
          <strong>Scene Summary</strong>
          <dl>
            <dt>Objects</dt><dd id="summary-objects">-</dd>
            <dt>Visible</dt><dd id="summary-visible">-</dd>
            <dt>Lights</dt><dd id="summary-lights">-</dd>
            <dt>Camera</dt><dd id="summary-camera">-</dd>
            <dt>Background</dt><dd id="summary-background">-</dd>
          </dl>
        </section>
        <section>
          <strong style="display:block;margin-bottom:8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;">Tips</strong>
          <ul class="tips">
            <li>拖曳可旋轉視角，滾輪可縮放。</li>
            <li>重新執行 CLI mutation 指令後，畫面會自動同步。</li>
            <li>最終匯出仍沿用既有 glTF / STL 流程。</li>
          </ul>
        </section>
      </aside>
      <main class="viewport">
        <canvas id="preview-canvas"></canvas>
        <div class="hud" id="last-refresh">Waiting for first scene load</div>
        <div class="error-banner" id="error-banner"></div>
      </main>
    </div>
    <script type="module" src="/viewer.js"></script>
  </body>
</html>
`;

const VIEWER_SCRIPT = `import * as THREE from '/vendor/three.module.js';
import { OrbitControls } from '/vendor/OrbitControls.js';

const canvas = document.getElementById('preview-canvas');
const connectionStatus = document.getElementById('connection-status');
const lastRefresh = document.getElementById('last-refresh');
const errorBanner = document.getElementById('error-banner');
const summaryObjects = document.getElementById('summary-objects');
const summaryVisible = document.getElementById('summary-visible');
const summaryLights = document.getElementById('summary-lights');
const summaryCamera = document.getElementById('summary-camera');
const summaryBackground = document.getElementById('summary-background');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;

let scene = new THREE.Scene();
let camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
let controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

function normalizeType(value) {
  return value ? value.slice(0, 1).toUpperCase() + value.slice(1).toLowerCase() : value;
}

function setStatus(message) {
  connectionStatus.textContent = message;
}

function setRefresh(message) {
  lastRefresh.textContent = message;
}

function showError(message) {
  errorBanner.style.display = 'block';
  errorBanner.textContent = message;
}

function clearError() {
  errorBanner.style.display = 'none';
  errorBanner.textContent = '';
}

function assetUrl(rawPath) {
  const normalized = String(rawPath).replaceAll('\\\\', '/');
  return '/assets/' + normalized.split('/').map((part) => encodeURIComponent(part)).join('/');
}

function disposeNode(node) {
  if (node.geometry) {
    node.geometry.dispose();
  }

  if (node.material) {
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (material.map) material.map.dispose();
      if (material.normalMap) material.normalMap.dispose();
      if (material.roughnessMap) material.roughnessMap.dispose();
      if (material.metalnessMap) material.metalnessMap.dispose();
      material.dispose();
    }
  }
}

function resetScene() {
  scene.traverse((node) => {
    if (node.isMesh) {
      disposeNode(node);
    }
  });

  scene = new THREE.Scene();
}

function createGeometry(object) {
  const parameters = object.parameters ?? {};

  switch (normalizeType(object.type)) {
    case 'Box':
      return new THREE.BoxGeometry(parameters.width ?? 1, parameters.height ?? 1, parameters.depth ?? 1);
    case 'Sphere':
      return new THREE.SphereGeometry(parameters.radius ?? 1, parameters.widthSegments ?? 32, parameters.heightSegments ?? 16);
    case 'Cylinder':
      return new THREE.CylinderGeometry(parameters.radiusTop ?? 1, parameters.radiusBottom ?? 1, parameters.height ?? 1, parameters.radialSegments ?? 32);
    case 'Cone':
      return new THREE.ConeGeometry(parameters.radius ?? 1, parameters.height ?? 1, parameters.radialSegments ?? 32);
    case 'Plane':
      return new THREE.PlaneGeometry(parameters.width ?? 1, parameters.height ?? 1, parameters.widthSegments ?? 1, parameters.heightSegments ?? 1);
    case 'Torus':
      return new THREE.TorusGeometry(parameters.radius ?? 1, parameters.tube ?? 0.3, parameters.radialSegments ?? 16, parameters.tubularSegments ?? 100);
    default:
      throw new Error('Unsupported primitive type: ' + object.type);
  }
}

function createMaterial(config) {
  const materialConfig = config ?? {};
  const shared = {
    color: materialConfig.color ?? '#94a3b8',
    transparent: materialConfig.transparent ?? false,
    opacity: materialConfig.opacity ?? 1,
    wireframe: materialConfig.wireframe ?? false,
    depthWrite: materialConfig.depthWrite ?? true,
    depthTest: materialConfig.depthTest ?? true,
  };

  let material;
  switch (normalizeType(materialConfig.type ?? 'Standard')) {
    case 'Basic':
      material = new THREE.MeshBasicMaterial(shared);
      break;
    case 'Lambert':
      material = new THREE.MeshLambertMaterial({ ...shared, flatShading: materialConfig.flatShading ?? false, emissive: materialConfig.emissive ?? '#000000' });
      break;
    case 'Phong':
      material = new THREE.MeshPhongMaterial({ ...shared, flatShading: materialConfig.flatShading ?? false, emissive: materialConfig.emissive ?? '#000000', emissiveIntensity: materialConfig.emissiveIntensity ?? 1, shininess: materialConfig.shininess ?? 30 });
      break;
    default:
      material = new THREE.MeshStandardMaterial({ ...shared, flatShading: materialConfig.flatShading ?? false, emissive: materialConfig.emissive ?? '#000000', emissiveIntensity: materialConfig.emissiveIntensity ?? 1, metalness: materialConfig.metalness ?? 0.1, roughness: materialConfig.roughness ?? 0.7 });
      break;
  }

  const textureLoader = new THREE.TextureLoader();
  const textureConfig = materialConfig.texture ?? {};

  if (textureConfig.map) {
    material.map = textureLoader.load(assetUrl(textureConfig.map));
    material.map.colorSpace = THREE.SRGBColorSpace;
  }

  if (textureConfig.normalMap) {
    material.normalMap = textureLoader.load(assetUrl(textureConfig.normalMap));
  }

  if (textureConfig.roughnessMap) {
    material.roughnessMap = textureLoader.load(assetUrl(textureConfig.roughnessMap));
  }

  if (textureConfig.metalnessMap) {
    material.metalnessMap = textureLoader.load(assetUrl(textureConfig.metalnessMap));
  }

  material.needsUpdate = true;
  return material;
}

function applyTransform(node, object) {
  const position = object.transform?.position ?? [0, 0, 0];
  const rotation = object.transform?.rotation ?? [0, 0, 0];
  const scale = object.transform?.scale ?? [1, 1, 1];

  node.position.set(position[0], position[1], position[2]);
  node.rotation.set(THREE.MathUtils.degToRad(rotation[0]), THREE.MathUtils.degToRad(rotation[1]), THREE.MathUtils.degToRad(rotation[2]));
  node.scale.set(scale[0], scale[1], scale[2]);
  node.visible = object.visible ?? true;
  node.castShadow = object.castShadow ?? false;
  node.receiveShadow = object.receiveShadow ?? false;
  node.renderOrder = object.renderOrder ?? 0;
}

function buildCamera(cameraConfig) {
  const normalizedType = normalizeType(cameraConfig?.type ?? 'perspective');
  if (normalizedType === 'Orthographic') {
    const nextCamera = new THREE.OrthographicCamera(cameraConfig?.left ?? -8, cameraConfig?.right ?? 8, cameraConfig?.top ?? 8, cameraConfig?.bottom ?? -8, cameraConfig?.near ?? 0.1, cameraConfig?.far ?? 1000);
    nextCamera.zoom = cameraConfig?.zoom ?? 1;
    nextCamera.updateProjectionMatrix();
    return nextCamera;
  }

  return new THREE.PerspectiveCamera(cameraConfig?.fov ?? 50, 1, cameraConfig?.near ?? 0.1, cameraConfig?.far ?? 1000);
}

function applySceneDefinition(sceneDefinition) {
  resetScene();

  if (sceneDefinition.background) {
    scene.background = new THREE.Color(sceneDefinition.background);
  }

  if (sceneDefinition.fog) {
    if (normalizeType(sceneDefinition.fog.type) === 'Exp2') {
      scene.fog = new THREE.FogExp2(sceneDefinition.fog.color, sceneDefinition.fog.density ?? 0.015);
    } else {
      scene.fog = new THREE.Fog(sceneDefinition.fog.color, sceneDefinition.fog.near ?? 5, sceneDefinition.fog.far ?? 30);
    }
  }

  const nextCamera = buildCamera(sceneDefinition.camera);
  const position = sceneDefinition.camera?.position ?? [8, 6, 12];
  const target = sceneDefinition.camera?.target ?? [0, 0, 0];
  nextCamera.position.set(position[0], position[1], position[2]);
  nextCamera.lookAt(target[0], target[1], target[2]);
  nextCamera.name = 'default-camera';
  camera = nextCamera;
  controls.dispose();
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.target.set(target[0], target[1], target[2]);
  controls.update();
  scene.add(camera);

  for (const light of sceneDefinition.lights ?? []) {
    switch (normalizeType(light.type)) {
      case 'Ambient':
        scene.add(new THREE.AmbientLight(light.color ?? '#ffffff', light.intensity ?? 0.5));
        break;
      case 'Directional': {
        const directional = new THREE.DirectionalLight(light.color ?? '#ffffff', light.intensity ?? 1);
        const lightPosition = light.position ?? [10, 12, 10];
        const lightTarget = light.target ?? [0, 0, 0];
        directional.position.set(lightPosition[0], lightPosition[1], lightPosition[2]);
        directional.castShadow = light.castShadow ?? false;
        directional.target.position.set(lightTarget[0], lightTarget[1], lightTarget[2]);
        scene.add(directional);
        scene.add(directional.target);
        break;
      }
      case 'Point': {
        const point = new THREE.PointLight(light.color ?? '#ffffff', light.intensity ?? 1, light.distance ?? 0, light.decay ?? 2);
        const lightPosition = light.position ?? [4, 6, 4];
        point.position.set(lightPosition[0], lightPosition[1], lightPosition[2]);
        point.castShadow = light.castShadow ?? false;
        scene.add(point);
        break;
      }
    }
  }

  const objectMap = new Map();
  for (const object of sceneDefinition.objects ?? []) {
    let node;
    if (normalizeType(object.type) === 'Group') {
      node = new THREE.Group();
      node.name = object.name ?? object.id;
    } else {
      node = new THREE.Mesh(createGeometry(object), createMaterial(object.material));
      node.name = object.name ?? object.id;
    }
    applyTransform(node, object);
    objectMap.set(object.id, node);
  }

  for (const object of sceneDefinition.objects ?? []) {
    const node = objectMap.get(object.id);
    const parent = object.parentId ? objectMap.get(object.parentId) : undefined;
    (parent ?? scene).add(node);
  }

  for (const object of sceneDefinition.objects ?? []) {
    if (!object.lookAt) {
      continue;
    }
    const node = objectMap.get(object.id);
    node?.lookAt(object.lookAt[0], object.lookAt[1], object.lookAt[2]);
  }
}

function updateSummary(summary) {
  summaryObjects.textContent = String(summary.objectCount ?? '-');
  summaryVisible.textContent = String(summary.visibleObjectCount ?? '-');
  summaryLights.textContent = String(summary.lightCount ?? '-');
  summaryCamera.textContent = summary.cameraType ?? '-';
  summaryBackground.textContent = summary.background ?? 'default';
}

async function loadScene(reason = 'Initial load') {
  setStatus('Loading workspace...');
  const response = await fetch('/api/workspace');
  if (!response.ok) {
    throw new Error('Failed to load workspace preview data');
  }

  const payload = await response.json();
  applySceneDefinition(payload.workspace.scene);
  updateSummary(payload.summary);
  setStatus('Connected');
  setRefresh(reason + ' at ' + new Date().toLocaleTimeString());
  clearError();
  resize();
}

function resize() {
  const width = canvas.clientWidth || window.innerWidth;
  const height = canvas.clientHeight || window.innerHeight;

  renderer.setSize(width, height, false);
  if (camera.isPerspectiveCamera) {
    camera.aspect = width / height;
  } else if (camera.isOrthographicCamera) {
    const zoom = camera.zoom || 1;
    const frustumHeight = 16 / zoom;
    const frustumWidth = frustumHeight * (width / height);
    camera.left = -frustumWidth / 2;
    camera.right = frustumWidth / 2;
    camera.top = frustumHeight / 2;
    camera.bottom = -frustumHeight / 2;
  }
  camera.updateProjectionMatrix();
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

const events = new EventSource('/events');
events.addEventListener('workspace-updated', () => {
  loadScene('Workspace updated').catch((error) => {
    console.error(error);
    setStatus('Update failed');
    showError(error.message);
  });
});

events.addEventListener('connected', () => {
  setStatus('Connected');
});

events.addEventListener('watcher-warning', (event) => {
  try {
    const payload = JSON.parse(event.data);
    showError(payload.message ?? 'Watcher warning');
  } catch {
    showError('Watcher warning');
  }
});

events.onerror = () => {
  setStatus('Connection lost, retrying...');
};

let lastPayloadSignature = '';

async function pollScene() {
  try {
    const response = await fetch('/api/workspace', { cache: 'no-store' });
    if (!response.ok) {
      return;
    }

    const payload = await response.json();
    const signature = JSON.stringify({
      summary: payload.summary,
      recentChange: payload.recentChange?.id ?? null,
      checkpointCount: payload.checkpointCount ?? 0,
    });

    if (signature !== lastPayloadSignature) {
      lastPayloadSignature = signature;
      applySceneDefinition(payload.workspace.scene);
      updateSummary(payload.summary);
      setRefresh('Polled update at ' + new Date().toLocaleTimeString());
      clearError();
      resize();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showError(message);
  }
}

setInterval(pollScene, 1500);

window.addEventListener('resize', resize);

loadScene().catch((error) => {
  console.error(error);
  setStatus(error.message);
  showError(error.message);
});
animate();
`;

function sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(`${JSON.stringify(payload, null, 2)}\n`);
}

function sendText(response: ServerResponse, statusCode: number, body: string, contentType: string): void {
  response.writeHead(statusCode, { 'Content-Type': contentType });
  response.end(body);
}

function getContentType(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase();
  switch (extension) {
    case '.js':
      return 'application/javascript; charset=utf-8';
    case '.html':
      return 'text/html; charset=utf-8';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.gif':
      return 'image/gif';
    case '.webp':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}

async function serveStaticFile(response: ServerResponse, filePath: string): Promise<void> {
  try {
    const content = await readFile(filePath);
    response.writeHead(200, { 'Content-Type': getContentType(filePath) });
    response.end(content);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendJson(response, 404, { success: false, message });
  }
}

async function serveOrbitControlsModule(response: ServerResponse, filePath: string): Promise<void> {
  try {
    const content = await readFile(filePath, 'utf8');
    const patchedContent = content.replace(/from 'three';/g, "from '/vendor/three.module.js';");
    response.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    response.end(patchedContent);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendJson(response, 404, { success: false, message });
  }
}

function normalizeAssetRequestPath(requestPath: string, assetBaseDir: string): string {
  const decoded = decodeURIComponent(requestPath.replace(/^\/assets\//, ''));
  const target = path.resolve(assetBaseDir, decoded);
  const relative = path.relative(assetBaseDir, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('Asset path escapes workspace directory');
  }
  return target;
}

export async function startPreviewServer(options?: { workspaceFile?: string; port?: number }): Promise<{ url: string }> {
  const workspaceFile = options?.workspaceFile;
  const workspacePath = resolveWorkspacePath(workspaceFile);
  const assetBaseDir = resolveWorkspaceAssetBaseDir(workspaceFile);
  const workspaceDirectory = path.dirname(workspacePath);
  const workspaceFileName = path.basename(workspacePath);
  const threeModulePath = path.resolve(process.cwd(), 'node_modules/three/build/three.module.js');
  const threeCorePath = path.resolve(process.cwd(), 'node_modules/three/build/three.core.js');
  const orbitControlsPath = path.resolve(process.cwd(), 'node_modules/three/examples/jsm/controls/OrbitControls.js');

  const clients = new Set<ServerResponse>();

  const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    try {
      const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');

      if (requestUrl.pathname === '/') {
        sendText(response, 200, HTML_CONTENT, 'text/html; charset=utf-8');
        return;
      }

      if (requestUrl.pathname === '/viewer.js') {
        sendText(response, 200, VIEWER_SCRIPT, 'application/javascript; charset=utf-8');
        return;
      }

      if (requestUrl.pathname === '/favicon.ico') {
        response.writeHead(204);
        response.end();
        return;
      }

      if (requestUrl.pathname === '/vendor/three.module.js') {
        await serveStaticFile(response, threeModulePath);
        return;
      }

      if (requestUrl.pathname === '/vendor/three.core.js') {
        await serveStaticFile(response, threeCorePath);
        return;
      }

      if (requestUrl.pathname === '/vendor/OrbitControls.js') {
        await serveOrbitControlsModule(response, orbitControlsPath);
        return;
      }

      if (requestUrl.pathname === '/api/workspace') {
        const { workspace } = await loadWorkspace(workspaceFile);
        const recentChange = await getRecentWorkspaceChange(workspaceFile);
        const checkpoints = await listWorkspaceCheckpoints(workspaceFile);
        sendJson(response, 200, {
          success: true,
          workspace,
          summary: summarizeWorkspace(workspace),
          recentChange,
          checkpointCount: checkpoints.length,
        });
        return;
      }

      if (requestUrl.pathname === '/events') {
        response.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        response.write('event: connected\ndata: {"success":true}\n\n');
        clients.add(response);
        request.on('close', () => {
          clients.delete(response);
        });
        return;
      }

      if (requestUrl.pathname.startsWith('/assets/')) {
        try {
          const target = normalizeAssetRequestPath(requestUrl.pathname, assetBaseDir);
          await serveStaticFile(response, target);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          sendJson(response, 400, { success: false, message });
        }
        return;
      }

      sendJson(response, 404, { success: false, message: `Unknown route: ${requestUrl.pathname}` });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sendJson(response, 500, { success: false, message });
    }
  });

  const port = options?.port ?? 4173;
  await new Promise<void>((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve());
  });

  const watcher = watch(workspaceDirectory, { persistent: true }, (_eventType, fileName) => {
    if (fileName && fileName.toString() !== workspaceFileName) {
      return;
    }

    const payload = JSON.stringify({ success: true, changedAt: new Date().toISOString() });
    for (const client of clients) {
      client.write(`event: workspace-updated\ndata: ${payload}\n\n`);
    }
  });

  watcher.on('error', () => {
    const payload = JSON.stringify({ success: false, message: 'Workspace file watching is unavailable on this platform.' });
    for (const client of clients) {
      client.write(`event: watcher-warning\ndata: ${payload}\n\n`);
    }
  });

  return { url: `http://127.0.0.1:${port}` };
}