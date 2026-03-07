import type { Scene } from 'three';
export type ExportFormat = 'gltf' | 'stl';
export declare function exportScene(scene: Scene, format: ExportFormat, outPath: string): Promise<void>;
