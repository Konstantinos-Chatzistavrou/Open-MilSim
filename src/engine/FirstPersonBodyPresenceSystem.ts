// ============================================================================
// LAYER 3A: FirstPersonBodyPresenceSystem (Phase 22 — Body Presence & Shadow)
// Standalone procedural operator torso, tactical rig, boots & shadow caster.
// No external assets; geometry/material allocations occur only at construction.
// ============================================================================

import type { SimSnapshot } from '../core/types';
import type { GraphicsQuality } from './WebGPURendererAdapter';

export class FirstPersonBodyPresenceSystem {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private scene: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private rootGroup: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private torsoPivot: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private leftLegPivot: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private rightLegPivot: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private geometries: any[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private materials: any[] = [];

  private quality: GraphicsQuality = 'MEDIUM';
  private stridePhase = 0;
  private lastX = 0;
  private lastZ = 0;
  private hasLastPos = false;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, scene: any, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.scene = scene;
    this.quality = quality;
    this.buildRig();
  }

  private trackGeo<T>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private buildRig(): void {
    const THREE = this.THREE;
    const root = new THREE.Group();
    root.name = 'FirstPersonBodyRig';

    const carrierMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x3b4033, roughness: 0.86, metalness: 0.04,
    }));
    const pouchMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x4b4537, roughness: 0.88, metalness: 0.05,
    }));
    const trouserMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x33372e, roughness: 0.9, metalness: 0.02,
    }));
    const bootMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x1e1d1b, roughness: 0.72, metalness: 0.08,
    }));

    const torsoPivot = new THREE.Group();
    root.add(torsoPivot);

    const chestGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.44, 0.22));
    const chestMesh = new THREE.Mesh(chestGeo, carrierMat);
    chestMesh.position.set(0, 1.18, 0.14);
    torsoPivot.add(chestMesh);

    const pouchGeo = this.trackGeo(new THREE.BoxGeometry(0.082, 0.15, 0.055));
    for (let i = -1; i <= 1; i++) {
      const pouch = new THREE.Mesh(pouchGeo, pouchMat);
      pouch.position.set(i * 0.095, 1.09, 0.015);
      torsoPivot.add(pouch);
    }

    const beltGeo = this.trackGeo(new THREE.BoxGeometry(0.35, 0.14, 0.21));
    const beltMesh = new THREE.Mesh(beltGeo, pouchMat);
    beltMesh.position.set(0, 0.91, 0.13);
    torsoPivot.add(beltMesh);

    const thighGeo = this.trackGeo(new THREE.CylinderGeometry(0.078, 0.064, 0.78, 8));
    thighGeo.translate(0, -0.39, 0);
    const bootGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.11, 0.27));
    bootGeo.translate(0, -0.79, -0.055);

    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.105, 0.85, 0.11);
    leftLeg.add(new THREE.Mesh(thighGeo, trouserMat));
    leftLeg.add(new THREE.Mesh(bootGeo, bootMat));
    torsoPivot.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.105, 0.85, 0.11);
    rightLeg.add(new THREE.Mesh(thighGeo, trouserMat));
    rightLeg.add(new THREE.Mesh(bootGeo, bootMat));
    torsoPivot.add(rightLeg);

    this.rootGroup = root;
    this.torsoPivot = torsoPivot;
    this.leftLegPivot = leftLeg;
    this.rightLegPivot = rightLeg;
    this.applyShadowFlags();
    this.scene.add(root);
  }

  private applyShadowFlags(): void {
    if (!this.rootGroup || typeof this.rootGroup.traverse !== 'function') return;
    const cast = this.quality !== 'LOW';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this.rootGroup.traverse((node: any) => {
      if (node?.isMesh) {
        node.castShadow = cast;
        node.receiveShadow = true;
      }
    });
  }

  public setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    this.applyShadowFlags();
  }

  public reattachToScene(): void {
    if (this.rootGroup && this.rootGroup.parent !== this.scene) {
      this.scene.add(this.rootGroup);
    }
    this.hasLastPos = false;
  }

  public update(snapshot: SimSnapshot, dt: number): void {
    if (!this.rootGroup || !this.torsoPivot || !this.leftLegPivot || !this.rightLegPivot) return;

    const clampedDt = Math.max(0.001, Math.min(0.05, Number.isFinite(dt) ? dt : 0.001));
    const { player } = snapshot;
    const px = player.position.x;
    const py = player.position.y;
    const pz = player.position.z;

    let speedMs = 0;
    if (this.hasLastPos) {
      speedMs = Math.hypot(px - this.lastX, pz - this.lastZ) / clampedDt;
    } else {
      this.hasLastPos = true;
    }
    this.lastX = px;
    this.lastZ = pz;

    this.rootGroup.position.set(px, py, pz);
    this.rootGroup.rotation.set(0, player.yawRad, 0);

    const eyeH = player.eyeHeightM ?? 1.65;
    const isProne = eyeH < 0.78;
    const crouchBlend = isProne ? 0 : Math.max(0, Math.min(1, (1.55 - eyeH) / 0.55));

    if (isProne) {
      this.torsoPivot.position.set(0, 0.22, 0.18);
      this.torsoPivot.rotation.set(Math.PI * 0.47, 0, 0);
      this.leftLegPivot.rotation.set(0, 0, 0);
      this.rightLegPivot.rotation.set(0, 0, 0);
      return;
    }

    this.torsoPivot.position.set(0, -crouchBlend * 0.34, crouchBlend * 0.08);
    this.torsoPivot.rotation.set(crouchBlend * 0.22, 0, 0);

    const move01 = Math.max(0, Math.min(1, speedMs / 5));
    if (move01 > 0.04) {
      this.stridePhase += clampedDt * (3.2 + move01 * 6.8);
    } else {
      this.stridePhase *= Math.exp(-8 * clampedDt);
    }

    const swing = Math.sin(this.stridePhase) * 0.46 * move01;
    const baseKneeBend = crouchBlend * 0.35;
    this.leftLegPivot.rotation.set(swing - baseKneeBend, 0, 0);
    this.rightLegPivot.rotation.set(-swing - baseKneeBend, 0, 0);
  }

  public dispose(): void {
    if (this.rootGroup) {
      this.scene.remove(this.rootGroup);
      this.rootGroup = null;
    }
    for (const geometry of this.geometries) geometry?.dispose?.();
    for (const material of this.materials) material?.dispose?.();
    this.geometries = [];
    this.materials = [];
    this.torsoPivot = null;
    this.leftLegPivot = null;
    this.rightLegPivot = null;
  }
}
