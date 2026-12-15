// ============================================================================
// LAYER 3A: BallisticDecalAndBrassSystem (Phase 12 — Ejected Brass & Scorch Decals)
// Standalone GPU-instanced persistence module for ProvingGroundScene:
//   1. Bouncing metallic brass casings ejected on GUNSHOT events
//   2. Persistent ground impact scuffs & explosion blast scorch marks
// ============================================================================

import type { SimEvent, SimSnapshot } from '../core/types';
import type { UWorldTerrainMath } from '../core/UWorldTerrainMath';
import type { GraphicsQuality } from './WebGPURendererAdapter';

interface BrassCasing {
  active: boolean;
  settled: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  bounces: number;
}

export class BallisticDecalAndBrassSystem {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private scene: any;

  private readonly maxBrass = 160;
  private brassPool: BrassCasing[] = [];
  private brassCursor = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private brassMesh: any = null;

  private readonly maxDecals = 240;
  private decalCursor = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private decalMesh: any = null;

  // Reused scratch objects; no allocation in the frame update.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private dummy: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private scratchColor: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private zeroMatrix: any;

  private quality: GraphicsQuality = 'MEDIUM';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, scene: any, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.scene = scene;
    this.quality = quality;
    this.dummy = new THREE.Object3D();
    this.scratchColor = new THREE.Color();
    this.zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

    for (let i = 0; i < this.maxBrass; i++) {
      this.brassPool.push({
        active: false,
        settled: false,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        vrx: 0, vry: 0, vrz: 0,
        bounces: 0,
      });
    }

