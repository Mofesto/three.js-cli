import { existsSync } from 'node:fs';
import path from 'node:path';

import Ajv2020Module, { type ErrorObject } from 'ajv/dist/2020.js';

import type { SceneDocument, ValidationIssue, WorkspaceDocument } from './types.js';

const Ajv2020 = Ajv2020Module as unknown as new (options?: Record<string, unknown>) => {
  compile: (schema: Record<string, unknown>) => {
    (data: unknown): boolean;
    errors?: ErrorObject[] | null;
  };
};

const ajv = new Ajv2020({ allErrors: true, allowUnionTypes: true });

function normalizeToken(value: string): string {
  return `${value.slice(0, 1).toUpperCase()}${value.slice(1).toLowerCase()}`;
}

const vector3Schema = {
  type: 'array',
  items: { type: 'number' },
  minItems: 3,
  maxItems: 3,
} as const;

const textureConfigSchema = {
  type: 'object',
  nullable: true,
  required: [],
  properties: {
    map: { type: 'string', nullable: true },
    normalMap: { type: 'string', nullable: true },
    roughnessMap: { type: 'string', nullable: true },
    metalnessMap: { type: 'string', nullable: true },
  },
  additionalProperties: false,
} as const;

const sceneObjectSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1 },
    type: { type: 'string', minLength: 1 },
    name: { type: 'string', nullable: true },
    parentId: { type: 'string', nullable: true },
    parameters: {
      type: 'object',
      nullable: true,
      required: [],
      additionalProperties: { type: 'number' },
    },
    transform: {
      type: 'object',
      nullable: true,
      required: [],
      properties: {
        position: { ...vector3Schema, nullable: true },
        rotation: { ...vector3Schema, nullable: true },
        scale: { ...vector3Schema, nullable: true },
      },
      additionalProperties: false,
    },
    material: {
      type: 'object',
      nullable: true,
      required: [],
      properties: {
        type: { type: 'string', nullable: true },
        color: { type: 'string', nullable: true },
        metalness: { type: 'number', nullable: true },
        roughness: { type: 'number', nullable: true },
        opacity: { type: 'number', nullable: true },
        transparent: { type: 'boolean', nullable: true },
        emissive: { type: 'string', nullable: true },
        emissiveIntensity: { type: 'number', nullable: true },
        shininess: { type: 'number', nullable: true },
        wireframe: { type: 'boolean', nullable: true },
        flatShading: { type: 'boolean', nullable: true },
        depthWrite: { type: 'boolean', nullable: true },
        depthTest: { type: 'boolean', nullable: true },
        texture: textureConfigSchema,
      },
      additionalProperties: false,
    },
    visible: { type: 'boolean', nullable: true },
    castShadow: { type: 'boolean', nullable: true },
    receiveShadow: { type: 'boolean', nullable: true },
    renderOrder: { type: 'number', nullable: true },
    lookAt: { ...vector3Schema, nullable: true },
  },
  required: ['id', 'type'],
  additionalProperties: false,
} as const;

const sceneDocumentSchema = {
  type: 'object',
  properties: {
    scene: {
      type: 'object',
      properties: {
        background: { type: 'string', nullable: true },
        fog: {
          type: 'object',
          nullable: true,
          required: ['type', 'color'],
          properties: {
            type: { type: 'string', minLength: 1 },
            color: { type: 'string', minLength: 1 },
            near: { type: 'number', nullable: true },
            far: { type: 'number', nullable: true },
            density: { type: 'number', nullable: true },
          },
          additionalProperties: false,
        },
        camera: {
          type: 'object',
          nullable: true,
          required: ['type'],
          properties: {
            type: { type: 'string', minLength: 1 },
            fov: { type: 'number', nullable: true },
            near: { type: 'number', nullable: true },
            far: { type: 'number', nullable: true },
            position: { ...vector3Schema, nullable: true },
            target: { ...vector3Schema, nullable: true },
            left: { type: 'number', nullable: true },
            right: { type: 'number', nullable: true },
            top: { type: 'number', nullable: true },
            bottom: { type: 'number', nullable: true },
            zoom: { type: 'number', nullable: true },
          },
          additionalProperties: false,
        },
        lights: {
          type: 'array',
          nullable: true,
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', minLength: 1 },
              intensity: { type: 'number', nullable: true },
              color: { type: 'string', nullable: true },
              position: { ...vector3Schema, nullable: true },
              target: { ...vector3Schema, nullable: true },
              castShadow: { type: 'boolean', nullable: true },
              distance: { type: 'number', nullable: true },
              decay: { type: 'number', nullable: true },
            },
            required: ['type'],
            additionalProperties: false,
          },
        },
        objects: {
          type: 'array',
          items: sceneObjectSchema,
        },
      },
      required: ['objects'],
      additionalProperties: false,
    },
  },
  required: ['scene'],
  additionalProperties: false,
} as const;

