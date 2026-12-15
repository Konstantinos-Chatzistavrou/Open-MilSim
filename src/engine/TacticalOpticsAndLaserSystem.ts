// ============================================================================
// LAYER 3A: TacticalOpticsAndLaserSystem (Phase 13 — PEQ-15 VIS & IR Laser)
// Standalone WebGPU r187 weapon-mounted laser & IR designator module.
// IR mode is invisible in day optics and activates automatically in NVG modes.
// ============================================================================

import type { SimSnapshot } from '../core/types';
import type { UWorldTerrainMath } from '../core/UWorldTerrainMath';
import type { TacticalVisionMode } from './TacticalVisionNodes';
import type { GraphicsQuality } from './WebGPURendererAdapter';

export type TacticalLaserMode = 'off' | 'vis_green' | 'ir_laser';

export const LASER_MODE_ORDER: readonly TacticalLaserMode[] = [
  'off',
  'vis_green',
  'ir_laser',
];

export function nextLaserMode(current: TacticalLaserMode): TacticalLaserMode {
  const idx = LASER_MODE_ORDER.indexOf(current);
  return LASER_MODE_ORDER[(idx + 1) % LASER_MODE_ORDER.length];
}

export function laserModeLabel(mode: TacticalLaserMode): string {
  switch (mode) {
    case 'vis_green':
      return 'PEQ-15 // VIS GREEN LASER';
    case 'ir_laser':
      return 'PEQ-15 // IR LASER (NVG ONLY)';
    default:
      return 'PEQ-15 // LASER OFF';
  }
}

export class TacticalOpticsAndLaserSystem {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private scene: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private weaponRoot: any;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private beamMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private dotMesh: any = null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uBeamColor: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uBeamOpacity: any = null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private originVec: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private dirVec: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private quat: any;

  private mode: TacticalLaserMode = 'off';
  private visionMode: TacticalVisionMode = 'normal';
  private quality: GraphicsQuality = 'MEDIUM';
  private muzzleLocalZ = -0.65;
  private initGen = 0;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, scene: any, weaponRoot: any, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.scene = scene;
    this.weaponRoot = weaponRoot;
    this.quality = quality;

    this.originVec = new THREE.Vector3();
    this.dirVec = new THREE.Vector3(0, 0, -1);
    this.quat = new THREE.Quaternion();

