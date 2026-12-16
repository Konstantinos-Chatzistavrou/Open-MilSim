// ============================================================================
// LAYER 3A: ModelAssetLoader (Three.js r187 GLTFLoader + Sketchfab Registry)
// Gracefully probes and loads local /models/<assetId>.glb assets when present
// (auto-centering, barrel-axis normalization, first-person length auto-scaling,
// PBR shadow setup, sub-part binding, and prototype caching), while seamlessly
// falling back to procedural PBR weapons when a local .glb is absent.
// ============================================================================

import assetRegistryJson from '../data/DT_AssetRegistry.json';
import type { WeaponSpec } from '../data/schemas';
import { AssetDecoderRegistry } from './AssetDecoderRegistry';

export interface AssetRegistryEntry {
  readonly assetId: string;
  readonly category: 'weapon' | 'optic' | 'target';
  readonly weaponClass?: string;
  readonly displayName: string;
  readonly uid: string;
  readonly name: string;
  readonly author: string;
  readonly license: string;
  readonly viewerUrl: string;
  readonly vertexCount: number;
  readonly faceCount: number;
  readonly localGlbPath: string;
  readonly targetLengthM: number;
  readonly yawOffsetDeg?: number;
}

export interface AssetRegistryDocument {
  readonly schemaVersion: string;
  readonly source: string;
  readonly licensePolicy: string;
  readonly generatedAt: string;
  readonly totalEntries: number;
  readonly entries: Readonly<Record<string, AssetRegistryEntry>>;
}

export interface LoadedWeaponRig {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  root: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  magazineMesh: any | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  boltMesh: any | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pumpMesh: any | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  topCoverMesh: any | null;
  entry: AssetRegistryEntry | null;
}

export interface AssetLoadStatus {
  assetId: string;
  state: 'idle' | 'loading' | 'loaded' | 'fallback';
  localGlbPath: string;
}

const REGISTRY = assetRegistryJson as unknown as AssetRegistryDocument;

function computeFirstPersonTargetLengthM(weapon: WeaponSpec, entry?: AssetRegistryEntry): number {
  if (entry && entry.targetLengthM > 0.1) return entry.targetLengthM;
  switch (weapon.weaponClass) {
    case 'PISTOL':
      return 0.24;
    case 'SMG':
      return 0.56;
    case 'SHOTGUN':
      return 0.88;
    case 'SNIPER':
      return 1.04;
    case 'LMG':
      return 0.96;
    case 'LAUNCHER':
      return weapon.meshStyle.includes('break') ? 0.72 : 1.02;
    case 'DMR':
      return 0.94;
    case 'BR':
      return 0.86;
    default:
      return 0.78;
  }
}

