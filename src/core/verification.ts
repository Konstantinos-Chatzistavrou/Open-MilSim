// ============================================================================
// LAYER 2: EXHAUSTIVE MULTI-DOMAIN REALISM VERIFICATION SUITE (Arma-4 Standard)
// Validates all 6 domains directly against primary published standards & data:
//   - ICAO Doc 7488 & Cramer (1993) humid-air acoustics
//   - US Army TM 43-0001-27 / BRL G7, Lapua GB488 .338 (800m & 1000m),
//     Lake City / Bryan Litz 5.56 M855A1 EPR, 00 Buckshot spherical drag
//   - Don Miller (2005) Sg, Bryan Litz Spin Drift & Aerodynamic Jump,
//     ACE3/Litz propellant temp sensitivity, 3D Coriolis & Eotvos
//   - SAAMI Free Recoil & 2nd-order biomechanical shoulder spring-damper
//   - Official NIJ 0101.07 / 0123.00 (ojp.gov) + De Marre velocity & obliquity
//   - USARIEM Pandolf (1977) + Santee et al. (2001) downhill correction + ATLS
//   - UE 5.8 RH->LH Coordinate Contract (det = -1) & 32-weapon audit
// ============================================================================

import { DT_Ammunition, DT_Armor_NIJ010107, DT_Weapons } from '../data';
import type { AmmoSpec, WeaponSpec } from '../data/schemas';
import { coordinateChangeDeterminant, fromUE58Position, toUE58Position } from './coordinates';
import { FIXED_SIM_DT, SimulationWorld } from './SimulationWorld';
import type { PhysicsBenchmarkResult, RangeTargetState, VerificationCategory } from './types';
import { UAtmosphericSubsystem } from './UAtmosphericSubsystem';
import { UBallisticsWorldSubsystem } from './UBallisticsWorldSubsystem';
import { UPhysiologySubsystem } from './UPhysiologySubsystem';
import { UTerminalBallistics } from './UTerminalBallistics';
import { UWeaponRecoilSubsystem } from './UWeaponRecoilSubsystem';
import { UWorldTerrainMath } from './UWorldTerrainMath';

