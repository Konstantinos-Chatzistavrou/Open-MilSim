// ============================================================================
// LAYER 2: UBallisticsWorldSubsystem (UE 5.8 UWorldSubsystem 1:1)
// Fixes ALL ballistics issues logged in docs/prototype-notes.md:
//   1. Swept line-segment vs 5-zone anatomical capsules/spheres + steel plates
//      (0% bullet tunneling at 15m, 30m, 60m, 100m, 300m, 800m)
//   2. Full 5-zone anatomical hitboxes including Left & Right ARMS
//   3. Barrel-length muzzle velocity scaling (refBarrelMm -> weapon.barrelMm)
//   4. Normalized 2D Gaussian MOA dispersion along orthonormal (right, up) basis
//   5. Cached RK4 zero-pitch solver (O(1) per shot after first solve)
//   6. RK4 with G1/G7 drag, humid air density, wind shear, 3D Coriolis,
//      Don Miller Sg, Bryan Litz spin drift, rocket boost, and SAAMI recoil
// ============================================================================

import type { AmmoSpec, WeaponSpec } from '../data/schemas';
import { G1_TABLE, G7_TABLE, interpCd } from './dragTables';
import type { UAtmosphericSubsystem } from './UAtmosphericSubsystem';
import {
  UBallisticPenetrationSubsystem,
  type BallisticBarrierState,
} from './UBallisticPenetrationSubsystem';
import { UTerminalBallistics } from './UTerminalBallistics';
import type { UWorldTerrainMath } from './UWorldTerrainMath';
import type { DopeRow, DopeTable, HitZone, ProjectileState, RangeTargetState, SimEvent, Vec3 } from './types';

export const GRAVITY_MS2 = 9.80665;
export const BC_IMPERIAL_TO_SI = 703.06958; // (lb/in^2) -> (kg/m^2)
const GRAINS_TO_KG = 0.00006479891;
const MPS_TO_FPS = 3.280839895;

interface AcousticJob {
  delayS: number;
  event: SimEvent;
}

export interface HitCandidate {
  t: number; // parametric [0, 1] along segment P0 -> P1
  target: RangeTargetState;
  zone: HitZone;
  hitPos: Vec3;
}

/**
 * Exact closest-distance-squared between segment P0->P1 and segment Q0->Q1
 * (Ericson, Real-Time Collision Detection, 5.1.9). Returns { distSq, s, t }.
 */
export function segmentToSegmentClosest(
  p0: Vec3,
  p1: Vec3,
  q0: Vec3,
  q1: Vec3,
): { distSq: number; s: number; t: number } {
  const d1x = p1.x - p0.x, d1y = p1.y - p0.y, d1z = p1.z - p0.z;
  const d2x = q1.x - q0.x, d2y = q1.y - q0.y, d2z = q1.z - q0.z;
  const rx = p0.x - q0.x, ry = p0.y - q0.y, rz = p0.z - q0.z;

  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;

  let s = 0;
  let t = 0;
  const EPS = 1e-8;

  if (a <= EPS && e <= EPS) {
    return { distSq: rx * rx + ry * ry + rz * rz, s: 0, t: 0 };
  }
  if (a <= EPS) {
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= EPS) {
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom !== 0 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }

  const cx = p0.x + d1x * s - (q0.x + d2x * t);
  const cy = p0.y + d1y * s - (q0.y + d2y * t);
  const cz = p0.z + d1z * s - (q0.z + d2z * t);
  return { distSq: cx * cx + cy * cy + cz * cz, s, t };
}

export function segmentSphereIntersectT(p0: Vec3, p1: Vec3, center: Vec3, radius: number): number | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const fx = p0.x - center.x;
  const fy = p0.y - center.y;
  const fz = p0.z - center.z;

  const a = dx * dx + dy * dy + dz * dz;
  if (a < 1e-10) {
    return fx * fx + fy * fy + fz * fz <= radius * radius ? 0 : null;
  }
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const c = fx * fx + fy * fy + fz * fz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  const t2 = (-b + sqrtD) / (2 * a);
  if (t2 >= 0 && t2 <= 1) return t2;
  return null;
}

export function segmentCapsuleIntersectT(
  p0: Vec3,
  p1: Vec3,
  capA: Vec3,
  capB: Vec3,
  radius: number,
): number | null {
  const { distSq, s } = segmentToSegmentClosest(p0, p1, capA, capB);
  if (distSq <= radius * radius) return s;
  return null;
}

export function segmentAABBIntersectT(p0: Vec3, p1: Vec3, min: Vec3, max: Vec3): number | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;

  let tMin = 0;
  let tMax = 1;

  const axes: Array<[number, number, number, number]> = [
    [p0.x, dx, min.x, max.x],
    [p0.y, dy, min.y, max.y],
    [p0.z, dz, min.z, max.z],
  ];

  for (const [origin, dir, bMin, bMax] of axes) {
    if (Math.abs(dir) < 1e-9) {
      if (origin < bMin || origin > bMax) return null;
    } else {
      let t1 = (bMin - origin) / dir;
      let t2 = (bMax - origin) / dir;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }
  return tMin;
}

/**
 * Transform a world-space point into target-local space (target stands at target.position,
 * facing `facingYawRad`; local +X = target right, local +Y = up, local -Z = target front).
 */
function worldToTargetLocal(world: Vec3, origin: Vec3, yawRad: number): Vec3 {
  const rx = world.x - origin.x;
  const ry = world.y - origin.y;
  const rz = world.z - origin.z;
  const c = Math.cos(-yawRad);
  const s = Math.sin(-yawRad);
  return {
    x: rx * c + rz * s,
    y: ry,
    z: -rx * s + rz * c,
  };
}

