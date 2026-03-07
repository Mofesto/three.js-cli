#!/usr/bin/env node

import path from 'node:path';

import { Command, InvalidArgumentError } from 'commander';

import { exportScene, type ExportFormat } from './exporters.js';
import { readStructuredFile, writeJsonFile } from './io.js';
import { startPreviewServer } from './preview-server.js';
import { buildSceneGraph } from './scene-builder.js';
import { getSceneDocumentSchema, validateSceneDocument } from './schema.js';
import {
  applyLightingPreset,
  cloneWorkspaceDocument,
  focusCameraOnObject,
  getCamera,
  getRecentWorkspaceChange,
  listLights,
  listObjects,
  listWorkspaceCheckpoints,
  listWorkspaceHistoryEntries,
  getObjectOrThrow,
  initWorkspace,
  loadWorkspace,
  recordWorkspaceMutation,
  redoWorkspaceMutation,
  removeObject,
  resolveWorkspaceAssetBaseDir,
  saveWorkspace,
  saveWorkspaceCheckpoint,
  setObjectVisibility,
  summarizeWorkspace,
  undoWorkspaceMutation,
  updateCamera,
  updateObjectMaterial,
  upsertObject,
  restoreWorkspaceCheckpoint,
} from './workspace.js';
import type {
  ChangedEntity,
  CommandResult,
  LightingPreset,
  MaterialConfig,
  SceneDocument,
  SceneObject,
  ScenePrimitiveType,
  WorkspaceDocument,
} from './types.js';

function numberOption(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new InvalidArgumentError(`Expected a finite number, received '${value}'`);
  }
  return parsed;
}

function parseCommaSeparatedIds(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseKeyValueParams(entries: string[] | undefined): Record<string, number> {
  const parameters: Record<string, number> = {};

  for (const entry of entries ?? []) {
    const [key, rawValue] = entry.split('=');
    if (!key || rawValue === undefined) {
      throw new InvalidArgumentError(`Invalid parameter '${entry}'. Expected key=value.`);
    }

    const parsedValue = Number(rawValue);
    if (!Number.isFinite(parsedValue)) {
      throw new InvalidArgumentError(`Parameter '${key}' must be numeric.`);
    }
    parameters[key] = parsedValue;
  }

  return parameters;
}

function booleanOption(value: string): boolean {
  const normalized = value.toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }
  throw new InvalidArgumentError(`Expected true|false, received '${value}'`);
}

function coercePrimitiveType(value: string): ScenePrimitiveType {
  const normalized = `${value.slice(0, 1).toUpperCase()}${value.slice(1).toLowerCase()}` as ScenePrimitiveType;
  const allowedTypes: ScenePrimitiveType[] = ['Box', 'Sphere', 'Cylinder', 'Cone', 'Plane', 'Torus', 'Group'];
  if (!allowedTypes.includes(normalized)) {
    throw new InvalidArgumentError(`Unsupported primitive type '${value}'`);
  }
  return normalized;
}

function coerceLightingPreset(value: string): LightingPreset {
  const normalized = value.toLowerCase() as LightingPreset;
  const allowedPresets: LightingPreset[] = ['studio', 'warm', 'dramatic'];
  if (!allowedPresets.includes(normalized)) {
    throw new InvalidArgumentError(`Unsupported lighting preset '${value}'`);
  }
  return normalized;
}

function inferFormat(outPath: string, explicitFormat?: string): ExportFormat {
  if (explicitFormat) {
    const normalized = explicitFormat.toLowerCase();
    if (normalized === 'gltf' || normalized === 'stl') {
      return normalized;
    }
  }

  const extension = path.extname(outPath).replace('.', '').toLowerCase();
  if (extension === 'gltf' || extension === 'stl') {
    return extension;
  }

  throw new Error('Cannot infer export format. Use --format gltf|stl or provide a .gltf/.stl output path.');
}

function printValidationIssues(issues: { path: string; message: string }[]): void {
  for (const issue of issues) {
    console.error(`${issue.path}: ${issue.message}`);
  }
}

function printCommandResult<T>(result: CommandResult<T>): void {
  console.log(JSON.stringify(result, null, 2));
}

function changedEntity(kind: 'scene' | 'camera' | 'light' | 'object', id: string, action: 'added' | 'updated' | 'removed', fields?: string[]) {
  return { kind, id, action, fields };
}

