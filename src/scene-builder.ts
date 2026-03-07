import {
  AmbientLight,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
} from 'three';

import type { MaterialConfig, SceneDefinition, SceneObject } from './types.js';

function normalizeType<T extends string>(value: T): T {
  return `${value.slice(0, 1).toUpperCase()}${value.slice(1).toLowerCase()}` as T;
}

function createGeometry(object: SceneObject): BufferGeometry {
  const parameters = object.parameters ?? {};

  switch (normalizeType(object.type)) {
    case 'Box':
      return new BoxGeometry(parameters.width!, parameters.height!, parameters.depth!);
    case 'Sphere':
      return new SphereGeometry(
        parameters.radius!,
        parameters.widthSegments ?? 32,
        parameters.heightSegments ?? 16,
      );
    case 'Cylinder':
      return new CylinderGeometry(
        parameters.radiusTop!,
        parameters.radiusBottom!,
        parameters.height!,
        parameters.radialSegments ?? 32,
      );
    case 'Cone':
      return new ConeGeometry(parameters.radius!, parameters.height!, parameters.radialSegments ?? 32);
    case 'Plane':
      return new PlaneGeometry(
        parameters.width!,
        parameters.height!,
        parameters.widthSegments ?? 1,
        parameters.heightSegments ?? 1,
      );
    case 'Torus':
      return new TorusGeometry(
        parameters.radius!,
        parameters.tube!,
        parameters.radialSegments ?? 16,
        parameters.tubularSegments ?? 100,
      );
    default:
      throw new Error(`Unsupported primitive type '${object.type}'`);
  }
}

function createMaterial(materialConfig?: MaterialConfig): Material {
  const color = materialConfig?.color ?? '#94a3b8';
  const transparent = materialConfig?.transparent ?? false;
  const opacity = materialConfig?.opacity ?? 1;
  const emissive = materialConfig?.emissive;

  switch (normalizeType(materialConfig?.type ?? 'Standard')) {
    case 'Basic':
      return new MeshBasicMaterial({ color, transparent, opacity });
    case 'Lambert':
      return new MeshLambertMaterial({
        color,
        transparent,
        opacity,
        ...(emissive ? { emissive } : {}),
      });
    case 'Phong':
      return new MeshPhongMaterial({
        color,
        transparent,
        opacity,
        ...(emissive ? { emissive } : {}),
        shininess: materialConfig?.shininess ?? 30,
      });
    case 'Standard':
    default:
      return new MeshStandardMaterial({
        color,
        transparent,
        opacity,
        ...(emissive ? { emissive } : {}),
        metalness: materialConfig?.metalness ?? 0.1,
        roughness: materialConfig?.roughness ?? 0.7,
      });
  }
}

function createSceneNode(object: SceneObject): Object3D {
  if (normalizeType(object.type) === 'Group') {
    const group = new Group();
    group.name = object.name ?? object.id;
    return group;
  }

  const mesh = new Mesh(createGeometry(object), createMaterial(object.material));
  mesh.name = object.name ?? object.id;
  return mesh;
}

function applyTransform(object3d: Object3D, object: SceneObject): void {
  const position = object.transform?.position ?? [0, 0, 0];
  const rotation = object.transform?.rotation ?? [0, 0, 0];
  const scale = object.transform?.scale ?? [1, 1, 1];

  object3d.position.set(position[0], position[1], position[2]);
  object3d.rotation.set(
    MathUtils.degToRad(rotation[0]),
    MathUtils.degToRad(rotation[1]),
    MathUtils.degToRad(rotation[2]),
  );
  object3d.scale.set(scale[0], scale[1], scale[2]);
}

export function buildSceneGraph(sceneDefinition: SceneDefinition): { scene: Scene; camera: PerspectiveCamera } {
  const scene = new Scene();
  if (sceneDefinition.background) {
    scene.background = new Color(sceneDefinition.background);
  }

  const cameraConfig = sceneDefinition.camera;
  const camera = new PerspectiveCamera(
    cameraConfig?.fov ?? 50,
    1,
    cameraConfig?.near ?? 0.1,
    cameraConfig?.far ?? 1000,
  );
  const cameraPosition = cameraConfig?.position ?? [8, 6, 12];
  camera.position.set(cameraPosition[0], cameraPosition[1], cameraPosition[2]);
  const target = cameraConfig?.target ?? [0, 0, 0];
  camera.lookAt(target[0], target[1], target[2]);
  camera.name = 'default-camera';
  scene.add(camera);

  for (const light of sceneDefinition.lights ?? []) {
    const normalizedType = normalizeType(light.type);
    switch (normalizedType) {
      case 'Ambient': {
        scene.add(new AmbientLight(light.color ?? '#ffffff', light.intensity ?? 0.5));
        break;
      }
      case 'Directional': {
        const directional = new DirectionalLight(light.color ?? '#ffffff', light.intensity ?? 1);
        const position = light.position ?? [10, 12, 10];
        directional.position.set(position[0], position[1], position[2]);
        directional.add(directional.target);
        directional.target.position.set(0, 0, -1);
        scene.add(directional);
        break;
      }
      case 'Point': {
        const point = new PointLight(light.color ?? '#ffffff', light.intensity ?? 1);
        const position = light.position ?? [4, 6, 4];
        point.position.set(position[0], position[1], position[2]);
        scene.add(point);
        break;
      }
      default:
        throw new Error(`Unsupported light type '${light.type}'`);
    }
  }

  const objectMap = new Map<string, Object3D>();
  for (const object of sceneDefinition.objects) {
    const object3d = createSceneNode(object);
    applyTransform(object3d, object);
    objectMap.set(object.id, object3d);
  }

  for (const object of sceneDefinition.objects) {
    const node = objectMap.get(object.id)!;
    const parent = object.parentId ? objectMap.get(object.parentId) : undefined;
    if (object.parentId && !parent) {
      throw new Error(`Parent '${object.parentId}' not found for '${object.id}'`);
    }
    (parent ?? scene).add(node);
  }

  return { scene, camera };
}