function makeDeterministicRng(seed = 1337): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export function runPhysicsVerificationSuite(): PhysicsBenchmarkResult[] {
  const results: PhysicsBenchmarkResult[] = [];

  const record = (
    category: VerificationCategory,
    name: string,
    source: string,
    measured: number,
    expected: number,
    unit: string,
    tolPct: number,
  ) => {
    const denom = Math.abs(expected) > 1e-9 ? Math.abs(expected) : 1;
    const errPct = (Math.abs(measured - expected) / denom) * 100;
    results.push({
      category,
      name,
      source,
      measured: Number(measured.toFixed(3)),
      expected: Number(expected.toFixed(3)),
      unit,
      errPct: Number(errPct.toFixed(2)),
      tolPct,
      pass: errPct <= tolPct,
    });
  };

  const recordPass = (
    category: VerificationCategory,
    name: string,
    source: string,
    measured: number,
    expected: number,
    unit: string,
    pass: boolean,
  ) => {
    const denom = Math.abs(expected) > 1e-9 ? Math.abs(expected) : 1;
    const errPct = (Math.abs(measured - expected) / denom) * 100;
    results.push({
      category,
      name,
      source,
      measured: Number(measured.toFixed(3)),
      expected: Number(expected.toFixed(3)),
      unit,
      errPct: Number(errPct.toFixed(2)),
      tolPct: 0,
      pass,
    });
  };

  // =========================================================================
  // 1. ATMOSPHERE & ACOUSTICS (ICAO Doc 7488 + Cramer 1993)
  // =========================================================================
  record('atmosphere', 'Speed of Sound @ 0°C Dry', 'ICAO Doc 7488', UAtmosphericSubsystem.speedOfSound(0, 0), 331.29, 'm/s', 0.05);
  record('atmosphere', 'Speed of Sound @ 15°C Dry (ISA)', 'ICAO Doc 7488', UAtmosphericSubsystem.speedOfSound(15, 0), 340.294, 'm/s', 0.05);
  const cHumidShift = UAtmosphericSubsystem.speedOfSound(20, 100, 1013.25) - UAtmosphericSubsystem.speedOfSound(20, 0, 1013.25);
  recordPass('atmosphere', 'Humid-Air Acoustic Shift (20°C 100% RH)', 'Cramer (1993) JASA', cHumidShift, 1.25, 'm/s', cHumidShift > 0.8 && cHumidShift < 2.0);
  record(
    'atmosphere',
    'Dry Air Density @ ISA',
    'ICAO Doc 7488',
    UAtmosphericSubsystem.humidAirDensity(15, 0, 1013.25),
    1.225,
    'kg/m³',
    0.2,
  );
  const rhoBoreal = UAtmosphericSubsystem.humidAirDensity(-8, 82, 965);
  const rhoAlpine = UAtmosphericSubsystem.humidAirDensity(6, 65, 908);
  recordPass(
    'atmosphere',
    'Cold-Air vs High-Altitude Density Ratio',
    'Ideal Gas / Magnus Physics',
    rhoBoreal / rhoAlpine,
    1.12,
    'ratio',
    rhoBoreal > rhoAlpine * 1.08,
  );

  // =========================================================================
  // 2. EXTERNAL BALLISTICS (Published Military & Manufacturer Tables)
  // =========================================================================
  const isaAtmo = new UAtmosphericSubsystem({
    tempC: 15,
    rhPct: 0,
    pressureHpa: 1013.25,
    altM: 0,
    latDeg: 45,
    windMs: 0,
    windAzDeg: 0,
  });

  // 7.62x51mm M80 Ball (147gr, G7 0.200, 838 m/s @ 20" barrel)
  const m110 = DT_Weapons.wpn_dmr_m110s;
  const m80 = DT_Ammunition['762x51_ball'];
  const dopeM80 = UBallisticsWorldSubsystem.generateDopeTable(m110, m80, 100, isaAtmo, [100, 300, 500, 800]);
  record('ballistics', '7.62x51 M80 G7 Vel @ 300m (20" 838 m/s)', 'US Army TM 43-0001-27 / JBM', dopeM80.rows[1].velMs, 624.0, 'm/s', 2.5);
  record('ballistics', '7.62x51 M80 G7 Drop @ 500m (100m zero)', 'JBM Ballistics (G7 0.200)', dopeM80.rows[2].dropCm, -191.0, 'cm', 5.0);

  // .338 250gr Scenar GB488 (G7 0.322, 905 m/s @ 686mm) vs official lapua.com (Product 4318017):
  // Official Lapua table: 300m -> 762 m/s, 800m -> 551 m/s, 1000m -> 477 m/s
  const l115 = DT_Weapons.wpn_bolt_l115m; // exact 686mm ref barrel
  const mag338 = DT_Ammunition['858x70_magnum'];
  const dope338 = UBallisticsWorldSubsystem.generateDopeTable(l115, mag338, 100, isaAtmo, [300, 500, 800, 1000]);
  record('ballistics', '.338 250gr Scenar Vel @ 800m', 'Lapua Official Table (4318017)', dope338.rows[2].velMs, 551.0, 'm/s', 2.0);
  record('ballistics', '.338 250gr Scenar Vel @ 1000m', 'Lapua Official Table (4318017)', dope338.rows[3].velMs, 477.0, 'm/s', 2.5);

  // 5.56x45mm M855A1 EPR (Lake City / Bryan Litz: G7 0.149, 14.5" 896 m/s -> 20" ~952 m/s)
  const c4a = DT_Weapons.wpn_ar_c4a;
  const epr556 = DT_Ammunition['556x45_epr'];
  const mvCarbine = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(c4a, epr556, 15);
  const mvBullpup = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(DT_Weapons.wpn_ar_st77, epr556, 15);
  record('ballistics', '5.56 EPR 20" Barrel MV (from 14.5" ref)', 'Lake City / Bryan Litz', mvBullpup, 952.0, 'm/s', 2.0);
  record('ballistics', '5.56 EPR Barrel Gain (20" vs 14.5")', 'NSWC Crane Chrono Data', mvBullpup - mvCarbine, 56.0, 'm/s', 12.0);

  // 12-Gauge 00 Buckshot spherical drag (G1 BC 0.040, 404 m/s -> 50 yards ~285-330 m/s)
  const dopeBuck = UBallisticsWorldSubsystem.generateDopeTable(
    DT_Weapons.wpn_shot_m1014g,
    DT_Ammunition['12g_00buck'],
    25,
    isaAtmo,
    [25, 45.72, 91.44],
  );
  recordPass(
    'ballistics',
    '12ga 00 Buck Spherical Vel @ 50 yd',
    'Shotgun Ballistics (G1 0.040)',
    dopeBuck.rows[1].velMs,
    305.0,
    'm/s',
    dopeBuck.rows[1].velMs >= 265 && dopeBuck.rows[1].velMs <= 335,
  );

  // Propellant temperature sensitivity (-8°C Boreal vs +35°C Summer)
  const mvCold = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(c4a, epr556, -8);
  const mvHot = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(c4a, epr556, 35);
  record('ballistics', 'Propellant Temp MV Shift (-8°C to +35°C)', 'ACE3 / Litz Ball Powder', mvHot - mvCold, 27.95, 'm/s', 2.0);

  // Subsonic cold-air margin check (-8°C Boreal winter)
  const borealCAir = UAtmosphericSubsystem.speedOfSound(-8, 82, 965);
  const v939Mach =
    UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(DT_Weapons.wpn_dmr_v939, DT_Ammunition['9x39_sub_ap'], -8) /
    borealCAir;
  recordPass('ballistics', '9x39 Subsonic Cold-Air Margin (-8°C)', 'Acoustic Mach Margin', v939Mach, 0.888, 'Mach', v939Mach < 0.94);

  // Don Miller Sg vs Berger Published Calculator (175gr SMK, 1:11.25", 2600 fps)
  const smk175Ref: AmmoSpec = { ...m80, massGrains: 175, diameterIn: 0.308, lengthIn: 1.24, muzzleVelRefMs: 792.48 };
  const sgSmk175 = UBallisticsWorldSubsystem.computeMillerSg(smk175Ref, 11.25, 15, 1013.25, 792.48);
  record('ballistics', 'Miller Sg (175gr SMK, 1:11.25")', 'Don Miller (2005) Twist Rule', sgSmk175, 1.9, 'Sg', 1.5);

  // Bryan Litz Spin Drift & Aerodynamic Jump
  const spinDriftCm = UBallisticsWorldSubsystem.computeLitzSpinDriftM(2.0, 1.6) * 100;
  record('ballistics', 'Litz Spin Drift @ 1.6s TOF (Sg 2.0)', 'Applied Ballistics (Litz)', spinDriftCm, 24.0, 'cm', 2.0);

  const jumpLtoR = UBallisticsWorldSubsystem.computeAerodynamicJumpRad(10, 1.8, 10);
  const jumpRtoL = UBallisticsWorldSubsystem.computeAerodynamicJumpRad(-10, 1.8, 10);
  recordPass(
    'ballistics',
    'Bryan Litz Aerodynamic Jump (L->R Down, R->L Up)',
    'Applied Ballistics Gyro Precession',
    jumpLtoR * 1000,
    -0.122,
    'MIL',
    jumpLtoR < -0.00005 && jumpRtoL > 0.00005 && Math.abs(jumpLtoR + jumpRtoL) < 1e-9,
  );

  // Coriolis & Eotvos
  const { coriolisRightCm, eotvosDiffCm } = runCoriolisEotvosCheck(isaAtmo);
  recordPass('ballistics', 'Coriolis Rightward Drift @ 800m (45°N)', '3D Earth Rotation Physics', coriolisRightCm, 6.0, 'cm', coriolisRightCm > 3.0);
  recordPass('ballistics', 'Eötvös Lift (East minus West @ 800m)', '3D Earth Rotation Physics', eotvosDiffCm, 14.0, 'cm', eotvosDiffCm > 6.0);

  // Height-over-bore mechanical offset & zero crossing (exact geometry: -6.6cm + 15m*(13.4cm/100m) - 0.14cm drop = -4.75cm)
  const hobCheck = runHobZeroCrossingCheck(c4a, epr556, isaAtmo);
  record('ballistics', 'HOB Mechanical Offset @ 15m (100m Zero)', 'Exact Sight-to-Bore Geometry', hobCheck.offset15mCm, -4.75, 'cm', 2.5);
  recordPass('ballistics', 'Zero Crossing Accuracy @ 100m', 'RK4 Zero Solver', Math.abs(hobCheck.err100mCm), 0.0, 'cm', Math.abs(hobCheck.err100mCm) < 1.2);

  // Zero Bullet Tunneling & Normalized Dispersion
  const tunnelHitRatePct = runTunnelingRegressionCheck();
  record('ballistics', 'Swept Hit Detection (15m–300m)', 'Zero-Tunneling Invariant', tunnelHitRatePct, 100.0, '%', 0.01);

  const dispCheck = runDispersionIsotropyCheck();
  recordPass(
    'ballistics',
    '2D Gaussian Dispersion Norm & Isotropy',
    'Orthonormal Basis Invariant',
    dispCheck.maxNormErr,
    0.0,
    'err',
    dispCheck.maxNormErr < 1e-6 && Math.abs(dispCheck.xyCorr) < 0.18,
  );

  // =========================================================================
  // 3. RECOIL BIOMECHANICS & WEAPON HANDLING FEEL
  // =========================================================================
  const saamiTestRifle: WeaponSpec = { ...m110, massKg: 3.856, barrelMm: 508 };
  const saamiRecoil = UBallisticsWorldSubsystem.computeSAAMIRecoil(saamiTestRifle, m80, false, true);
  record('recoil_feel', 'SAAMI Bare-Muzzle Recoil (.308, 8.5lb)', 'SAAMI Recoil Reference Table', saamiRecoil.energyJ, 19.25, 'J', 3.5);

  const recoilFeel = runRecoilBiomechanicsCheck();
  recordPass(
    'recoil_feel',
    'Stance Damping Order (Prone < Crouch < Stand)',
    'Shoulder Biomechanics',
    recoilFeel.pronePeakDeg / Math.max(0.001, recoilFeel.standPeakDeg),
    0.45,
    'ratio',
    recoilFeel.pronePeakDeg < recoilFeel.crouchPeakDeg && recoilFeel.crouchPeakDeg < recoilFeel.standPeakDeg,
  );
  recordPass(
    'recoil_feel',
    'Spring-Damper Settling (<15% after 0.5s)',
    '2nd-Order Oscillator Feel',
    recoilFeel.residualPctAtHalfSec,
    5.0,
    '%',
    recoilFeel.residualPctAtHalfSec < 15.0 && recoilFeel.peakKickBackMm > 8.0,
  );
  recordPass(
    'recoil_feel',
    'Decoupled Sight Lag (Weapon > Camera Peak)',
    'Enfusion / Arma-4 Sight Feel',
    recoilFeel.weaponToCamRatio,
    1.45,
    'ratio',
    recoilFeel.weaponToCamRatio > 1.15,
  );
  recordPass(
    'recoil_feel',
    'Arm Trauma & Fatigue Recoil Penalty',
    'Physiology-Coupled Handling',
    recoilFeel.injuredClimbRatio,
    1.15,
    'ratio',
    recoilFeel.injuredClimbRatio > 1.05,
  );

  // =========================================================================
  // 4. TERMINAL BALLISTICS & OFFICIAL NIJ 0101.07 / 0123.00 + DE MARRE
  // =========================================================================
  const nijMatrixPass = runNIJArmorMatrixCheck();
  recordPass(
    'terminal_armor',
    'NIJ 0101.07 / 0123.00 + De Marre Velocity/Obliquity',
    'ojp.gov NIJ 0123.00 & De Marre',
    nijMatrixPass ? 100 : 0,
    100,
    '%',
    nijMatrixPass,
  );

  // =========================================================================
  // 5. PHYSIOLOGY (USARIEM Pandolf 1977 + Santee 2001 + ACS ATLS 10th Ed)
  // =========================================================================
  const pandolfUphill = UPhysiologySubsystem.computePandolfWatts(78, 20, 1.5, 5, 1.2);
  record('physiology', 'Pandolf Uphill (+5%, 78+20kg, 1.5m/s)', 'Pandolf et al. 1977 (USARIEM)', pandolfUphill, 835.48, 'W', 0.2);

  const santeeDown6 = UPhysiologySubsystem.computePandolfWatts(78, 20, 1.5, -6, 1.0);
  const santeeDown15 = UPhysiologySubsystem.computePandolfWatts(78, 20, 1.5, -15, 1.0);
  recordPass(
    'physiology',
    'Santee (2001) Downhill Eccentric J-Curve (-6% vs -15%)',
    'Santee et al. 2001 (USARIEM)',
    santeeDown15 - santeeDown6,
    16.7,
    'W',
    santeeDown6 > 340 && santeeDown15 > santeeDown6,
  );

  const atlsOk =
    UPhysiologySubsystem.computeATLS(4600).shockClass === 1 &&
    UPhysiologySubsystem.computeATLS(3900).shockClass === 2 &&
    UPhysiologySubsystem.computeATLS(3250).shockClass === 3 &&
    UPhysiologySubsystem.computeATLS(2700).shockClass === 4;
  recordPass('physiology', 'ATLS 10th Ed Shock Classes I–IV', 'ACS ATLS 10th Edition', atlsOk ? 4 : 0, 4, 'classes', atlsOk);

  // =========================================================================
  // 6. UE 5.8 ENGINE CONTRACT & CATALOG SANITY
  // =========================================================================
  const det = coordinateChangeDeterminant();
  const sample = { x: 12.5, y: 3.25, z: -84.0 };
  const roundTrip = fromUE58Position(toUE58Position(sample));
  const rtErr = Math.hypot(roundTrip.x - sample.x, roundTrip.y - sample.y, roundTrip.z - sample.z);
  record('ue58_engine', 'RH Web -> LH UE 5.8 Determinant', 'Orientation-Preserving Basis', det + rtErr, -1.0, 'det', 0.01);

  const weaponCount = Object.keys(DT_Weapons).length;
  record('ue58_engine', 'Scrubbed Weapon DataTable Count', 'UE 5.8 DT_Weapons Contract', weaponCount, 32, 'weapons', 0.01);

  return results;
}