async function mutateWorkspace<T>(options: {
  workspaceFile?: string;
  label: string;
  changed: ChangedEntity[];
  mutate: (workspace: WorkspaceDocument) => T;
}): Promise<{ data: T; historyLabel: string }> {
  const { workspace } = await loadWorkspace(options.workspaceFile);
  const before = cloneWorkspaceDocument(workspace);
  const data = options.mutate(workspace);
  await saveWorkspace(workspace, options.workspaceFile);
  await recordWorkspaceMutation({
    workspaceFile: options.workspaceFile,
    before,
    after: workspace,
    label: options.label,
    changed: options.changed,
  });
  return { data, historyLabel: options.label };
}

async function loadSceneDocument(inputPath: string): Promise<{ document: SceneDocument; assetBaseDir: string }> {
  const resolvedInputPath = path.resolve(process.cwd(), inputPath);
  const raw = await readStructuredFile(resolvedInputPath);
  const validation = validateSceneDocument(raw, { baseDir: path.dirname(resolvedInputPath) });
  if (!validation.valid || !validation.document) {
    printValidationIssues(validation.issues);
    throw new Error(`Scene validation failed for ${inputPath}`);
  }
  return {
    document: validation.document,
    assetBaseDir: path.dirname(resolvedInputPath),
  };
}

function buildPrimitiveObject(options: Record<string, unknown>): SceneObject {
  const typedOptions = options as {
    id: string;
    type: ScenePrimitiveType;
    parent?: string;
    color?: string;
    materialType?: string;
    opacity?: number;
    transparent?: boolean;
    metalness?: number;
    roughness?: number;
    emissive?: string;
    emissiveIntensity?: number;
    shininess?: number;
    wireframe?: boolean;
    flatShading?: boolean;
    hidden?: boolean;
    castShadow?: boolean;
    receiveShadow?: boolean;
    renderOrder?: number;
    textureMap?: string;
    textureNormalMap?: string;
    textureRoughnessMap?: string;
    textureMetalnessMap?: string;
    width?: number;
    height?: number;
    depth?: number;
    radius?: number;
    radiusTop?: number;
    radiusBottom?: number;
    radialSegments?: number;
    widthSegments?: number;
    heightSegments?: number;
    tube?: number;
    tubularSegments?: number;
    param?: string[];
  };

  const parameters = {
    ...parseKeyValueParams(typedOptions.param),
    ...(typedOptions.width !== undefined ? { width: typedOptions.width } : {}),
    ...(typedOptions.height !== undefined ? { height: typedOptions.height } : {}),
    ...(typedOptions.depth !== undefined ? { depth: typedOptions.depth } : {}),
    ...(typedOptions.radius !== undefined ? { radius: typedOptions.radius } : {}),
    ...(typedOptions.radiusTop !== undefined ? { radiusTop: typedOptions.radiusTop } : {}),
    ...(typedOptions.radiusBottom !== undefined ? { radiusBottom: typedOptions.radiusBottom } : {}),
    ...(typedOptions.radialSegments !== undefined ? { radialSegments: typedOptions.radialSegments } : {}),
    ...(typedOptions.widthSegments !== undefined ? { widthSegments: typedOptions.widthSegments } : {}),
    ...(typedOptions.heightSegments !== undefined ? { heightSegments: typedOptions.heightSegments } : {}),
    ...(typedOptions.tube !== undefined ? { tube: typedOptions.tube } : {}),
    ...(typedOptions.tubularSegments !== undefined ? { tubularSegments: typedOptions.tubularSegments } : {}),
  };

  return {
    id: typedOptions.id,
    type: typedOptions.type,
    parentId: typedOptions.parent,
    visible: typedOptions.hidden ? false : undefined,
    castShadow: typedOptions.castShadow,
    receiveShadow: typedOptions.receiveShadow,
    renderOrder: typedOptions.renderOrder,
    parameters,
    material:
      typedOptions.color || typedOptions.materialType || typedOptions.opacity !== undefined || typedOptions.transparent || typedOptions.metalness !== undefined || typedOptions.roughness !== undefined || typedOptions.emissive || typedOptions.emissiveIntensity !== undefined || typedOptions.shininess !== undefined || typedOptions.wireframe || typedOptions.flatShading || typedOptions.textureMap || typedOptions.textureNormalMap
      ? {
          type: (typedOptions.materialType as SceneObject['material'] extends { type?: infer T } ? T : never) ?? 'Standard',
          color: typedOptions.color,
          opacity: typedOptions.opacity,
          transparent: typedOptions.transparent,
          metalness: typedOptions.metalness,
          roughness: typedOptions.roughness,
          emissive: typedOptions.emissive,
          emissiveIntensity: typedOptions.emissiveIntensity,
          shininess: typedOptions.shininess,
          wireframe: typedOptions.wireframe,
          flatShading: typedOptions.flatShading,
          texture:
            typedOptions.textureMap || typedOptions.textureNormalMap || typedOptions.textureRoughnessMap || typedOptions.textureMetalnessMap
              ? {
                  map: typedOptions.textureMap,
                  normalMap: typedOptions.textureNormalMap,
                  roughnessMap: typedOptions.textureRoughnessMap,
                  metalnessMap: typedOptions.textureMetalnessMap,
                }
              : undefined,
        }
      : undefined,
  };
}

