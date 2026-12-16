// ============================================================================
// LAYER 2: UBallisticPenetrationSubsystem (Structural Cover Penetration & Ricochet)
// Pure TypeScript — ZERO DOM, ZERO React, ZERO Three.js.
// Primary-source models:
//   - Poncelet / Forrestal dynamic cavity expansion penetration depth & exit velocity
//   - Haag forensic critical-angle ricochet reflection & velocity retention
//   - US Army FM 3-06.11 urban barrier resistance (timber, masonry, concrete, sandbag, steel, glass)
// ============================================================================

import type { AmmoSpec } from '../data/schemas';
import type { Vec3 } from './types';

export type BallisticMaterialId =
  | 'timber'
  | 'brick_masonry'
  | 'concrete'
  | 'sandbag'
  | 'mild_steel'
  | 'glass_auto';

export interface BallisticMaterialSpec {
  readonly id: BallisticMaterialId;
  readonly name: string;
  readonly densityKgM3: number;
  readonly dynamicResistanceMpa: number; // Poncelet / Forrestal target strength R_t (MPa)
  readonly criticalRicochetDeg: number; // Maximum grazing angle from surface plane that induces ricochet
  readonly ricochetVelRetention: number; // Fraction of speed retained on shallow ricochet
  readonly spallColorHex: string;
  readonly dragFactor: number; // Nose/cavity hydrodynamic drag coefficient inside medium
}

export const BALLISTIC_MATERIALS: Readonly<Record<BallisticMaterialId, BallisticMaterialSpec>> = {
  timber: {
    id: 'timber',
    name: 'Timber Wall',
    densityKgM3: 540,
    dynamicResistanceMpa: 38,
    criticalRicochetDeg: 7,
    ricochetVelRetention: 0.45,
    spallColorHex: '#c49a6c',
    dragFactor: 0.48,
  },
  glass_auto: {
    id: 'glass_auto',
    name: 'Laminated Glass',
    densityKgM3: 2500,
    dynamicResistanceMpa: 72,
    criticalRicochetDeg: 16,
    ricochetVelRetention: 0.52,
    spallColorHex: '#cfe8f3',
    dragFactor: 0.52,
  },
  brick_masonry: {
    id: 'brick_masonry',
    name: 'Cinderblock Masonry',
    densityKgM3: 1850,
    dynamicResistanceMpa: 145,
    criticalRicochetDeg: 14,
    ricochetVelRetention: 0.55,
    spallColorHex: '#9d958c',
    dragFactor: 0.56,
  },
  sandbag: {
    id: 'sandbag',
    name: 'Sandbag Bunker',
    densityKgM3: 1650,
    dynamicResistanceMpa: 215,
    criticalRicochetDeg: 9,
    ricochetVelRetention: 0.38,
    spallColorHex: '#c8b282',
    dragFactor: 0.68,
  },
  concrete: {
    id: 'concrete',
    name: 'Reinforced Concrete',
    densityKgM3: 2400,
    dynamicResistanceMpa: 340,
    criticalRicochetDeg: 19,
    ricochetVelRetention: 0.62,
    spallColorHex: '#a5abb2',
    dragFactor: 0.62,
  },
  mild_steel: {
    id: 'mild_steel',
    name: 'Structural Steel Plate',
    densityKgM3: 7850,
    dynamicResistanceMpa: 1180,
    criticalRicochetDeg: 24,
    ricochetVelRetention: 0.68,
    spallColorHex: '#fbbf24',
    dragFactor: 0.72,
  },
};

export interface BallisticBarrierState {
  id: string;
  label: string;
  material: BallisticMaterialId;
  center: Vec3; // Base center (y = terrain ground at center)
  widthM: number; // X extent
  heightM: number; // Y extent
  thicknessM: number; // Z extent (along firing lane)
  integrityPct: number;
  hitsCount: number;
  penetrationsCount: number;
}

