// ============================================================================
// LAYER 3A: InstancedFoliageSystem (Phase 10 — Biome Trees & Tactical Brush)
// Three instanced batches: trunks, canopies, and low brush.
// Biome-aware silhouettes with TSL vertex wind sway and material fallback.
// ============================================================================
import type { SimSnapshot } from '../core/types';
import type { UWorldTerrainMath } from '../core/UWorldTerrainMath';
import type { GraphicsQuality } from './WebGPURendererAdapter';

const DEG_TO_RAD = Math.PI / 180;

export class InstancedFoliageSystem {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly scene: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private trunkMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private canopyMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private bushMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uTime: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uWindX: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uWindZ: any = null;
  private elapsedS = 0;
  private buildGen = 0;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, scene: any) {
    this.THREE = THREE;
    this.scene = scene;
  }

  public async rebuild(
    terrain: UWorldTerrainMath,
    snapshot: SimSnapshot,
    quality: GraphicsQuality,
  ): Promise<void> {
    const gen = ++this.buildGen;
    this.disposeMeshes();

    const THREE = this.THREE;
    const isNordic =
      snapshot.sector.latDeg > 52 ||
      snapshot.sector.id === 'boreal_bog' ||
      snapshot.sector.id === 'alpine_ridge';
    const treeCount = quality === 'HIGH' ? 420 : quality === 'MEDIUM' ? 210 : 80;
    const bushCount = quality === 'HIGH' ? 360 : quality === 'MEDIUM' ? 160 : 50;

    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.28, 3.6, 7);
    trunkGeo.translate(0, 1.8, 0);
    const canopyGeo = isNordic
      ? new THREE.ConeGeometry(2.1, 6.8, 7)
      : new THREE.DodecahedronGeometry(2.35, 1);
    canopyGeo.translate(0, isNordic ? 5.6 : 4.5, 0);
    const bushGeo = new THREE.DodecahedronGeometry(0.85, 1);
    bushGeo.scale(1.25, 0.78, 1.25);
    bushGeo.translate(0, 0.45, 0);

    const trunkMat = new THREE.MeshStandardMaterial({
      color: isNordic ? 0x3b2d22 : 0x4a3d31,
      roughness: 0.92,
      metalness: 0,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let canopyMat: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let bushMat: any = null;
    // Reset uniforms so LOW quality or a failed node build cannot retain stale nodes.
    this.uTime = null;
    this.uWindX = null;
    this.uWindZ = null;

    if (THREE.MeshStandardNodeMaterial && quality !== 'LOW') {
      try {
        const TSL = await import('three/tsl');
        if (gen !== this.buildGen) {
          trunkGeo.dispose();
          canopyGeo.dispose();
          bushGeo.dispose();
          trunkMat.dispose();
          return;
        }

        const { positionLocal, positionWorld, uniform, sin, vec3, max } = TSL;
        const uTime = uniform(0);
        const uWindX = uniform(0.6);
        const uWindZ = uniform(0.2);
        this.uTime = uTime;
        this.uWindX = uWindX;
        this.uWindZ = uWindZ;

        const swayPhase = positionWorld.x.mul(0.09)
          .add(positionWorld.z.mul(0.08))
          .add(uTime.mul(1.85));
        const swayWave = sin(swayPhase).mul(0.55).add(0.45);

        canopyMat = new THREE.MeshStandardNodeMaterial({
          color: isNordic ? 0x2a3f2d : 0x3f5432,
          roughness: 0.86,
          metalness: 0.02,
        });
        const crownWeight = max(positionLocal.y.sub(2.2), 0).mul(0.065);
        canopyMat.positionNode = positionLocal.add(vec3(
          uWindX.mul(swayWave).mul(crownWeight),
          0,
          uWindZ.mul(swayWave).mul(crownWeight),
        ));

        bushMat = new THREE.MeshStandardNodeMaterial({
          color: isNordic ? 0x36472c : 0x4c5c34,
          roughness: 0.9,
          metalness: 0,
        });
        const bushWeight = max(positionLocal.y, 0).mul(0.085);
        bushMat.positionNode = positionLocal.add(vec3(
          uWindX.mul(swayWave).mul(bushWeight),
          0,
          uWindZ.mul(swayWave).mul(bushWeight),
        ));
      } catch {
        canopyMat?.dispose?.();
        bushMat?.dispose?.();
        canopyMat = null;
        bushMat = null;
        this.uTime = null;
        this.uWindX = null;
        this.uWindZ = null;
      }
    }

    if (gen !== this.buildGen) {
      trunkGeo.dispose();
      canopyGeo.dispose();
      bushGeo.dispose();
      trunkMat.dispose();
      canopyMat?.dispose?.();
      bushMat?.dispose?.();
      return;
    }

    if (!canopyMat) {
      canopyMat = new THREE.MeshStandardMaterial({
        color: isNordic ? 0x2a3f2d : 0x3f5432,
        roughness: 0.88,
        metalness: 0,
      });
    }
    if (!bushMat) {
      bushMat = new THREE.MeshStandardMaterial({
        color: isNordic ? 0x36472c : 0x4c5c34,
        roughness: 0.9,
        metalness: 0,
      });
    }

    const castShadows = quality !== 'LOW';
    const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const canopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);
    const bushMesh = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
    for (const mesh of [trunkMesh, canopyMesh, bushMesh]) {
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
    }
    trunkMesh.castShadow = castShadows;
    canopyMesh.castShadow = castShadows;
    bushMesh.castShadow = castShadows;

    // Deterministic xorshift scatter. Keep all foliage beyond |x| >= 30m:
    // the complete |x| < 28m, z [-835, 30] firing corridor stays unobstructed.
    let rngState = (snapshot.sector.seed * 2246822519 + 3266489917) >>> 0 || 9001;
    const rand = () => {
      rngState ^= rngState << 13;
      rngState ^= rngState >>> 17;
      rngState ^= rngState << 5;
      return (rngState >>> 8) / 0x01000000;
    };
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    let placedTrees = 0;
    let attempts = 0;
    while (placedTrees < treeCount && attempts < treeCount * 8) {
      attempts++;
      const side = rand() < 0.5 ? -1 : 1;
      // Canopy radius at maximum instance scale is ~3.6m; 36m leaves a clear margin beyond the 28m lane edge.
      const x = side * (36 + Math.pow(rand(), 0.78) * 170);
      const z = 55 - rand() * 880;
      const surface = terrain.getSurface(x, z);
      if (surface === 'range_pad' || surface === 'road') continue;

      const y = terrain.getHeight(x, z);
      const scaleXZ = 0.75 + rand() * 0.75;
      const scaleY = 0.8 + rand() * 0.85;
      dummy.position.set(x, y - 0.12, z);
      dummy.rotation.set((rand() - 0.5) * 0.06, rand() * Math.PI * 2, (rand() - 0.5) * 0.06);
      dummy.scale.set(scaleXZ, scaleY, scaleXZ);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(placedTrees, dummy.matrix);
      canopyMesh.setMatrixAt(placedTrees, dummy.matrix);
      const shade = 0.82 + rand() * 0.34;
      tint.setRGB(shade, shade * (0.95 + rand() * 0.1), shade * 0.88);
      canopyMesh.setColorAt(placedTrees, tint);
      placedTrees++;
    }
    trunkMesh.count = placedTrees;
    canopyMesh.count = placedTrees;
    trunkMesh.instanceMatrix.needsUpdate = true;
    canopyMesh.instanceMatrix.needsUpdate = true;
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;

    let placedBushes = 0;
    attempts = 0;
    while (placedBushes < bushCount && attempts < bushCount * 8) {
      attempts++;
      const side = rand() < 0.5 ? -1 : 1;
      // Brush radius is under 2m at maximum scale; keep it outside the same lane buffer.
      const x = side * (32 + Math.pow(rand(), 0.7) * 145);
      const z = 40 - rand() * 780;
      const surface = terrain.getSurface(x, z);
      if (surface === 'range_pad' || surface === 'road') continue;

      const y = terrain.getHeight(x, z);
      const scale = 0.6 + rand() * 1.1;
      dummy.position.set(x, y - 0.05, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(scale, scale * (0.75 + rand() * 0.45), scale);
      dummy.updateMatrix();
      bushMesh.setMatrixAt(placedBushes, dummy.matrix);
      const shade = 0.78 + rand() * 0.38;
      tint.setRGB(shade, shade * 0.96, shade * 0.82);
      bushMesh.setColorAt(placedBushes, tint);
      placedBushes++;
    }
    bushMesh.count = placedBushes;
    bushMesh.instanceMatrix.needsUpdate = true;
    if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true;

    this.scene.add(trunkMesh, canopyMesh, bushMesh);
    this.trunkMesh = trunkMesh;
    this.canopyMesh = canopyMesh;
    this.bushMesh = bushMesh;
  }

  public update(snapshot: SimSnapshot, dt: number): void {
    this.elapsedS += Math.max(0, dt);
    if (this.uTime) this.uTime.value = this.elapsedS;
    if (this.uWindX && this.uWindZ) {
      const windRad = (snapshot.weather.windDirectionDeg + 180) * DEG_TO_RAD;
      const windForce = Math.min(2.2, Math.max(0, snapshot.weather.windSpeedMps) * 0.12);
      this.uWindX.value = Math.sin(windRad) * windForce;
      this.uWindZ.value = -Math.cos(windRad) * windForce;
    }
  }

  private disposeMeshes(): void {
    for (const mesh of [this.trunkMesh, this.canopyMesh, this.bushMesh]) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      mesh.geometry?.dispose?.();
      mesh.material?.dispose?.();
    }
    this.trunkMesh = null;
    this.canopyMesh = null;
    this.bushMesh = null;
    this.uTime = null;
    this.uWindX = null;
    this.uWindZ = null;
  }

  public dispose(): void {
    this.buildGen++;
    this.disposeMeshes();
  }
}
