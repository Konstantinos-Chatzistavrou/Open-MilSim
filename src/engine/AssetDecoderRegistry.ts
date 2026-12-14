// ============================================================================
// LAYER 3A: AssetDecoderRegistry (Phase 4 — KTX2 + Meshopt + Draco GLB Stack)
// Standalone decoder & PBR normalization helper for ModelAssetLoader.
// Safe in headless Node/Vitest environments (no-ops when window is absent).
// ============================================================================

export interface AssetDecoderOptions {
  basisTranscoderPath?: string;
  dracoDecoderPath?: string;
  maxAnisotropy?: number;
}

const DEFAULT_BASIS_PATH =
  'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/basis/';
const DEFAULT_DRACO_PATH =
  'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/draco/gltf/';

export class AssetDecoderRegistry {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private ktx2Loader: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private dracoLoader: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private meshoptDecoder: any = null;
  private maxAnisotropy: number;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private readonly basisPath: string;
  private readonly dracoPath: string;

  constructor(opts: AssetDecoderOptions = {}) {
    this.basisPath = opts.basisTranscoderPath ?? DEFAULT_BASIS_PATH;
    this.dracoPath = opts.dracoDecoderPath ?? DEFAULT_DRACO_PATH;
    this.maxAnisotropy = opts.maxAnisotropy ?? 8;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public async init(renderer?: any): Promise<void> {
    if (typeof window === 'undefined' || this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const hwMax = renderer?.capabilities?.getMaxAnisotropy?.();
        if (typeof hwMax === 'number' && hwMax > 0) {
          this.maxAnisotropy = Math.min(this.maxAnisotropy, hwMax);
        }
      } catch {
        // Keep the conservative configured anisotropy on unsupported backends.
      }

      try {
        const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js');
        const ktx2 = new KTX2Loader();
        ktx2.setTranscoderPath(this.basisPath);
        if (renderer && typeof ktx2.detectSupport === 'function') {
          ktx2.detectSupport(renderer);
        }
        this.ktx2Loader = ktx2;
      } catch {
        this.ktx2Loader = null;
      }

      try {
        const meshoptMod = await import('three/addons/libs/meshopt_decoder.module.js');
        const decoder = meshoptMod.MeshoptDecoder ?? meshoptMod.default;
        if (decoder?.ready) await decoder.ready;
        this.meshoptDecoder = decoder ?? null;
      } catch {
        this.meshoptDecoder = null;
      }

      try {
        const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js');
        const draco = new DRACOLoader();
        draco.setDecoderPath(this.dracoPath);
        this.dracoLoader = draco;
      } catch {
        this.dracoLoader = null;
      }

      this.initialized = true;
    })();

    try {
      await this.initPromise;
    } catch (error) {
      this.initPromise = null;
      throw error;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public attachToGLTFLoader(gltfLoader: any): void {
    if (!gltfLoader) return;
    if (this.ktx2Loader && typeof gltfLoader.setKTX2Loader === 'function') {
      gltfLoader.setKTX2Loader(this.ktx2Loader);
    }
    if (this.meshoptDecoder && typeof gltfLoader.setMeshoptDecoder === 'function') {
      gltfLoader.setMeshoptDecoder(this.meshoptDecoder);
    }
    if (this.dracoLoader && typeof gltfLoader.setDRACOLoader === 'function') {
      gltfLoader.setDRACOLoader(this.dracoLoader);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public enhanceLoadedModel(root: any, opts?: { isFirstPersonWeapon?: boolean }): void {
    if (!root || typeof root.traverse !== 'function') return;
    const isFpsWeapon = Boolean(opts?.isFirstPersonWeapon);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    root.traverse((node: any) => {
      if (!node?.isMesh) return;
      node.castShadow = !isFpsWeapon;
      node.receiveShadow = true;

      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const mat of mats) {
        if (!mat) continue;
        if ('envMapIntensity' in mat) {
          mat.envMapIntensity = isFpsWeapon ? 1.15 : 0.95;
        }
        const maps = [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap];
        for (const tex of maps) {
          if (tex && typeof tex === 'object') {
            tex.anisotropy = Math.max(tex.anisotropy ?? 1, this.maxAnisotropy);
          }
        }
      }
    });
  }

  public dispose(): void {
    try {
      this.ktx2Loader?.dispose?.();
      this.dracoLoader?.dispose?.();
    } catch {
      // Ignore cleanup errors.
    }
    this.ktx2Loader = null;
    this.dracoLoader = null;
    this.meshoptDecoder = null;
    this.initialized = false;
    this.initPromise = null;
  }
}
