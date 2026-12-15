// ============================================================================
// LAYER 3A: VehicleSurfaceFXSystem (Phase 11 — Tire Spray, Dust & Headlights)
// Standalone WebGPU r187 vehicle visual effects module for ProvingGroundScene.
// Reads SimSnapshot.vehicles + weather with preallocated plume storage.
// ============================================================================

import type { SimSnapshot } from '../core/types';
import type { GraphicsQuality } from './WebGPURendererAdapter';

interface WheelPlume {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  r: number;
  g: number;
  b: number;
}

interface VehicleHeadlightRig {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  group: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  beamMat: any;
}

export class VehicleSurfaceFXSystem {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private scene: any;

  private readonly maxPlumes = 180;
  private plumes: WheelPlume[] = [];
  private plumeCursor = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private plumeMesh: any = null;

  private headlightRigs = new Map<string, VehicleHeadlightRig>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private beamGeo: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private sharedBeamMat: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uBeamOpacity: any = null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private dummy: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private scratchColor: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private zeroMatrix: any;

  private quality: GraphicsQuality = 'MEDIUM';
  private emitAccumS = 0;
  private initGen = 0;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, scene: any, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.scene = scene;
    this.quality = quality;
    this.dummy = new THREE.Object3D();
    this.scratchColor = new THREE.Color();
    this.zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

    for (let i = 0; i < this.maxPlumes; i++) {
      this.plumes.push({
        active: false,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        age: 0, maxAge: 0.8,
        startScale: 0.25, endScale: 1.4,
        r: 0.65, g: 0.6, b: 0.5,
      });
    }