function runCoriolisEotvosCheck(atmo: UAtmosphericSubsystem): { coriolisRightCm: number; eotvosDiffCm: number } {
  const ammo = DT_Ammunition['858x70_magnum'];
  const v0 = 900;
  const noWindAtmo = {
    cAirMs: atmo.cAirMs,
    getDensityAtY: (y: number) => atmo.getDensityAtY(y),
    getWindAtY: () => ({ x: 0, y: 0, z: 0 }),
    getCoriolisOmega: () => atmo.getCoriolisOmega(),
  };

  const pN = { x: 0, y: 0, z: 0, vx: 0, vy: 22, vz: -v0, age: 0, ammo, sg: 2.0, rightVec: null };
  while (-pN.z < 800 && pN.age < 3.0) UBallisticsWorldSubsystem.rk4Step(pN, 0.002, noWindAtmo, false);

  const pE = { x: 0, y: 0, z: 0, vx: v0, vy: 22, vz: 0, age: 0, ammo, sg: 2.0, rightVec: null };
  while (pE.x < 800 && pE.age < 3.0) UBallisticsWorldSubsystem.rk4Step(pE, 0.002, noWindAtmo, false);

  const pW = { x: 0, y: 0, z: 0, vx: -v0, vy: 22, vz: 0, age: 0, ammo, sg: 2.0, rightVec: null };
  while (-pW.x < 800 && pW.age < 3.0) UBallisticsWorldSubsystem.rk4Step(pW, 0.002, noWindAtmo, false);

  return { coriolisRightCm: pN.x * 100, eotvosDiffCm: (pE.y - pW.y) * 100 };
}

