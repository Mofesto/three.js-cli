export type ScenePrimitiveType = 'Box' | 'Sphere' | 'Cylinder' | 'Cone' | 'Plane' | 'Torus' | 'Group';
export type MaterialType = 'Standard' | 'Basic' | 'Lambert' | 'Phong';
export type LightType = 'Ambient' | 'Directional' | 'Point';
export type CameraType = 'perspective';
export type Vector3Tuple = [number, number, number];
export interface MaterialConfig {
    type?: MaterialType;
    color?: string;
    metalness?: number;
    roughness?: number;
    opacity?: number;
    transparent?: boolean;
    emissive?: string;
    shininess?: number;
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
}
export interface SceneLight {
    type: LightType;
    intensity?: number;
    color?: string;
    position?: Vector3Tuple;
}
export interface SceneCamera {
    type: CameraType;
    fov?: number;
    near?: number;
    far?: number;
    position?: Vector3Tuple;
    target?: Vector3Tuple;
}
export interface SceneDefinition {
    background?: string;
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
