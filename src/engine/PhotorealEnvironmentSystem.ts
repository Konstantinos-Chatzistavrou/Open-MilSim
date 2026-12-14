// ============================================================================
// LAYER 3A: PhotorealEnvironmentSystem (Phase 2 — guarded Three.js r187)
// Standalone weather-driven world lighting, texel-stable shadows, instanced grass,
// and live wet-surface response. All optional TSL paths fail closed.
// ============================================================================
import type { SimSnapshot } from '../core/types';
import type { UWorldTerrainMath } from '../core/UWorldTerrainMath';
import type { GraphicsQuality } from './WebGPURendererAdapter';

const DEG_TO_RAD = Math.PI / 180;

type WetMaterial = { mat: any; baseRoughness: number; baseColorHex: number };

export class PhotorealEnvironmentSystem {
  private readonly THREE: any;
  private readonly scene: any;
  private grassMesh: any = null;
  private uTime: any = null;
  private uWindX: any = null;
  private uWindZ: any = null;
  private wetMaterials: WetMaterial[] = [];
  private quality: GraphicsQuality;
  private elapsedS = 0;
  private grassBuildId = 0;

  constructor(THREE: any, scene: any, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.scene = scene;
    this.quality = quality;
  }

  public configureSunShadows(sunLight: any, quality: GraphicsQuality): void {
    this.quality = quality;
    if (!sunLight) return;
    const enabled = quality !== 'LOW';
    sunLight.castShadow = enabled;
    if (!enabled || !sunLight.shadow) return;

    const mapSize = quality === 'HIGH' ? 2048 : 1024;
    const halfExtent = quality === 'HIGH' ? 58 : 42;
    sunLight.shadow.mapSize.set?.(mapSize, mapSize);
    sunLight.shadow.mapSize.width = mapSize;
    sunLight.shadow.mapSize.height = mapSize;
    sunLight.shadow.bias = -0.00045;
    sunLight.shadow.normalBias = 0.035;
    const cam = sunLight.shadow.camera;
    if (cam) {
      cam.left = -halfExtent;
      cam.right = halfExtent;
      cam.top = halfExtent;
      cam.bottom = -halfExtent;
      cam.near = 1;
      cam.far = 260;
      cam.updateProjectionMatrix?.();
    }
  }

  public registerWettableMaterial(mat: any): void {
    if (!mat?.color || typeof mat.roughness !== 'number') return;
    if (this.wetMaterials.some((entry) => entry.mat === mat)) return;
    this.wetMaterials.push({
      mat,
      baseRoughness: mat.roughness,
      baseColorHex: mat.color.getHex(),
    });
  }

  /** Drop references to materials from the previous world before a rebuild. */
  public clearWettableMaterials(): void {
    this.wetMaterials = [];
  }