const workspaceSchema = {
  type: 'object',
  properties: {
    version: { type: 'number', const: 1 },
    scene: sceneDocumentSchema.properties.scene,
  },
  required: ['version', 'scene'],
  additionalProperties: false,
} as const;

const validateSceneDocumentSchema = ajv.compile(sceneDocumentSchema);
const validateWorkspaceSchema = ajv.compile(workspaceSchema);

const primitiveRequirements: Record<string, string[]> = {
  Box: ['width', 'height', 'depth'],
  Sphere: ['radius'],
  Cylinder: ['radiusTop', 'radiusBottom', 'height'],
  Cone: ['radius', 'height'],
  Plane: ['width', 'height'],
  Torus: ['radius', 'tube'],
};

const supportedMaterialTypes = new Set(['Standard', 'Basic', 'Lambert', 'Phong']);
const supportedLightTypes = new Set(['Ambient', 'Directional', 'Point']);
const supportedCameraTypes = new Set(['Perspective', 'Orthographic']);
const supportedFogTypes = new Set(['Linear', 'Exp2']);

function isFiniteVector3(value: unknown): value is [number, number, number] {
  return Array.isArray(value) && value.length === 3 && value.every((entry) => Number.isFinite(entry));
}

function getResolvedAssetPath(baseDir: string | undefined, assetPath: string): string {
  return path.isAbsolute(assetPath) ? assetPath : path.resolve(baseDir ?? process.cwd(), assetPath);
}

function hasCircularParent(objectId: string, objectMap: Map<string, { parentId?: string }>): boolean {
  const visited = new Set<string>();
  let currentId: string | undefined = objectId;

  while (currentId) {
    if (visited.has(currentId)) {
      return true;
    }

    visited.add(currentId);
    currentId = objectMap.get(currentId)?.parentId;
  }

  return false;
}

function formatAjvErrors(errors: ErrorObject[] | null | undefined): ValidationIssue[] {
  return (errors ?? []).map((error) => ({
    path: error.instancePath || '/',
    message: error.message ?? 'Invalid value',
  }));
}