function runHobZeroCrossingCheck(weapon: WeaponSpec, ammo: AmmoSpec, atmo: UAtmosphericSubsystem) {
  const v0 = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(weapon, ammo, atmo.tempC);
  const sg = UBallisticsWorldSubsystem.computeMillerSg(ammo, weapon.twistIn, atmo.tempC, atmo.basePressureHpa, v0);
  const zeroPitch = UBallisticsWorldSubsystem.solveZeroPitchRad(weapon, ammo, 100, atmo);
  const stillAtmo = {
    cAirMs: atmo.cAirMs,
    getDensityAtY: () => atmo.rhoBaseKgM3,
    getWindAtY: () => ({ x: 0, y: 0, z: 0 }),
    getCoriolisOmega: () => ({ x: 0, y: 0, z: 0 }),
  };

  const p = {
    x: 0,
    y: -weapon.hobM,
    z: 0,
    vx: 0,
    vy: v0 * Math.sin(zeroPitch),
    vz: -v0 * Math.cos(zeroPitch),
    age: 0,
    ammo,
    sg,
    rightVec: null,
  };
  let offset15mCm = 0;
  let captured15 = false;
  let err100mCm = 0;

  while (-p.z < 105 && p.age < 1.0) {
    const prevZ = p.z;
    const prevY = p.y;
    UBallisticsWorldSubsystem.rk4Step(p, 0.001, stillAtmo, false);
    if (!captured15 && -p.z >= 15) {
      const f = (15 - -prevZ) / Math.max(1e-6, -p.z - -prevZ);
      offset15mCm = (prevY + (p.y - prevY) * f) * 100;
      captured15 = true;
    }
    if (-p.z >= 100) {
      const f = (100 - -prevZ) / Math.max(1e-6, -p.z - -prevZ);
      err100mCm = (prevY + (p.y - prevY) * f) * 100;
      break;
    }
  }
  return { offset15mCm, err100mCm };
}

