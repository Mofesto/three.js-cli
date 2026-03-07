import path from 'node:path';

import { Canvas, Image, ImageData, createCanvas, loadImage } from 'canvas';
import { CanvasTexture, SRGBColorSpace, type Texture } from 'three';

type CanvasDocument = {
  createElement: (tagName: string) => Canvas;
};

function getMimeType(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase();

  switch (extension) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
    default:
      return 'image/png';
  }
}

export function ensureCanvasRuntime(): void {
  const runtimeGlobals = globalThis as any;

  if (typeof runtimeGlobals.ImageData === 'undefined') {
    runtimeGlobals.ImageData = ImageData as unknown;
  }

  if (typeof runtimeGlobals.HTMLCanvasElement === 'undefined') {
    runtimeGlobals.HTMLCanvasElement = Canvas as unknown;
  }

  if (typeof runtimeGlobals.HTMLImageElement === 'undefined') {
    runtimeGlobals.HTMLImageElement = Image as unknown;
  }

  if (typeof runtimeGlobals.document === 'undefined') {
    runtimeGlobals.document = {
      createElement: (tagName: string) => {
        if (tagName !== 'canvas') {
          throw new Error(`Unsupported element '${tagName}' in Node canvas runtime`);
        }

        return createCanvas(1, 1);
      },
    } as CanvasDocument;
  }
}

export function resolveAssetPath(assetPath: string, assetBaseDir?: string): string {
  return path.isAbsolute(assetPath) ? assetPath : path.resolve(assetBaseDir ?? process.cwd(), assetPath);
}

export async function loadTextureFromFile(assetPath: string, assetBaseDir?: string, colorManaged = false): Promise<Texture> {
  ensureCanvasRuntime();

  const resolvedPath = resolveAssetPath(assetPath, assetBaseDir);
  const image = await loadImage(resolvedPath);
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');

  context.drawImage(image, 0, 0, image.width, image.height);

  const texture = new CanvasTexture(canvas as unknown as HTMLCanvasElement);
  texture.name = path.basename(assetPath);
  texture.userData.mimeType = getMimeType(resolvedPath);

  if (colorManaged) {
    texture.colorSpace = SRGBColorSpace;
  }

  texture.needsUpdate = true;
  return texture;
}