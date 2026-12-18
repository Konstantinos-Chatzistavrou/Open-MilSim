// ============================================================================
// LAYER 3A: PbrAssetCache (Shared VRAM Texture Cache for Poly Haven CC0 Maps)
// Prevents duplicate TextureLoader decodes and redundant GPU texture uploads
// across terrain, cover shaders, vehicles, OSM buildings, roads, and foliage.
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const textureVariantCache = new Map<string, any>();

export interface CachedTexOptions {
  isColor?: boolean;
  repeatX?: number;
  repeatY?: number;
  anisotropy?: number;
}

/**
 * Returns a cached GPU texture per (url, colorSpace, repeat, anisotropy) tuple
 * using native TextureLoader (avoiding premature clone() before image decode).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getCachedPbrTexture(THREE: any, url: string, opts: CachedTexOptions = {}): any {
  if (typeof window === 'undefined' || !THREE?.TextureLoader) return null;
  const isColor = opts.isColor ?? false;
  const rx = opts.repeatX ?? 1;
  const ry = opts.repeatY ?? 1;
  const aniso = opts.anisotropy ?? 4;
  const key = `${url}|${isColor ? 'srgb' : 'lin'}|${rx}x${ry}|a${aniso}`;

  const existing = textureVariantCache.get(key);
  if (existing) return existing;

  const loader = new THREE.TextureLoader();
  const tex = loader.load(url);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = aniso;
  if (isColor && THREE.SRGBColorSpace !== undefined) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  textureVariantCache.set(key, tex);
  return tex;
}