function validateSceneSemantics(document: SceneDocument, options?: { baseDir?: string }): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const ids = new Set<string>();
  const objectMap = new Map(document.scene.objects.map((object) => [object.id, object]));

  for (const [index, object] of document.scene.objects.entries()) {
    const basePath = `/scene/objects/${index}`;
    const normalizedObjectType = normalizeToken(object.type);

    if (ids.has(object.id)) {
      issues.push({ path: `${basePath}/id`, message: `Duplicate object id '${object.id}'` });
    }
    ids.add(object.id);

    if (!(normalizedObjectType in primitiveRequirements) && normalizedObjectType !== 'Group') {
      issues.push({ path: `${basePath}/type`, message: `Unsupported object type '${object.type}'` });
      continue;
    }

    if (normalizedObjectType === 'Group') {
      if (object.parameters && Object.keys(object.parameters).length > 0) {
        issues.push({
          path: `${basePath}/parameters`,
          message: 'Group objects cannot define primitive parameters',
        });
      }
      continue;
    }

    const requiredParameters = primitiveRequirements[normalizedObjectType] ?? [];
    for (const parameterName of requiredParameters) {
      const value = object.parameters?.[parameterName];
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        issues.push({
          path: `${basePath}/parameters/${parameterName}`,
          message: `${parameterName} must be a positive number`,
        });
      }
    }

    for (const [parameterName, parameterValue] of Object.entries(object.parameters ?? {})) {
      if (!Number.isFinite(parameterValue)) {
        issues.push({
          path: `${basePath}/parameters/${parameterName}`,
          message: `${parameterName} must be a finite number`,
        });
      }
    }

    if (object.parentId && object.parentId === object.id) {
      issues.push({ path: `${basePath}/parentId`, message: 'Object cannot parent itself' });
    }

    if (hasCircularParent(object.id, objectMap)) {
      issues.push({ path: `${basePath}/parentId`, message: 'Circular parent relationship detected' });
    }

    if (object.material?.type && !supportedMaterialTypes.has(normalizeToken(object.material.type))) {
      issues.push({
        path: `${basePath}/material/type`,
        message: `Unsupported material type '${object.material.type}'`,
      });
    }

    if (object.material?.opacity !== undefined && (object.material.opacity < 0 || object.material.opacity > 1)) {
      issues.push({ path: `${basePath}/material/opacity`, message: 'opacity must be between 0 and 1' });
    }

    if (object.material?.metalness !== undefined && (object.material.metalness < 0 || object.material.metalness > 1)) {
      issues.push({ path: `${basePath}/material/metalness`, message: 'metalness must be between 0 and 1' });
    }

    if (object.material?.roughness !== undefined && (object.material.roughness < 0 || object.material.roughness > 1)) {
      issues.push({ path: `${basePath}/material/roughness`, message: 'roughness must be between 0 and 1' });
    }

    if (object.material?.emissiveIntensity !== undefined && object.material.emissiveIntensity < 0) {
      issues.push({
        path: `${basePath}/material/emissiveIntensity`,
        message: 'emissiveIntensity must be zero or greater',
      });
    }

    for (const [textureKey, texturePath] of Object.entries(object.material?.texture ?? {})) {
      if (!texturePath) {
        continue;
      }

      const resolvedPath = getResolvedAssetPath(options?.baseDir, texturePath);
      if (!existsSync(resolvedPath)) {
        issues.push({
          path: `${basePath}/material/texture/${textureKey}`,
          message: `Texture file does not exist at '${texturePath}'`,
        });
      }
    }

    if (object.renderOrder !== undefined && !Number.isFinite(object.renderOrder)) {
      issues.push({ path: `${basePath}/renderOrder`, message: 'renderOrder must be a finite number' });
    }

    if (object.lookAt !== undefined && !isFiniteVector3(object.lookAt)) {
      issues.push({ path: `${basePath}/lookAt`, message: 'lookAt must contain three finite numbers' });
    }

    for (const [transformKey, transformValue] of Object.entries(object.transform ?? {})) {
      if (Array.isArray(transformValue) && transformValue.length === 3) {
        for (const axisValue of transformValue) {
          if (!Number.isFinite(axisValue)) {
            issues.push({
              path: `${basePath}/transform/${transformKey}`,
              message: `${transformKey} must contain finite numbers`,
            });
          }
        }
      }
    }
  }

  const cameraType = document.scene.camera?.type ? normalizeToken(document.scene.camera.type) : undefined;
  if (cameraType && !supportedCameraTypes.has(cameraType)) {
    issues.push({
      path: '/scene/camera/type',
      message: `Unsupported camera type '${document.scene.camera?.type ?? ''}'`,
    });
  }

  if (document.scene.camera) {
    const camera = document.scene.camera;

    if (camera.position !== undefined && !isFiniteVector3(camera.position)) {
      issues.push({ path: '/scene/camera/position', message: 'position must contain three finite numbers' });
    }

    if (camera.target !== undefined && !isFiniteVector3(camera.target)) {
      issues.push({ path: '/scene/camera/target', message: 'target must contain three finite numbers' });
    }

    if (camera.zoom !== undefined && camera.zoom <= 0) {
      issues.push({ path: '/scene/camera/zoom', message: 'zoom must be greater than 0' });
    }

    if (camera.near !== undefined && camera.far !== undefined && camera.far <= camera.near) {
      issues.push({ path: '/scene/camera/far', message: 'far must be greater than near' });
    }

    if (cameraType === 'Perspective') {
      if (camera.fov !== undefined && camera.fov <= 0) {
        issues.push({ path: '/scene/camera/fov', message: 'fov must be greater than 0' });
      }
      if (camera.near !== undefined && camera.near <= 0) {
        issues.push({ path: '/scene/camera/near', message: 'near must be greater than 0 for perspective camera' });
      }
    }

    if (cameraType === 'Orthographic') {
      if (camera.left === undefined || camera.right === undefined || camera.top === undefined || camera.bottom === undefined) {
        issues.push({
          path: '/scene/camera',
          message: 'orthographic camera requires left, right, top and bottom values',
        });
      } else {
        if (camera.left >= camera.right) {
          issues.push({ path: '/scene/camera/right', message: 'right must be greater than left' });
        }
        if (camera.bottom >= camera.top) {
          issues.push({ path: '/scene/camera/top', message: 'top must be greater than bottom' });
        }
      }
    }
  }

  if (document.scene.fog) {
    const fogType = normalizeToken(document.scene.fog.type);
    if (!supportedFogTypes.has(fogType)) {
      issues.push({ path: '/scene/fog/type', message: `Unsupported fog type '${document.scene.fog.type}'` });
    }

    if (fogType === 'Linear') {
      if (document.scene.fog.near === undefined || document.scene.fog.far === undefined) {
        issues.push({ path: '/scene/fog', message: 'linear fog requires near and far values' });
      } else if (document.scene.fog.far <= document.scene.fog.near) {
        issues.push({ path: '/scene/fog/far', message: 'far must be greater than near' });
      }
    }

    if (fogType === 'Exp2' && (document.scene.fog.density === undefined || document.scene.fog.density <= 0)) {
      issues.push({ path: '/scene/fog/density', message: 'exp2 fog requires density greater than 0' });
    }
  }

  for (const [index, light] of (document.scene.lights ?? []).entries()) {
    const normalizedLightType = normalizeToken(light.type);
    if (!supportedLightTypes.has(normalizedLightType)) {
      issues.push({ path: `/scene/lights/${index}/type`, message: `Unsupported light type '${light.type}'` });
      continue;
    }

    if (light.position !== undefined && !isFiniteVector3(light.position)) {
      issues.push({ path: `/scene/lights/${index}/position`, message: 'position must contain three finite numbers' });
    }

    if (light.target !== undefined && !isFiniteVector3(light.target)) {
      issues.push({ path: `/scene/lights/${index}/target`, message: 'target must contain three finite numbers' });
    }

    if (normalizedLightType === 'Ambient' && light.target !== undefined) {
      issues.push({ path: `/scene/lights/${index}/target`, message: 'ambient light does not support target' });
    }

    if (normalizedLightType === 'Ambient' && light.castShadow) {
      issues.push({ path: `/scene/lights/${index}/castShadow`, message: 'ambient light cannot cast shadows' });
    }

    if (normalizedLightType === 'Point') {
      if (light.distance !== undefined && light.distance < 0) {
        issues.push({ path: `/scene/lights/${index}/distance`, message: 'distance must be zero or greater' });
      }
      if (light.decay !== undefined && light.decay < 0) {
        issues.push({ path: `/scene/lights/${index}/decay`, message: 'decay must be zero or greater' });
      }
    }
  }

  for (const [index, object] of document.scene.objects.entries()) {
    if (object.parentId && !objectMap.has(object.parentId)) {
      issues.push({
        path: `/scene/objects/${index}/parentId`,
        message: `Parent '${object.parentId}' does not exist`,
      });
    }
  }

  return issues;
}