export interface BarrierRayHit {
  t: number; // [0..1] along segment
  barrier: BallisticBarrierState;
  entryPos: Vec3;
  normal: Vec3; // Outward unit normal at entry face
  cosObliquity: number; // |dot(dir, normal)| in [0..1]
  grazingAngleDeg: number; // Angle between velocity and surface plane (0 = parallel, 90 = perpendicular)
}

export interface PenetrationOutcome {
  kind: 'penetrated' | 'ricochet' | 'stopped';
  material: BallisticMaterialSpec;
  effectiveThicknessM: number;
  maxPenetrationDepthM: number;
  exitVelocityMs: number;
  exitDirection: Vec3;
  exitPosition: Vec3;
  energyRetainedRatio: number;
  spallGenerated: boolean;
}

export class UBallisticPenetrationSubsystem {
  /**
   * Computes projectile core hardness / nose factor from its NIJ/RHA penetration spec.
   * Hardened steel penetrators (5.56 EPR, 7.62 AP/Ball, .338, .50 BMG) resist mushrooming
   * in masonry/steel far better than soft lead pistol or buckshot rounds.
   */
  public static computeCoreFactor(ammo: AmmoSpec): number {
    if (ammo.penNIJ === 'AT') return 4.5;
    if (ammo.armorPenMmRHA >= 20) return 1.55; // .50 BMG / high-pen AP
    if (ammo.armorPenMmRHA >= 12) return 1.32; // .338 / 7.62x54R / 6.8x51
    if (ammo.armorPenMmRHA >= 8) return 1.15; // 5.56 EPR / 7.62x51 / 7.62x39
    if (ammo.armorPenMmRHA >= 4) return 0.92; // PDW / 9x39 AP
    return 0.68; // Soft lead pistol / 00 buckshot
  }

  /**
   * Exact Poncelet / Forrestal penetration depth (meters) into a semi-infinite target medium:
   *   d_pen = (m * k_core) / (2 * rho_t * A * C_n) * ln(1 + (rho_t * v^2) / (2 * R_t))
   */
  public static computePonceletDepthM(
    ammo: AmmoSpec,
    impactVelMs: number,
    material: BallisticMaterialSpec,
  ): number {
    const v = Math.max(0, impactVelMs);
    if (v < 15) return 0;
    const radiusM = Math.max(0.002, (ammo.caliberMm * 0.001) * 0.5);
    const areaM2 = Math.PI * radiusM * radiusM;
    const rtPa = material.dynamicResistanceMpa * 1e6;
    const rho = material.densityKgM3;
    const coreK = UBallisticPenetrationSubsystem.computeCoreFactor(ammo);
    const denom = 2 * rho * areaM2 * material.dragFactor;
    const term = 1 + (rho * v * v) / (2 * rtPa);
    return ((ammo.massKg * coreK) / Math.max(1e-9, denom)) * Math.log(term);
  }

