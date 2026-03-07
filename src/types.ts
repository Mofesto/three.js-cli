export type ScenePrimitiveType =
  | 'Box'
  | 'Sphere'
  | 'Cylinder'
  | 'Cone'
  | 'Plane'
  | 'Torus'
  | 'Group';

export type MaterialType = 'Standard' | 'Basic' | 'Lambert' | 'Phong';

export type LightType = 'Ambient' | 'Directional' | 'Point';

export type CameraType = 'perspective' | 'orthographic';

export type FogType = 'linear' | 'exp2';

export type Vector3Tuple = [number, number, number];

export interface TextureConfig {
  map?: string;
  normalMap?: string;
  roughnessMap?: string;
  metalnessMap?: string;
}

export interface MaterialConfig {
  type?: MaterialType;
  color?: string;
  metalness?: number;
  roughness?: number;
  opacity?: number;
  transparent?: boolean;
  emissive?: string;
  emissiveIntensity?: number;
  shininess?: number;
  wireframe?: boolean;
  flatShading?: boolean;
  depthWrite?: boolean;
  depthTest?: boolean;
  texture?: TextureConfig;
}

export interface TransformConfig {
  position?: Vector3Tuple;
  rotation?: Vector3Tuple;
  scale?: Vector3Tuple;
}

export interface SceneObject {
  id: string;
  type: ScenePrimitiveType;
  name?: string;
  parentId?: string;
  parameters?: Record<string, number>;
  transform?: TransformConfig;
  material?: MaterialConfig;
  visible?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  renderOrder?: number;
  lookAt?: Vector3Tuple;
}

export interface SceneLight {
  type: LightType;
  intensity?: number;
  color?: string;
  position?: Vector3Tuple;
  target?: Vector3Tuple;
  castShadow?: boolean;
  distance?: number;
  decay?: number;
}

export interface SceneCamera {
  type: CameraType;
  fov?: number;
  near?: number;
  far?: number;
  position?: Vector3Tuple;
  target?: Vector3Tuple;
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  zoom?: number;
}

export interface FogConfig {
  type: FogType;
  color: string;
  near?: number;
  far?: number;
  density?: number;
}

export interface SceneDefinition {
  background?: string;
  fog?: FogConfig;
  camera?: SceneCamera;
  lights?: SceneLight[];
  objects: SceneObject[];
}

export interface SceneDocument {
  scene: SceneDefinition;
}

export interface WorkspaceDocument {
  version: 1;
  scene: SceneDefinition;
}

export interface ValidationIssue {
  path: string;
  message: string;
}