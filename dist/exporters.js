import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { writeTextFile } from './io.js';
class NodeFileReader {
    result = null;
    onload = null;
    onloadend = null;
    onerror = null;
    async readAsArrayBuffer(blob) {
        try {
            this.result = await blob.arrayBuffer();
            this.onload?.({ target: this });
            this.onloadend?.({ target: this });
        }
        catch {
            this.onerror?.({ target: this });
        }
    }
    async readAsDataURL(blob) {
        try {
            const buffer = Buffer.from(await blob.arrayBuffer());
            this.result = `data:${blob.type || 'application/octet-stream'};base64,${buffer.toString('base64')}`;
            this.onload?.({ target: this });
            this.onloadend?.({ target: this });
        }
        catch {
            this.onerror?.({ target: this });
        }
    }
}
function ensureNodeFileReader() {
    const runtimeGlobals = globalThis;
    if (typeof runtimeGlobals.FileReader === 'undefined') {
        runtimeGlobals.FileReader = NodeFileReader;
    }
}
function sanitizeSceneForGltf(scene) {
    const clonedScene = scene.clone(true);
    const removableNodes = [];
    clonedScene.traverse((node) => {
        if (node.type === 'AmbientLight' && node.parent) {
            removableNodes.push({ parent: node.parent, node });
        }
    });
    for (const entry of removableNodes) {
        entry.parent.remove(entry.node);
    }
    return clonedScene;
}
async function exportGltf(scene, outPath) {
    ensureNodeFileReader();
    const exporter = new GLTFExporter();
    const exportableScene = sanitizeSceneForGltf(scene);
    const result = await new Promise((resolve, reject) => {
        exporter.parse(exportableScene, (value) => {
            if (typeof value === 'object' && value !== null) {
                resolve(value);
                return;
            }
            reject(new Error('GLTF export returned an unexpected payload'));
        }, (error) => reject(error instanceof Error ? error : new Error(String(error))), { binary: false });
    });
    await writeTextFile(outPath, `${JSON.stringify(result, null, 2)}\n`);
}
async function exportStl(scene, outPath) {
    const exporter = new STLExporter();
    const result = exporter.parse(scene, { binary: false });
    await writeTextFile(outPath, result);
}
export async function exportScene(scene, format, outPath) {
    switch (format) {
        case 'gltf':
            await exportGltf(scene, outPath);
            break;
        case 'stl':
            await exportStl(scene, outPath);
            break;
        default:
            throw new Error(`Unsupported export format '${format}'`);
    }
}
