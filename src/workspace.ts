import { rm } from 'node:fs/promises';
import path from 'node:path';

import type {
  ChangedEntity,
  DiffFieldChange,
  LightingPreset,
  MaterialConfig,
  SceneCamera,
  SceneLight,
  SceneObject,
  SceneSummary,
  WorkspaceCheckpoint,
  WorkspaceDiffEntry,
  WorkspaceDocument,
  WorkspaceHistoryEntry,
} from './types.js';
import { readStructuredFile, writeJsonFile } from './io.js';
import { validateWorkspaceDocument } from './schema.js';

export const DEFAULT_WORKSPACE_FILE = '.3d-workspace.json';

const defaultWorkspace: WorkspaceDocument = {
  version: 1,
  scene: {
    background: '#f8fafc',
    camera: {
      type: 'perspective',
      fov: 50,
      near: 0.1,
      far: 1000,
      position: [8, 6, 12],
      target: [0, 0, 0],
    },
    lights: [
      { type: 'Ambient', intensity: 0.5, color: '#ffffff' },
      { type: 'Directional', intensity: 1, color: '#ffffff', position: [10, 16, 8] },
    ],
    objects: [],
  },
};

interface PersistedWorkspaceHistoryEntry extends WorkspaceHistoryEntry {
  before: WorkspaceDocument;
  after: WorkspaceDocument;
}

interface PersistedWorkspaceCheckpoint extends WorkspaceCheckpoint {
  workspace: WorkspaceDocument;
}

interface WorkspaceHistoryDocument {
  past: PersistedWorkspaceHistoryEntry[];
  future: PersistedWorkspaceHistoryEntry[];
  checkpoints: PersistedWorkspaceCheckpoint[];
}

const emptyHistoryState = (): WorkspaceHistoryDocument => ({
  past: [],
  future: [],
  checkpoints: [],
});

export function resolveWorkspacePath(workspaceFile?: string): string {
  return path.resolve(process.cwd(), workspaceFile ?? DEFAULT_WORKSPACE_FILE);
}

export function resolveWorkspaceAssetBaseDir(workspaceFile?: string): string {
  return path.dirname(resolveWorkspacePath(workspaceFile));
}

export function resolveWorkspaceHistoryPath(workspaceFile?: string): string {
  const workspacePath = resolveWorkspacePath(workspaceFile);
  const parsedPath = path.parse(workspacePath);
  return path.join(parsedPath.dir, `${parsedPath.name}.history${parsedPath.ext || '.json'}`);
}

