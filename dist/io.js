import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';
export async function readStructuredFile(filePath) {
    const content = await readFile(filePath, 'utf8');
    const extension = path.extname(filePath).toLowerCase();
    if (extension === '.yaml' || extension === '.yml') {
        return YAML.parse(content);
    }
    return JSON.parse(content);
}
export async function writeJsonFile(filePath, value) {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}
export async function writeTextFile(filePath, value) {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, value, 'utf8');
}
