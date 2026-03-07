import { rm } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const repoRoot = process.cwd();

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: repoRoot,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`${command} ${args.join(' ')} failed with code ${code ?? -1}`));
    });

    child.on('error', reject);
  });
}

const commands = [
  ['node', ['dist/index.js', 'validate', '--input', 'examples/basic-scene.yaml']],
  ['node', ['dist/index.js', 'validate', '--input', 'examples/orthographic-fog-scene.yaml']],
  ['node', ['dist/index.js', 'validate', '--input', 'examples/textured-panel.yaml']],
  ['node', ['dist/index.js', 'render', '--input', 'examples/basic-scene.yaml', '--out', 'output/basic-scene.gltf']],
  ['node', ['dist/index.js', 'render', '--input', 'examples/orthographic-fog-scene.yaml', '--out', 'output/orthographic-fog-scene.gltf']],
  ['node', ['dist/index.js', 'render', '--input', 'examples/textured-panel.yaml', '--out', 'output/textured-panel.gltf']],
  ['node', ['dist/index.js', 'render', '--input', 'examples/textured-panel.yaml', '--out', 'output/textured-panel.stl']],
  ['node', ['dist/index.js', 'init', '--force']],
  ['node', ['dist/index.js', 'add', 'primitive', '--id', 'floor', '--type', 'plane', '--width', '12', '--height', '12', '--color', '#e5e7eb']],
  ['node', ['dist/index.js', 'transform', '--id', 'floor', '--rotate-x', '-90']],
  ['node', ['dist/index.js', 'add', 'primitive', '--id', 'tower', '--type', 'box', '--width', '2', '--height', '5', '--depth', '2', '--color', '#1f2937', '--cast-shadow', '--receive-shadow']],
  ['node', ['dist/index.js', 'transform', '--id', 'tower', '--translate-y', '2.5']],
  ['node', ['dist/index.js', 'add', 'primitive', '--id', 'halo', '--type', 'torus', '--radius', '2.6', '--tube', '0.25', '--color', '#f59e0b', '--material-type', 'Standard', '--wireframe']],
  ['node', ['dist/index.js', 'transform', '--id', 'halo', '--translate-y', '5.5', '--rotate-x', '90']],
  ['node', ['dist/index.js', 'checkpoint', 'save', '--name', 'baseline', '--description', 'workspace-baseline']],
  ['node', ['dist/index.js', 'set', 'visibility', '--id', 'halo', '--visible', 'false']],
  ['node', ['dist/index.js', 'query', 'recent-change']],
  ['node', ['dist/index.js', 'undo']],
  ['node', ['dist/index.js', 'redo']],
  ['node', ['dist/index.js', 'recipe', 'focus-camera', '--id', 'tower', '--distance', '9', '--height', '5']],
  ['node', ['dist/index.js', 'recipe', 'apply-lighting-preset', '--preset', 'studio']],
  ['node', ['dist/index.js', 'query', 'history', '--limit', '4']],
  ['node', ['dist/index.js', 'checkpoint', 'restore', '--name', 'baseline']],
  ['node', ['dist/index.js', 'query', 'checkpoints']],
  ['node', ['dist/index.js', 'export', '--out', 'output/workspace-scene.gltf']],
];

await rm(path.join(repoRoot, 'output'), { recursive: true, force: true });

for (const [command, args] of commands) {
  await run(command, args);
}

console.log('Smoke test completed successfully.');