async function exportDocumentScene(
  sceneDocument: SceneDocument | WorkspaceDocument,
  outPath: string,
  format?: string,
  assetBaseDir?: string,
): Promise<void> {
  const resolvedOutPath = path.resolve(process.cwd(), outPath);
  const exportFormat = inferFormat(resolvedOutPath, format);
  const { scene } = await buildSceneGraph(sceneDocument.scene, { assetBaseDir });
  await exportScene(scene, exportFormat, resolvedOutPath);
}

const program = new Command();

program
  .name('3dcli')
  .description('Declarative and AI-friendly Three.js CLI')
  .version('0.1.0');

program
  .command('validate')
  .description('Validate a scene JSON/YAML document against schema and semantic rules')
  .requiredOption('--input <path>', 'Path to a JSON or YAML scene document')
  .action(async (options: { input: string }) => {
    const resolvedInputPath = path.resolve(process.cwd(), options.input);
    const raw = await readStructuredFile(resolvedInputPath);
    const validation = validateSceneDocument(raw, { baseDir: path.dirname(resolvedInputPath) });
    if (!validation.valid) {
      printValidationIssues(validation.issues);
      process.exitCode = 1;
      return;
    }
    console.log(`Valid scene: ${options.input}`);
  });

program
  .command('schema')
  .description('Write the current JSON schema to disk for LLM structured output integrations')
  .requiredOption('--out <path>', 'Output path for the schema JSON file')
  .action(async (options: { out: string }) => {
    const targetPath = path.resolve(process.cwd(), options.out);
    await writeJsonFile(targetPath, getSceneDocumentSchema());
    console.log(`Schema written to ${targetPath}`);
  });

program
  .command('render')
  .description('Render a declarative scene file into a 3D export format')
  .requiredOption('--input <path>', 'Path to a JSON or YAML scene document')
  .requiredOption('--out <path>', 'Output path for the generated file')
  .option('--format <format>', 'Export format: gltf|stl')
  .action(async (options: { input: string; out: string; format?: string }) => {
    const { document, assetBaseDir } = await loadSceneDocument(options.input);
    await exportDocumentScene(document, options.out, options.format, assetBaseDir);
    console.log(`Rendered ${options.out}`);
  });

program
  .command('init')
  .description('Initialize an empty local 3D workspace state file')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .option('--force', 'Overwrite an existing workspace file', false)
  .action(async (options: { workspace?: string; force?: boolean }) => {
    const workspacePath = await initWorkspace(options.workspace, options.force ?? false);
    console.log(`Workspace initialized at ${workspacePath}`);
  });

const addCommand = program.command('add').description('Append items to the local workspace state');

