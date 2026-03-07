import {
  AmbientLight,
  BoxGeometry,
  Fog,
  FogExp2,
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
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Vector3,
  Scene,
  SphereGeometry,
  TorusGeometry,
  type Camera,
  type BufferGeometry,
  type Material,
} from 'three';

import { loadTextureFromFile } from './texture-support.js';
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

async function createMaterial(materialConfig?: MaterialConfig, assetBaseDir?: string): Promise<Material> {
  const color = materialConfig?.color ?? '#94a3b8';
  const transparent = materialConfig?.transparent ?? false;
  const opacity = materialConfig?.opacity ?? 1;
  const emissive = materialConfig?.emissive;
  const sharedOptions = {
    color,
    transparent,
    opacity,
    wireframe: materialConfig?.wireframe ?? false,
    depthWrite: materialConfig?.depthWrite ?? true,
    depthTest: materialConfig?.depthTest ?? true,
  };

  let material: Material;

  switch (normalizeType(materialConfig?.type ?? 'Standard')) {
    case 'Basic':
      material = new MeshBasicMaterial(sharedOptions);
      break;
    case 'Lambert':
      material = new MeshLambertMaterial({
        ...sharedOptions,
        flatShading: materialConfig?.flatShading ?? false,
        ...(emissive ? { emissive } : {}),
      });
      break;
    case 'Phong':
      material = new MeshPhongMaterial({
        ...sharedOptions,
        flatShading: materialConfig?.flatShading ?? false,
        ...(emissive ? { emissive } : {}),
        emissiveIntensity: materialConfig?.emissiveIntensity ?? 1,
        shininess: materialConfig?.shininess ?? 30,
      });
      break;
    case 'Standard':
    default:
      material = new MeshStandardMaterial({
        ...sharedOptions,
        flatShading: materialConfig?.flatShading ?? false,
        ...(emissive ? { emissive } : {}),
        emissiveIntensity: materialConfig?.emissiveIntensity ?? 1,
        metalness: materialConfig?.metalness ?? 0.1,
        roughness: materialConfig?.roughness ?? 0.7,
      });
      break;
  }

  if (materialConfig?.texture?.map) {
    const texture = await loadTextureFromFile(materialConfig.texture.map, assetBaseDir, true);
    if ('map' in material) {
      material.map = texture;
    }
  }

  if (materialConfig?.texture?.normalMap) {
    const texture = await loadTextureFromFile(materialConfig.texture.normalMap, assetBaseDir);
    if ('normalMap' in material) {
      material.normalMap = texture;
    }
  }

  if (materialConfig?.texture?.roughnessMap) {
    const texture = await loadTextureFromFile(materialConfig.texture.roughnessMap, assetBaseDir);
    if ('roughnessMap' in material) {
      material.roughnessMap = texture;
    }
  }

  if (materialConfig?.texture?.metalnessMap) {
    const texture = await loadTextureFromFile(materialConfig.texture.metalnessMap, assetBaseDir);
    if ('metalnessMap' in material) {
      material.metalnessMap = texture;
    }
  }

  material.needsUpdate = true;
  return material;
}

async function createSceneNode(object: SceneObject, assetBaseDir?: string): Promise<Object3D> {
  if (normalizeType(object.type) === 'Group') {
    const group = new Group();
    group.name = object.name ?? object.id;
    return group;
  }

  const mesh = new Mesh(createGeometry(object), await createMaterial(object.material, assetBaseDir));
  mesh.name = object.name ?? object.id;
  return mesh;
}

function applyObjectSettings(object3d: Object3D, object: SceneObject): void {
  object3d.visible = object.visible ?? true;
  object3d.castShadow = object.castShadow ?? false;
  object3d.receiveShadow = object.receiveShadow ?? false;
  object3d.renderOrder = object.renderOrder ?? 0;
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

function createCamera(sceneDefinition: SceneDefinition): Camera {
  const cameraConfig = sceneDefinition.camera;
  const normalizedType = normalizeType((cameraConfig?.type ?? 'perspective') as string);

  if (normalizedType === 'Orthographic') {
    const camera = new OrthographicCamera(
      cameraConfig?.left ?? -8,
      cameraConfig?.right ?? 8,
      cameraConfig?.top ?? 8,
      cameraConfig?.bottom ?? -8,
      cameraConfig?.near ?? 0.1,
      cameraConfig?.far ?? 1000,
    );
    camera.zoom = cameraConfig?.zoom ?? 1;
    camera.updateProjectionMatrix();
    return camera;
  }

  return new PerspectiveCamera(
    cameraConfig?.fov ?? 50,
    1,
    cameraConfig?.near ?? 0.1,
    cameraConfig?.far ?? 1000,
  );
}

export async function buildSceneGraph(
  sceneDefinition: SceneDefinition,
  options?: { assetBaseDir?: string },
): Promise<{ scene: Scene; camera: Camera }> {
  const scene = new Scene();
  if (sceneDefinition.background) {
    scene.background = new Color(sceneDefinition.background);
  }

  if (sceneDefinition.fog) {
    const normalizedFogType = normalizeType(sceneDefinition.fog.type as string);
    if (normalizedFogType === 'Exp2') {
      scene.fog = new FogExp2(sceneDefinition.fog.color, sceneDefinition.fog.density ?? 0.015);
    } else {
      scene.fog = new Fog(sceneDefinition.fog.color, sceneDefinition.fog.near ?? 5, sceneDefinition.fog.far ?? 30);
    }
  }

  const cameraConfig = sceneDefinition.camera;
  const camera = createCamera(sceneDefinition);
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
        directional.target.position.set(0, 0, -1);
        directional.castShadow = light.castShadow ?? false;
        if (light.target) {
          directional.lookAt(new Vector3(light.target[0], light.target[1], light.target[2]));
        }
        scene.add(directional);
        directional.add(directional.target);
        break;
      }
      case 'Point': {
        const point = new PointLight(
          light.color ?? '#ffffff',
          light.intensity ?? 1,
          light.distance ?? 0,
          light.decay ?? 2,
        );
        const position = light.position ?? [4, 6, 4];
        point.position.set(position[0], position[1], position[2]);
        point.castShadow = light.castShadow ?? false;
        scene.add(point);
        break;
      }
      default:
        throw new Error(`Unsupported light type '${light.type}'`);
    }
  }

  const objectMap = new Map<string, Object3D>();
  for (const object of sceneDefinition.objects) {
    const object3d = await createSceneNode(object, options?.assetBaseDir);
    applyTransform(object3d, object);
    applyObjectSettings(object3d, object);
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

  for (const object of sceneDefinition.objects) {
    if (!object.lookAt) {
      continue;
    }

    const node = objectMap.get(object.id);
    if (node) {
      node.lookAt(object.lookAt[0], object.lookAt[1], object.lookAt[2]);
    }
  }

  return { scene, camera };
}