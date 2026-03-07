import path from 'node:path';

import type { SceneObject, WorkspaceDocument } from './types.js';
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

export function resolveWorkspacePath(workspaceFile?: string): string {
  return path.resolve(process.cwd(), workspaceFile ?? DEFAULT_WORKSPACE_FILE);
}

export function resolveWorkspaceAssetBaseDir(workspaceFile?: string): string {
  return path.dirname(resolveWorkspacePath(workspaceFile));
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
  await writeJsonFile(targetPath, workspace);
  return targetPath;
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