addCommand
  .command('primitive')
  .description('Add or replace a primitive object in the workspace')
  .requiredOption('--id <id>', 'Object id')
  .requiredOption('--type <type>', 'Primitive type', coercePrimitiveType)
  .option('--parent <id>', 'Parent group id')
  .option('--color <hex>', 'Material color')
  .option('--material-type <type>', 'Material type: Standard|Basic|Lambert|Phong')
  .option('--opacity <number>', 'Material opacity', numberOption)
  .option('--transparent', 'Enable material transparency', false)
  .option('--metalness <number>', 'Standard material metalness', numberOption)
  .option('--roughness <number>', 'Standard material roughness', numberOption)
  .option('--emissive <hex>', 'Material emissive color')
  .option('--emissive-intensity <number>', 'Material emissive intensity', numberOption)
  .option('--shininess <number>', 'Phong material shininess', numberOption)
  .option('--wireframe', 'Render material as wireframe', false)
  .option('--flat-shading', 'Enable flat shading', false)
  .option('--hidden', 'Mark object as invisible', false)
  .option('--cast-shadow', 'Enable object shadow casting', false)
  .option('--receive-shadow', 'Enable object shadow receiving', false)
  .option('--render-order <number>', 'Override render order', numberOption)
  .option('--texture-map <path>', 'Path to a base color texture')
  .option('--texture-normal-map <path>', 'Path to a normal map texture')
  .option('--texture-roughness-map <path>', 'Path to a roughness map texture')
  .option('--texture-metalness-map <path>', 'Path to a metalness map texture')
  .option('--width <number>', 'Width', numberOption)
  .option('--height <number>', 'Height', numberOption)
  .option('--depth <number>', 'Depth', numberOption)
  .option('--radius <number>', 'Radius', numberOption)
  .option('--radius-top <number>', 'Top radius', numberOption)
  .option('--radius-bottom <number>', 'Bottom radius', numberOption)
  .option('--radial-segments <number>', 'Radial segments', numberOption)
  .option('--width-segments <number>', 'Width segments', numberOption)
  .option('--height-segments <number>', 'Height segments', numberOption)
  .option('--tube <number>', 'Tube radius', numberOption)
  .option('--tubular-segments <number>', 'Tubular segments', numberOption)
  .option('--param <key=value...>', 'Additional numeric parameters', (value, previous: string[] = []) => {
    previous.push(value);
    return previous;
  })
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options) => {
    const object = buildPrimitiveObject({
      ...options,
      materialType: options.materialType,
      emissiveIntensity: options.emissiveIntensity,
      flatShading: options.flatShading,
      castShadow: options.castShadow,
      receiveShadow: options.receiveShadow,
      renderOrder: options.renderOrder,
      textureMap: options.textureMap,
      textureNormalMap: options.textureNormalMap,
      textureRoughnessMap: options.textureRoughnessMap,
      textureMetalnessMap: options.textureMetalnessMap,
      radiusTop: options.radiusTop,
      radiusBottom: options.radiusBottom,
      radialSegments: options.radialSegments,
      widthSegments: options.widthSegments,
      heightSegments: options.heightSegments,
      tubularSegments: options.tubularSegments,
    });
    const { data } = await mutateWorkspace({
      workspaceFile: options.workspace,
      label: `Upsert object '${options.id}'`,
      changed: [changedEntity('object', options.id, 'updated')],
      mutate: (workspace) => {
        const exists = workspace.scene.objects.some((entry) => entry.id === object.id);
        const action: 'updated' | 'added' = exists ? 'updated' : 'added';
        upsertObject(workspace, object);
        return {
          object,
          action,
        };
      },
    });
    printCommandResult({
      success: true,
      message: `Primitive '${options.id}' stored in workspace`,
      data: data.object,
      changed: [changedEntity('object', options.id, data.action, ['parameters', 'material', 'parentId'])],
    });
  });

program
  .command('transform')
  .description('Update transform values for an object in the workspace')
  .requiredOption('--id <id>', 'Object id')
  .option('--translate-x <number>', 'Translate X', numberOption)
  .option('--translate-y <number>', 'Translate Y', numberOption)
  .option('--translate-z <number>', 'Translate Z', numberOption)
  .option('--rotate-x <number>', 'Rotate X in degrees', numberOption)
  .option('--rotate-y <number>', 'Rotate Y in degrees', numberOption)
  .option('--rotate-z <number>', 'Rotate Z in degrees', numberOption)
  .option('--scale-x <number>', 'Scale X', numberOption)
  .option('--scale-y <number>', 'Scale Y', numberOption)
  .option('--scale-z <number>', 'Scale Z', numberOption)
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options) => {
    const { data: object } = await mutateWorkspace({
      workspaceFile: options.workspace,
      label: `Transform object '${options.id}'`,
      changed: [changedEntity('object', options.id, 'updated', ['transform'])],
      mutate: (workspace) => {
        const object = getObjectOrThrow(workspace, options.id);
        const position = object.transform?.position ?? [0, 0, 0];
        const rotation = object.transform?.rotation ?? [0, 0, 0];
        const scale = object.transform?.scale ?? [1, 1, 1];

        object.transform = {
          position: [options.translateX ?? position[0], options.translateY ?? position[1], options.translateZ ?? position[2]],
          rotation: [options.rotateX ?? rotation[0], options.rotateY ?? rotation[1], options.rotateZ ?? rotation[2]],
          scale: [options.scaleX ?? scale[0], options.scaleY ?? scale[1], options.scaleZ ?? scale[2]],
        };
        return object;
      },
    });
    printCommandResult({
      success: true,
      message: `Transform updated for '${options.id}'`,
      data: object,
      changed: [changedEntity('object', options.id, 'updated', ['transform'])],
    });
  });