export function cloneWorkspaceDocument(workspace: WorkspaceDocument): WorkspaceDocument {
  return JSON.parse(JSON.stringify(workspace)) as WorkspaceDocument;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectDiffChanges(before: unknown, after: unknown, basePath: string): DiffFieldChange[] {
  if (JSON.stringify(before) === JSON.stringify(after)) {
    return [];
  }

  if (Array.isArray(before) || Array.isArray(after)) {
    return [{ path: basePath, before, after }];
  }

  if (isRecord(before) && isRecord(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    const changes: DiffFieldChange[] = [];

    for (const key of keys) {
      changes.push(...collectDiffChanges(before[key], after[key], `${basePath}.${key}`));
    }

    return changes;
  }

  return [{ path: basePath, before, after }];
}

function findLightById(lights: SceneLight[] | undefined, id: string): SceneLight | undefined {
  if (!lights) {
    return undefined;
  }

  const index = Number(id);
  if (Number.isInteger(index) && index >= 0) {
    return lights[index];
  }

  return undefined;
}

function getEntitySnapshot(workspace: WorkspaceDocument, entity: ChangedEntity): unknown {
  switch (entity.kind) {
    case 'scene':
      return workspace.scene;
    case 'camera':
      return workspace.scene.camera;
    case 'light':
      return findLightById(workspace.scene.lights, entity.id);
    case 'object':
      return workspace.scene.objects.find((object) => object.id === entity.id);
    default:
      return undefined;
  }
}

function getFieldValue(value: unknown, field: string): unknown {
  if (isRecord(value)) {
    return value[field];
  }
  return undefined;
}

function buildWorkspaceDiff(
  before: WorkspaceDocument,
  after: WorkspaceDocument,
  changed: ChangedEntity[],
): WorkspaceDiffEntry[] {
  if (changed.length === 0) {
    return [
      {
        kind: 'scene',
        id: 'workspace-scene',
        changes: collectDiffChanges(before.scene, after.scene, 'scene'),
      },
    ];
  }

  return changed
    .map((entity) => {
      const beforeSnapshot = getEntitySnapshot(before, entity);
      const afterSnapshot = getEntitySnapshot(after, entity);
      const changes = entity.fields && entity.fields.length > 0
        ? entity.fields.flatMap((field) =>
            collectDiffChanges(
              getFieldValue(beforeSnapshot, field),
              getFieldValue(afterSnapshot, field),
              `${entity.kind}.${entity.id}.${field}`,
            ),
          )
        : collectDiffChanges(beforeSnapshot, afterSnapshot, `${entity.kind}.${entity.id}`);

      return {
        kind: entity.kind,
        id: entity.id,
        changes,
      };
    })
    .filter((entry) => entry.changes.length > 0);
}

function toHistoryEntry(entry: PersistedWorkspaceHistoryEntry): WorkspaceHistoryEntry {
  return {
    id: entry.id,
    label: entry.label,
    timestamp: entry.timestamp,
    changed: entry.changed,
    diff: entry.diff,
  };
}

function toCheckpoint(entry: PersistedWorkspaceCheckpoint): WorkspaceCheckpoint {
  return {
    name: entry.name,
    timestamp: entry.timestamp,
    description: entry.description,
    summary: entry.summary,
  };
}

function createHistoryEntry(
  before: WorkspaceDocument,
  after: WorkspaceDocument,
  label: string,
  changed: ChangedEntity[],
): PersistedWorkspaceHistoryEntry {
  const beforeSnapshot = cloneWorkspaceDocument(before);
  const afterSnapshot = cloneWorkspaceDocument(after);
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    label,
    timestamp: new Date().toISOString(),
    changed,
    diff: buildWorkspaceDiff(beforeSnapshot, afterSnapshot, changed),
    before: beforeSnapshot,
    after: afterSnapshot,
  };
}

export async function loadWorkspaceHistory(workspaceFile?: string): Promise<WorkspaceHistoryDocument> {
  const historyPath = resolveWorkspaceHistoryPath(workspaceFile);

  try {
    const raw = (await readStructuredFile(historyPath)) as Partial<WorkspaceHistoryDocument>;
    return {
      past: raw.past ?? [],
      future: raw.future ?? [],
      checkpoints: raw.checkpoints ?? [],
    };
  } catch (error) {
    if (error instanceof Error && /ENOENT/.test(error.message)) {
      return emptyHistoryState();
    }
    throw error;
  }
}

export async function saveWorkspaceHistory(history: WorkspaceHistoryDocument, workspaceFile?: string): Promise<string> {
  const historyPath = resolveWorkspaceHistoryPath(workspaceFile);
  await writeJsonFile(historyPath, history);
  return historyPath;
}

export async function initWorkspace(workspaceFile?: string, force = false): Promise<string> {
  const targetPath = resolveWorkspacePath(workspaceFile);

  if (!force) {
    try {
      await readStructuredFile(targetPath);
      throw new Error(`Workspace already exists at ${targetPath}. Use --force to overwrite.`);
    } catch (error) {
      if (!(error instanceof Error) || !/ENOENT/.test(error.message)) {
        if (error instanceof Error && error.message.startsWith('Workspace already exists')) {
          throw error;
        }
      }
    }
  }

  await writeJsonFile(targetPath, defaultWorkspace);
  await rm(resolveWorkspaceHistoryPath(workspaceFile), { force: true });
  return targetPath;
}

export async function loadWorkspace(workspaceFile?: string): Promise<{ path: string; workspace: WorkspaceDocument }> {
  const targetPath = resolveWorkspacePath(workspaceFile);
  const raw = await readStructuredFile(targetPath);
  const validation = validateWorkspaceDocument(raw, { baseDir: path.dirname(targetPath) });

  if (!validation.valid || !validation.document) {
    const details = validation.issues.map((issue) => `${issue.path}: ${issue.message}`).join('\n');
    throw new Error(`Invalid workspace file at ${targetPath}\n${details}`);
  }

  return { path: targetPath, workspace: validation.document };
}

export async function saveWorkspace(workspace: WorkspaceDocument, workspaceFile?: string): Promise<string> {
  const targetPath = resolveWorkspacePath(workspaceFile);
  const validation = validateWorkspaceDocument(workspace, { baseDir: path.dirname(targetPath) });
  if (!validation.valid || !validation.document) {
    const details = validation.issues.map((issue) => `${issue.path}: ${issue.message}`).join('\n');
    throw new Error(`Cannot save invalid workspace to ${targetPath}\n${details}`);
  }
  await writeJsonFile(targetPath, workspace);
  return targetPath;
}

export async function recordWorkspaceMutation(options: {
  workspaceFile?: string;
  before: WorkspaceDocument;
  after: WorkspaceDocument;
  label: string;
  changed: ChangedEntity[];
}): Promise<WorkspaceHistoryEntry> {
  const history = await loadWorkspaceHistory(options.workspaceFile);
  const entry = createHistoryEntry(options.before, options.after, options.label, options.changed);
  history.past.push(entry);
  history.future = [];
  await saveWorkspaceHistory(history, options.workspaceFile);
  return toHistoryEntry(entry);
}

export async function undoWorkspaceMutation(workspaceFile?: string): Promise<{ workspace: WorkspaceDocument; entry: WorkspaceHistoryEntry }> {
  const history = await loadWorkspaceHistory(workspaceFile);
  const entry = history.past.pop();
  if (!entry) {
    throw new Error('No undo step available');
  }

  const workspace = cloneWorkspaceDocument(entry.before);
  await saveWorkspace(workspace, workspaceFile);
  history.future.push(entry);
  await saveWorkspaceHistory(history, workspaceFile);

  return { workspace, entry: toHistoryEntry(entry) };
}

export async function redoWorkspaceMutation(workspaceFile?: string): Promise<{ workspace: WorkspaceDocument; entry: WorkspaceHistoryEntry }> {
  const history = await loadWorkspaceHistory(workspaceFile);
  const entry = history.future.pop();
  if (!entry) {
    throw new Error('No redo step available');
  }

  const workspace = cloneWorkspaceDocument(entry.after);
  await saveWorkspace(workspace, workspaceFile);
  history.past.push(entry);
  await saveWorkspaceHistory(history, workspaceFile);

  return { workspace, entry: toHistoryEntry(entry) };
}

export async function listWorkspaceHistoryEntries(workspaceFile?: string, limit = 10): Promise<WorkspaceHistoryEntry[]> {
  const history = await loadWorkspaceHistory(workspaceFile);
  return history.past.slice(-limit).reverse().map(toHistoryEntry);
}

export async function getRecentWorkspaceChange(workspaceFile?: string): Promise<WorkspaceHistoryEntry | undefined> {
  const history = await loadWorkspaceHistory(workspaceFile);
  const entry = history.past[history.past.length - 1];
  return entry ? toHistoryEntry(entry) : undefined;
}

export async function saveWorkspaceCheckpoint(options: {
  workspaceFile?: string;
  name: string;
  description?: string;
}): Promise<WorkspaceCheckpoint> {
  const { workspace } = await loadWorkspace(options.workspaceFile);
  const history = await loadWorkspaceHistory(options.workspaceFile);
  const checkpoint: PersistedWorkspaceCheckpoint = {
    name: options.name,
    timestamp: new Date().toISOString(),
    description: options.description,
    summary: summarizeWorkspace(workspace),
    workspace: cloneWorkspaceDocument(workspace),
  };

  history.checkpoints = history.checkpoints.filter((entry) => entry.name !== options.name);
  history.checkpoints.push(checkpoint);
  await saveWorkspaceHistory(history, options.workspaceFile);
  return toCheckpoint(checkpoint);
}

export async function listWorkspaceCheckpoints(workspaceFile?: string): Promise<WorkspaceCheckpoint[]> {
  const history = await loadWorkspaceHistory(workspaceFile);
  return history.checkpoints.map(toCheckpoint).sort((left, right) => right.timestamp.localeCompare(left.timestamp));
}

export async function restoreWorkspaceCheckpoint(options: {
  workspaceFile?: string;
  name: string;
}): Promise<{ workspace: WorkspaceDocument; checkpoint: WorkspaceCheckpoint; entry: WorkspaceHistoryEntry }> {
  const { workspace: currentWorkspace } = await loadWorkspace(options.workspaceFile);
  const history = await loadWorkspaceHistory(options.workspaceFile);
  const checkpoint = history.checkpoints.find((entry) => entry.name === options.name);
  if (!checkpoint) {
    throw new Error(`Checkpoint '${options.name}' does not exist`);
  }

  const restoredWorkspace = cloneWorkspaceDocument(checkpoint.workspace);
  const entry = createHistoryEntry(
    currentWorkspace,
    restoredWorkspace,
    `Restore checkpoint '${options.name}'`,
    [{ kind: 'scene', id: `checkpoint:${options.name}`, action: 'updated', fields: ['camera', 'lights', 'objects', 'background', 'fog'] }],
  );

  await saveWorkspace(restoredWorkspace, options.workspaceFile);
  history.past.push(entry);
  history.future = [];
  await saveWorkspaceHistory(history, options.workspaceFile);

  return {
    workspace: restoredWorkspace,
    checkpoint: toCheckpoint(checkpoint),
    entry: toHistoryEntry(entry),
  };
}

export function upsertObject(workspace: WorkspaceDocument, object: SceneObject): void {
  const existingIndex = workspace.scene.objects.findIndex((entry) => entry.id === object.id);
  if (existingIndex >= 0) {
    workspace.scene.objects[existingIndex] = object;
    return;
  }

  workspace.scene.objects.push(object);
}

export function getObjectOrThrow(workspace: WorkspaceDocument, id: string): SceneObject {
  const object = workspace.scene.objects.find((entry) => entry.id === id);
  if (!object) {
    throw new Error(`Object '${id}' does not exist in workspace`);
  }
  return object;
}

export function listObjects(workspace: WorkspaceDocument): SceneObject[] {
  return [...workspace.scene.objects];
}

export function listLights(workspace: WorkspaceDocument): WorkspaceDocument['scene']['lights'] {
  return [...(workspace.scene.lights ?? [])];
}

export function getCamera(workspace: WorkspaceDocument): SceneCamera | undefined {
  return workspace.scene.camera;
}

export function summarizeWorkspace(workspace: WorkspaceDocument): SceneSummary {
  const visibleObjectCount = workspace.scene.objects.filter((object) => object.visible !== false).length;
  return {
    background: workspace.scene.background,
    fog: workspace.scene.fog,
    objectCount: workspace.scene.objects.length,
    visibleObjectCount,
    hiddenObjectCount: workspace.scene.objects.length - visibleObjectCount,
    lightCount: workspace.scene.lights?.length ?? 0,
    cameraType: workspace.scene.camera?.type ?? 'perspective',
    objectIds: workspace.scene.objects.map((object) => object.id),
  };
}

export function removeObject(workspace: WorkspaceDocument, id: string): void {
  const existing = getObjectOrThrow(workspace, id);
  workspace.scene.objects = workspace.scene.objects.filter((object) => object.id !== existing.id);

  for (const object of workspace.scene.objects) {
    if (object.parentId === id) {
      object.parentId = undefined;
    }
  }
}

export function updateObjectMaterial(workspace: WorkspaceDocument, id: string, patch: MaterialConfig): SceneObject {
  const object = getObjectOrThrow(workspace, id);
  const mergedTexture = patch.texture
    ? {
        ...(object.material?.texture ?? {}),
        ...patch.texture,
      }
    : object.material?.texture;

  object.material = {
    ...(object.material ?? {}),
    ...patch,
    ...(mergedTexture && Object.keys(mergedTexture).length > 0 ? { texture: mergedTexture } : {}),
  };
  return object;
}

export function setObjectVisibility(workspace: WorkspaceDocument, id: string, visible: boolean): SceneObject {
  const object = getObjectOrThrow(workspace, id);
  object.visible = visible;
  return object;
}

export function updateCamera(workspace: WorkspaceDocument, patch: Partial<SceneCamera>): SceneCamera {
  workspace.scene.camera = {
    ...(workspace.scene.camera ?? { type: 'perspective' as const }),
    ...patch,
  };
  return workspace.scene.camera;
}

export function focusCameraOnObject(
  workspace: WorkspaceDocument,
  objectId: string,
  distance = 10,
  height = 4,
): SceneCamera {
  const object = getObjectOrThrow(workspace, objectId);
  const target = object.transform?.position ?? [0, 0, 0];
  return updateCamera(workspace, {
    position: [target[0] + distance, target[1] + height, target[2] + distance],
    target,
  });
}

export function applyLightingPreset(workspace: WorkspaceDocument, preset: LightingPreset): SceneLight[] {
  switch (preset) {
    case 'warm':
      workspace.scene.lights = [
        { type: 'Ambient', intensity: 0.35, color: '#fff1d6' },
        { type: 'Directional', intensity: 1.2, color: '#ffd199', position: [8, 12, 6], target: [0, 1, 0], castShadow: true },
        { type: 'Point', intensity: 0.7, color: '#ffb36b', position: [-4, 5, 3], distance: 30, decay: 2 },
      ];
      break;
    case 'dramatic':
      workspace.scene.lights = [
        { type: 'Ambient', intensity: 0.18, color: '#d7e0ff' },
        { type: 'Directional', intensity: 1.7, color: '#f6f7ff', position: [4, 14, 2], target: [0, 1, 0], castShadow: true },
        { type: 'Point', intensity: 0.45, color: '#78a6ff', position: [-6, 3, -4], distance: 20, decay: 2 },
      ];
      break;
    case 'studio':
    default:
      workspace.scene.lights = [
        { type: 'Ambient', intensity: 0.42, color: '#ffffff' },
        { type: 'Directional', intensity: 1.1, color: '#ffffff', position: [10, 16, 8], target: [0, 0, 0], castShadow: true },
        { type: 'Point', intensity: 0.55, color: '#cfe7ff', position: [-6, 5, 6], distance: 28, decay: 2 },
      ];
      break;
  }

  return workspace.scene.lights;
}