export class UBallisticsWorldSubsystem {
  public readonly atmo: UAtmosphericSubsystem;
  public readonly terrain: UWorldTerrainMath;
  public projectiles: ProjectileState[] = [];
  private acousticQueue: AcousticJob[] = [];
  private zeroCache = new Map<string, number>();
  private nextProjectileId = 1;

  constructor(atmo: UAtmosphericSubsystem, terrain: UWorldTerrainMath) {
    this.atmo = atmo;
    this.terrain = terrain;
  }

  /**
   * Physical internal-ballistics barrel-length + propellant temperature muzzle velocity model.
   *   1. Barrel scaling: v_barrel = v_ref * (L / L_ref)^k
   *   2. Propellant temperature sensitivity (ACE3 / Bryan Litz): dV = (T - 15°C) * sensitivity_ms_per_C
   */
  public static computeBarrelMuzzleVelocity(weapon: WeaponSpec, ammo: AmmoSpec, tempC = 15): number {
    let vBase = ammo.muzzleVelRefMs;
    if (ammo.barrelExponent > 0 && weapon.barrelMm > 0 && ammo.refBarrelMm > 0) {
      const clampedRatio = Math.max(0.45, Math.min(1.85, weapon.barrelMm / ammo.refBarrelMm));
      vBase = ammo.muzzleVelRefMs * Math.pow(clampedRatio, ammo.barrelExponent);
    }
    const tempDeltaC = Math.max(-60, Math.min(50, tempC - 15));
    const tempShiftMs = tempDeltaC * (ammo.powderTempSensitivityMsPerC ?? 0);
    const maxShift = vBase * 0.12;
    return vBase + Math.max(-maxShift, Math.min(maxShift, tempShiftMs));
  }

  /**
   * Bryan Litz Aerodynamic Jump (radians): vertical gyroscopic precession on muzzle exit
   * into crosswind. Right-hand twist: Left-to-Right wind (+crosswindRightMs) jumps DOWN (-),
   * Right-to-Left wind (-crosswindRightMs) jumps UP (+). Inversely proportional to Sg.
   */
  public static computeAerodynamicJumpRad(
    crosswindRightMs: number,
    sg: number,
    twistInPerTurn: number,
  ): number {
    if (twistInPerTurn <= 0 || Math.abs(crosswindRightMs) < 1e-4) return 0;
    return -(crosswindRightMs / 10) * (0.00022 / Math.max(1.0, sg));
  }

  /**
   * Exact Mach Cone half-angle (radians) for supersonic N-wave ballistic crack geometry.
   */
  public static computeMachConeAngleRad(mach: number): number {
    if (mach <= 1.0) return Math.PI / 2;
    return Math.asin(1 / mach);
  }

  /**
   * Exact Don Miller (2005) Gyroscopic Stability Factor (Sg).
   * Uses actual barrel muzzle velocity and local atmospheric temperature/pressure.
   */
  public static computeMillerSg(
    ammo: AmmoSpec,
    twistInPerTurn: number,
    tempC: number,
    pressureHpa: number,
    muzzleVelMs?: number,
  ): number {
    if (ammo.diameterIn >= 1.0 || twistInPerTurn <= 0) return 2.5;
    const d = ammo.diameterIn;
    const tCal = twistInPerTurn / d;
    const lCal = ammo.lengthIn / d;
    const vFps = (muzzleVelMs ?? ammo.muzzleVelRefMs) * MPS_TO_FPS;
    const tempF = (tempC * 9) / 5 + 32;
    const pInHg = pressureHpa * 0.02952998;
    const sgBase = (30 * ammo.massGrains) / (tCal * tCal * d * d * d * lCal * (1 + lCal * lCal));
    const velCorr = Math.pow(Math.max(100, vFps) / 2800, 1 / 3);
    const atmoCorr = ((tempF + 460) / 519) * (29.92 / Math.max(15, pInHg));
    return sgBase * velCorr * atmoCorr;
  }

  /**
   * Exact Bryan Litz empirical spin drift (meters) at time-of-flight t (seconds).
   */
  public static computeLitzSpinDriftM(sg: number, tofS: number): number {
    return 0.0254 * 1.25 * (sg + 1.2) * Math.pow(Math.max(0, tofS), 1.83);
  }

  /**
   * SAAMI Conservation-of-Momentum Free Recoil.
   * When bareMuzzle = true, computes standard SAAMI bare-muzzle free recoil (no brake/suppressor).
   */
  public static computeSAAMIRecoil(
    weapon: WeaponSpec,
    ammo: AmmoSpec,
    suppressed = weapon.suppressed,
    bareMuzzle = false,
  ): { momentumNs: number; energyJ: number } {
    const vMuzzle = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(weapon, ammo);
    const pellets = ammo.pellets ?? 1;
    const mEjectaKg = ammo.massKg * pellets;
    const mPowderKg = ammo.powderChargeGrains * GRAINS_TO_KG;
    const gasAttenuation = bareMuzzle
      ? 1.0
      : 1 - (suppressed ? weapon.suppressorGasFactor : weapon.brakeGasReduction);
    const pRecoil =
      mEjectaKg * vMuzzle + ammo.gasVelMultiplier * Math.max(0, gasAttenuation) * mPowderKg * vMuzzle;
    const energyJ = (pRecoil * pRecoil) / (2 * Math.max(0.3, weapon.massKg));
    return { momentumNs: pRecoil, energyJ };
  }