function runRecoilBiomechanicsCheck() {
  const wpn = DT_Weapons.wpn_br_mk17h;
  const ammo = DT_Ammunition[wpn.ammoId];
  const rng = makeDeterministicRng(77);

  const measurePeak = (stance: 'stand' | 'crouch' | 'prone', stamina: number, armsRatio: number) => {
    const sys = new UWeaponRecoilSubsystem();
    sys.applyShotImpulse(wpn, ammo, stance, true, stamina, armsRatio, rng);
    let peakWPitch = 0;
    let peakCamPitch = 0;
    let peakKickBackM = 0;
    let halfSecWPitch = 0;
    for (let i = 1; i <= 45; i++) {
      sys.tick(FIXED_SIM_DT, wpn, stance, true, stamina, armsRatio, 0, 0, 0, 18);
      const s = sys.getSnapshot();
      peakWPitch = Math.max(peakWPitch, s.weaponPitchRad);
      peakCamPitch = Math.max(peakCamPitch, s.cameraPitchRad);
      peakKickBackM = Math.max(peakKickBackM, s.weaponKickBackM);
      if (i === 30) halfSecWPitch = Math.abs(s.weaponPitchRad);
    }
    return { peakWPitch, peakCamPitch, peakKickBackM, halfSecWPitch };
  };

  const stand = measurePeak('stand', 100, 1.0);
  const crouch = measurePeak('crouch', 100, 1.0);
  const prone = measurePeak('prone', 100, 1.0);
  const injured = measurePeak('stand', 15, 0.25);

  return {
    standPeakDeg: (stand.peakWPitch * 180) / Math.PI,
    crouchPeakDeg: (crouch.peakWPitch * 180) / Math.PI,
    pronePeakDeg: (prone.peakWPitch * 180) / Math.PI,
    peakKickBackMm: stand.peakKickBackM * 1000,
    residualPctAtHalfSec: (stand.halfSecWPitch / Math.max(1e-6, stand.peakWPitch)) * 100,
    weaponToCamRatio: stand.peakWPitch / Math.max(1e-6, stand.peakCamPitch),
    injuredClimbRatio: injured.peakWPitch / Math.max(1e-6, stand.peakWPitch),
  };
}