export function validateSceneDocument(input: unknown, options?: { baseDir?: string }): { valid: boolean; issues: ValidationIssue[]; document?: SceneDocument } {
  const schemaValid = validateSceneDocumentSchema(input);
  const issues = formatAjvErrors(validateSceneDocumentSchema.errors);

  if (!schemaValid) {
    return { valid: false, issues };
  }

  const document = input as SceneDocument;
  const semanticIssues = validateSceneSemantics(document, options);
  return {
    valid: semanticIssues.length === 0,
    issues: semanticIssues,
    document,
  };
}

export function validateWorkspaceDocument(input: unknown, options?: { baseDir?: string }): { valid: boolean; issues: ValidationIssue[]; document?: WorkspaceDocument } {
  const schemaValid = validateWorkspaceSchema(input);
  const issues = formatAjvErrors(validateWorkspaceSchema.errors);

  if (!schemaValid) {
    return { valid: false, issues };
  }

  const workspace = input as WorkspaceDocument;
  const sceneValidation = validateSceneSemantics({ scene: workspace.scene }, options);
  return {
    valid: sceneValidation.length === 0,
    issues: sceneValidation,
    document: workspace,
  };
}

export function getSceneDocumentSchema(): Record<string, unknown> {
  return sceneDocumentSchema as unknown as Record<string, unknown>;
}