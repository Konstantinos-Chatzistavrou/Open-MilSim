// ============================================================================
// LAYER 3A: VolumetricAtmosphereSystem (Phase 8 — Ground Mist & Sun Scattering)
// Standalone WebGPU r187 volumetric air-depth module for ProvingGroundScene:
//   1. Wind-drifting low-altitude valley mist banks (InstancedMesh + TSL)
//   2. Forward-scattered Mie golden-hour / lightning illumination
//   3. Humidity, dew-point & storm-driven optical density
// ============================================================================

import type { SimSnapshot } from '../core/types';
import type { UWorldTerrainMath } from '../core/UWorldTerrainMath';
import type { GraphicsQuality } from './WebGPURendererAdapter';

const DEG_TO_RAD = Math.PI / 180;

interface MistBank {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  rotY: number;
  phase: number;
  driftMult: number;
}

export class VolumetricAtmosphereSystem {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private scene: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private mistMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uTime: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uDensity: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uSunColor: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uAmbientColor: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uSunDirection: any = null;

  private banks: MistBank[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private dummy: any;
  private quality: GraphicsQuality = 'MEDIUM';
  private elapsedS = 0;
  private buildGen = 0;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, scene: any, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.scene = scene;
    this.quality = quality;
    this.dummy = new THREE.Object3D();
  }

  public async rebuild(
    terrain: UWorldTerrainMath,
    quality: GraphicsQuality,
    seed = 101,
  ): Promise<void> {
    const gen = ++this.buildGen;
    this.disposeMist();
    this.quality = quality;
    if (quality === 'LOW') return;

    const THREE = this.THREE;
    const count = quality === 'HIGH' ? 72 : 36;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let mat: any = null;

    if (THREE?.MeshBasicNodeMaterial) {
      try {
        const TSL = await import('three/tsl');
        if (gen !== this.buildGen) return;

        const {
          uv,
          uniform,
          float,
          vec2,
          vec3,
          sin,
          cos,
          dot,
          mix,
          clamp,
          smoothstep,
          cameraPosition,
          positionWorld,
          normalize,
        } = TSL;

        this.uTime = uniform(0);
        this.uDensity = uniform(0.25);
        this.uSunColor = uniform(new THREE.Color(0xfff1d6));
        this.uAmbientColor = uniform(new THREE.Color(0x8fa4b8));
        this.uSunDirection = uniform(new THREE.Vector3(0, 1, 0));

        const st = uv();
        const centered = st.sub(vec2(0.5, 0.5));
        const radialDist = dot(centered, centered).sqrt();

        // Soft elliptical cloud-bank falloff (ascending smoothstep edges only)
        const radialMask = float(1.0).sub(smoothstep(0.12, 0.5, radialDist));
        const bottomFade = smoothstep(0.0, 0.28, st.y);
        const topFade = float(1.0).sub(smoothstep(0.62, 1.0, st.y));

        // Subtle internal billowing wisp noise
        const wispA = sin(st.x.mul(7.0).add(this.uTime.mul(0.22)))
          .mul(cos(st.y.mul(5.0).sub(this.uTime.mul(0.14))));
        const wispB = sin(st.x.mul(13.0).sub(st.y.mul(9.0)).add(this.uTime.mul(0.31))).mul(0.45);
        const wisp = clamp(wispA.add(wispB).mul(0.25).add(0.72), 0.25, 1.0);

        const viewToCamera = normalize(cameraPosition.sub(positionWorld));
        const miePhase = clamp(dot(viewToCamera, this.uSunDirection), 0.0, 1.0).pow(10.0);
        const scatter = miePhase.mul(0.42);

        const alpha = clamp(
          radialMask.mul(bottomFade).mul(topFade).mul(wisp)
            .mul(this.uDensity).mul(float(0.26).add(scatter)),
          0.0,
          0.32,
        );

        // Top of mist catches warm sun scatter; base stays cool ambient.
        const col = mix(this.uAmbientColor, this.uSunColor, smoothstep(0.25, 0.85, st.y).mul(0.65));
        const scatteredColor = mix(col, this.uSunColor, scatter);

        mat = new THREE.MeshBasicNodeMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        mat.colorNode = vec3(scatteredColor);
        mat.opacityNode = alpha;
      } catch {
        mat?.dispose?.();
        mat = null;
        this.uTime = this.uDensity = this.uSunColor = this.uAmbientColor = this.uSunDirection = null;
      }
    }

    if (gen !== this.buildGen) {
      mat?.dispose?.();
      return;
    }

    // Safe fallback if TSL is unavailable.
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color: 0xb8c8d8,
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    }

    const geo = new THREE.PlaneGeometry(1, 1);
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;

    // Deterministic seeded placement across the proving ground & downrange valleys.
    let rngState = (seed * 1664525 + 1013904223) >>> 0 || 42;
    const rand = () => {
      rngState ^= (rngState << 13) >>> 0;
      rngState ^= rngState >>> 17;
      rngState ^= (rngState << 5) >>> 0;
      return (rngState & 0x00ffffff) / 0x01000000;
    };

