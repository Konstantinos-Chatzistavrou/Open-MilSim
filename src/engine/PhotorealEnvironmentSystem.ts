// ============================================================================
// LAYER 3A: PhotorealEnvironmentSystem (Phase 2 — guarded Three.js r187)
// Standalone weather-driven world lighting, texel-stable shadows, instanced grass,
// and live wet-surface response. All optional TSL paths fail closed.
// ============================================================================
import type { SimSnapshot } from '../core/types';
import type { UWorldTerrainMath } from '../core/UWorldTerrainMath';
import type { GraphicsQuality } from './WebGPURendererAdapter';
import { getGoldenLineNoiseTextures } from './GoldenLineNoise';
import { createBladeGrassMaterial } from './GoldenLineMaterials';

const DEG_TO_RAD = Math.PI / 180;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private scratchTarget: any = null;
  private shadowFrameCounter = 0;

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
    const halfExtent = quality === 'HIGH' ? 68 : 48;
    sunLight.shadow.mapSize.set?.(mapSize, mapSize);
    sunLight.shadow.mapSize.width = mapSize;
    sunLight.shadow.mapSize.height = mapSize;
    sunLight.shadow.bias = -0.00035;
    sunLight.shadow.normalBias = 0.030;
    if ('autoUpdate' in sunLight.shadow) {
      sunLight.shadow.autoUpdate = false;
      sunLight.shadow.needsUpdate = true;
    }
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
    this.disposeGrass();
    const buildId = ++this.grassBuildId;
    this.quality = quality;
    if (quality === 'LOW') return;

    const THREE = this.THREE;
    // Each instance is a lean 3-blade crossed volumetric meadow tuft (~65% fewer triangles, identical fullness)
    const count = quality === 'HIGH' ? 7500 : 4200;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    const addBlade = (
      offsetX: number,
      offsetZ: number,
      angleRad: number,
      width: number,
      height: number,
      lean: number,
      dryMix: number,
    ) => {
      const baseIdx = positions.length / 3;
      const ca = Math.cos(angleRad);
      const sa = Math.sin(angleRad);
      const px = (lx: number, lz: number) => offsetX + lx * ca - lz * sa;
      const pz = (lx: number, lz: number) => offsetZ + lx * sa + lz * ca;

      const w0 = width * 0.52;
      const w1 = width * 0.28;
      const h1 = height * 0.48;
      const l1 = lean * 0.38;

      positions.push(
        px(-w0, 0), 0, pz(-w0, 0),
        px(w0, 0), 0, pz(w0, 0),
        px(-w1, l1), h1, pz(-w1, l1),
        px(w1, l1), h1, pz(w1, l1),
        px(0, lean), height, pz(0, lean),
      );

      // Deep organic soil-shadowed roots -> Mediterranean olive/sage mid -> muted sun-cured tips
      const r0 = 0.06 + dryMix * 0.03;
      const g0 = 0.07 + dryMix * 0.01;
      const b0 = 0.03;
      const r1 = 0.16 + dryMix * 0.08;
      const g1 = 0.20 + dryMix * 0.02;
      const b1 = 0.08 + dryMix * 0.01;
      const r2 = 0.31 + dryMix * 0.12;
      const g2 = 0.33 + dryMix * 0.05;
      const b2 = 0.14 + dryMix * 0.04;

      colors.push(
        r0, g0, b0, r0, g0, b0,
        r1, g1, b1, r1, g1, b1,
        r2, g2, b2,
      );

      indices.push(
        baseIdx + 0, baseIdx + 1, baseIdx + 2,
        baseIdx + 1, baseIdx + 3, baseIdx + 2,
        baseIdx + 2, baseIdx + 3, baseIdx + 4,
      );
    };

    // 3 crossing arched blades forming a lush volumetric meadow tuft (9 triangles total)
    addBlade(0.0, 0.0, 0.0, 0.09, 0.56, 0.16, 0.18);
    addBlade(0.06, -0.05, 2.09, 0.085, 0.48, 0.15, 0.46);
    addBlade(-0.06, 0.06, 4.19, 0.088, 0.60, 0.19, 0.62);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    let mat: any = null;
    if (THREE.MeshStandardNodeMaterial) {
      try {
        const TSL = await import('three/tsl');
        const { positionLocal, positionWorld, uniform, sin, vec2, vec3, float, texture, clamp, dot } = TSL;
        const uTime = uniform(0);
        const uWindX = uniform(0.8);
        const uWindZ = uniform(0.3);
        const glNoise = getGoldenLineNoiseTextures(THREE);
        const noiseTex = texture(glNoise.noise);

        // Golden Line multi-scale rolling gust field (128m + 32m scrolling noise + swell wave)
        const windVec = vec2(uWindX, uWindZ);
        const drift = windVec.mul(uTime);
        const gustA = noiseTex.sample(positionWorld.xz.sub(drift.mul(4.5)).div(128.0)).g;
        const gustB = noiseTex.sample(positionWorld.xz.sub(drift.mul(6.8)).div(32.0).add(vec2(0.37, 0.61))).g;
        const gust = clamp(gustA.mul(0.72).add(gustB.mul(0.28)).sub(0.30).mul(2.4), 0.0, 1.0);
        const swell = sin(dot(positionWorld.xz, windVec).mul(0.38).sub(uTime.mul(2.6))).mul(0.24).add(0.76);
        const heightFrac = clamp(positionLocal.y.div(0.62), 0.0, 1.0);
        const tipWeight = heightFrac.mul(heightFrac).mul(0.42);
        const bend = gust.mul(0.85).add(0.25).mul(swell);

        // Golden Line BladeMaterial: skips PBR specular & PMREM lookups, adds shadowed backlit
        // transmission, golden rim along tips, height-based self-shade, and analytic sky fill.
        mat = createBladeGrassMaterial(
          THREE,
          TSL,
          {
            transmit: vec3(0.46, 0.42, 0.18).mul(heightFrac.mul(0.75).add(0.25)),
            wrap: 0.24,
            rim: vec3(0.28, 0.22, 0.09).mul(heightFrac.mul(heightFrac)),
            depth: heightFrac.mul(0.74).add(0.26),
            sky: vec3(0.08, 0.10, 0.13),
            fill: float(0.68),
          },
          {
            vertexColors: true,
            roughness: 0.88,
            metalness: 0.0,
            side: THREE.DoubleSide,
          },
        );
        mat.positionNode = positionLocal.add(vec3(
          uWindX.mul(bend).mul(tipWeight),
          tipWeight.mul(bend).mul(float(-0.18)),
          uWindZ.mul(bend).mul(tipWeight),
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
        vertexColors: true, roughness: 0.86, metalness: 0, side: THREE.DoubleSide,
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
    const nearBudget = Math.floor(count * 0.48);
    for (let attempt = 0; placed < count && attempt < count * 5; attempt++) {
      let x: number;
      let z: number;
      if (placed < nearBudget) {
        // Dense hero grass lining the firing lane shoulders, berms, and vehicle apron
        const side = rand() < 0.5 ? -1 : 1;
        x = side * (16.2 + Math.pow(rand(), 1.35) * 44);
        z = 22 - Math.pow(rand(), 0.9) * 145;
      } else {
        const radius = Math.pow(rand(), 0.68) * 155;
        const theta = rand() * Math.PI * 2;
        x = Math.cos(theta) * radius;
        z = Math.sin(theta) * radius - 52;
      }
      const surface = terrain.getSurface(x, z);
      if (surface === 'range_pad' || surface === 'rock') continue;
      // Keep center firing corridor clear except sparse tufts right along edges
      if (Math.abs(x) < 16.0 && z < 16 && z > -118) continue;
      dummy.position.set(x, terrain.getHeight(x, z) - 0.03, z);
      dummy.rotation.set((rand() - 0.5) * 0.16, rand() * Math.PI * 2, (rand() - 0.5) * 0.16);
      const h = 0.72 + rand() * 1.15;
      const w = 0.95 + rand() * 0.85;
      dummy.scale.set(w, h, w);
      dummy.updateMatrix();
      instanced.setMatrixAt(placed, dummy.matrix);
      const dry = rand();
      color.setRGB(0.82 + dry * 0.30, 0.84 + (1 - dry) * 0.18, 0.72 + dry * 0.14);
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

      // Stabilize in shadow-camera space: snap the player's projected X/Y to
      // the actual shadow texel pitch, then transform that point back to world.
      const shadow = sunLight.shadow;
      const cam = shadow?.camera;
      const mapWidth = Math.max(1, shadow?.mapSize?.width || 1024);
      const mapHeight = Math.max(1, shadow?.mapSize?.height || 1024);
      const texelX = cam ? Math.abs((cam.right - cam.left) / mapWidth) : 1;
      const texelY = cam ? Math.abs((cam.top - cam.bottom) / mapHeight) : 1;
      const playerPos = snapshot.player.position;
      if (!this.scratchTarget) this.scratchTarget = new this.THREE.Vector3();
      const target = this.scratchTarget.set(playerPos.x, playerPos.y, playerPos.z);
      sunLight.position.set(playerPos.x + dirX * distance, playerPos.y + dirY * distance, playerPos.z + dirZ * distance);
      if (sunLight.target) {
        sunLight.target.position.copy(target);
        sunLight.target.updateMatrixWorld?.(true);
      }
      if (cam?.position && cam?.matrixWorld && cam?.matrixWorldInverse) {
        cam.position.copy(sunLight.position);
        cam.lookAt(sunLight.target?.position ?? target);
        cam.updateMatrixWorld?.(true);
        cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
        target.applyMatrix4(cam.matrixWorldInverse);
        target.x = Math.round(target.x / Math.max(texelX, 1e-5)) * Math.max(texelX, 1e-5);
        target.y = Math.round(target.y / Math.max(texelY, 1e-5)) * Math.max(texelY, 1e-5);
        target.applyMatrix4(cam.matrixWorld);
        sunLight.target?.position.copy(target);
        sunLight.position.set(target.x + dirX * distance, target.y + dirY * distance, target.z + dirZ * distance);
        sunLight.target?.updateMatrixWorld?.(true);
      }
      // Update directional shadow map every 2nd frame on MEDIUM (halves shadow-pass GPU cost!)
      this.shadowFrameCounter = (this.shadowFrameCounter + 1) & 1;
      if (shadow && 'needsUpdate' in shadow && (this.quality === 'HIGH' || this.shadowFrameCounter === 0)) {
        shadow.needsUpdate = true;
      }

      const lowSun = Math.max(0, Math.min(1, (26 - weather.sunElevationDeg) / 22));
      const nightDim = Math.max(0, Math.min(1, (weather.sunElevationDeg + 3) / 7));
      const cloudAtten = 1 - weather.cloudCover * 0.48;
      const lightning = weather.lightningFlash01 * 2.2;
      sunLight.intensity = Math.max(0.24, (3.85 * nightDim + 0.25) * cloudAtten * (1 - lowSun * 0.16)) + lightning;
      sunLight.color?.setRGB(
        0.52 + nightDim * 0.48,
        0.58 + nightDim * (0.37 - lowSun * 0.28),
        0.78 + nightDim * (0.10 - lowSun * 0.56),
      );
    }
    if (hemiLight) {
      const lowSun = Math.max(0, Math.min(1, (22 - weather.sunElevationDeg) / 20));
      const nightDim = Math.max(0, Math.min(1, (weather.sunElevationDeg + 4) / 10));
      hemiLight.intensity = (0.36 + 0.28 * nightDim) * (1 - weather.cloudCover * 0.22) + weather.lightningFlash01 * 0.9;
      hemiLight.color?.setRGB(
        0.24 + nightDim * (0.44 + lowSun * 0.08),
        0.31 + nightDim * (0.43 - lowSun * 0.08),
        0.52 + nightDim * (0.32 - lowSun * 0.05),
      );
      hemiLight.groundColor?.setRGB(
        0.09 + nightDim * (0.28 + lowSun * 0.14),
        0.09 + nightDim * (0.22 + lowSun * 0.03),
        0.13 + nightDim * (0.14 - lowSun * 0.05),
      );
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
    if (!this.grassMesh) {
      this.uTime = this.uWindX = this.uWindZ = null;
      return;
    }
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
