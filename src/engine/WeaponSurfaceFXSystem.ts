// ============================================================================
// LAYER 3A: WeaponSurfaceFXSystem (Phase 7 — TSL Barrel Heat Mirage & Wetness)
// First-person weapon surface response with safe WebGPU/LOW-quality fallback.
// ============================================================================

import type { SimSnapshot } from '../core/types';
import type { GraphicsQuality } from './WebGPURendererAdapter';

interface TrackedWeaponMat {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mat: any;
  baseRoughness: number;
  baseColorHex: number;
  isMetal: boolean;
}

export class WeaponSurfaceFXSystem {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private weaponRoot: any;
  private trackedMats: TrackedWeaponMat[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private mirageMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uTime: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uHeat01: any = null;
  private quality: GraphicsQuality = 'MEDIUM';
  private elapsedS = 0;
  private mirageGen = 0;
  private muzzleLocalZ = -0.65;

  private isLowQuality(): boolean {
    return this.quality === 'LOW';
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, weaponRoot: any, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.weaponRoot = weaponRoot;
    this.quality = quality;
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    if (this.mirageMesh) this.mirageMesh.visible = quality !== 'LOW' && this.mirageMesh.visible;
    if (quality !== 'LOW' && !this.mirageMesh && !this.uTime) {
      void this.initMirageMesh(this.muzzleLocalZ);
    }
  }

  /** Re-scan after every procedural/GLB weapon replacement; no old material refs survive. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public bindWeaponRoot(weaponRoot: any, muzzleLocalZ = -0.65): void {
    this.weaponRoot = weaponRoot;
    this.muzzleLocalZ = muzzleLocalZ;
    this.trackedMats = [];

    if (weaponRoot && typeof weaponRoot.traverse === 'function') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      weaponRoot.traverse((node: any) => {
        if (!node?.isMesh || node === this.mirageMesh) return;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const mat of mats) {
          if (!mat || typeof mat.roughness !== 'number' || !mat.color?.getHex) continue;
          if (this.trackedMats.some((entry) => entry.mat === mat)) continue;
          this.trackedMats.push({
            mat,
            baseRoughness: mat.roughness,
            baseColorHex: mat.color.getHex(),
            isMetal: typeof mat.metalness === 'number' && mat.metalness >= 0.45,
          });
        }
      });
    }

    if (this.mirageMesh) {
      if (this.mirageMesh.parent !== weaponRoot) {
        this.mirageMesh.parent?.remove?.(this.mirageMesh);
        weaponRoot?.add?.(this.mirageMesh);
      }
      this.mirageMesh.position.set(0, 0.055, muzzleLocalZ * 0.72);
    } else if (this.quality !== 'LOW') {
      void this.initMirageMesh(muzzleLocalZ);
    }
  }

  private async initMirageMesh(muzzleLocalZ: number): Promise<void> {
    const gen = ++this.mirageGen;
    if (!this.THREE?.MeshBasicNodeMaterial) return;

    try {
      const TSL = await import('three/tsl');
      if (gen !== this.mirageGen || this.quality === 'LOW') return;
      const { uv, uniform, float, vec3, sin, cos, smoothstep, clamp } = TSL;

      this.uTime = uniform(0);
      this.uHeat01 = uniform(0);
      const st = uv();
      const waveA = sin(st.x.mul(18.0).add(st.y.mul(10.0)).sub(this.uTime.mul(8.5)));
      const waveB = cos(st.x.mul(27.0).sub(st.y.mul(14.0)).sub(this.uTime.mul(11.2)));
      const shimmer = waveA.mul(0.5).add(waveB.mul(0.5)).mul(0.5).add(0.5);
      const edgeX = smoothstep(0.0, 0.25, st.x).mul(float(1.0).sub(smoothstep(0.75, 1.0, st.x)));
      const edgeY = smoothstep(0.0, 0.2, st.y).mul(float(1.0).sub(smoothstep(0.65, 1.0, st.y)));
      const alpha = clamp(edgeX.mul(edgeY).mul(shimmer).mul(this.uHeat01).mul(0.24), 0.0, 0.28);

      const geo = new this.THREE.PlaneGeometry(0.11, 0.34, 1, 1);
      const mat = new this.THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: this.THREE.DoubleSide,
      });
      mat.colorNode = vec3(0.95, 0.92, 0.88);
      mat.opacityNode = alpha;

      const mesh = new this.THREE.Mesh(geo, mat);
      mesh.position.set(0, 0.055, muzzleLocalZ * 0.72);
      mesh.rotation.y = Math.PI * 0.5;
      mesh.visible = false;
      mesh.renderOrder = 5;
      if (gen !== this.mirageGen || this.isLowQuality()) {
        geo.dispose?.();
        mat.dispose?.();
        return;
      }
      this.mirageMesh = mesh;
      this.weaponRoot?.add?.(mesh);
      // Re-scan excludes the FX mesh and ensures any concurrent weapon swap is current.
      this.bindWeaponRoot(this.weaponRoot, this.muzzleLocalZ);
    } catch {
      // TSL/node material is optional; the weapon remains fully functional without it.
    }
  }

  public update(snapshot: SimSnapshot, dt: number): void {
    this.elapsedS += dt;
    const heat01 = Math.max(0, Math.min(1, (snapshot.weapon.barrelTempC - 65) / 195));
    if (this.uTime) this.uTime.value = this.elapsedS;
    if (this.uHeat01) this.uHeat01.value = heat01;
    if (this.mirageMesh) this.mirageMesh.visible = this.quality !== 'LOW' && heat01 > 0.02;

    const wet = Math.max(0, Math.min(1, snapshot.weather.wetness01));
    for (const entry of this.trackedMats) {
      const roughDrop = entry.isMetal ? 0.52 : 0.42;
      entry.mat.roughness = Math.max(0.08, entry.baseRoughness * (1.0 - wet * roughDrop));
      entry.mat.color.setHex(entry.baseColorHex).multiplyScalar(1.0 - wet * 0.16);
    }
  }

  public dispose(): void {
    this.mirageGen++;
    if (this.mirageMesh) {
      this.mirageMesh.parent?.remove?.(this.mirageMesh);
      this.mirageMesh.geometry?.dispose?.();
      this.mirageMesh.material?.dispose?.();
      this.mirageMesh = null;
    }
    this.uTime = null;
    this.uHeat01 = null;
    this.trackedMats = [];
    this.weaponRoot = null;
  }
}
