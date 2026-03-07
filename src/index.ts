#!/usr/bin/env node

import path from 'node:path';

import { Command, InvalidArgumentError } from 'commander';

import { exportScene, type ExportFormat } from './exporters.js';
import { readStructuredFile, writeJsonFile } from './io.js';
import { buildSceneGraph } from './scene-builder.js';
import { getSceneDocumentSchema, validateSceneDocument } from './schema.js';
import {
  getObjectOrThrow,
  initWorkspace,
  loadWorkspace,
  resolveWorkspaceAssetBaseDir,
  saveWorkspace,
  upsertObject,
} from './workspace.js';
import type { SceneDocument, SceneObject, ScenePrimitiveType, WorkspaceDocument } from './types.js';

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

function coercePrimitiveType(value: string): ScenePrimitiveType {
  const normalized = `${value.slice(0, 1).toUpperCase()}${value.slice(1).toLowerCase()}` as ScenePrimitiveType;
  const allowedTypes: ScenePrimitiveType[] = ['Box', 'Sphere', 'Cylinder', 'Cone', 'Plane', 'Torus', 'Group'];
  if (!allowedTypes.includes(normalized)) {
    throw new InvalidArgumentError(`Unsupported primitive type '${value}'`);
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
  .name('3d-cli')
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
    const { workspace } = await loadWorkspace(options.workspace);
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
    upsertObject(workspace, object);
    await saveWorkspace(workspace, options.workspace);
    console.log(`Primitive '${options.id}' stored in workspace`);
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
    const { workspace } = await loadWorkspace(options.workspace);
    const object = getObjectOrThrow(workspace, options.id);
    const position = object.transform?.position ?? [0, 0, 0];
    const rotation = object.transform?.rotation ?? [0, 0, 0];
    const scale = object.transform?.scale ?? [1, 1, 1];

    object.transform = {
      position: [options.translateX ?? position[0], options.translateY ?? position[1], options.translateZ ?? position[2]],
      rotation: [options.rotateX ?? rotation[0], options.rotateY ?? rotation[1], options.rotateZ ?? rotation[2]],
      scale: [options.scaleX ?? scale[0], options.scaleY ?? scale[1], options.scaleZ ?? scale[2]],
    };

    await saveWorkspace(workspace, options.workspace);
    console.log(`Transform updated for '${options.id}'`);
  });

program
  .command('group')
  .description('Create a group and parent the listed objects to it')
  .requiredOption('--name <id>', 'Group id')
  .requiredOption('--items <ids>', 'Comma-separated object ids', parseCommaSeparatedIds)
  .option('--workspace <path>', 'Workspace file path', '.3d-workspace.json')
  .action(async (options: { name: string; items: string[]; workspace?: string }) => {
    const { workspace } = await loadWorkspace(options.workspace);

    upsertObject(workspace, { id: options.name, type: 'Group' });

    for (const itemId of options.items) {
      const item = getObjectOrThrow(workspace, itemId);
      item.parentId = options.name;
    }

    await saveWorkspace(workspace, options.workspace);
    console.log(`Group '${options.name}' now contains ${options.items.join(', ')}`);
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
    console.log(`Exported workspace to ${options.out}`);
  });

program.parseAsync(process.argv).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exitCode = 1;
});