program
  .command('group')
  .description('Create a group and parent the listed objects to it')
  .requiredOption('--name <id>', 'Group id')
  .requiredOption('--items <ids>', 'Comma-separated object ids', parseCommaSeparatedIds)
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { name: string; items: string[]; workspace?: string }) => {
    const { data } = await mutateWorkspace({
      workspaceFile: options.workspace,
      label: `Group objects into '${options.name}'`,
      changed: [changedEntity('object', options.name, 'updated', ['parentId'])],
      mutate: (workspace) => {
        upsertObject(workspace, { id: options.name, type: 'Group' });

        for (const itemId of options.items) {
          const item = getObjectOrThrow(workspace, itemId);
          item.parentId = options.name;
        }

        return { id: options.name, items: options.items };
      },
    });
    printCommandResult({
      success: true,
      message: `Group '${options.name}' now contains ${options.items.join(', ')}`,
      data,
      changed: [changedEntity('object', options.name, 'updated', ['parentId'])],
    });
  });

const queryCommand = program.command('query').description('Inspect the current workspace state as structured JSON');

queryCommand
  .command('summary')
  .description('Return a scene summary for the current workspace')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { workspace?: string }) => {
    const { workspace } = await loadWorkspace(options.workspace);
    printCommandResult({
      success: true,
      message: 'Workspace summary loaded',
      data: summarizeWorkspace(workspace),
    });
  });

queryCommand
  .command('recent-change')
  .description('Return the latest recorded workspace change with diff details')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { workspace?: string }) => {
    printCommandResult({
      success: true,
      message: 'Recent workspace change loaded',
      data: (await getRecentWorkspaceChange(options.workspace)) ?? null,
    });
  });

queryCommand
  .command('history')
  .description('List recent workspace change history entries')
  .option('--limit <number>', 'Maximum number of entries', numberOption, 10)
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { limit: number; workspace?: string }) => {
    printCommandResult({
      success: true,
      message: 'Workspace history loaded',
      data: await listWorkspaceHistoryEntries(options.workspace, options.limit),
    });
  });

queryCommand
  .command('checkpoints')
  .description('List saved checkpoints for the workspace')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { workspace?: string }) => {
    printCommandResult({
      success: true,
      message: 'Workspace checkpoints loaded',
      data: await listWorkspaceCheckpoints(options.workspace),
    });
  });

queryCommand
  .command('objects')
  .description('List all workspace objects')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { workspace?: string }) => {
    const { workspace } = await loadWorkspace(options.workspace);
    printCommandResult({
      success: true,
      message: 'Workspace objects loaded',
      data: listObjects(workspace),
    });
  });

queryCommand
  .command('object')
  .description('Get a single object from the workspace')
  .requiredOption('--id <id>', 'Object id')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { id: string; workspace?: string }) => {
    const { workspace } = await loadWorkspace(options.workspace);
    printCommandResult({
      success: true,
      message: `Workspace object '${options.id}' loaded`,
      data: getObjectOrThrow(workspace, options.id),
    });
  });

queryCommand
  .command('lights')
  .description('List workspace lights')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { workspace?: string }) => {
    const { workspace } = await loadWorkspace(options.workspace);
    printCommandResult({
      success: true,
      message: 'Workspace lights loaded',
      data: listLights(workspace),
    });
  });

queryCommand
  .command('camera')
  .description('Get the current workspace camera')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { workspace?: string }) => {
    const { workspace } = await loadWorkspace(options.workspace);
    printCommandResult({
      success: true,
      message: 'Workspace camera loaded',
      data: getCamera(workspace),
    });
  });