    void this.initMeshes();
  }

  private async initMeshes(): Promise<void> {
    const gen = ++this.initGen;
    const THREE = this.THREE;

    const beamGeo = new THREE.CylinderGeometry(0.0022, 0.0045, 1.0, 6, 1, true);
    beamGeo.translate(0, 0.5, 0);
    beamGeo.rotateX(-Math.PI * 0.5);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let beamMat: any = null;
    if (THREE?.MeshBasicNodeMaterial) {
      try {
        const TSL = await import('three/tsl');
        if (gen !== this.initGen) {
          beamGeo.dispose();
          return;
        }
        const { uv, uniform, vec3, smoothstep, clamp } = TSL;
        this.uBeamColor = uniform(new THREE.Color(0x33ff66));
        this.uBeamOpacity = uniform(0.0);

        const nearFade = smoothstep(0.0, 0.06, uv().y);
        const farFade = TSL.float(1.0).sub(smoothstep(0.75, 1.0, uv().y));
        const alpha = clamp(nearFade.mul(farFade).mul(this.uBeamOpacity), 0.0, 0.85);

        beamMat = new THREE.MeshBasicNodeMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        });
        beamMat.colorNode = vec3(this.uBeamColor).mul(2.4);
        beamMat.opacityNode = alpha;
      } catch {
        beamMat = null;
      }
    }

    if (gen !== this.initGen) {
      beamGeo.dispose();
      return;
    }

    if (!beamMat) {
      beamMat = new THREE.MeshBasicMaterial({
        color: 0x33ff66,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
    }

    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.visible = false;
    beamMesh.frustumCulled = false;
    beamMesh.renderOrder = 6;
    this.beamMesh = beamMesh;
    this.attachBeam();

    const dotGeo = new THREE.SphereGeometry(0.028, 8, 8);
    const dotMat = new THREE.MeshStandardMaterial({
      color: 0x33ff66,
      emissive: 0x33ff66,
      emissiveIntensity: 4.0,
      roughness: 0.2,
      metalness: 0.0,
    });
    const dotMesh = new THREE.Mesh(dotGeo, dotMat);
    dotMesh.visible = false;
    dotMesh.frustumCulled = false;
    dotMesh.renderOrder = 7;
    this.dotMesh = dotMesh;
    this.scene.add(dotMesh);
  }

  private attachBeam(): void {
    if (!this.beamMesh || !this.weaponRoot) return;
    if (this.beamMesh.parent !== this.weaponRoot) {
      this.weaponRoot.add(this.beamMesh);
    }
    this.beamMesh.position.set(0.028, 0.032, this.muzzleLocalZ * 0.65);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public bindWeaponRoot(weaponRoot: any, muzzleLocalZ = -0.65): void {
    this.weaponRoot = weaponRoot;
    this.muzzleLocalZ = muzzleLocalZ;
    this.attachBeam();
  }

  public reattachToScene(): void {
    if (this.dotMesh && this.dotMesh.parent !== this.scene) {
      this.scene.add(this.dotMesh);
    }
    this.attachBeam();
  }

  public setLaserMode(mode: TacticalLaserMode): void {
    this.mode = mode;
  }

  public setVisionMode(visionMode: TacticalVisionMode): void {
    this.visionMode = visionMode;
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
  }

  public update(snapshot: SimSnapshot, terrain: UWorldTerrainMath | null): void {
    if (!this.beamMesh || !this.dotMesh) return;

    const isNvg = this.visionMode === 'nvg_wp' || this.visionMode === 'nvg_gp';
    const visible = this.mode === 'vis_green' || (this.mode === 'ir_laser' && isNvg);

    if (!visible || this.quality === 'LOW') {
      this.beamMesh.visible = false;
      this.dotMesh.visible = false;
      return;
    }

    this.beamMesh.visible = true;

    const { weather } = snapshot;
    const hazeBoost = Math.min(
      1.0,
      weather.fogDensity * 220 + weather.rainMmPerHr * 0.04 + weather.humidity01 * 0.25,
    );
    const isIr = this.mode === 'ir_laser';
    const r = isIr ? 0.88 : 0.18;
    const g = isIr ? 0.96 : 1.0;
    const b = isIr ? 1.0 : 0.36;
    const opacity = isIr ? 0.42 + hazeBoost * 0.35 : 0.16 + hazeBoost * 0.28;

    if (this.uBeamColor && this.uBeamOpacity) {
      this.uBeamColor.value.setRGB(r, g, b);
      this.uBeamOpacity.value = opacity;
    } else if (this.beamMesh.material) {
      this.beamMesh.material.color?.setRGB(r, g, b);
      this.beamMesh.material.opacity = opacity;
    }

    if (this.dotMesh.material) {
      this.dotMesh.material.color?.setRGB(r, g, b);
      this.dotMesh.material.emissive?.setRGB(r, g, b);
      this.dotMesh.material.emissiveIntensity = isIr ? 5.5 : 3.8;
    }

    this.beamMesh.updateWorldMatrix?.(true, false);
    this.beamMesh.getWorldPosition(this.originVec);
    this.beamMesh.getWorldQuaternion(this.quat);
    this.dirVec.set(0, 0, -1).applyQuaternion(this.quat).normalize();

    const maxRange = 280;
    let hitDist = maxRange;
    let hitTerrain = false;

    if (terrain) {
      for (let d = 2.0; d <= maxRange; d += 2.0) {
        const px = this.originVec.x + this.dirVec.x * d;
        const py = this.originVec.y + this.dirVec.y * d;
        const pz = this.originVec.z + this.dirVec.z * d;
        if (py <= terrain.getHeight(px, pz) + 0.04) {
          hitDist = d;
          hitTerrain = true;
          break;
        }
      }
    }

    this.beamMesh.scale.set(1, 1, hitDist);

    if (hitTerrain) {
      this.dotMesh.visible = true;
      this.dotMesh.position.set(
        this.originVec.x + this.dirVec.x * (hitDist - 0.08),
        this.originVec.y + this.dirVec.y * (hitDist - 0.08),
        this.originVec.z + this.dirVec.z * (hitDist - 0.08),
      );
      const dotScale = Math.max(0.75, Math.min(3.5, hitDist * 0.025));
      this.dotMesh.scale.setScalar(dotScale);
    } else {
      this.dotMesh.visible = false;
    }
  }

  public dispose(): void {
    this.initGen++;
    if (this.beamMesh) {
      this.beamMesh.parent?.remove?.(this.beamMesh);
      this.beamMesh.geometry?.dispose?.();
      this.beamMesh.material?.dispose?.();
      this.beamMesh = null;
    }
    if (this.dotMesh) {
      this.scene.remove(this.dotMesh);
      this.dotMesh.geometry?.dispose?.();
      this.dotMesh.material?.dispose?.();
      this.dotMesh = null;
    }
  }
}
