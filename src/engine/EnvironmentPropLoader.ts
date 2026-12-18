// ============================================================================
// LAYER 3A: EnvironmentPropLoader (GPU-Instanced Poly Haven CC0 Props)
// Loads real photogrammetry CC0 3D GLTF models (concrete_road_barrier,
// old_military_crate, ammo_box, Barrel_01, boulder_01, shrub_01) and renders
// every repeated asset via THREE.InstancedMesh (1 draw call per mesh part).
// ============================================================================
import type { UWorldTerrainMath } from '../core/UWorldTerrainMath';
import type { GraphicsQuality } from './WebGPURendererAdapter';

interface PropPlacement {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  yOffset?: number;
}

interface ExtractedMeshPart {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  geometry: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  material: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  localMatrix: any;
}

export class EnvironmentPropLoader {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly scene: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private group: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private gltfLoaderPromise: Promise<any> | null = null;
  private partCache = new Map<string, ExtractedMeshPart[]>();
  private buildGen = 0;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, scene: any) {
    this.THREE = THREE;
    this.scene = scene;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async getLoader(): Promise<any> {
    if (!this.gltfLoaderPromise) {
      this.gltfLoaderPromise = import('three/examples/jsm/loaders/GLTFLoader.js').then(
        ({ GLTFLoader }) => new GLTFLoader(),
      );
    }
    return this.gltfLoaderPromise;
  }

  private async loadParts(assetName: string): Promise<ExtractedMeshPart[] | null> {
    if (typeof window === 'undefined') return null;
    if (this.partCache.has(assetName)) {
      return this.partCache.get(assetName) ?? null;
    }
    try {
      const loader = await this.getLoader();
      const url = `/models/env/${assetName}/${assetName}.gltf`;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const gltf: any = await new Promise((resolve, reject) => {
        loader.load(url, resolve, undefined, reject);
      });
      if (!gltf?.scene) return null;
      const root = gltf.scene;
      root.updateMatrixWorld(true);
      const parts: ExtractedMeshPart[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      root.traverse((obj: any) => {
        if (obj.isMesh && obj.geometry && obj.material) {
          parts.push({
            geometry: obj.geometry,
            material: obj.material,
            localMatrix: obj.matrixWorld.clone(),
          });
        }
      });
      if (parts.length === 0) return null;
      this.partCache.set(assetName, parts);
      return parts;
    } catch {
      return null;
    }
  }

  public async rebuild(terrain: UWorldTerrainMath, quality: GraphicsQuality, seed = 101): Promise<void> {
    const gen = ++this.buildGen;
    this.clear();
    if (typeof window === 'undefined') return;

    const THREE = this.THREE;
    const container = new THREE.Group();
    container.name = 'photogrammetry_env_props';

    const specs: Array<{ asset: string; castShadow: boolean; placements: PropPlacement[] }> = [
      {
        asset: 'concrete_road_barrier',
        castShadow: quality !== 'LOW',
        placements: [
          { x: -16.2, z: 3.5, yaw: Math.PI * 0.5, scale: 1.0 },
          { x: -16.2, z: -0.5, yaw: Math.PI * 0.5, scale: 1.0 },
          { x: -16.2, z: -4.5, yaw: Math.PI * 0.5, scale: 1.0 },
          { x: 16.2, z: 3.5, yaw: Math.PI * 0.5, scale: 1.0 },
          { x: 16.2, z: -0.5, yaw: Math.PI * 0.5, scale: 1.0 },
          { x: 16.2, z: -4.5, yaw: Math.PI * 0.5, scale: 1.0 },
          { x: -12.5, z: -18.5, yaw: 0.14, scale: 1.0 },
          { x: 13.5, z: -22.0, yaw: -0.22, scale: 1.0 },
        ],
      },
      {
        asset: 'old_military_crate',
        castShadow: quality !== 'LOW',
        placements: [
          { x: -5.4, z: 2.8, yaw: 0.18, scale: 1.15 },
          { x: 5.8, z: 3.1, yaw: -0.32, scale: 1.1 },
          { x: -10.8, z: 4.5, yaw: 1.48, scale: 1.2 },
          { x: 10.6, z: 4.2, yaw: -1.15, scale: 1.15 },
        ],
      },
      {
        asset: 'ammo_box',
        castShadow: quality !== 'LOW',
        placements: [
          { x: -2.0, z: 2.15, yaw: 0.42, scale: 1.0, yOffset: 0.92 },
          { x: 3.0, z: 2.22, yaw: -0.38, scale: 1.0, yOffset: 0.92 },
          { x: -7.5, z: 2.18, yaw: 0.25, scale: 1.0, yOffset: 0.92 },
          { x: -5.2, z: 2.8, yaw: 0.85, scale: 1.0, yOffset: 0.48 },
        ],
      },
      {
        asset: 'Barrel_01',
        castShadow: quality !== 'LOW',
        placements: [
          { x: -14.2, z: 6.2, yaw: 0.4, scale: 1.0 },
          { x: -13.3, z: 6.5, yaw: 2.1, scale: 1.0 },
          { x: 14.4, z: 5.8, yaw: 1.2, scale: 1.0 },
          { x: -11.8, z: -21.0, yaw: 0.7, scale: 1.0 },
          { x: 12.2, z: -25.5, yaw: 2.6, scale: 1.0 },
        ],
      },
    ];

    let rng = (seed * 1664525 + 1013904223) >>> 0 || 4242;
    const rand = () => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    };

    const boulderCount = quality === 'HIGH' ? 20 : quality === 'MEDIUM' ? 12 : 6;
    const boulderPlacements: PropPlacement[] = [];
    for (let i = 0; i < boulderCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (19 + Math.pow(rand(), 0.85) * 68);
      const z = 14 - rand() * 165;
      boulderPlacements.push({
        x,
        z,
        yaw: rand() * Math.PI * 2,
        scale: 0.8 + rand() * 1.5,
        yOffset: -0.18,
      });
    }
    specs.push({ asset: 'boulder_01', castShadow: false, placements: boulderPlacements });

    const shrubCount = quality === 'HIGH' ? 14 : quality === 'MEDIUM' ? 8 : 4;
    const shrubPlacements: PropPlacement[] = [];
    for (let i = 0; i < shrubCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (17.5 + Math.pow(rand(), 1.1) * 44);
      const z = 16 - rand() * 115;
      shrubPlacements.push({
        x,
        z,
        yaw: rand() * Math.PI * 2,
        scale: 0.9 + rand() * 1.05,
        yOffset: -0.05,
      });
    }
    specs.push({ asset: 'shrub_01', castShadow: false, placements: shrubPlacements });

    const dummy = new THREE.Object3D();
    const instMatrix = new THREE.Matrix4();

    await Promise.all(
      specs.map(async ({ asset, castShadow, placements }) => {
        if (placements.length === 0) return;
        const parts = await this.loadParts(asset);
        if (!parts || gen !== this.buildGen) return;

        for (const part of parts) {
          const imesh = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
          imesh.castShadow = castShadow;
          imesh.receiveShadow = true;
          imesh.frustumCulled = false;

          for (let i = 0; i < placements.length; i++) {
            const p = placements[i];
            const y = terrain.getHeight(p.x, p.z) + (p.yOffset ?? 0);
            dummy.position.set(p.x, y, p.z);
            dummy.rotation.set(0, p.yaw, 0);
            dummy.scale.setScalar(p.scale);
            dummy.updateMatrix();
            instMatrix.multiplyMatrices(dummy.matrix, part.localMatrix);
            imesh.setMatrixAt(i, instMatrix);
          }
          imesh.instanceMatrix.needsUpdate = true;
          container.add(imesh);
        }
      }),
    );

    if (gen !== this.buildGen) return;
    this.group = container;
    this.scene.add(container);
  }

  public clear(): void {
    if (this.group) {
      this.scene.remove(this.group);
      this.group = null;
    }
  }

  public dispose(): void {
    this.buildGen++;
    this.clear();
    this.partCache.clear();
    this.gltfLoaderPromise = null;
  }
}