const setCommand = program.command('set').description('Mutate workspace entities with structured JSON output');

setCommand
  .command('material')
  .description('Update material properties for an existing object')
  .requiredOption('--id <id>', 'Object id')
  .option('--color <hex>', 'Material color')
  .option('--material-type <type>', 'Material type: Standard|Basic|Lambert|Phong')
  .option('--opacity <number>', 'Material opacity', numberOption)
  .option('--transparent <boolean>', 'Enable material transparency', booleanOption)
  .option('--metalness <number>', 'Standard material metalness', numberOption)
  .option('--roughness <number>', 'Standard material roughness', numberOption)
  .option('--emissive <hex>', 'Material emissive color')
  .option('--emissive-intensity <number>', 'Material emissive intensity', numberOption)
  .option('--shininess <number>', 'Phong material shininess', numberOption)
  .option('--wireframe <boolean>', 'Render material as wireframe', booleanOption)
  .option('--flat-shading <boolean>', 'Enable flat shading', booleanOption)
  .option('--texture-map <path>', 'Path to a base color texture')
  .option('--texture-normal-map <path>', 'Path to a normal map texture')
  .option('--texture-roughness-map <path>', 'Path to a roughness map texture')
  .option('--texture-metalness-map <path>', 'Path to a metalness map texture')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options) => {
    const materialPatch: MaterialConfig = {
      ...(options.color !== undefined ? { color: options.color } : {}),
      ...(options.materialType !== undefined ? { type: options.materialType } : {}),
      ...(options.opacity !== undefined ? { opacity: options.opacity } : {}),
      ...(options.transparent !== undefined ? { transparent: options.transparent } : {}),
      ...(options.metalness !== undefined ? { metalness: options.metalness } : {}),
      ...(options.roughness !== undefined ? { roughness: options.roughness } : {}),
      ...(options.emissive !== undefined ? { emissive: options.emissive } : {}),
      ...(options.emissiveIntensity !== undefined ? { emissiveIntensity: options.emissiveIntensity } : {}),
      ...(options.shininess !== undefined ? { shininess: options.shininess } : {}),
      ...(options.wireframe !== undefined ? { wireframe: options.wireframe } : {}),
      ...(options.flatShading !== undefined ? { flatShading: options.flatShading } : {}),
      texture:
        options.textureMap !== undefined ||
        options.textureNormalMap !== undefined ||
        options.textureRoughnessMap !== undefined ||
        options.textureMetalnessMap !== undefined
          ? {
              ...(options.textureMap !== undefined ? { map: options.textureMap } : {}),
              ...(options.textureNormalMap !== undefined ? { normalMap: options.textureNormalMap } : {}),
              ...(options.textureRoughnessMap !== undefined ? { roughnessMap: options.textureRoughnessMap } : {}),
              ...(options.textureMetalnessMap !== undefined ? { metalnessMap: options.textureMetalnessMap } : {}),
            }
          : undefined,
    };
    const { data: object } = await mutateWorkspace({
      workspaceFile: options.workspace,
      label: `Update material for '${options.id}'`,
      changed: [changedEntity('object', options.id, 'updated', ['material'])],
      mutate: (workspace) => updateObjectMaterial(workspace, options.id, materialPatch),
    });
    printCommandResult({
      success: true,
      message: `Material updated for '${options.id}'`,
      data: object,
      changed: [changedEntity('object', options.id, 'updated', ['material'])],
    });
  });

setCommand
  .command('visibility')
  .description('Update visibility for an object')
  .requiredOption('--id <id>', 'Object id')
  .requiredOption('--visible <boolean>', 'true or false', booleanOption)
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { id: string; visible: boolean; workspace?: string }) => {
    const { data: object } = await mutateWorkspace({
      workspaceFile: options.workspace,
      label: `Set visibility for '${options.id}'`,
      changed: [changedEntity('object', options.id, 'updated', ['visible'])],
      mutate: (workspace) => setObjectVisibility(workspace, options.id, options.visible),
    });
    printCommandResult({
      success: true,
      message: `Visibility updated for '${options.id}'`,
      data: object,
      changed: [changedEntity('object', options.id, 'updated', ['visible'])],
    });
  });