  /**
   * Orthonormal basis + Box-Muller 2D Gaussian dispersion (Fixes Bug #4: no diagonal bias, always normalized).
   */
  public static applyNormalizedGaussianDispersion(
    dir: Vec3,
    totalMoa: number,
    rng: () => number = Math.random,
  ): Vec3 {
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const fx = dir.x / len;
    const fy = dir.y / len;
    const fz = dir.z / len;

    // Build orthonormal (right, up) perpendicular to forward
    const upRef = Math.abs(fy) < 0.99 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    // right = normalize(forward x upRef)
    let rx = fy * upRef.z - fz * upRef.y;
    let ry = fz * upRef.x - fx * upRef.z;
    let rz = fx * upRef.y - fy * upRef.x;
    const rLen = Math.hypot(rx, ry, rz) || 1;
    rx /= rLen;
    ry /= rLen;
    rz /= rLen;

    // up = right x forward
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    if (totalMoa <= 0) return { x: fx, y: fy, z: fz };

    // 1 MOA extreme spread ≈ 2.90888e-4 rad; map 95% (2-sigma) diameter = totalMoa -> sigma = totalMoa_rad / 4
    const moaRad = (totalMoa / 60) * (Math.PI / 180);
    const sigma = moaRad * 0.25;

    const u1 = Math.max(1e-7, rng());
    const u2 = rng();
    const mag = Math.sqrt(-2.0 * Math.log(u1)) * sigma;
    const theta = 2.0 * Math.PI * u2;
    const dRight = mag * Math.cos(theta);
    const dUp = mag * Math.sin(theta);

    const nx = fx + rx * dRight + ux * dUp;
    const ny = fy + ry * dRight + uy * dUp;
    const nz = fz + rz * dRight + uz * dUp;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    return { x: nx / nLen, y: ny / nLen, z: nz / nLen };
  }

  public static evalAccel(
    pos: Vec3,
    vel: Vec3,
    age: number,
    ammo: AmmoSpec,
    sg: number,
    atmo: Pick<UAtmosphericSubsystem, 'cAirMs' | 'getDensityAtY' | 'getWindAtY' | 'getCoriolisOmega'>,
    rightVec: Vec3 | null,
    includeGusts = true,
  ): Vec3 {
    const rho = atmo.getDensityAtY(pos.y);
    const wind = atmo.getWindAtY(pos.y, includeGusts);
    const rvx = vel.x - wind.x;
    const rvy = vel.y - wind.y;
    const rvz = vel.z - wind.z;
    const vRel = Math.hypot(rvx, rvy, rvz) || 1e-6;
    const mach = vRel / atmo.cAirMs;

    const table = ammo.dragModel === 'G7' ? G7_TABLE : G1_TABLE;
    const cd = interpCd(table, mach);
    let effBc = ammo.dragModel === 'G7' ? ammo.bcG7 : ammo.bcG1;
    if (sg < 1.3) effBc *= 0.88;
    if (mach > 0.85 && mach < 1.15) effBc *= 0.96;

    const dragFactor = -(Math.PI / 8) * rho * (cd / (effBc * BC_IMPERIAL_TO_SI)) * vRel;
    let ax = dragFactor * rvx;
    let ay = dragFactor * rvy - GRAVITY_MS2;
    let az = dragFactor * rvz;

    // Rocket sustainer boost (e.g., AT-7 85mm HEAT rocket ignites after safe-arming delay)
    if (ammo.boostVelMs && age >= 0.08 && age <= 0.45) {
      const spd = Math.hypot(vel.x, vel.y, vel.z) || 1;
      if (spd < ammo.boostVelMs) {
        const thrustA = (ammo.boostVelMs - ammo.muzzleVelRefMs) / 0.37;
        ax += (vel.x / spd) * thrustA;
        ay += (vel.y / spd) * thrustA;
        az += (vel.z / spd) * thrustA;
      }
    }

    // 3D Earth Rotation Coriolis & Eotvos: a_cor = -2 * (Omega x v)
    const om = atmo.getCoriolisOmega();
    ax += -2 * (om.y * vel.z - om.z * vel.y);
    ay += -2 * (om.z * vel.x - om.x * vel.z);
    az += -2 * (om.x * vel.y - om.y * vel.x);

    // Bryan Litz continuous spin drift acceleration along local right vector
    if (rightVec && age > 0.01 && ammo.diameterIn < 1.0) {
      const sdAccel = 0.0254 * 1.25 * (sg + 1.2) * 1.5189 * Math.pow(age, -0.17);
      ax += rightVec.x * sdAccel;
      az += rightVec.z * sdAccel;
    }

    return { x: ax, y: ay, z: az };
  }