  public async rebuildGrass(terrain: UWorldTerrainMath, quality: GraphicsQuality, seed = 101): Promise<void> {
    const buildId = ++this.grassBuildId;
    this.disposeGrass();
    this.quality = quality;
    if (quality === 'LOW') return;

    const THREE = this.THREE;
    const count = quality === 'HIGH' ? 26000 : 12000;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -0.038, 0, 0, 0.038, 0, 0,
      -0.024, 0.24, 0.015, 0.024, 0.24, 0.015,
      0, 0.52, 0.055,
    ]), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([
      0.16, 0.22, 0.10, 0.16, 0.22, 0.10,
      0.34, 0.44, 0.19, 0.34, 0.44, 0.19,
      0.56, 0.66, 0.30,
    ]), 3));
    geo.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
    geo.computeVertexNormals();

    let mat: any = null;
    if (THREE.MeshStandardNodeMaterial) {
      try {
        const TSL = await import('three/tsl');
        const { positionLocal, positionWorld, uniform, sin, vec3, float } = TSL;
        const uTime = uniform(0);
        const uWindX = uniform(0.8);
        const uWindZ = uniform(0.3);
        const tipWeight = positionLocal.y.mul(positionLocal.y).mul(2.8);
        const phase = positionWorld.x.mul(0.18)
          .add(positionWorld.z.mul(0.14)).add(uTime.mul(2.6));
        const sway = sin(phase).mul(0.55).add(0.65);
        mat = new THREE.MeshStandardNodeMaterial({
          vertexColors: true, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide,
        });
        mat.positionNode = positionLocal.add(vec3(
          uWindX.mul(sway).mul(tipWeight),
          tipWeight.mul(float(-0.08)),
          uWindZ.mul(sway).mul(tipWeight),
        ));
        if (buildId === this.grassBuildId) {
          this.uTime = uTime;
          this.uWindX = uWindX;
          this.uWindZ = uWindZ;
        }
      } catch {
        mat = null;
      }
    }
    if (buildId !== this.grassBuildId) {
      geo.dispose?.();
      mat?.dispose?.();
      return;
    }
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.DoubleSide,
      });
      this.uTime = this.uWindX = this.uWindZ = null;
    }

    const instanced = new THREE.InstancedMesh(geo, mat, count);
    instanced.receiveShadow = true;
    instanced.castShadow = false;
    instanced.frustumCulled = false;

    let state = (seed * 2654435761) >>> 0 || 1337;
    const rand = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 8) / 0x01000000;
    };
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let placed = 0;
    for (let attempt = 0; placed < count && attempt < count * 4; attempt++) {
      const radius = Math.pow(rand(), 0.72) * 165;
      const theta = rand() * Math.PI * 2;
      const x = Math.cos(theta) * radius;
      const z = Math.sin(theta) * radius - 45;
      const surface = terrain.getSurface(x, z);
      if (surface !== 'grass' && surface !== 'mud') continue;
      dummy.position.set(x, terrain.getHeight(x, z) - 0.02, z);
      dummy.rotation.set((rand() - 0.5) * 0.22, rand() * Math.PI * 2, (rand() - 0.5) * 0.22);
      const h = 0.65 + rand() * 0.95;
      const w = 0.8 + rand() * 0.55;
      dummy.scale.set(w, h, w);
      dummy.updateMatrix();
      instanced.setMatrixAt(placed, dummy.matrix);
      const tint = rand();
      color.setRGB(0.78 + tint * 0.34, 0.82 + (1 - tint) * 0.22, 0.65 + tint * 0.16);
      instanced.setColorAt(placed, color);
      placed++;
    }
    if (buildId !== this.grassBuildId) {
      geo.dispose?.();
      mat.dispose?.();
      return;
    }
    instanced.count = placed;
    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
    this.scene.add(instanced);
    this.grassMesh = instanced;
  }

  public update(snapshot: SimSnapshot, dt: number, sunLight: any, hemiLight: any): void {
    this.elapsedS += Math.max(0, dt);
    const weather = snapshot.weather;
    if (this.uTime) this.uTime.value = this.elapsedS;
    if (this.uWindX && this.uWindZ) {
      const windRad = (weather.windDirectionDeg + 180) * DEG_TO_RAD;
      const force = Math.min(1.8, weather.windSpeedMps * 0.095);
      this.uWindX.value = Math.sin(windRad) * force;
      this.uWindZ.value = -Math.cos(windRad) * force;
    }

    if (sunLight) {
      const elevation = Math.max(6, weather.sunElevationDeg) * DEG_TO_RAD;
      const azimuth = weather.sunAzimuthDeg * DEG_TO_RAD;
      const distance = 120;
      const dirX = Math.cos(elevation) * Math.sin(azimuth);
      const dirY = Math.sin(elevation);
      const dirZ = -Math.cos(elevation) * Math.cos(azimuth);

      // Snap the light target to the shadow camera's world-space texel footprint.
      const shadow = sunLight.shadow;
      const cam = shadow?.camera;
      const mapWidth = Math.max(1, shadow?.mapSize?.width || 1024);
      const mapHeight = Math.max(1, shadow?.mapSize?.height || 1024);
      const texelX = cam ? Math.abs((cam.right - cam.left) / mapWidth) : 1;
      const texelZ = cam ? Math.abs((cam.top - cam.bottom) / mapHeight) : 1;
      const px = snapshot.player.position.x;
      const pz = snapshot.player.position.z;
      const snapX = Math.round(px / Math.max(texelX, 1e-4)) * Math.max(texelX, 1e-4);
      const snapZ = Math.round(pz / Math.max(texelZ, 1e-4)) * Math.max(texelZ, 1e-4);
      const snapY = snapshot.player.position.y;

      sunLight.position.set(snapX + dirX * distance, snapY + dirY * distance, snapZ + dirZ * distance);
      if (sunLight.target) {
        sunLight.target.position.set(snapX, snapY, snapZ);
        sunLight.target.updateMatrixWorld?.(true);
      }

      const lowSun = Math.max(0, Math.min(1, (22 - weather.sunElevationDeg) / 18));
      const cloudAtten = 1 - weather.cloudCover * 0.52;
      const lightning = weather.lightningFlash01 * 2.2;
      sunLight.intensity = Math.max(0.25, 2.85 * cloudAtten * (1 - lowSun * 0.35)) + lightning;
      sunLight.color?.setRGB(1, 0.97 - lowSun * 0.24, 0.92 - lowSun * 0.46);
    }
    if (hemiLight) {
      hemiLight.intensity = 0.65 * (1 - weather.cloudCover * 0.3) + weather.lightningFlash01 * 0.9;
    }

    const wet = Math.max(0, Math.min(1, weather.wetness01));
    const ice = Math.max(0, Math.min(1, weather.ice01));
    const gloss = Math.max(wet, ice);
    for (const entry of this.wetMaterials) {
      entry.mat.roughness = Math.max(0.12, entry.baseRoughness * (1 - gloss * 0.68));
      entry.mat.color.setHex(entry.baseColorHex).multiplyScalar(1 - wet * 0.28);
    }
  }

  public disposeGrass(): void {
    ++this.grassBuildId;
    if (!this.grassMesh) return;
    this.scene.remove(this.grassMesh);
    this.grassMesh.geometry?.dispose?.();
    this.grassMesh.material?.dispose?.();
    this.grassMesh = null;
    this.uTime = this.uWindX = this.uWindZ = null;
  }

  public dispose(): void {
    this.disposeGrass();
    this.clearWettableMaterials();
  }
}