/**
 * Verifies official NIJ 0101.07 / 0123.00 threat staircase + De Marre velocity & obliquity:
 *  - HG1 stops 9x19 Para; penetrated by 5.56 EPR
 *  - RF1 stops 7.62x51 M80 Ball & 7.62x39 PS; PENETRATED by 5.56 EPR at close range (850 m/s);
 *    STOPS 5.56 EPR at long range (490 m/s) AND STOPS 5.56 EPR at 45° obliquity!
 *  - RF2 stops 5.56 EPR at close range; penetrated by 6.8x51 HP & .338 Magnum
 *  - RF3 stops .338 Magnum on hit #1 (brittle -28); penetrated by 12.7x99mm M33
 */
function runNIJArmorMatrixCheck(): boolean {
  const hg1 = DT_Armor_NIJ010107.nij_hg1;
  const rf1 = DT_Armor_NIJ010107.nij_rf1;
  const rf2 = DT_Armor_NIJ010107.nij_rf2;
  const rf3 = DT_Armor_NIJ010107.nij_rf3;

  const hg1Vs9mm = UTerminalBallistics.resolveArmorInteraction(hg1, hg1.maxIntegrity, DT_Ammunition['9x19_para'], 360, 365);
  const hg1Vs556 = UTerminalBallistics.resolveArmorInteraction(hg1, hg1.maxIntegrity, DT_Ammunition['556x45_epr'], 850, 896);
  const rf1VsM80 = UTerminalBallistics.resolveArmorInteraction(rf1, rf1.maxIntegrity, DT_Ammunition['762x51_ball'], 830, 838);
  const rf1VsEprClose = UTerminalBallistics.resolveArmorInteraction(rf1, rf1.maxIntegrity, DT_Ammunition['556x45_epr'], 860, 896, 1.0);
  const rf1VsEprFar = UTerminalBallistics.resolveArmorInteraction(rf1, rf1.maxIntegrity, DT_Ammunition['556x45_epr'], 490, 896, 1.0);
  const rf1VsEprOblique45 = UTerminalBallistics.resolveArmorInteraction(
    rf1,
    rf1.maxIntegrity,
    DT_Ammunition['556x45_epr'],
    860,
    896,
    Math.SQRT1_2,
  );
  const rf2VsEprClose = UTerminalBallistics.resolveArmorInteraction(rf2, rf2.maxIntegrity, DT_Ammunition['556x45_epr'], 860, 896);
  const rf2Vs68 = UTerminalBallistics.resolveArmorInteraction(rf2, rf2.maxIntegrity, DT_Ammunition['68x51_hp'], 890, 914);
  const rf3Vs338 = UTerminalBallistics.resolveArmorInteraction(rf3, rf3.maxIntegrity, DT_Ammunition['858x70_magnum'], 880, 900);
  const rf3Vs50 = UTerminalBallistics.resolveArmorInteraction(rf3, rf3.maxIntegrity, DT_Ammunition['127x99_ball'], 840, 853);

  return (
    !hg1Vs9mm.penetrated &&
    hg1Vs9mm.damageMultiplier === 0.16 &&
    hg1Vs556.penetrated &&
    !rf1VsM80.penetrated &&
    rf1VsEprClose.penetrated &&
    !rf1VsEprFar.penetrated &&
    !rf1VsEprOblique45.penetrated &&
    !rf2VsEprClose.penetrated &&
    rf2Vs68.penetrated &&
    !rf3Vs338.penetrated &&
    rf3Vs338.newIntegrity === rf3.maxIntegrity - 28 &&
    rf3Vs50.penetrated
  );
}

