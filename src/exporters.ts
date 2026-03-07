import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';

import { Object3D, Vector3, type Scene } from 'three';

import { ensureCanvasRuntime } from './texture-support.js';
import { writeTextFile } from './io.js';

export type ExportFormat = 'gltf' | 'stl';

type FileReaderLikeEvent = { target: NodeFileReader };

class NodeFileReader {
  public static readonly EMPTY = 0;
  public static readonly LOADING = 1;
  public static readonly DONE = 2;

  public result: string | ArrayBuffer | null = null;
  public onload: ((event: FileReaderLikeEvent) => void) | null = null;
  public onloadend: ((event: FileReaderLikeEvent) => void) | null = null;
  public onerror: ((event: FileReaderLikeEvent) => void) | null = null;

  public async readAsArrayBuffer(blob: Blob): Promise<void> {
    try {
      this.result = await blob.arrayBuffer();
      this.onload?.({ target: this });
      this.onloadend?.({ target: this });
    } catch {
      this.onerror?.({ target: this });
    }
  }

  public async readAsDataURL(blob: Blob): Promise<void> {
    try {
      const buffer = Buffer.from(await blob.arrayBuffer());
      this.result = `data:${blob.type || 'application/octet-stream'};base64,${buffer.toString('base64')}`;
      this.onload?.({ target: this });
      this.onloadend?.({ target: this });
    } catch {
      this.onerror?.({ target: this });
    }
  }
}

function ensureNodeFileReader(): void {
  const runtimeGlobals = globalThis as typeof globalThis & {
    FileReader?: typeof FileReader;
  };

  if (typeof runtimeGlobals.FileReader === 'undefined') {
    runtimeGlobals.FileReader = NodeFileReader as unknown as typeof FileReader;
  }
}

function sanitizeSceneForGltf(scene: Scene): Scene {
  const clonedScene = scene.clone(true);
  const removableNodes: Array<{ parent: Object3D; node: Object3D }> = [];
  const targetWorldPosition = new Vector3();

  clonedScene.traverse((node) => {
    if (node.type === 'AmbientLight' && node.parent) {
      removableNodes.push({ parent: node.parent, node });
    }

    if (node.type === 'DirectionalLight' && 'target' in node) {
      const directionalLight = node as Object3D & { target: Object3D; lookAt: (target: Vector3) => void };

      directionalLight.target.getWorldPosition(targetWorldPosition);
      directionalLight.add(directionalLight.target);
      directionalLight.target.position.set(0, 0, -1);
      directionalLight.lookAt(targetWorldPosition.clone());
    }
  });

  for (const entry of removableNodes) {
    entry.parent.remove(entry.node);
  }

  return clonedScene;
}

async function exportGltf(scene: Scene, outPath: string): Promise<void> {
  ensureNodeFileReader();
  ensureCanvasRuntime();
  const exporter = new GLTFExporter();
  const exportableScene = sanitizeSceneForGltf(scene);

  const result = await new Promise<object>((resolve, reject) => {
    exporter.parse(
      exportableScene,
      (value: unknown) => {
        if (typeof value === 'object' && value !== null) {
          resolve(value as object);
          return;
        }
        reject(new Error('GLTF export returned an unexpected payload'));
      },
      (error: unknown) => reject(error instanceof Error ? error : new Error(String(error))),
      { binary: false },
    );
  });

  await writeTextFile(outPath, `${JSON.stringify(result, null, 2)}\n`);
}

async function exportStl(scene: Scene, outPath: string): Promise<void> {
  const exporter = new STLExporter();
  const result = exporter.parse(scene, { binary: false }) as string;
  await writeTextFile(outPath, result);
}

export async function exportScene(scene: Scene, format: ExportFormat, outPath: string): Promise<void> {
  switch (format) {
    case 'gltf':
      await exportGltf(scene, outPath);
      break;
    case 'stl':
      await exportStl(scene, outPath);
      break;
    default:
      throw new Error(`Unsupported export format '${format}'`);
  }
}