    this.initPlumePool();
    void this.initHeadlightResources();
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    if (this.plumeMesh) {
      this.plumeMesh.visible = quality !== 'LOW';
    }
    if (quality === 'LOW') {
      for (const rig of this.headlightRigs.values()) {
        rig.group.visible = false;
      }
    }
  }

  private initPlumePool(): void {
    const THREE = this.THREE;
    const geo = new THREE.IcosahedronGeometry(0.42, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });

    this.plumeMesh = new THREE.InstancedMesh(geo, mat, this.maxPlumes);
    this.plumeMesh.frustumCulled = false;
    this.plumeMesh.castShadow = false;
    this.plumeMesh.receiveShadow = true;

    for (let i = 0; i < this.maxPlumes; i++) {
      this.plumeMesh.setMatrixAt(i, this.zeroMatrix);
      this.plumeMesh.setColorAt(i, this.scratchColor.setRGB(0.6, 0.55, 0.48));
    }
    this.plumeMesh.instanceMatrix.needsUpdate = true;
    if (this.plumeMesh.instanceColor) this.plumeMesh.instanceColor.needsUpdate = true;

    this.scene.add(this.plumeMesh);
  }

  private async initHeadlightResources(): Promise<void> {
    const gen = ++this.initGen;
    const THREE = this.THREE;

    // Cone apex at the lamp, extending forward along vehicle -Z.
    const geo = new THREE.ConeGeometry(2.2, 14.0, 12, 1, true);
    geo.translate(0, -7.0, 0);
    geo.rotateX(Math.PI * 0.5);
    this.beamGeo = geo;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let mat: any = null;
    if (THREE?.MeshBasicNodeMaterial) {
      try {
        const TSL = await import('three/tsl');
        if (gen !== this.initGen) {
          geo.dispose();
          return;
        }

        const { uv, uniform, vec3, smoothstep, clamp } = TSL;
        this.uBeamOpacity = uniform(0.0);

        // Soft longitudinal fade from lamp (uv.y = 1) toward the beam tip.
        const distFade = smoothstep(0.0, 0.85, uv().y);
        const alpha = clamp(distFade.mul(this.uBeamOpacity), 0.0, 0.24);

        mat = new THREE.MeshBasicNodeMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        });
        mat.colorNode = vec3(1.0, 0.94, 0.8);
        mat.opacityNode = alpha;
      } catch {
        mat = null;
      }
    }

    if (gen !== this.initGen) {
      geo.dispose();
      return;
    }

    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color: 0xfff0cc,
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
    }

    this.sharedBeamMat = mat;
  }

  public reattachToScene(): void {
    if (this.plumeMesh && this.plumeMesh.parent !== this.scene) {
      this.scene.add(this.plumeMesh);
    }
    for (const rig of this.headlightRigs.values()) {
      if (rig.group.parent !== this.scene) {
        this.scene.add(rig.group);
      }
    }
  }

  private getOrCreateHeadlightRig(vehicleId: string): VehicleHeadlightRig | null {
    const existing = this.headlightRigs.get(vehicleId);
    if (existing) return existing;
    if (!this.beamGeo || !this.sharedBeamMat) return null;

    const THREE = this.THREE;
    const group = new THREE.Group();

    const leftBeam = new THREE.Mesh(this.beamGeo, this.sharedBeamMat);
    leftBeam.position.set(-0.72, 0.92, -1.95);
    leftBeam.rotation.x = -0.06;
    group.add(leftBeam);

    const rightBeam = new THREE.Mesh(this.beamGeo, this.sharedBeamMat);
    rightBeam.position.set(0.72, 0.92, -1.95);
    rightBeam.rotation.x = -0.06;
    group.add(rightBeam);

    group.visible = false;
    this.scene.add(group);

    const rig: VehicleHeadlightRig = { group, beamMat: this.sharedBeamMat };
    this.headlightRigs.set(vehicleId, rig);
    return rig;
  }

  private spawnPlume(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    startScale: number,
    endScale: number,
    maxAge: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const p = this.plumes[this.plumeCursor];
    this.plumeCursor = (this.plumeCursor + 1) % this.maxPlumes;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.maxAge = maxAge;
    p.startScale = startScale;
    p.endScale = endScale;
    p.r = r;
    p.g = g;
    p.b = b;
  }

  public update(snapshot: SimSnapshot, dt: number): void {
    if (this.quality === 'LOW') return;

    const { vehicles, weather } = snapshot;
    const isWet = weather.surfaceWaterMm > 0.25 || weather.rainMmPerHr > 1.5;

    // 1. Headlight beams: low sun, fog, or storm conditions.
    const duskFactor = Math.max(0, Math.min(1, (14 - weather.sunElevationDeg) / 10));
    const stormFog = Math.max(0, Math.min(1, (weather.fogDensity - 0.0014) / 0.003));
    const beamStrength = Math.max(duskFactor, stormFog * 0.75);
    const beamsActive = beamStrength > 0.06;

    if (this.uBeamOpacity) {
      this.uBeamOpacity.value = beamStrength * 0.2;
    } else if (this.sharedBeamMat && typeof this.sharedBeamMat.opacity === 'number') {
      this.sharedBeamMat.opacity = beamStrength * 0.14;
    }

    // 2. Emit tire plumes and synchronize each vehicle's headlight transform.
    this.emitAccumS += dt;
    const emitInterval = this.quality === 'HIGH' ? 0.045 : 0.075;
    const shouldEmit = this.emitAccumS >= emitInterval;
    if (shouldEmit) this.emitAccumS = Math.min(this.emitAccumS - emitInterval, emitInterval);

    for (const veh of vehicles) {
      const rig = this.getOrCreateHeadlightRig(veh.instanceId);
      if (rig) {
        rig.group.visible = beamsActive;
        if (beamsActive) {
          rig.group.position.set(veh.position.x, veh.position.y, veh.position.z);
          rig.group.rotation.set(veh.pitchRad, veh.yawRad, veh.rollRad, 'YXZ');
        }
      }

      if (!shouldEmit || veh.speedMs < 1.6) continue;

      const sinY = Math.sin(veh.yawRad);
      const cosY = Math.cos(veh.yawRad);
      const speedFactor = Math.min(1.5, veh.speedMs / 14);

      for (const w of veh.wheels) {
        const slipping = w.adhesionRatio < 0.85;
        const hydro = w.hydroplaningLift > 0.05;
        if (!w.punctured && !slipping && !hydro && veh.speedMs < 4.5) continue;

        const wx = veh.position.x + cosY * w.localX + sinY * w.localZ;
        const wz = veh.position.z - sinY * w.localX + cosY * w.localZ;
        const wy = veh.position.y + 0.14;

        // Kick plume backward relative to vehicle heading.
        const kickBack = veh.speedMs * 0.22;
        const bvx = sinY * kickBack + (Math.random() - 0.5) * 0.9;
        const bvz = cosY * kickBack + (Math.random() - 0.5) * 0.9;

        if (w.punctured) {
          // Dark shredded-rubber / rim smoke from the affected wheel hub.
          this.spawnPlume(
            wx, wy, wz,
            bvx, 0.7 + Math.random() * 0.6, bvz,
            0.18, 1.05, 0.65,
            0.22, 0.22, 0.24,
          );
        } else if (isWet || hydro) {
          // Bright water-spray rooster tail.
          this.spawnPlume(
            wx, wy + 0.06, wz,
            bvx * 1.15, 1.1 + speedFactor * 1.2, bvz * 1.15,
            0.22, 1.25 + speedFactor * 0.5, 0.52,
            0.78, 0.84, 0.88,
          );
        } else {
          // Dry earthy tire dust.
          this.spawnPlume(
            wx, wy, wz,
            bvx * 0.85, 0.55 + speedFactor * 0.7, bvz * 0.85,
            0.26, 1.55 + speedFactor * 0.7, 0.85,
            0.58, 0.52, 0.42,
          );
        }
      }
    }

    // 3. Integrate active plumes using preallocated particle and transform state.
    if (!this.plumeMesh) return;
    let dirty = false;
    for (let i = 0; i < this.maxPlumes; i++) {
      const p = this.plumes[i];
      if (!p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.plumeMesh.setMatrixAt(i, this.zeroMatrix);
        continue;
      }

      const t = p.age / p.maxAge;
      p.vx *= Math.exp(-2.2 * dt);
      p.vz *= Math.exp(-2.2 * dt);
      p.vy *= Math.exp(-1.5 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const scale = (p.startScale + (p.endScale - p.startScale) * Math.sqrt(t)) * (1 - t * 0.28);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(t * 0.9, i * 0.6, t * 0.5);
      this.dummy.scale.setScalar(Math.max(0.001, scale));
      this.dummy.updateMatrix();
      this.plumeMesh.setMatrixAt(i, this.dummy.matrix);

      const fade = 1.0 - t * t;
      this.scratchColor.setRGB(p.r * fade, p.g * fade, p.b * fade);
      this.plumeMesh.setColorAt(i, this.scratchColor);
    }

    if (dirty) {
      this.plumeMesh.instanceMatrix.needsUpdate = true;
      if (this.plumeMesh.instanceColor) this.plumeMesh.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.initGen++;
    if (this.plumeMesh) {
      this.scene.remove(this.plumeMesh);
      this.plumeMesh.geometry?.dispose?.();
      this.plumeMesh.material?.dispose?.();
      this.plumeMesh = null;
    }
    for (const rig of this.headlightRigs.values()) {
      this.scene.remove(rig.group);
    }
    this.headlightRigs.clear();
    this.beamGeo?.dispose?.();
    this.sharedBeamMat?.dispose?.();
    this.beamGeo = null;
    this.sharedBeamMat = null;
    this.uBeamOpacity = null;
  }
}
