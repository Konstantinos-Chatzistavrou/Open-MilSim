// ============================================================================
// LAYER 3A: BallisticVFXSystem (Phase 3 — GPU-instanced ballistic & storm VFX)
// Preallocated particle pools; event-time spawning and allocation-free frame updates.
// ============================================================================
import type { SimEvent, SimSnapshot, Vec3 } from '../core/types';
import type { GraphicsQuality } from './WebGPURendererAdapter';

const DEG_TO_RAD = Math.PI / 180;

interface SmokeParticle {
  active: boolean; x: number; y: number; z: number;
  vx: number; vy: number; vz: number; age: number; life: number;
  startScale: number; endScale: number; r: number; g: number; b: number;
}
interface BlastParticle {
  active: boolean; x: number; y: number; z: number; age: number; life: number; radius: number;
}
interface SparkParticle {
  active: boolean; x: number; y: number; z: number;
  vx: number; vy: number; vz: number; age: number; life: number;
  scale: number; gravity: number; r: number; g: number; b: number;
}

export class BallisticVFXSystem {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly scene: any;
  private readonly maxSmoke = 220;
  private readonly maxSparks = 280;
  private readonly maxBlasts = 8;
  private readonly blasts: BlastParticle[] = [];
  private blastCursor = 0;
  private readonly smoke: SmokeParticle[] = [];
  private readonly sparks: SparkParticle[] = [];
  private smokeCursor = 0;
  private sparkCursor = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private smokeMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private sparkMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private blastMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private rainMesh: any = null;
  private rainData: Float32Array | null = null;
  private rainCount = 0;
  private rainEnabled = true;
  private quality: GraphicsQuality;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly dummy: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly color: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly hiddenMatrix: any;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, scene: any, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.scene = scene;
    this.quality = quality;
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.maxSmoke; i++) this.smoke.push({
      active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      age: 0, life: 1, startScale: 0.2, endScale: 1, r: 0.7, g: 0.7, b: 0.7,
    });
    for (let i = 0; i < this.maxBlasts; i++) this.blasts.push({ active: false, x: 0, y: 0, z: 0, age: 0, life: 0.8, radius: 3 });
    for (let i = 0; i < this.maxSparks; i++) this.sparks.push({
      active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      age: 0, life: 0.4, scale: 0.04, gravity: 9.81, r: 1, g: 0.75, b: 0.3,
    });
    this.initPersistentPools();
    this.rebuildRainPool(quality);
  }

  private createPuffTexture(): any {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,255,0.62)');
    gradient.addColorStop(0.45, 'rgba(235,235,235,0.28)');
    gradient.addColorStop(1, 'rgba(200,200,200,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
    const texture = new this.THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    return texture;
  }

  private initPersistentPools(): void {
    const T = this.THREE;
    const smokeGeo = new T.IcosahedronGeometry(0.45, 1);
    const smokeMat = new T.MeshBasicMaterial({
      color: 0xffffff, map: this.createPuffTexture(), transparent: true,
      opacity: 0.42, depthWrite: false, side: T.DoubleSide,
    });
    this.smokeMesh = new T.InstancedMesh(smokeGeo, smokeMat, this.maxSmoke);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.castShadow = false;
    this.smokeMesh.instanceMatrix.setUsage?.(T.DynamicDrawUsage);
    const sparkGeo = new T.BoxGeometry(0.025, 0.025, 0.14);
    const sparkMat = new T.MeshStandardMaterial({
      color: 0xffffff, emissive: 0xffaa33, emissiveIntensity: 2.4,
      roughness: 0.3, metalness: 0.15,
    });
    this.sparkMesh = new T.InstancedMesh(sparkGeo, sparkMat, this.maxSparks);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.castShadow = false;
    this.sparkMesh.instanceMatrix.setUsage?.(T.DynamicDrawUsage);
    const blastGeo = new T.SphereGeometry(1, 12, 8);
    const blastMat = new T.MeshStandardMaterial({
      color: 0xff8a24, emissive: 0xff4b12, emissiveIntensity: 4.5,
      roughness: 0.65, transparent: true, opacity: 0.92, depthWrite: false,
    });
    this.blastMesh = new T.InstancedMesh(blastGeo, blastMat, this.maxBlasts);
    this.blastMesh.frustumCulled = false;
    this.blastMesh.castShadow = false;
    this.blastMesh.instanceMatrix.setUsage?.(T.DynamicDrawUsage);
    for (let i = 0; i < this.maxSmoke; i++) this.smokeMesh.setMatrixAt(i, this.hiddenMatrix);
    for (let i = 0; i < this.maxSparks; i++) this.sparkMesh.setMatrixAt(i, this.hiddenMatrix);
    for (let i = 0; i < this.maxBlasts; i++) this.blastMesh.setMatrixAt(i, this.hiddenMatrix);
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.blastMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.smokeMesh, this.sparkMesh, this.blastMesh);
  }

  /** Reattach persistent pools after ProvingGroundScene clears sector children. */
  public attachToScene(): void {
    if (this.smokeMesh && this.smokeMesh.parent !== this.scene) this.scene.add(this.smokeMesh);
    if (this.sparkMesh && this.sparkMesh.parent !== this.scene) this.scene.add(this.sparkMesh);
    if (this.blastMesh && this.blastMesh.parent !== this.scene) this.scene.add(this.blastMesh);
    if (this.rainMesh && this.rainMesh.parent !== this.scene) this.scene.add(this.rainMesh);
  }

  public rebuildRainPool(quality: GraphicsQuality): void {
    this.quality = quality;
    if (this.rainMesh) {
      this.scene.remove(this.rainMesh);
      this.rainMesh.geometry?.dispose?.();
      this.rainMesh.material?.dispose?.();
      this.rainMesh = null;
    }
    this.rainCount = quality === 'HIGH' ? 1400 : quality === 'MEDIUM' ? 750 : 0;
    this.rainData = null;
    if (!this.rainCount) return;
    const T = this.THREE;
    const geo = new T.PlaneGeometry(0.014, 0.78);
    const mat = new T.MeshBasicMaterial({
      color: 0xc8d8e8, transparent: true, opacity: 0.34,
      depthWrite: false, side: T.DoubleSide,
    });
    this.rainMesh = new T.InstancedMesh(geo, mat, this.rainCount);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.rainMesh.instanceMatrix.setUsage?.(T.DynamicDrawUsage);
    this.rainData = new Float32Array(this.rainCount * 4);
    for (let i = 0; i < this.rainCount; i++) {
      const k = i * 4;
      this.rainData[k] = (Math.random() - 0.5) * 38;
      this.rainData[k + 1] = Math.random() * 18;
      this.rainData[k + 2] = (Math.random() - 0.5) * 38;
      this.rainData[k + 3] = 0.8 + Math.random() * 0.45;
      this.rainMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.rainMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.rainMesh);
  }

  public setRainEnabled(enabled: boolean): void {
    this.rainEnabled = enabled && this.quality !== 'LOW';
    if (!this.rainEnabled && this.rainMesh) this.rainMesh.visible = false;
  }

  private spawnSmoke(pos: Vec3, vx: number, vy: number, vz: number,
    startScale: number, endScale: number, life: number, r: number, g: number, b: number): void {
    const p = this.smoke[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % this.maxSmoke;
    p.active = true; p.x = pos.x; p.y = pos.y; p.z = pos.z;
    p.vx = vx; p.vy = vy; p.vz = vz; p.age = 0; p.life = life;
    p.startScale = startScale; p.endScale = endScale; p.r = r; p.g = g; p.b = b;
  }

  private spawnSpark(pos: Vec3, vx: number, vy: number, vz: number,
    scale: number, life: number, r: number, g: number, b: number, gravity = 9.81): void {
    const p = this.sparks[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
    p.active = true; p.x = pos.x; p.y = pos.y; p.z = pos.z;
    p.vx = vx; p.vy = vy; p.vz = vz; p.age = 0; p.life = life;
    p.scale = scale; p.gravity = gravity; p.r = r; p.g = g; p.b = b;
  }

  private spawnBlast(pos: Vec3, radius: number): void {
    const p = this.blasts[this.blastCursor];
    this.blastCursor = (this.blastCursor + 1) % this.maxBlasts;
    p.active = true; p.x = pos.x; p.y = pos.y; p.z = pos.z; p.age = 0;
    p.life = 0.78; p.radius = radius;
  }

  public processEvents(events: readonly SimEvent[], _snapshot: SimSnapshot): void {
    for (const ev of events) {
      if (ev.type === 'GUNSHOT') {
        const n = ev.suppressed ? 2 : 4;
        for (let i = 0; i < n; i++) this.spawnSmoke(ev.pos,
          (Math.random() - 0.5) * 0.6, 0.35 + Math.random() * 0.5, (Math.random() - 0.5) * 0.6,
          0.14, ev.suppressed ? 0.65 : 1.15, 0.55 + Math.random() * 0.45, 0.76, 0.78, 0.8);
      } else if (ev.type === 'IMPACT_GROUND') {
        const hard = ev.surface === 'rock' || ev.surface === 'range_pad' || ev.surface === 'road';
        const c = hard ? [0.62, 0.60, 0.56] : [0.44, 0.37, 0.27];
        for (let i = 0; i < 6; i++) this.spawnSmoke(
          { x: ev.pos.x, y: ev.pos.y + 0.08, z: ev.pos.z },
          (Math.random() - 0.5) * 1.4, 0.8 + Math.random() * 1.6, (Math.random() - 0.5) * 1.4,
          0.22, 1.6 + Math.random() * 0.8, 0.85 + Math.random() * 0.55, c[0], c[1], c[2]);
        const n = hard ? 10 : 6;
        for (let i = 0; i < n; i++) this.spawnSpark(ev.pos,
          (Math.random() - 0.5) * 6.5, 2.4 + Math.random() * 5.2, (Math.random() - 0.5) * 6.5,
          hard ? 0.75 : 0.55, 0.28 + Math.random() * 0.3,
          hard ? 1 : 0.45, hard ? 0.72 : 0.36, hard ? 0.32 : 0.24, 13);
      } else if (ev.type === 'STEEL_PING' || ev.type === 'RICOCHET') {
        for (let i = 0; i < 14; i++) this.spawnSpark(ev.pos,
          (Math.random() - 0.5) * 9, 1.5 + Math.random() * 6, (Math.random() - 0.5) * 9,
          1, 0.2 + Math.random() * 0.28, 1, 0.78, 0.35);
      } else if (ev.type === 'IMPACT_TARGET' && (ev.zone === 'steel' || !ev.penetrated)) {
        for (let i = 0; i < 10; i++) this.spawnSpark(ev.pos,
          -ev.impactDir.x * (2.5 + Math.random() * 4.5) + (Math.random() - 0.5) * 3.5,
          1.2 + Math.random() * 4, -ev.impactDir.z * (2.5 + Math.random() * 4.5) + (Math.random() - 0.5) * 3.5,
          0.9, 0.18 + Math.random() * 0.24, 1, 0.82, 0.42);
      } else if (ev.type === 'EXPLOSION') {
        const radius = Math.max(3, ev.lethalRadiusM);
        this.spawnBlast(ev.pos, radius);
        for (let i = 0; i < 22; i++) this.spawnSmoke({
          x: ev.pos.x + (Math.random() - 0.5) * radius * 0.45,
          y: ev.pos.y + 0.3, z: ev.pos.z + (Math.random() - 0.5) * radius * 0.45,
        }, (Math.random() - 0.5) * 3.5, 2.2 + Math.random() * 5.2,
        (Math.random() - 0.5) * 3.5, 0.8, 4.2 + Math.random() * 2.5,
        2 + Math.random() * 1.4, 0.22, 0.2, 0.19);
        for (let i = 0; i < 36; i++) this.spawnSpark(
          { x: ev.pos.x, y: ev.pos.y + 0.35, z: ev.pos.z },
          (Math.random() - 0.5) * 18, 4 + Math.random() * 12, (Math.random() - 0.5) * 18,
          1.5, 0.35 + Math.random() * 0.45, 1, 0.55, 0.15, 5);
      }
    }
  }

  public update(snapshot: SimSnapshot, dt: number): void {
    const w = snapshot.weather;
    const windRad = (w.windDirectionDeg + 180) * DEG_TO_RAD;
    const windX = Math.sin(windRad) * w.windSpeedMps;
    const windZ = -Math.cos(windRad) * w.windSpeedMps;
    let smokeDirty = false;
    for (let i = 0; i < this.maxSmoke; i++) {
      const p = this.smoke[i];
      if (!p.active) continue;
      smokeDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.smokeMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      const t = p.age / p.life;
      p.vx += (windX * 0.45 - p.vx) * Math.min(1, dt * 1.8);
      p.vz += (windZ * 0.45 - p.vz) * Math.min(1, dt * 1.8);
      p.vy *= Math.exp(-1.1 * dt);
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const scale = (p.startScale + (p.endScale - p.startScale) * Math.sqrt(t)) * (1 - t * 0.35);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(t * 0.8, i * 0.7, t * 0.4);
      this.dummy.scale.setScalar(Math.max(0.001, scale));
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
      const fade = 1 - t * t;
      this.color.setRGB(p.r * fade, p.g * fade, p.b * fade);
      this.smokeMesh.setColorAt(i, this.color);
    }
    if (smokeDirty) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true;
    }

    let sparkDirty = false;
    for (let i = 0; i < this.maxSparks; i++) {
      const p = this.sparks[i];
      if (!p.active) continue;
      sparkDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.sparkMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      const t = p.age / p.life;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz);
      const s = p.scale * (1 - t * 0.75);
      this.dummy.scale.set(s, s, s * (1 + Math.hypot(p.vx, p.vy, p.vz) * 0.12));
      this.dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
      const glow = 1 - t;
      this.color.setRGB(p.r * glow, p.g * glow, p.b * glow);
      this.sparkMesh.setColorAt(i, this.color);
    }
    if (sparkDirty) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    }

    let blastDirty = false;
    for (let i = 0; i < this.maxBlasts; i++) {
      const p = this.blasts[i];
      if (!p.active) continue;
      blastDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.blastMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      const t = p.age / p.life;
      const scale = p.radius * (0.22 + t * 0.9) * (1 - t * 0.72);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.scale.setScalar(Math.max(0.001, scale));
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.blastMesh.setMatrixAt(i, this.dummy.matrix);
      const heat = 1 - t;
      this.color.setRGB(1, 0.24 + heat * 0.42, 0.04 + heat * 0.12);
      this.blastMesh.setColorAt(i, this.color);
    }
    if (blastDirty) {
      this.blastMesh.instanceMatrix.needsUpdate = true;
      if (this.blastMesh.instanceColor) this.blastMesh.instanceColor.needsUpdate = true;
    }

    if (this.rainMesh && this.rainData && this.rainCount > 0) {
      const intensity = this.rainEnabled ? Math.min(1, w.rainMmPerHr / 16) : 0;
      if (intensity <= 0.02) this.rainMesh.visible = false;
      else {
        this.rainMesh.visible = true;
        const active = Math.max(40, Math.floor(this.rainCount * intensity));
        const px = snapshot.player.position.x;
        const py = snapshot.player.position.y;
        const pz = snapshot.player.position.z;
        const yaw = snapshot.player.yawRad;
        const fallSpeed = 16.5;
        const tiltZ = Math.atan2(windX * 0.55, fallSpeed);
        const tiltX = Math.atan2(-windZ * 0.55, fallSpeed);
        for (let i = 0; i < this.rainCount; i++) {
          if (i >= active) {
            this.rainMesh.setMatrixAt(i, this.hiddenMatrix);
            continue;
          }
          const k = i * 4;
          const spd = this.rainData[k + 3];
          let x = this.rainData[k] + windX * 0.55 * spd * dt;
          let y = this.rainData[k + 1] - fallSpeed * spd * dt;
          let z = this.rainData[k + 2] + windZ * 0.55 * spd * dt;
          if (y < -1.5) y += 18;
          if (x > 19) x -= 38; else if (x < -19) x += 38;
          if (z > 19) z -= 38; else if (z < -19) z += 38;
          this.rainData[k] = x; this.rainData[k + 1] = y; this.rainData[k + 2] = z;
          this.dummy.position.set(px + x, py + y, pz + z);
          this.dummy.rotation.set(tiltX, yaw, tiltZ);
          this.dummy.scale.set(1, 0.7 + intensity * 0.65, 1);
          this.dummy.updateMatrix();
          this.rainMesh.setMatrixAt(i, this.dummy.matrix);
        }
        this.rainMesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    for (const mesh of [this.smokeMesh, this.sparkMesh, this.blastMesh, this.rainMesh]) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      mesh.geometry?.dispose?.();
      mesh.material?.map?.dispose?.();
      mesh.material?.dispose?.();
    }
    this.smokeMesh = null; this.sparkMesh = null; this.blastMesh = null; this.rainMesh = null;
    this.rainData = null;
  }
}