  /**
   * Resolves a bullet striking a structural barrier of thickness `thicknessM`:
   *   1. Shallow grazing angle below material critical angle -> Forensic Haag ricochet
   *   2. Poncelet depth > effective slanted thickness -> Clean wallbang penetration with exact exit velocity & deflection
   *   3. Otherwise -> Stopped inside barrier (surface crater & dust/sparks)
   */
  public static resolveBarrierImpact(
    ammo: AmmoSpec,
    velocity: Vec3,
    entryPos: Vec3,
    normal: Vec3,
    thicknessM: number,
    materialId: BallisticMaterialId,
    rng: () => number = Math.random,
  ): PenetrationOutcome {
    const material = BALLISTIC_MATERIALS[materialId];
    const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
    const invSpd = speed > 1e-6 ? 1 / speed : 1;
    const dir: Vec3 = { x: velocity.x * invSpd, y: velocity.y * invSpd, z: velocity.z * invSpd };

    const dotN = dir.x * normal.x + dir.y * normal.y + dir.z * normal.z;
    const cosObliquity = Math.max(0.05, Math.min(1.0, Math.abs(dotN)));
    const grazingAngleDeg = (Math.asin(cosObliquity) * 180) / Math.PI;
    const effectiveThicknessM = thicknessM / cosObliquity;

    const maxPenetrationDepthM = UBallisticPenetrationSubsystem.computePonceletDepthM(ammo, speed, material);

    // 1. Haag Forensic Critical-Angle Ricochet Check
    // Higher velocity slightly narrows critical angle on softer materials; hard steel/concrete ricochet strongly
    const velAdjust = speed > 700 ? 0.85 : 1.05;
    const critAngle = material.criticalRicochetDeg * velAdjust;
    if (grazingAngleDeg <= critAngle && speed >= 85 && ammo.penNIJ !== 'AT') {
      // Reflected direction with realistic shallow departure angle (Haag: departure < incidence due to bullet flattening)
      const reflectScale = 2 * dotN;
      let rx = dir.x - reflectScale * normal.x;
      let ry = dir.y - reflectScale * normal.y;
      let rz = dir.z - reflectScale * normal.z;
      // Flatten departure slightly toward surface tangent + minor angular jitter
      const jitter = 0.035;
      rx += (rng() - 0.5) * jitter - normal.x * 0.04;
      ry += (rng() - 0.5) * jitter - normal.y * 0.04;
      rz += (rng() - 0.5) * jitter - normal.z * 0.04;
      const rLen = Math.max(1e-6, Math.hypot(rx, ry, rz));
      const exitDirection = { x: rx / rLen, y: ry / rLen, z: rz / rLen };

      const retention = material.ricochetVelRetention * (0.9 + 0.16 * (1 - grazingAngleDeg / Math.max(1, critAngle)));
      const exitVelocityMs = speed * Math.min(0.82, Math.max(0.28, retention));
      const exitPosition: Vec3 = {
        x: entryPos.x + normal.x * 0.04,
        y: entryPos.y + normal.y * 0.04,
        z: entryPos.z + normal.z * 0.04,
      };
      return {
        kind: 'ricochet',
        material,
        effectiveThicknessM,
        maxPenetrationDepthM,
        exitVelocityMs,
        exitDirection,
        exitPosition,
        energyRetainedRatio: (exitVelocityMs * exitVelocityMs) / Math.max(1, speed * speed),
        spallGenerated: true,
      };
    }

    // 2. Poncelet Structural Wallbang Penetration
    if (maxPenetrationDepthM > effectiveThicknessM) {
      const remainingDepth = maxPenetrationDepthM - effectiveThicknessM;
      const radiusM = Math.max(0.002, (ammo.caliberMm * 0.001) * 0.5);
      const areaM2 = Math.PI * radiusM * radiusM;
      const rtPa = material.dynamicResistanceMpa * 1e6;
      const rho = material.densityKgM3;
      const coreK = UBallisticPenetrationSubsystem.computeCoreFactor(ammo);
      const exponent = Math.min(18, (2 * rho * areaM2 * material.dragFactor * remainingDepth) / Math.max(1e-9, ammo.massKg * coreK));
      const exitVelRaw = Math.sqrt(Math.max(0, ((2 * rtPa) / rho) * (Math.exp(exponent) - 1)));
      const exitVelocityMs = Math.min(speed * 0.96, exitVelRaw);

      if (exitVelocityMs >= 35) {
        // Post-barrier yaw perturbation & slight deflection increases with barrier thickness/resistance ratio
        const thicknessRatio = Math.min(0.95, effectiveThicknessM / Math.max(1e-4, maxPenetrationDepthM));
        const deflectionRad = (0.008 + 0.055 * thicknessRatio) * (1 + (1 - cosObliquity) * 1.4);
        let ex = dir.x + (rng() - 0.5) * 2 * deflectionRad;
        let ey = dir.y + (rng() - 0.5) * 2 * deflectionRad;
        let ez = dir.z + (rng() - 0.5) * 2 * deflectionRad;
        const eLen = Math.max(1e-6, Math.hypot(ex, ey, ez));
        ex /= eLen;
        ey /= eLen;
        ez /= eLen;

        const exitPosition: Vec3 = {
          x: entryPos.x + dir.x * (effectiveThicknessM + 0.06),
          y: entryPos.y + dir.y * (effectiveThicknessM + 0.06),
          z: entryPos.z + dir.z * (effectiveThicknessM + 0.06),
        };
        return {
          kind: 'penetrated',
          material,
          effectiveThicknessM,
          maxPenetrationDepthM,
          exitVelocityMs,
          exitDirection: { x: ex, y: ey, z: ez },
          exitPosition,
          energyRetainedRatio: (exitVelocityMs * exitVelocityMs) / Math.max(1, speed * speed),
          spallGenerated: true,
        };
      }
    }

    // 3. Stopped inside structural cover
    return {
      kind: 'stopped',
      material,
      effectiveThicknessM,
      maxPenetrationDepthM,
      exitVelocityMs: 0,
      exitDirection: dir,
      exitPosition: entryPos,
      energyRetainedRatio: 0,
      spallGenerated: false,
    };
  }

