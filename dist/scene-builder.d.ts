import { PerspectiveCamera, Scene } from 'three';
import type { SceneDefinition } from './types.js';
export declare function buildSceneGraph(sceneDefinition: SceneDefinition): {
    scene: Scene;
    camera: PerspectiveCamera;
};
