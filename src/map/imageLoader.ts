import type { RenderableMapSource } from './canvasRenderer';

export type MapImageSourceKind = 'local-reference' | 'file' | 'sample';

export interface LoadedMapImage {
  id: string;
  name: string;
  source: MapImageSourceKind;
  width: number;
  height: number;
  element: RenderableMapSource;
  revoke?: () => void;
}

export interface LocalReferenceMapEntry {
  name: string;
  url: string;
}

const ACCEPTED_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
  '.avif',
  '.svg',
];

export function isSupportedImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) {
    return true;
  }
  const lower = file.name.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export async function loadImageFromUrl(
  url: string,
  name: string,
  source: MapImageSourceKind,
  revoke?: () => void,
): Promise<LoadedMapImage> {
  return new Promise<LoadedMapImage>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';

    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          await img.decode();
        }
      } catch {
        // onload already confirmed the image loaded; decode() can reject on some SVG inputs
      }

      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (width <= 0 || height <= 0) {
        revoke?.();
        reject(new Error(`Image "${name}" has invalid dimensions (${width}×${height}).`));
        return;
      }

      resolve({
        id: `${source}:${name}:${Date.now()}`,
        name,
        source,
        width,
        height,
        element: img,
        revoke,
      });
    };

    img.onerror = () => {
      revoke?.();
      reject(new Error(`Failed to decode image "${name}". Ensure it is a valid image file.`));
    };

    img.src = url;
  });
}

export async function loadImageFromFile(file: File): Promise<LoadedMapImage> {
  if (!isSupportedImageFile(file)) {
    throw new Error(
      `Unsupported file "${file.name}". Please select a PNG, JPEG, WebP, BMP, GIF, AVIF, or SVG map image.`,
    );
  }

  const objectUrl = URL.createObjectURL(file);
  return loadImageFromUrl(objectUrl, file.name, 'file', () => {
    URL.revokeObjectURL(objectUrl);
  });
}

export function supportsLocalReferenceMaps(): boolean {
  return import.meta.env.MODE !== 'pages';
}

export async function fetchLocalReferenceMaps(): Promise<LocalReferenceMapEntry[]> {
  if (!supportsLocalReferenceMaps()) return [];
  try {
    const response = await fetch('/__local-maps/list', { cache: 'no-store' });
    if (!response.ok) {
      return [];
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      return [];
    }
    const data = (await response.json()) as { maps?: unknown };
    if (!Array.isArray(data.maps)) {
      return [];
    }
    return data.maps.filter(
      (item): item is LocalReferenceMapEntry =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as LocalReferenceMapEntry).name === 'string' &&
        typeof (item as LocalReferenceMapEntry).url === 'string',
    );
  } catch {
    return [];
  }
}