  public static rk4Step(
    p: { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; ammo: AmmoSpec; sg: number; rightVec: Vec3 | null },
    dt: number,
    atmo: Pick<UAtmosphericSubsystem, 'cAirMs' | 'getDensityAtY' | 'getWindAtY' | 'getCoriolisOmega'>,
    includeGusts = true,
  ): void {
    const s0 = { x: p.x, y: p.y, z: p.z };
    const v0 = { x: p.vx, y: p.vy, z: p.vz };
    const a1 = UBallisticsWorldSubsystem.evalAccel(s0, v0, p.age, p.ammo, p.sg, atmo, p.rightVec, includeGusts);

    const s2 = { x: s0.x + 0.5 * dt * v0.x, y: s0.y + 0.5 * dt * v0.y, z: s0.z + 0.5 * dt * v0.z };
    const v2 = { x: v0.x + 0.5 * dt * a1.x, y: v0.y + 0.5 * dt * a1.y, z: v0.z + 0.5 * dt * a1.z };
    const a2 = UBallisticsWorldSubsystem.evalAccel(s2, v2, p.age + 0.5 * dt, p.ammo, p.sg, atmo, p.rightVec, includeGusts);

    const s3 = { x: s0.x + 0.5 * dt * v2.x, y: s0.y + 0.5 * dt * v2.y, z: s0.z + 0.5 * dt * v2.z };
    const v3 = { x: v0.x + 0.5 * dt * a2.x, y: v0.y + 0.5 * dt * a2.y, z: v0.z + 0.5 * dt * a2.z };
    const a3 = UBallisticsWorldSubsystem.evalAccel(s3, v3, p.age + 0.5 * dt, p.ammo, p.sg, atmo, p.rightVec, includeGusts);

    const s4 = { x: s0.x + dt * v3.x, y: s0.y + dt * v3.y, z: s0.z + dt * v3.z };
    const v4 = { x: v0.x + dt * a3.x, y: v0.y + dt * a3.y, z: v0.z + dt * a3.z };
    const a4 = UBallisticsWorldSubsystem.evalAccel(s4, v4, p.age + dt, p.ammo, p.sg, atmo, p.rightVec, includeGusts);

    p.x += (dt / 6) * (v0.x + 2 * v2.x + 2 * v3.x + v4.x);
    p.y += (dt / 6) * (v0.y + 2 * v2.y + 2 * v3.y + v4.y);
    p.z += (dt / 6) * (v0.z + 2 * v2.z + 2 * v3.z + v4.z);
    p.vx += (dt / 6) * (a1.x + 2 * a2.x + 2 * a3.x + a4.x);
    p.vy += (dt / 6) * (a1.y + 2 * a2.y + 2 * a3.y + a4.y);
    p.vz += (dt / 6) * (a1.z + 2 * a2.z + 2 * a3.z + a4.z);
    p.age += dt;
  }

  /**
   * Cached RK4 Zeroing Solver (Fixes Bug #7: O(1) lookup per shot).
   */
  public getZeroPitchRad(weapon: WeaponSpec, ammo: AmmoSpec, zeroDistM: number): number {
    const key = `${weapon.id}|${ammo.id}|${zeroDistM}|${this.atmo.getCacheKey()}`;
    const cached = this.zeroCache.get(key);
    if (cached !== undefined) return cached;
    const solved = UBallisticsWorldSubsystem.solveZeroPitchRad(weapon, ammo, zeroDistM, this.atmo);
    this.zeroCache.set(key, solved);
    return solved;
  }

  public clearZeroCache(): void {
    this.zeroCache.clear();
  }

  public getZeroCacheSize(): number {
    return this.zeroCache.size;
  }

  public static solveZeroPitchRad(
    weapon: WeaponSpec,
    ammo: AmmoSpec,
    zeroDistM: number,
    atmo: UAtmosphericSubsystem,
  ): number {
    const vMuzzle = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(weapon, ammo, atmo.tempC);
    const sg = UBallisticsWorldSubsystem.computeMillerSg(ammo, weapon.twistIn, atmo.tempC, atmo.basePressureHpa, vMuzzle);
    let pitch = 0.002;
    const stillAtmo = {
      cAirMs: atmo.cAirMs,
      getDensityAtY: () => atmo.rhoBaseKgM3,
      getWindAtY: () => ({ x: 0, y: 0, z: 0 }),
      getCoriolisOmega: () => ({ x: 0, y: 0, z: 0 }),
    };

    for (let iter = 0; iter < 6; iter++) {
      const p = {
        x: 0,
        y: -weapon.hobM,
        z: 0,
        vx: 0,
        vy: vMuzzle * Math.sin(pitch),
        vz: -vMuzzle * Math.cos(pitch),
        age: 0,
        ammo,
        sg,
        rightVec: null as Vec3 | null,
      };
      const stepDt = 0.004;
      while (-p.z < zeroDistM && p.age < 5.0) {
        const prevZ = p.z;
        const prevY = p.y;
        UBallisticsWorldSubsystem.rk4Step(p, stepDt, stillAtmo, false);
        if (-p.z >= zeroDistM) {
          // Linear interpolation to exact zeroDistM plane
          const frac = (zeroDistM - -prevZ) / Math.max(1e-6, -p.z - -prevZ);
          p.y = prevY + (p.y - prevY) * frac;
          break;
        }
      }
      pitch -= p.y / Math.max(10, zeroDistM);
    }
    return pitch;
  }