    this.initPools();
  }

  private createScorchTexture(): any | null {
    // Vitest, SSR and Node do not provide document; decals still render as tinted planes.
    if (typeof document === 'undefined') return null;
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(18, 16, 14, 0.88)');
    grad.addColorStop(0.42, 'rgba(32, 28, 24, 0.56)');
    grad.addColorStop(0.78, 'rgba(48, 42, 36, 0.18)');
    grad.addColorStop(1.0, 'rgba(48, 42, 36, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = new this.THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  private initPools(): void {
    const THREE = this.THREE;

    const brassGeo = new THREE.CylinderGeometry(0.0055, 0.0062, 0.045, 6);
    brassGeo.rotateZ(Math.PI * 0.5);
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd8ad48,
      metalness: 0.92,
      roughness: 0.24,
    });
    this.brassMesh = new THREE.InstancedMesh(brassGeo, brassMat, this.maxBrass);
    this.brassMesh.frustumCulled = false;
    this.brassMesh.castShadow = false;
    this.brassMesh.receiveShadow = true;
    for (let i = 0; i < this.maxBrass; i++) {
      this.brassMesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.brassMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.brassMesh);

    const decalGeo = new THREE.PlaneGeometry(1, 1);
    decalGeo.rotateX(-Math.PI * 0.5);
    const scorchTex = this.createScorchTexture();
    const decalMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: scorchTex,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.decalMesh = new THREE.InstancedMesh(decalGeo, decalMat, this.maxDecals);
    this.decalMesh.frustumCulled = false;
    this.decalMesh.castShadow = false;
    this.decalMesh.receiveShadow = true;
    for (let i = 0; i < this.maxDecals; i++) {
      this.decalMesh.setMatrixAt(i, this.zeroMatrix);
      this.decalMesh.setColorAt(i, this.scratchColor.setRGB(0.25, 0.22, 0.18));
    }
    this.decalMesh.instanceMatrix.needsUpdate = true;
    if (this.decalMesh.instanceColor) this.decalMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.decalMesh);
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    if (this.brassMesh) this.brassMesh.visible = quality !== 'LOW';
    if (this.decalMesh) this.decalMesh.visible = quality !== 'LOW';
  }

  public reattachToScene(): void {
    if (this.brassMesh && this.brassMesh.parent !== this.scene) {
      this.scene.add(this.brassMesh);
    }
    if (this.decalMesh && this.decalMesh.parent !== this.scene) {
      this.scene.add(this.decalMesh);
    }
  }

  public clearAll(): void {
    for (let i = 0; i < this.maxBrass; i++) {
      this.brassPool[i].active = false;
      this.brassPool[i].settled = false;
      this.brassMesh?.setMatrixAt(i, this.zeroMatrix);
    }
    if (this.brassMesh) this.brassMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.maxDecals; i++) {
      this.decalMesh?.setMatrixAt(i, this.zeroMatrix);
    }
    if (this.decalMesh) this.decalMesh.instanceMatrix.needsUpdate = true;
    this.brassCursor = 0;
    this.decalCursor = 0;
  }

  private spawnBrass(snapshot: SimSnapshot): void {
    const { player } = snapshot;
    const p = this.brassPool[this.brassCursor];
    this.brassCursor = (this.brassCursor + 1) % this.maxBrass;

    const rightX = Math.cos(player.yawRad);
    const rightZ = -Math.sin(player.yawRad);
    const fwdX = -Math.sin(player.yawRad);
    const fwdZ = -Math.cos(player.yawRad);

    p.active = true;
    p.settled = false;
    p.bounces = 0;
    p.x = player.position.x + rightX * 0.24 + fwdX * 0.32;
    p.y = player.position.y + Math.max(0.35, player.eyeHeightM - 0.14);
    p.z = player.position.z + rightZ * 0.24 + fwdZ * 0.32;

    const ejectSpeed = 2.2 + Math.random() * 1.1;
    p.vx = rightX * ejectSpeed + fwdX * (-0.3 + Math.random() * 0.6) + (Math.random() - 0.5) * 0.35;
    p.vy = 1.45 + Math.random() * 0.75;
    p.vz = rightZ * ejectSpeed + fwdZ * (-0.3 + Math.random() * 0.6) + (Math.random() - 0.5) * 0.35;

    p.rx = Math.random() * Math.PI * 2;
    p.ry = player.yawRad;
    p.rz = Math.random() * Math.PI * 2;
    p.vrx = (Math.random() - 0.5) * 24;
    p.vry = (Math.random() - 0.5) * 18;
    p.vrz = (Math.random() - 0.5) * 24;
  }

  private stampDecal(
    x: number,
    y: number,
    z: number,
    radius: number,
    r: number,
    g: number,
    b: number,
  ): void {
    if (!this.decalMesh) return;
    const idx = this.decalCursor;
    this.decalCursor = (this.decalCursor + 1) % this.maxDecals;

    this.dummy.position.set(x, y + 0.025, z);
    this.dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    this.dummy.scale.set(radius * 2, 1, radius * 2);
    this.dummy.updateMatrix();

    this.decalMesh.setMatrixAt(idx, this.dummy.matrix);
    this.scratchColor.setRGB(r, g, b);
    this.decalMesh.setColorAt(idx, this.scratchColor);
    this.decalMesh.instanceMatrix.needsUpdate = true;
    if (this.decalMesh.instanceColor) this.decalMesh.instanceColor.needsUpdate = true;
  }

  public processEvents(events: readonly SimEvent[], snapshot: SimSnapshot): void {
    if (this.quality === 'LOW') return;

    for (const ev of events) {
      if (ev.type === 'GUNSHOT') {
        this.spawnBrass(snapshot);
      } else if (ev.type === 'IMPACT_GROUND') {
        const isHard = ev.surface === 'rock' || ev.surface === 'range_pad' || ev.surface === 'road';
        this.stampDecal(
          ev.pos.x,
          ev.pos.y,
          ev.pos.z,
          isHard ? 0.16 + Math.random() * 0.08 : 0.24 + Math.random() * 0.12,
          isHard ? 0.28 : 0.24,
          isHard ? 0.27 : 0.20,
          isHard ? 0.25 : 0.15,
        );
      } else if (ev.type === 'EXPLOSION') {
        const scorchRadius = Math.max(1.8, Math.min(6.5, ev.lethalRadiusM * 0.55));
        this.stampDecal(ev.pos.x, ev.pos.y, ev.pos.z, scorchRadius, 0.1, 0.09, 0.08);
      }
    }
  }

  public update(terrain: UWorldTerrainMath | null, dt: number): void {
    if (!this.brassMesh || this.quality === 'LOW') return;

    let dirty = false;
    for (let i = 0; i < this.maxBrass; i++) {
      const p = this.brassPool[i];
      if (!p.active || p.settled) continue;
      dirty = true;

      p.vy -= 9.81 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;
      p.rz += p.vrz * dt;

      const groundY = (terrain ? terrain.getHeight(p.x, p.z) : 0) + 0.012;
      if (p.y <= groundY) {
        p.y = groundY;
        p.bounces++;
        if (p.bounces >= 3 || Math.abs(p.vy) < 0.45) {
          p.settled = true;
          p.rx = 0;
          p.rz = 0;
        } else {
          p.vy = -p.vy * 0.34;
          p.vx *= 0.55;
          p.vz *= 0.55;
          p.vrx *= 0.5;
          p.vry *= 0.5;
          p.vrz *= 0.5;
        }
      }

      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.rx, p.ry, p.rz);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.brassMesh.setMatrixAt(i, this.dummy.matrix);
    }

    if (dirty) this.brassMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const mesh of [this.brassMesh, this.decalMesh]) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      mesh.geometry?.dispose?.();
      mesh.material?.map?.dispose?.();
      mesh.material?.dispose?.();
    }
    this.brassMesh = null;
    this.decalMesh = null;
  }
}