setCommand
  .command('camera')
  .description('Update camera settings for the workspace scene')
  .option('--type <type>', 'Camera type: perspective|orthographic')
  .option('--fov <number>', 'Perspective FOV', numberOption)
  .option('--near <number>', 'Near plane', numberOption)
  .option('--far <number>', 'Far plane', numberOption)
  .option('--position-x <number>', 'Camera X', numberOption)
  .option('--position-y <number>', 'Camera Y', numberOption)
  .option('--position-z <number>', 'Camera Z', numberOption)
  .option('--target-x <number>', 'Target X', numberOption)
  .option('--target-y <number>', 'Target Y', numberOption)
  .option('--target-z <number>', 'Target Z', numberOption)
  .option('--left <number>', 'Orthographic left', numberOption)
  .option('--right <number>', 'Orthographic right', numberOption)
  .option('--top <number>', 'Orthographic top', numberOption)
  .option('--bottom <number>', 'Orthographic bottom', numberOption)
  .option('--zoom <number>', 'Orthographic zoom', numberOption)
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options) => {
    const { data: camera } = await mutateWorkspace({
      workspaceFile: options.workspace,
      label: 'Update workspace camera',
      changed: [changedEntity('camera', 'default-camera', 'updated')],
      mutate: (workspace) => {
        const currentCamera = workspace.scene.camera;
        const position = [
          options.positionX ?? currentCamera?.position?.[0] ?? 8,
          options.positionY ?? currentCamera?.position?.[1] ?? 6,
          options.positionZ ?? currentCamera?.position?.[2] ?? 12,
        ] as [number, number, number];
        const target = [
          options.targetX ?? currentCamera?.target?.[0] ?? 0,
          options.targetY ?? currentCamera?.target?.[1] ?? 0,
          options.targetZ ?? currentCamera?.target?.[2] ?? 0,
        ] as [number, number, number];

        return updateCamera(workspace, {
          ...(options.type !== undefined ? { type: options.type } : {}),
          ...(options.fov !== undefined ? { fov: options.fov } : {}),
          ...(options.near !== undefined ? { near: options.near } : {}),
          ...(options.far !== undefined ? { far: options.far } : {}),
          ...(options.left !== undefined ? { left: options.left } : {}),
          ...(options.right !== undefined ? { right: options.right } : {}),
          ...(options.top !== undefined ? { top: options.top } : {}),
          ...(options.bottom !== undefined ? { bottom: options.bottom } : {}),
          ...(options.zoom !== undefined ? { zoom: options.zoom } : {}),
          position,
          target,
        });
      },
    });
    printCommandResult({
      success: true,
      message: 'Workspace camera updated',
      data: camera,
      changed: [changedEntity('camera', 'default-camera', 'updated')],
    });
  });

const removeCommand = program.command('remove').description('Remove entities from the workspace');

removeCommand
  .command('object')
  .description('Remove an object from the workspace')
  .requiredOption('--id <id>', 'Object id')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { id: string; workspace?: string }) => {
    await mutateWorkspace({
      workspaceFile: options.workspace,
      label: `Remove object '${options.id}'`,
      changed: [changedEntity('object', options.id, 'removed')],
      mutate: (workspace) => {
        removeObject(workspace, options.id);
      },
    });
    printCommandResult({
      success: true,
      message: `Object '${options.id}' removed from workspace`,
      changed: [changedEntity('object', options.id, 'removed')],
    });
  });

program
  .command('undo')
  .description('Undo the latest workspace mutation')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { workspace?: string }) => {
    const { workspace, entry } = await undoWorkspaceMutation(options.workspace);
    printCommandResult({
      success: true,
      message: `Undid '${entry.label}'`,
      data: {
        entry,
        summary: summarizeWorkspace(workspace),
      },
      changed: entry.changed,
    });
  });

program
  .command('redo')
  .description('Redo the latest undone workspace mutation')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { workspace?: string }) => {
    const { workspace, entry } = await redoWorkspaceMutation(options.workspace);
    printCommandResult({
      success: true,
      message: `Redid '${entry.label}'`,
      data: {
        entry,
        summary: summarizeWorkspace(workspace),
      },
      changed: entry.changed,
    });
  });

const checkpointCommand = program.command('checkpoint').description('Manage named workspace checkpoints');

