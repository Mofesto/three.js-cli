import type { SceneObject, WorkspaceDocument } from './types.js';
export declare const DEFAULT_WORKSPACE_FILE = ".3d-workspace.json";
export declare function resolveWorkspacePath(workspaceFile?: string): string;
export declare function initWorkspace(workspaceFile?: string, force?: boolean): Promise<string>;
export declare function loadWorkspace(workspaceFile?: string): Promise<{
    path: string;
    workspace: WorkspaceDocument;
}>;
export declare function saveWorkspace(workspace: WorkspaceDocument, workspaceFile?: string): Promise<string>;
export declare function upsertObject(workspace: WorkspaceDocument, object: SceneObject): void;
export declare function getObjectOrThrow(workspace: WorkspaceDocument, id: string): SceneObject;