  public static generateDopeTable(
    weapon: WeaponSpec,
    ammo: AmmoSpec,
    zeroDistM: number,
    atmo: UAtmosphericSubsystem,
    rangesM: number[] = [100, 200, 300, 400, 500, 600, 800],
  ): DopeTable {
    const effectiveMuzzleVelMs = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(weapon, ammo, atmo.tempC);
    const sg = UBallisticsWorldSubsystem.computeMillerSg(
      ammo,
      weapon.twistIn,
      atmo.tempC,
      atmo.basePressureHpa,
      effectiveMuzzleVelMs,
    );
    const zeroPitch = UBallisticsWorldSubsystem.solveZeroPitchRad(weapon, ammo, zeroDistM, atmo);
    const recoil = UBallisticsWorldSubsystem.computeSAAMIRecoil(weapon, ammo, weapon.suppressed, false);

    // Apply Bryan Litz aerodynamic jump from crosswind at muzzle height (shooting North -Z, right is +X)
    const muzzleWind = atmo.getWindAtY(1.5, false);
    const aeroJumpRad = UBallisticsWorldSubsystem.computeAerodynamicJumpRad(muzzleWind.x, sg, weapon.twistIn);
    const launchPitch = zeroPitch + aeroJumpRad;

    const p = {
      x: 0,
      y: -weapon.hobM,
      z: 0,
      vx: 0,
      vy: effectiveMuzzleVelMs * Math.sin(launchPitch),
      vz: -effectiveMuzzleVelMs * Math.cos(launchPitch),
      age: 0,
      ammo,
      sg,
      rightVec: { x: 1, y: 0, z: 0 } as Vec3,
    };

    const rows: DopeRow[] = [];
    let rIdx = 0;
    const stepDt = 0.002;
    while (rIdx < rangesM.length && p.age < 7.0) {
      const prev = { ...p };
      UBallisticsWorldSubsystem.rk4Step(p, stepDt, atmo, false);
      while (rIdx < rangesM.length && -p.z >= rangesM[rIdx]) {
        const targetRange = rangesM[rIdx];
        const frac = (targetRange - -prev.z) / Math.max(1e-6, -p.z - -prev.z);
        const yInterp = prev.y + (p.y - prev.y) * frac;
        const xInterp = prev.x + (p.x - prev.x) * frac;
        const vxInterp = prev.vx + (p.vx - prev.vx) * frac;
        const vyInterp = prev.vy + (p.vy - prev.vy) * frac;
        const vzInterp = prev.vz + (p.vz - prev.vz) * frac;
        const tof = prev.age + (p.age - prev.age) * frac;
        const v = Math.hypot(vxInterp, vyInterp, vzInterp);
        const energyJ = 0.5 * ammo.massKg * v * v;
        const spinDriftM = UBallisticsWorldSubsystem.computeLitzSpinDriftM(sg, tof);

        rows.push({
          rangeM: targetRange,
          velMs: v,
          mach: v / atmo.cAirMs,
          energyJ,
          tofS: tof,
          dropCm: yInterp * 100,
          elevMil: -(yInterp / targetRange) * 1000,
          windCm: xInterp * 100,
          windMil: -(xInterp / targetRange) * 1000,
          spinDriftCm: spinDriftM * 100,
        });
        rIdx++;
      }
    }

    return {
      weaponId: weapon.id,
      ammoId: ammo.id,
      effectiveMuzzleVelMs,
      sg,
      zeroDistM,
      zeroPitchMil: zeroPitch * 1000,
      recoilEnergyJ: recoil.energyJ,
      recoilMomentumNs: recoil.momentumNs,
      rows,
    };
  }

  public spawnProjectile(
    origin: Vec3,
    dir: Vec3,
    weapon: WeaponSpec,
    ammo: AmmoSpec,
    fromPlayer: boolean,
    thermalMoa: number,
    events: SimEvent[],
    rng: () => number = Math.random,
  ): void {
    const vMuzzle = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(weapon, ammo, this.atmo.tempC);
    const sg = UBallisticsWorldSubsystem.computeMillerSg(
      ammo,
      weapon.twistIn,
      this.atmo.tempC,
      this.atmo.basePressureHpa,
      vMuzzle,
    );
    const pellets = ammo.pellets ?? 1;
    const totalMoa = (ammo.spreadMOA ?? weapon.moa) + thermalMoa;
    const muzzleWind = this.atmo.getWindAtY(origin.y, true);

    for (let k = 0; k < pellets; k++) {
      const spreadDir = UBallisticsWorldSubsystem.applyNormalizedGaussianDispersion(dir, totalMoa, rng);
      const hLen = Math.hypot(spreadDir.x, spreadDir.z) || 1;
      const rightVec: Vec3 = { x: -spreadDir.z / hLen, y: 0, z: spreadDir.x / hLen };

      // Bryan Litz aerodynamic jump from crosswind component along rightVec
      const crosswindRight = muzzleWind.x * rightVec.x + muzzleWind.z * rightVec.z;
      const jumpRad = UBallisticsWorldSubsystem.computeAerodynamicJumpRad(crosswindRight, sg, weapon.twistIn);
      const jx = spreadDir.x;
      const jy = spreadDir.y + jumpRad;
      const jz = spreadDir.z;
      const jLen = Math.hypot(jx, jy, jz) || 1;

      this.projectiles.push({
        id: this.nextProjectileId++,
        x: origin.x,
        y: origin.y,
        z: origin.z,
        prevX: origin.x,
        prevY: origin.y,
        prevZ: origin.z,
        vx: (jx / jLen) * vMuzzle,
        vy: (jy / jLen) * vMuzzle,
        vz: (jz / jLen) * vMuzzle,
        ammo,
        weaponId: weapon.id,
        muzzleVelMs: vMuzzle,
        sg,
        rightVec,
        age: 0,
        maxAge: ammo.explosiveLethalM ? 6.5 : 4.5,
        fromPlayer,
        crackedPlayer: false,
        bounces: 0,
      });
    }

    events.push({ type: 'SHELL_EJECT', weaponClass: weapon.weaponClass });
  }

