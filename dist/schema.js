import Ajv2020Module from 'ajv/dist/2020.js';
const Ajv2020 = Ajv2020Module;
const ajv = new Ajv2020({ allErrors: true, allowUnionTypes: true });
function normalizeToken(value) {
    return `${value.slice(0, 1).toUpperCase()}${value.slice(1).toLowerCase()}`;
}
const vector3Schema = {
    type: 'array',
    items: { type: 'number' },
    minItems: 3,
    maxItems: 3,
};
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
                shininess: { type: 'number', nullable: true },
            },
            additionalProperties: false,
        },
    },
    required: ['id', 'type'],
    additionalProperties: false,
};
const sceneDocumentSchema = {
    type: 'object',
    properties: {
        scene: {
            type: 'object',
            properties: {
                background: { type: 'string', nullable: true },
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
};
const workspaceSchema = {
    type: 'object',
    properties: {
        version: { type: 'number', const: 1 },
        scene: sceneDocumentSchema.properties.scene,
    },
    required: ['version', 'scene'],
    additionalProperties: false,
};
const validateSceneDocumentSchema = ajv.compile(sceneDocumentSchema);
const validateWorkspaceSchema = ajv.compile(workspaceSchema);
const primitiveRequirements = {
    Box: ['width', 'height', 'depth'],
    Sphere: ['radius'],
    Cylinder: ['radiusTop', 'radiusBottom', 'height'],
    Cone: ['radius', 'height'],
    Plane: ['width', 'height'],
    Torus: ['radius', 'tube'],
};
const supportedMaterialTypes = new Set(['Standard', 'Basic', 'Lambert', 'Phong']);
const supportedLightTypes = new Set(['Ambient', 'Directional', 'Point']);
function formatAjvErrors(errors) {
    return (errors ?? []).map((error) => ({
        path: error.instancePath || '/',
        message: error.message ?? 'Invalid value',
    }));
}
function validateSceneSemantics(document) {
    const issues = [];
    const ids = new Set();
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
        if (object.material?.type && !supportedMaterialTypes.has(normalizeToken(object.material.type))) {
            issues.push({
                path: `${basePath}/material/type`,
                message: `Unsupported material type '${object.material.type}'`,
            });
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
    if (document.scene.camera?.type && normalizeToken(document.scene.camera.type) !== 'Perspective') {
        issues.push({ path: '/scene/camera/type', message: `Unsupported camera type '${document.scene.camera.type}'` });
    }
    for (const [index, light] of (document.scene.lights ?? []).entries()) {
        if (!supportedLightTypes.has(normalizeToken(light.type))) {
            issues.push({ path: `/scene/lights/${index}/type`, message: `Unsupported light type '${light.type}'` });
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
export function validateSceneDocument(input) {
    const schemaValid = validateSceneDocumentSchema(input);
    const issues = formatAjvErrors(validateSceneDocumentSchema.errors);
    if (!schemaValid) {
        return { valid: false, issues };
    }
    const document = input;
    const semanticIssues = validateSceneSemantics(document);
    return {
        valid: semanticIssues.length === 0,
        issues: semanticIssues,
        document,
    };
}
export function validateWorkspaceDocument(input) {
    const schemaValid = validateWorkspaceSchema(input);
    const issues = formatAjvErrors(validateWorkspaceSchema.errors);
    if (!schemaValid) {
        return { valid: false, issues };
    }
    const workspace = input;
    const sceneValidation = validateSceneSemantics({ scene: workspace.scene });
    return {
        valid: sceneValidation.length === 0,
        issues: sceneValidation,
        document: workspace,
    };
}
export function getSceneDocumentSchema() {
    return sceneDocumentSchema;
}