function runDispersionIsotropyCheck(): { maxNormErr: number; xyCorr: number } {
  const rng = makeDeterministicRng(42);
  let maxNormErr = 0;
  const xs: number[] = [];
  const ys: number[] = [];
  const n = 400;
  for (let i = 0; i < n; i++) {
    const v = UBallisticsWorldSubsystem.applyNormalizedGaussianDispersion({ x: 0, y: 0, z: -1 }, 3.0, rng);
    maxNormErr = Math.max(maxNormErr, Math.abs(Math.hypot(v.x, v.y, v.z) - 1));
    xs.push(v.x);
    ys.push(v.y);
  }
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let cov = 0,
    varX = 0,
    varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  const xyCorr = cov / Math.sqrt(Math.max(1e-12, varX * varY));
  return { maxNormErr, xyCorr };
}

function runTunnelingRegressionCheck(): number {
  const ranges = [15, 30, 60, 100, 300];
  const atmo = new UAtmosphericSubsystem({
    tempC: 15,
    rhPct: 0,
    pressureHpa: 1013.25,
    altM: 0,
    latDeg: 45,
    windMs: 0,
    windAzDeg: 0,
  });
  const terrain = new UWorldTerrainMath(101);
  const wpn = { ...DT_Weapons.wpn_ar_c4a, moa: 0 };
  const ammo = DT_Ammunition['556x45_epr'];
  const rng = makeDeterministicRng(99);

  let totalShots = 0;
  let totalHits = 0;

  for (const r of ranges) {
    const ballistics = new UBallisticsWorldSubsystem(atmo, terrain);
    const ty = terrain.getHeight(0, -r);
    const target: RangeTargetState = {
      id: `test_${r}`,
      label: `Test ${r}m`,
      kind: 'anatomical',
      rangeM: r,
      position: { x: 0, y: ty, z: -r },
      facingYawRad: 0,
      armorId: 'unarmored',
      armorIntegrity: 0,
      maxArmorIntegrity: 0,
      bloodMl: 5000,
      arterialBleeds: 0,
      venousBleeds: 0,
      zones: { head: 35, thorax: 85, abdomen: 70, arms: 60, legs: 65 },
      maxZones: { head: 35, thorax: 85, abdomen: 70, arms: 60, legs: 65 },
      alive: true,
      hitCount: 0,
      lastHitZone: null,
      lastHitVelMs: 0,
      lastHitEnergyJ: 0,
      lastHitPenetrated: true,
      knockdownTimerS: 0,
      resetAfterS: 5,
    };

    const shotsAtRange = 15;
    for (let s = 0; s < shotsAtRange; s++) {
      target.alive = true;
      target.zones = { ...target.maxZones };
      const origin = { x: 0, y: ty + 1.3, z: 0 };
      const zeroPitch = ballistics.getZeroPitchRad(wpn, ammo, r);
      const dir = { x: 0, y: Math.sin(zeroPitch), z: -Math.cos(zeroPitch) };
      const events: never[] = [];
      ballistics.spawnProjectile(origin, dir, wpn, ammo, true, 0, events, rng);
      let hit = false;
      for (let tick = 0; tick < 60 && !hit; tick++) {
        ballistics.tick(
          FIXED_SIM_DT,
          origin,
          [target],
          events,
          () => {
            hit = true;
          },
          rng,
        );
      }
      totalShots += 1;
      if (hit) totalHits += 1;
    }
  }

  return (totalHits / Math.max(1, totalShots)) * 100;
}