  /**
   * Swept segment intersection against an axis-aligned ballistic cover barrier,
   * returning exact parametric t, entry position, outward surface normal, and obliquity.
   */
  public static intersectSegmentBarrier(
    p0: Vec3,
    p1: Vec3,
    barrier: BallisticBarrierState,
  ): BarrierRayHit | null {
    const halfW = barrier.widthM * 0.5;
    const halfT = barrier.thicknessM * 0.5;
    const minX = barrier.center.x - halfW;
    const maxX = barrier.center.x + halfW;
    const minY = barrier.center.y;
    const maxY = barrier.center.y + barrier.heightM;
    const minZ = barrier.center.z - halfT;
    const maxZ = barrier.center.z + halfT;

    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const dz = p1.z - p0.z;

    let tMin = 0;
    let tMax = 1;
    let hitNormal: Vec3 = { x: 0, y: 0, z: 1 };

    const slabs: Array<{ o: number; d: number; bMin: number; bMax: number; nNeg: Vec3; nPos: Vec3 }> = [
      { o: p0.x, d: dx, bMin: minX, bMax: maxX, nNeg: { x: -1, y: 0, z: 0 }, nPos: { x: 1, y: 0, z: 0 } },
      { o: p0.y, d: dy, bMin: minY, bMax: maxY, nNeg: { x: 0, y: -1, z: 0 }, nPos: { x: 0, y: 1, z: 0 } },
      { o: p0.z, d: dz, bMin: minZ, bMax: maxZ, nNeg: { x: 0, y: 0, z: -1 }, nPos: { x: 0, y: 0, z: 1 } },
    ];

    for (const s of slabs) {
      if (Math.abs(s.d) < 1e-9) {
        if (s.o < s.bMin || s.o > s.bMax) return null;
      } else {
        let t1 = (s.bMin - s.o) / s.d;
        let t2 = (s.bMax - s.o) / s.d;
        let n1 = s.nNeg;
        if (t1 > t2) {
          [t1, t2] = [t2, t1];
          n1 = s.nPos;
        }
        if (t1 > tMin) {
          tMin = t1;
          hitNormal = n1;
        }
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) return null;
      }
    }

    if (tMin <= 0 || tMin > 1) return null;
    const segLen = Math.max(1e-6, Math.hypot(dx, dy, dz));
    const cosObliquity = Math.max(0.05, Math.min(1.0, Math.abs((dx * hitNormal.x + dy * hitNormal.y + dz * hitNormal.z) / segLen)));
    const grazingAngleDeg = (Math.asin(cosObliquity) * 180) / Math.PI;

    return {
      t: tMin,
      barrier,
      entryPos: {
        x: p0.x + dx * tMin,
        y: p0.y + dy * tMin,
        z: p0.z + dz * tMin,
      },
      normal: hitNormal,
      cosObliquity,
      grazingAngleDeg,
    };
  }
}