checkpointCommand
  .command('save')
  .description('Save a named checkpoint of the current workspace')
  .requiredOption('--name <name>', 'Checkpoint name')
  .option('--description <text>', 'Optional checkpoint description')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { name: string; description?: string; workspace?: string }) => {
    const checkpoint = await saveWorkspaceCheckpoint({
      workspaceFile: options.workspace,
      name: options.name,
      description: options.description,
    });
    printCommandResult({
      success: true,
      message: `Checkpoint '${options.name}' saved`,
      data: checkpoint,
    });
  });

checkpointCommand
  .command('list')
  .description('List saved checkpoints for the current workspace')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { workspace?: string }) => {
    printCommandResult({
      success: true,
      message: 'Workspace checkpoints loaded',
      data: await listWorkspaceCheckpoints(options.workspace),
    });
  });

checkpointCommand
  .command('restore')
  .description('Restore a saved checkpoint into the current workspace')
  .requiredOption('--name <name>', 'Checkpoint name')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { name: string; workspace?: string }) => {
    const { workspace, checkpoint, entry } = await restoreWorkspaceCheckpoint({
      workspaceFile: options.workspace,
      name: options.name,
    });
    printCommandResult({
      success: true,
      message: `Checkpoint '${options.name}' restored`,
      data: {
        checkpoint,
        entry,
        summary: summarizeWorkspace(workspace),
      },
      changed: entry.changed,
    });
  });

const recipeCommand = program.command('recipe').description('Apply higher-level scene editing recipes for AI-driven workflows');

recipeCommand
  .command('focus-camera')
  .description('Focus the camera on an object with a simple framing rule')
  .requiredOption('--id <id>', 'Object id')
  .option('--distance <number>', 'Camera distance from target', numberOption, 10)
  .option('--height <number>', 'Camera height offset', numberOption, 4)
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { id: string; distance: number; height: number; workspace?: string }) => {
    const { data: camera } = await mutateWorkspace({
      workspaceFile: options.workspace,
      label: `Focus camera on '${options.id}'`,
      changed: [changedEntity('camera', 'default-camera', 'updated')],
      mutate: (workspace) => focusCameraOnObject(workspace, options.id, options.distance, options.height),
    });
    printCommandResult({
      success: true,
      message: `Camera focused on '${options.id}'`,
      data: camera,
      changed: [changedEntity('camera', 'default-camera', 'updated')],
    });
  });

recipeCommand
  .command('apply-lighting-preset')
  .description('Apply a reusable lighting preset to the workspace scene')
  .requiredOption('--preset <preset>', 'studio|warm|dramatic', coerceLightingPreset)
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { preset: LightingPreset; workspace?: string }) => {
    const { data: lights } = await mutateWorkspace({
      workspaceFile: options.workspace,
      label: `Apply lighting preset '${options.preset}'`,
      changed: [changedEntity('scene', 'workspace-scene', 'updated', ['lights'])],
      mutate: (workspace) => applyLightingPreset(workspace, options.preset),
    });
    printCommandResult({
      success: true,
      message: `Lighting preset '${options.preset}' applied`,
      data: lights,
      changed: [changedEntity('scene', 'workspace-scene', 'updated', ['lights'])],
    });
  });

program
  .command('preview')
  .description('Start a local preview server with a browser canvas for the current workspace')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .option('--port <number>', 'Port for the preview server', numberOption)
  .action(async (options: { workspace?: string; port?: number }) => {
    const { url } = await startPreviewServer({ workspaceFile: options.workspace, port: options.port });
    printCommandResult({
      success: true,
      message: `Preview server running at ${url}`,
      data: {
        url,
        workspace: path.resolve(process.cwd(), options.workspace ?? '.3d-workspace.json'),
      },
    });
  });

program
  .command('export')
  .description('Export the current workspace scene to a 3D format')
  .requiredOption('--out <path>', 'Output path')
  .option('--format <format>', 'Export format: gltf|stl')
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { out: string; format?: string; workspace?: string }) => {
    const { workspace } = await loadWorkspace(options.workspace);
    await exportDocumentScene(workspace, options.out, options.format, resolveWorkspaceAssetBaseDir(options.workspace));
    printCommandResult({
      success: true,
      message: `Exported workspace to ${options.out}`,
      data: { out: options.out, format: inferFormat(options.out, options.format) },
      changed: [changedEntity('scene', 'workspace-scene', 'updated', ['export'])],
    });
  });

program.parseAsync(process.argv).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exitCode = 1;
});