    this.banks = [];
    for (let i = 0; i < count; i++) {
      const x = (rand() - 0.5) * 340;
      const z = 40 - rand() * 760;
      const y = terrain.getHeight(x, z);
      const scaleX = 28 + rand() * 52;
      const scaleY = 7 + rand() * 14;
      const bank: MistBank = {
        x,
        y: y + scaleY * 0.32,
        z,
        scaleX,
        scaleY,
        rotY: rand() * Math.PI * 2,
        phase: rand() * Math.PI * 2,
        driftMult: 0.6 + rand() * 0.8,
      };
      this.banks.push(bank);

      this.dummy.position.set(bank.x, bank.y, bank.z);
      this.dummy.rotation.set(0, bank.rotY, 0);
      this.dummy.scale.set(bank.scaleX, bank.scaleY, 1);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (gen !== this.buildGen) {
      geo.dispose?.();
      mat.dispose?.();
      this.banks = [];
      return;
    }
    this.scene.add(mesh);
    this.mistMesh = mesh;
  }

  public update(snapshot: SimSnapshot, dt: number): void {
    if (!this.mistMesh || this.banks.length === 0 || this.quality === 'LOW') return;

    this.elapsedS += Math.max(0, dt);
    const { weather, player } = snapshot;

    // Humidity, near-surface dew, rain and existing fog all contribute to optical depth.
    const humidFactor = Math.max(0, (weather.humidity01 - 0.52) / 0.48);
    const rainFactor = Math.min(1, weather.rainMmPerHr / 12);
    const fogFactor = Math.min(1, weather.fogDensity * 180);
    const dewBoost = weather.dewCondensing ? 0.35 : 0;
    const density = Math.max(0.08, Math.min(1.0,
      humidFactor * 0.42 + rainFactor * 0.34 + fogFactor * 0.24 + dewBoost));

    if (this.uTime) this.uTime.value = this.elapsedS;
    if (this.uDensity) this.uDensity.value = density;

    // Sun direction in world space, matching PhotorealEnvironmentSystem.
    const elevation = weather.sunElevationDeg * DEG_TO_RAD;
    const azimuth = weather.sunAzimuthDeg * DEG_TO_RAD;
    if (this.uSunDirection?.value?.set) {
      this.uSunDirection.value.set(
        Math.cos(elevation) * Math.sin(azimuth),
        Math.sin(elevation),
        -Math.cos(elevation) * Math.cos(azimuth),
      ).normalize();
    }

    // Golden-hour warmth, cloud attenuation and cool blue-white lightning response.
    const golden = Math.max(0, Math.min(1, (22 - weather.sunElevationDeg) / 18));
    const night = Math.max(0, Math.min(1, (4 - weather.sunElevationDeg) / 10));
    const storm = Math.min(1, weather.cloudCover * 0.65);
    const flash = Math.max(0, Math.min(1, weather.lightningFlash01));
    if (this.uSunColor) {
      const sr = Math.min(1, (0.98 + golden * 0.02) * (1 - storm * 0.35) * (1 - night * 0.82) + flash * 0.72);
      const sg = Math.min(1, (0.94 - golden * 0.30) * (1 - storm * 0.32) * (1 - night * 0.80) + flash * 0.82);
      const sb = Math.min(1, (0.86 - golden * 0.50) * (1 - storm * 0.25) * (1 - night * 0.72) + flash);
      this.uSunColor.value.setRGB(sr, sg, sb);
    }
    if (this.uAmbientColor) {
      const ar = Math.min(1, (0.56 + golden * 0.14) * (1 - storm * 0.3) * (1 - night * 0.85) + flash * 0.8);
      const ag = Math.min(1, (0.64 - golden * 0.06) * (1 - storm * 0.28) * (1 - night * 0.82) + flash * 0.9);
      const ab = Math.min(1, (0.74 - golden * 0.22) * (1 - storm * 0.22) * (1 - night * 0.75) + flash);
      this.uAmbientColor.value.setRGB(ar, ag, ab);
    }

    // Wind advection + gentle Y-axis billboarding toward player.
    const windRad = (weather.windDirectionDeg + 180) * DEG_TO_RAD;
    const windForce = Math.max(0.6, weather.windSpeedMps * 0.45);
    const wx = Math.sin(windRad) * windForce;
    const wz = -Math.cos(windRad) * windForce;
    const px = player.position.x;
    const pz = player.position.z;

    for (let i = 0; i < this.banks.length; i++) {
      const b = this.banks[i];
      b.x += wx * b.driftMult * dt;
      b.z += wz * b.driftMult * dt;

      if (b.x > 180) b.x -= 360;
      else if (b.x < -180) b.x += 360;
      if (b.z > 60) b.z -= 780;
      else if (b.z < -720) b.z += 780;

      const yawToPlayer = Math.atan2(px - b.x, pz - b.z);
      const bobY = Math.sin(this.elapsedS * 0.28 + b.phase) * 0.45;

      this.dummy.position.set(b.x, b.y + bobY, b.z);
      this.dummy.rotation.set(0, yawToPlayer, 0);
      this.dummy.scale.set(b.scaleX, b.scaleY, 1);
      this.dummy.updateMatrix();
      this.mistMesh.setMatrixAt(i, this.dummy.matrix);
    }

    this.mistMesh.instanceMatrix.needsUpdate = true;
  }

  public disposeMist(): void {
    if (this.mistMesh) {
      this.scene.remove(this.mistMesh);
      this.mistMesh.geometry?.dispose?.();
      this.mistMesh.material?.dispose?.();
      this.mistMesh = null;
    }
    this.banks = [];
    this.uTime = this.uDensity = this.uSunColor = this.uAmbientColor = this.uSunDirection = null;
  }

  public dispose(): void {
    this.buildGen++;
    this.disposeMist();
  }
}