  /**
   * Swept line-segment hit test against a single RangeTarget (Fixes Bug #1 & Bug #6).
   * Tests ALL 5 anatomical zones (head, thorax, abdomen, left/right arms, left/right legs)
   * or steel IPSC/gong geometry and returns the earliest parametric intersection `t in [0, 1]`.
   */
  public static intersectSegmentTarget(p0: Vec3, p1: Vec3, target: RangeTargetState): HitCandidate | null {
    if (!target.alive && target.kind === 'anatomical') return null;

    const l0 = worldToTargetLocal(p0, target.position, target.facingYawRad);
    const l1 = worldToTargetLocal(p1, target.position, target.facingYawRad);

    // Quick broad-phase sphere check in local space (center y=0.95, radius=1.25m)
    if (segmentSphereIntersectT(l0, l1, { x: 0, y: 0.95, z: 0 }, 1.25) === null) {
      return null;
    }

    let bestT = Infinity;
    let bestZone: HitZone | null = null;

    if (target.kind === 'steel_gong') {
      const t = segmentSphereIntersectT(l0, l1, { x: 0, y: 1.25, z: 0 }, 0.24);
      if (t !== null) {
        bestT = t;
        bestZone = 'steel';
      }
    } else if (target.kind === 'steel_ipsc') {
      const t = segmentAABBIntersectT(l0, l1, { x: -0.24, y: 0.72, z: -0.06 }, { x: 0.24, y: 1.62, z: 0.06 });
      if (t !== null) {
        bestT = t;
        bestZone = 'steel';
      }
    } else {
      // Full 5-Zone Anatomical Target (clean non-overlapping anatomical heights):
      // 1. Head sphere (y=1.68, r=0.125 -> 1.555..1.805m)
      const tHead = segmentSphereIntersectT(l0, l1, { x: 0, y: 1.68, z: 0 }, 0.125);
      if (tHead !== null && tHead < bestT) {
        bestT = tHead;
        bestZone = 'head';
      }
      // 2. Thorax / NIJ Plate Carrier capsule (y=1.28..1.46, r=0.17 -> 1.11..1.63m)
      const tThorax = segmentCapsuleIntersectT(l0, l1, { x: 0, y: 1.28, z: 0 }, { x: 0, y: 1.46, z: 0 }, 0.17);
      if (tThorax !== null && tThorax < bestT) {
        bestT = tThorax;
        bestZone = 'thorax';
      }
      // 3. Abdomen / Pelvis capsule below plate (y=0.92..0.98, r=0.165 -> 0.755..1.145m)
      const tAbdomen = segmentCapsuleIntersectT(l0, l1, { x: 0, y: 0.92, z: 0 }, { x: 0, y: 0.98, z: 0 }, 0.165);
      if (tAbdomen !== null && tAbdomen < bestT) {
        bestT = tAbdomen;
        bestZone = 'abdomen';
      }
      // 4. Left & Right Arms capsules (x=±0.29, y=0.86..1.44, r=0.085) — Fixes Bug #6!
      const tArmL = segmentCapsuleIntersectT(l0, l1, { x: -0.29, y: 0.86, z: 0 }, { x: -0.29, y: 1.44, z: 0 }, 0.085);
      if (tArmL !== null && tArmL < bestT) {
        bestT = tArmL;
        bestZone = 'arms';
      }
      const tArmR = segmentCapsuleIntersectT(l0, l1, { x: 0.29, y: 0.86, z: 0 }, { x: 0.29, y: 1.44, z: 0 }, 0.085);
      if (tArmR !== null && tArmR < bestT) {
        bestT = tArmR;
        bestZone = 'arms';
      }
      // 5. Left & Right Legs capsules (x=±0.11, y=0.06..0.72, r=0.095)
      const tLegL = segmentCapsuleIntersectT(l0, l1, { x: -0.11, y: 0.06, z: 0 }, { x: -0.11, y: 0.72, z: 0 }, 0.095);
      if (tLegL !== null && tLegL < bestT) {
        bestT = tLegL;
        bestZone = 'legs';
      }
      const tLegR = segmentCapsuleIntersectT(l0, l1, { x: 0.11, y: 0.06, z: 0 }, { x: 0.11, y: 0.72, z: 0 }, 0.095);
      if (tLegR !== null && tLegR < bestT) {
        bestT = tLegR;
        bestZone = 'legs';
      }
    }

    if (bestZone === null) return null;

    return {
      t: bestT,
      target,
      zone: bestZone,
      hitPos: {
        x: p0.x + (p1.x - p0.x) * bestT,
        y: p0.y + (p1.y - p0.y) * bestT,
        z: p0.z + (p1.z - p0.z) * bestT,
      },
    };
  }