export class ModelAssetLoader {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private gltfLoaderPromise: Promise<any> | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private prototypeCache = new Map<string, any>();
  private availabilityCache = new Map<string, boolean>();
  private inFlight = new Map<string, Promise<LoadedWeaponRig | null>>();
  private installedManifestPromise: Promise<Set<string>> | null = null;
  private readonly decoders = new AssetDecoderRegistry();
  private decoderConfigPromise: Promise<void> | null = null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any) {
    this.THREE = THREE;
  }

  public getRegistryEntry(assetId: string): AssetRegistryEntry | null {
    return REGISTRY.entries?.[assetId] ?? null;
  }

  public listRegistryEntries(): AssetRegistryEntry[] {
    return Object.values(REGISTRY.entries ?? {});
  }

  public getRegistryStats(): {
    totalEntries: number;
    weaponsMapped: number;
    opticsMapped: number;
    targetsMapped: number;
    cachedGlbCount: number;
  } {
    const list = this.listRegistryEntries();
    return {
      totalEntries: list.length,
      weaponsMapped: list.filter((e) => e.category === 'weapon').length,
      opticsMapped: list.filter((e) => e.category === 'optic').length,
      targetsMapped: list.filter((e) => e.category === 'target').length,
      cachedGlbCount: this.prototypeCache.size,
    };
  }

  public getAssetStatus(assetId: string): AssetLoadStatus {
    const entry = this.getRegistryEntry(assetId);
    const localGlbPath = entry?.localGlbPath ?? `/models/${assetId}.glb`;
    if (this.prototypeCache.has(assetId)) {
      return { assetId, state: 'loaded', localGlbPath };
    }
    if (this.inFlight.has(assetId)) {
      return { assetId, state: 'loading', localGlbPath };
    }
    if (this.availabilityCache.get(assetId) === false) {
      return { assetId, state: 'fallback', localGlbPath };
    }
    return { assetId, state: 'idle', localGlbPath };
  }

  public async configureRenderer(renderer: unknown): Promise<void> {
    if (!this.decoderConfigPromise) {
      this.decoderConfigPromise = (async () => {
        await this.decoders.init(renderer);
        if (this.gltfLoaderPromise) {
          const loader = await this.gltfLoaderPromise;
          this.decoders.attachToGLTFLoader(loader);
        }
      })();
    }
    await this.decoderConfigPromise;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async getLoader(): Promise<any> {
    // Renderer-specific KTX2 support must be ready before the first GLB request starts.
    if (this.decoderConfigPromise) await this.decoderConfigPromise;
    if (!this.gltfLoaderPromise) {
      this.gltfLoaderPromise = import('three/examples/jsm/loaders/GLTFLoader.js').then(
        (mod) => {
          const loader = new mod.GLTFLoader();
          this.decoders.attachToGLTFLoader(loader);
          return loader;
        },
      );
    }
    return this.gltfLoaderPromise;
  }

  private async getInstalledLocalGlbs(): Promise<Set<string>> {
    if (!this.installedManifestPromise) {
      this.installedManifestPromise = (async () => {
        if (typeof window === 'undefined' || typeof fetch === 'undefined') return new Set<string>();
        try {
          const res = await fetch('/models/manifest.json', { cache: 'force-cache' });
          if (!res.ok) return new Set<string>();
          const data = (await res.json()) as { installed?: string[] };
          return new Set(Array.isArray(data.installed) ? data.installed : []);
        } catch {
          return new Set<string>();
        }
      })();
    }
    return this.installedManifestPromise;
  }

  private async probeLocalGlb(url: string): Promise<boolean> {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return false;
    const installed = await this.getInstalledLocalGlbs();
    const filename = url.split('/').pop() ?? '';
    const stem = filename.replace(/\.glb$/i, '');
    if (!installed.has(url) && !installed.has(filename) && !installed.has(stem)) {
      return false;
    }
    try {
      const res = await fetch(url, { method: 'HEAD', cache: 'force-cache' });
      if (!res.ok) return false;
      const contentType = res.headers.get('content-type') ?? '';
      // Reject Next.js HTML 404 fallbacks disguised as 200
      if (contentType.includes('text/html')) return false;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Attempts to load `/models/<weapon.id>.glb` (or registry localGlbPath).
   * Returns a normalized, centered, scaled, shadow-enabled rig clone or `null`
   * when no local GLB file exists yet (allowing immediate procedural fallback).
   */
  public async tryLoadWeaponModel(weapon: WeaponSpec): Promise<LoadedWeaponRig | null> {
    if (typeof window === 'undefined') return null;
    const assetId = weapon.id;
    const entry = this.getRegistryEntry(assetId);
    const glbPath = entry?.localGlbPath ?? `/models/${assetId}.glb`;

    // Fast path: cached normalized prototype
    const cachedProto = this.prototypeCache.get(assetId);
    if (cachedProto) {
      return this.instantiateRigFromPrototype(cachedProto, entry);
    }

    // Fast negative cache: local GLB not present
    if (this.availabilityCache.get(assetId) === false) {
      return null;
    }

    // Coalesce concurrent requests
    const pending = this.inFlight.get(assetId);
    if (pending) return pending;

    const loadTask = (async (): Promise<LoadedWeaponRig | null> => {
      const available = await this.probeLocalGlb(glbPath);
      this.availabilityCache.set(assetId, available);
      if (!available) return null;

      try {
        const loader = await this.getLoader();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const gltf: any = await new Promise((resolve, reject) => {
          loader.load(glbPath, resolve, undefined, reject);
        });
        if (!gltf?.scene) {
          this.availabilityCache.set(assetId, false);
          return null;
        }

        const targetLenM = computeFirstPersonTargetLengthM(weapon, entry ?? undefined);
        const normalized = this.normalizeLoadedModel(gltf.scene, targetLenM, entry?.yawOffsetDeg ?? 0);
        this.decoders.enhanceLoadedModel(normalized, { isFirstPersonWeapon: true });
        this.prototypeCache.set(assetId, normalized);
        return this.instantiateRigFromPrototype(normalized, entry);
      } catch {
        this.availabilityCache.set(assetId, false);
        return null;
      } finally {
        this.inFlight.delete(assetId);
      }
    })();

    this.inFlight.set(assetId, loadTask);
    return loadTask;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private normalizeLoadedModel(rawScene: any, targetLengthM: number, yawOffsetDeg: number): any {
    const THREE = this.THREE;
    const wrapper = new THREE.Group();
    wrapper.name = 'glb_weapon_normalized';

    // Enable PBR shadows & clean material flags on all meshes
    // First-person viewmodels receive world shadows without paying a 40k-vert shadow-map pass
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rawScene.traverse((obj: any) => {
      if (obj.isMesh) {
        obj.castShadow = false;
        obj.receiveShadow = true;
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (typeof m.envMapIntensity === 'number') {
              m.envMapIntensity = 1.1;
            }
            m.needsUpdate = true;
          }
        }
      }
    });

    // Measure raw bounds
    const box = new THREE.Box3().setFromObject(rawScene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    // Center model at origin
    rawScene.position.sub(center);

    // Auto-orient longest horizontal dimension along -Z (barrel pointing forward)
    const innerPivot = new THREE.Group();
    innerPivot.add(rawScene);
    if (size.x > size.z * 1.15) {
      innerPivot.rotation.y = Math.PI / 2;
    }
    if (yawOffsetDeg !== 0) {
      innerPivot.rotation.y += (yawOffsetDeg * Math.PI) / 180;
    }

    // Auto-scale to first-person metric length
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = targetLengthM / maxDim;
    innerPivot.scale.setScalar(scale);

    wrapper.add(innerPivot);
    return wrapper;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private instantiateRigFromPrototype(prototype: any, entry: AssetRegistryEntry | null): LoadedWeaponRig {
    const clone = prototype.clone(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let magazineMesh: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let boltMesh: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let pumpMesh: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let topCoverMesh: any = null;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    clone.traverse((node: any) => {
      const n = String(node.name ?? '').toLowerCase();
      if (!n) return;
      if (!magazineMesh && /(^|[_-])(mag|magazine|clip|drum|ammobox|boxmag)/.test(n)) {
        magazineMesh = node;
      } else if (!boltMesh && /(bolt|slide|charging|carrier)/.test(n)) {
        boltMesh = node;
      } else if (!pumpMesh && /(pump|forend|slide_grip)/.test(n)) {
        pumpMesh = node;
      } else if (!topCoverMesh && /(top_?cover|feed_?cover|dust_?cover)/.test(n)) {
        topCoverMesh = node;
      }
    });

    return {
      root: clone,
      magazineMesh,
      boltMesh,
      pumpMesh,
      topCoverMesh,
      entry,
    };
  }

  public clearCache(): void {
    this.prototypeCache.clear();
    this.availabilityCache.clear();
    this.inFlight.clear();
  }

  public dispose(): void {
    this.clearCache();
    this.decoders.dispose();
    this.decoderConfigPromise = null;
    this.gltfLoaderPromise = null;
    this.installedManifestPromise = null;
  }
}