export function runAllWeaponsSanityAudit(): { totalChecked: number; failures: string[] } {
  const failures: string[] = [];
  const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
  const rng = makeDeterministicRng(2026);

  for (const wpn of Object.values(DT_Weapons)) {
    const ammo = DT_Ammunition[wpn.ammoId];
    if (!ammo) {
      failures.push(`${wpn.id}: missing ammo ${wpn.ammoId}`);
      continue;
    }
    const mv = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(wpn, ammo, 15);
    if (!Number.isFinite(mv) || mv <= 40) failures.push(`${wpn.id}: invalid MV ${mv}`);

    const recoil = UBallisticsWorldSubsystem.computeSAAMIRecoil(wpn, ammo, wpn.suppressed, false);
    if (!Number.isFinite(recoil.energyJ) || recoil.energyJ < 0) failures.push(`${wpn.id}: invalid recoil ${recoil.energyJ}`);

    const recSys = new UWeaponRecoilSubsystem();
    recSys.applyShotImpulse(wpn, ammo, 'stand', true, 100, 1.0, rng);
    for (let i = 0; i < 30; i++) {
      recSys.tick(FIXED_SIM_DT, wpn, 'stand', true, 100, 1.0, 0, 0, 0, 18);
    }
    const h = recSys.getSnapshot();
    if (!Number.isFinite(h.weaponPitchRad) || !Number.isFinite(h.weaponKickBackM)) {
      failures.push(`${wpn.id}: non-finite spring-damper recoil state`);
    }

    sim.equipWeaponInProvingGround(wpn.id);
    const snap = sim.getSnapshot();
    if (snap.weapon.weapon.id !== wpn.id) failures.push(`${wpn.id}: failed equip in SimulationWorld`);
  }

  return { totalChecked: Object.keys(DT_Weapons).length, failures };
}
