import type { SceneDocument, ValidationIssue, WorkspaceDocument } from './types.js';
export declare function validateSceneDocument(input: unknown): {
    valid: boolean;
    issues: ValidationIssue[];
    document?: SceneDocument;
};
export declare function validateWorkspaceDocument(input: unknown): {
    valid: boolean;
    issues: ValidationIssue[];
    document?: WorkspaceDocument;
};
export declare function getSceneDocumentSchema(): Record<string, unknown>;