  public tick(
    dt: number,
    playerPos: Vec3,
    targets: RangeTargetState[],
    events: SimEvent[],
    onTargetHit?: (hit: {
      target: RangeTargetState;
      zone: HitZone;
      rangeM: number;
      impactVelMs: number;
      impactMach: number;
      energyJ: number;
      tofS: number;
      penetrated: boolean;
      dropCm: number;
      wallbangMaterial?: string;
    }) => void,
    rng: () => number = Math.random,
    barriers: BallisticBarrierState[] = [],
  ): void {
    // Drain speed-of-sound delayed acoustic events (e.g. steel ping returning from 500m!)
    for (let i = this.acousticQueue.length - 1; i >= 0; i--) {
      this.acousticQueue[i].delayS -= dt;
      if (this.acousticQueue[i].delayS <= 0) {
        events.push(this.acousticQueue[i].event);
        this.acousticQueue.splice(i, 1);
      }
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.prevX = p.x;
      p.prevY = p.y;
      p.prevZ = p.z;

      // Two RK4 substeps per 60Hz tick for smooth curved trajectory + exact swept segment testing
      const substeps = 2;
      const subDt = dt / substeps;
      let terminated = false;

      for (let s = 0; s < substeps && !terminated; s++) {
        const segStart: Vec3 = { x: p.x, y: p.y, z: p.z };
        UBallisticsWorldSubsystem.rk4Step(p, subDt, this.atmo, true);
        const segEnd: Vec3 = { x: p.x, y: p.y, z: p.z };
        const speed = Math.hypot(p.vx, p.vy, p.vz);
        const mach = speed / this.atmo.cAirMs;

        // 0. Test swept segment against structural ballistic cover barriers (wallbang penetration & ricochet)
        let bestBarrierHit = null;
        for (const barrier of barriers) {
          const bh = UBallisticPenetrationSubsystem.intersectSegmentBarrier(segStart, segEnd, barrier);
          if (bh && (!bestBarrierHit || bh.t < bestBarrierHit.t)) {
            bestBarrierHit = bh;
          }
        }

        // 1. Test swept segment against all range targets (choose earliest t)
        let bestHit: HitCandidate | null = null;
        for (const target of targets) {
          const hit = UBallisticsWorldSubsystem.intersectSegmentTarget(segStart, segEnd, target);
          if (hit && (!bestHit || hit.t < bestHit.t)) {
            bestHit = hit;
          }
        }

        // Resolve structural barrier first if projectile meets cover before target
        if (bestBarrierHit && (!bestHit || bestBarrierHit.t < bestHit.t)) {
          const b = bestBarrierHit.barrier;
          b.hitsCount += 1;
          const outcome = UBallisticPenetrationSubsystem.resolveBarrierImpact(
            p.ammo,
            { x: p.vx, y: p.vy, z: p.vz },
            bestBarrierHit.entryPos,
            bestBarrierHit.normal,
            b.thicknessM,
            b.material,
            rng,
          );

          events.push({
            type: 'BARRIER_IMPACT',
            barrierId: b.id,
            barrierLabel: b.label,
            material: b.material,
            materialName: outcome.material.name,
            outcome: outcome.kind,
            pos: bestBarrierHit.entryPos,
            exitPos: outcome.exitPosition,
            normal: bestBarrierHit.normal,
            entryVelMs: speed,
            exitVelMs: outcome.exitVelocityMs,
            thicknessMm: Math.round(b.thicknessM * 1000),
            spallColorHex: outcome.material.spallColorHex,
          });

          if (p.ammo.explosiveLethalM) {
            this.applyExplosiveBlast(bestBarrierHit.entryPos, p.ammo, targets, events, rng);
            terminated = true;
            break;
          }

          if (outcome.kind === 'penetrated') {
            b.penetrationsCount += 1;
            b.integrityPct = Math.max(25, b.integrityPct - p.ammo.massKg * speed * 0.14);
            p.x = outcome.exitPosition.x;
            p.y = outcome.exitPosition.y;
            p.z = outcome.exitPosition.z;
            p.vx = outcome.exitDirection.x * outcome.exitVelocityMs;
            p.vy = outcome.exitDirection.y * outcome.exitVelocityMs;
            p.vz = outcome.exitDirection.z * outcome.exitVelocityMs;
            p.penetratedBarriers = (p.penetratedBarriers ?? 0) + 1;
            p.lastPenetratedMaterial = outcome.material.name;
            continue;
          } else if (outcome.kind === 'ricochet' && p.bounces < 2) {
            p.x = outcome.exitPosition.x;
            p.y = outcome.exitPosition.y;
            p.z = outcome.exitPosition.z;
            p.vx = outcome.exitDirection.x * outcome.exitVelocityMs;
            p.vy = outcome.exitDirection.y * outcome.exitVelocityMs;
            p.vz = outcome.exitDirection.z * outcome.exitVelocityMs;
            p.bounces += 1;
            const distFromPlayer = Math.hypot(
              bestBarrierHit.entryPos.x - playerPos.x,
              bestBarrierHit.entryPos.y - playerPos.y,
              bestBarrierHit.entryPos.z - playerPos.z,
            );
            this.acousticQueue.push({
              delayS: distFromPlayer / Math.max(250, this.atmo.cAirMs),
              event: { type: 'RICOCHET', pos: bestBarrierHit.entryPos },
            });
            continue;
          } else {
            b.integrityPct = Math.max(30, b.integrityPct - p.ammo.massKg * speed * 0.08);
            terminated = true;
            break;
          }
        }

        if (bestHit) {
          // Compute impact obliquity cos(theta) against target front plate normal
          const plateNormalX = Math.sin(bestHit.target.facingYawRad);
          const plateNormalZ = Math.cos(bestHit.target.facingYawRad);
          const invSpd = 1 / Math.max(1e-6, speed);
          const cosObliquity = Math.abs((p.vx * invSpd) * plateNormalX + (p.vz * invSpd) * plateNormalZ);

          const wasAlive = bestHit.target.alive;
          const res = UTerminalBallistics.resolveAnatomicalTargetHit(
            bestHit.target,
            bestHit.zone,
            p.ammo,
            speed,
            p.muzzleVelMs,
            cosObliquity,
            rng,
          );
          const killed = bestHit.target.kind === 'anatomical' && wasAlive && !bestHit.target.alive;
          const distFromPlayer = Math.hypot(
            bestHit.hitPos.x - playerPos.x,
            bestHit.hitPos.y - playerPos.y,
            bestHit.hitPos.z - playerPos.z,
          );
          const soundDelayS = distFromPlayer / Math.max(250, this.atmo.cAirMs);

          events.push({
            type: 'IMPACT_TARGET',
            targetId: bestHit.target.id,
            targetLabel: bestHit.target.label,
            kind: bestHit.target.kind,
            zone: bestHit.zone,
            rangeM: bestHit.target.rangeM,
            impactVelMs: speed,
            energyJ: res.kineticEnergyJ,
            tofS: p.age,
            penetrated: res.penetrated,
            killed,
            damageApplied: res.damageApplied,
            pos: bestHit.hitPos,
            impactDir: { x: p.vx * invSpd, y: p.vy * invSpd, z: p.vz * invSpd },
          });

          if (bestHit.zone === 'steel') {
            // Transfer physical linear-to-angular momentum impulse to hanging AR500 steel gong/IPSC pendulum!
            const momentumNs = p.ammo.massKg * speed * 1.25;
            const inertiaKgM2 = bestHit.target.kind === 'steel_gong' ? 0.52 : 0.96;
            const leverM = bestHit.target.kind === 'steel_gong' ? 0.42 : 0.55;
            bestHit.target.gongAngVelRadS = Math.min(
              14,
              (bestHit.target.gongAngVelRadS ?? 0) + (momentumNs * leverM) / inertiaKgM2,
            );

            this.acousticQueue.push({
              delayS: soundDelayS,
              event: { type: 'STEEL_PING', rangeM: bestHit.target.rangeM, pos: bestHit.hitPos },
            });
          }

          onTargetHit?.({
            target: bestHit.target,
            zone: bestHit.zone,
            rangeM: bestHit.target.rangeM,
            impactVelMs: speed,
            impactMach: mach,
            energyJ: res.kineticEnergyJ,
            tofS: p.age,
            penetrated: res.penetrated,
            dropCm: (bestHit.hitPos.y - (bestHit.target.position.y + 1.25)) * 100,
            wallbangMaterial: p.lastPenetratedMaterial,
          });

          if (p.ammo.explosiveLethalM) {
            this.applyExplosiveBlast(bestHit.hitPos, p.ammo, targets, events, rng);
          }

          terminated = true;
          break;
        }

        // 2. Test terrain intersection along segment
        const groundY = this.terrain.getHeight(p.x, p.z);
        if (p.y <= groundY || p.age >= p.maxAge) {
          const norm = this.terrain.getNormal(p.x, p.z);
          const dot = (p.vx * norm.x + p.vy * norm.y + p.vz * norm.z) / (speed || 1);
          const impactPos: Vec3 = { x: p.x, y: groundY, z: p.z };

          // Grazing-angle specular ricochet
          if (!p.ammo.explosiveLethalM && p.bounces < 1 && Math.abs(dot) < 0.22 && rng() < 0.35 && p.age < 2.0) {
            p.vx = (p.vx - 2 * dot * speed * norm.x) * 0.56;
            p.vy = Math.abs((p.vy - 2 * dot * speed * norm.y) * 0.56);
            p.vz = (p.vz - 2 * dot * speed * norm.z) * 0.56;
            p.y = groundY + 0.05;
            p.bounces += 1;
            events.push({ type: 'RICOCHET', pos: impactPos });
            continue;
          }

          const surface = this.terrain.getSurface(p.x, p.z);
          events.push({ type: 'IMPACT_GROUND', pos: impactPos, surface, explosive: !!p.ammo.explosiveLethalM });
          if (p.ammo.explosiveLethalM) {
            this.applyExplosiveBlast(impactPos, p.ammo, targets, events, rng);
          }
          terminated = true;
          break;
        }
      }

      if (terminated) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private applyExplosiveBlast(
    pos: Vec3,
    ammo: AmmoSpec,
    targets: RangeTargetState[],
    events: SimEvent[],
    rng: () => number = Math.random,
  ): void {
    const lethalM = ammo.explosiveLethalM ?? 5.0;
    const fragM = ammo.explosiveFragM ?? 15.0;
    const tntEquivalentKg = ammo.caliberMm >= 70 ? 0.55 : 0.045;
    events.push({ type: 'EXPLOSION', pos, lethalRadiusM: lethalM, tntEquivalentKg });

    // Spawn 16 physical Gurney/Mott high-velocity steel shrapnel fragments into the RK4 ballistics solver!
    // Structural cover barriers genuinely intercept these fragments.
    const fragAmmo: AmmoSpec = {
      ...ammo,
      id: 'shrapnel_steel_frag',
      name: 'Explosive Steel Fragment',
      caliberMm: 4.5,
      diameterIn: 0.177,
      lengthIn: 0.25,
      massGrains: 18,
      massKg: 0.00116,
      dragModel: 'G1',
      bcG1: 0.032,
      bcG7: 0.016,
      muzzleVelRefMs: 1180,
      penNIJ: 'FRAG',
      armorPenMmRHA: 3.0,
      baseDamage: 38,
      explosiveLethalM: undefined,
      explosiveFragM: undefined,
      tracerColorHex: '#f97316',
      supersonic: true,
    };
    const fragCount = 16;
    for (let k = 0; k < fragCount; k++) {
      const az = (k / fragCount) * Math.PI * 2 + (rng() - 0.5) * 0.28;
      const elev = 0.06 + rng() * 0.42;
      const spd = 920 + rng() * 380;
      const cosE = Math.cos(elev);
      this.projectiles.push({
        id: this.nextProjectileId++,
        x: pos.x,
        y: pos.y + 0.35,
        z: pos.z,
        prevX: pos.x,
        prevY: pos.y + 0.35,
        prevZ: pos.z,
        vx: Math.cos(az) * cosE * spd,
        vy: Math.sin(elev) * spd,
        vz: Math.sin(az) * cosE * spd,
        ammo: fragAmmo,
        weaponId: 'shrapnel',
        muzzleVelMs: spd,
        sg: 1.5,
        rightVec: { x: -Math.sin(az), y: 0, z: Math.cos(az) },
        age: 0,
        maxAge: 0.65,
        fromPlayer: true,
        crackedPlayer: false,
        bounces: 1,
        isFragment: true,
      });
    }

    for (const target of targets) {
      const dist = Math.hypot(target.position.x - pos.x, target.position.z - pos.z);
      if (dist <= fragM) {
        const falloff = dist <= lethalM ? 1.0 : 1 - (dist - lethalM) / Math.max(1, fragM - lethalM);
        const dmg = ammo.baseDamage * falloff;
        if (target.kind === 'anatomical') {
          target.zones.thorax = Math.max(0, target.zones.thorax - dmg);
          if (target.zones.thorax <= 0) {
            target.alive = false;
            target.knockdownTimerS = target.resetAfterS;
          }
        } else {
          target.knockdownTimerS = 2.5;
          target.gongAngVelRadS = Math.min(14, (target.gongAngVelRadS ?? 0) + 8.5 * falloff);
        }
        target.hitCount += 1;
        target.lastHitZone = target.kind === 'anatomical' ? 'thorax' : 'steel';
        target.lastHitPenetrated = true;
      }
    }
  }
}
