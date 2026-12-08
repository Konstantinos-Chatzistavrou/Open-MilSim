// ============================================================================
// LAYER 2 (PURE SIMULATION CORE TYPES)
// Zero DOM, Zero React, Zero Three.js. 1:1 portable to UE 5.8 C++.
// ============================================================================

import type { AmmoSpec, ArmorSpec, FireMode, SectorSpec, WeaponSpec } from '../data/schemas';
import type { DynamicWeatherSample } from './UDynamicWeatherSubsystem';
import type { VehicleSnapshot } from './UVehicleDynamicsSubsystem';
import type { WeaponHandlingSnapshot } from './UWeaponRecoilSubsystem';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface UE58VectorCm {
  X: number;
  Y: number;
  Z: number;
}

export interface UE58RotatorDeg {
  Pitch: number;
  Yaw: number;
  Roll: number;
}

export interface UE58Transform {
  Location_cm: UE58VectorCm;
  Rotation_deg: UE58RotatorDeg;
}

export type HitZone = 'head' | 'thorax' | 'abdomen' | 'arms' | 'legs' | 'steel';
export type Stance = 'stand' | 'crouch' | 'prone';
export type TargetKind = 'anatomical' | 'steel_ipsc' | 'steel_gong';

export interface RangeTargetState {
  id: string;
  label: string;
  kind: TargetKind;
  rangeM: number;
  position: Vec3;
  facingYawRad: number;
  armorId: string;
  armorIntegrity: number;
  maxArmorIntegrity: number;
  bloodMl: number;
  arterialBleeds: number;
  venousBleeds: number;
  zones: Record<'head' | 'thorax' | 'abdomen' | 'arms' | 'legs', number>;
  maxZones: Record<'head' | 'thorax' | 'abdomen' | 'arms' | 'legs', number>;
  alive: boolean;
  hitCount: number;
  lastHitZone: HitZone | null;
  lastHitVelMs: number;
  lastHitEnergyJ: number;
  lastHitPenetrated: boolean;
  knockdownTimerS: number;
  resetAfterS: number;
}

export interface ProjectileState {
  id: number;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  vx: number;
  vy: number;
  vz: number;
  ammo: AmmoSpec;
  weaponId: string;
  muzzleVelMs: number;
  sg: number;
  rightVec: Vec3;
  age: number;
  maxAge: number;
  fromPlayer: boolean;
  crackedPlayer: boolean;
  bounces: number;
}

export interface DopeRow {
  rangeM: number;
  velMs: number;
  mach: number;
  energyJ: number;
  tofS: number;
  dropCm: number;
  elevMil: number;
  windCm: number;
  windMil: number;
  spinDriftCm: number;
}

export interface DopeTable {
  weaponId: string;
  ammoId: string;
  effectiveMuzzleVelMs: number;
  sg: number;
  zeroDistM: number;
  zeroPitchMil: number;
  recoilEnergyJ: number;
  recoilMomentumNs: number;
  rows: DopeRow[];
}

export interface SimInput {
  moveX: number; // -1..1 (strafe right positive)
  moveZ: number; // -1..1 (forward positive)
  yawDeltaRad: number;
  pitchDeltaRad: number;
  sprint: boolean;
  ads: boolean;
  holdBreath: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  reloadPressed: boolean;
  cycleFireModePressed: boolean;
  cycleOpticPressed: boolean;
  zeroUpPressed: boolean;
  zeroDownPressed: boolean;
  stanceCrouchPressed: boolean;
  stancePronePressed: boolean;
  jumpPressed?: boolean;
  interactPressed?: boolean;
  lean: -1 | 0 | 1;
  switchSlot: 1 | 2 | null;
}

export interface ActiveMedicalAction {
  itemId: string;
  itemName: string;
  remainingS: number;
  totalS: number;
}

export interface PhysiologySnapshot {
  armor: ArmorSpec;
  armorIntegrity: number;
  loadKg: number;
  zones: Record<'head' | 'thorax' | 'abdomen' | 'arms' | 'legs', number>;
  maxZones: Record<'head' | 'thorax' | 'abdomen' | 'arms' | 'legs', number>;
  bloodMl: number;
  arterialBleeds: number;
  venousBleeds: number;
  legFracture: boolean;
  painSuppressTimerS: number;
  stamina: number;
  kcal: number;
  hydrationPct: number;
  metabolicWatts: number;
  hrBpm: number;
  sysBp: number;
  diaBp: number;
  shockClass: 1 | 2 | 3 | 4;
  suppression: number;
  activeMed: ActiveMedicalAction | null;
  dead: boolean;
}

export interface WeaponRuntimeSnapshot {
  weapon: WeaponSpec;
  ammo: AmmoSpec;
  slot: 'primary' | 'secondary';
  effectiveMuzzleVelMs: number;
  millerSg: number;
  recoilEnergyJ: number;
  magAmmo: number;
  reserveAmmo: number;
  fireMode: FireMode;
  opticIndex: number;
  zeroDistM: number;
  zeroPitchMil: number;
  barrelTempC: number;
  thermalMoaPenalty: number;
  reloading: boolean;
  reloadProgress: number;
  boltCycling: boolean;
}

export interface AtmosphereSnapshot {
  tempC: number;
  rhPct: number;
  pressureHpa: number;
  altM: number;
  latDeg: number;
  windMs: number;
  windAzDeg: number;
  cAirMs: number;
  rhoBaseKgM3: number;
  terrainEta: number;
}

export interface QualificationProgressSnapshot {
  unlockedQualificationIds: string[];
  activeRoleId: string;
  hits300mPlus: number;
  hits500mPlus: number;
  hitsWithin50m: number;
  roundsFired: number;
  arterialBleedsTreated: number;
}

export interface SimSnapshot {
  timeS: number;
  tickCount: number;
  sector: SectorSpec;
  atmosphere: AtmosphereSnapshot;
  weather: DynamicWeatherSample;
  vehicles: VehicleSnapshot[];
  player: {
    position: Vec3;
    ue58Transform: UE58Transform;
    yawRad: number;
    pitchRad: number;
    eyeHeightM: number;
    stance: Stance;
    grounded: boolean;
    verticalVelMs: number;
    sliding: boolean;
    slideProgress: number;
    landingDipM: number;
    inVehicleId: string | null;
    nearVehicleLabel: string | null;
    lean: number;
    speedMs: number;
    ads: boolean;
    holdingBreath: boolean;
    swayOffsetX: number;
    swayOffsetY: number;
    recoilPitchRad: number;
    recoilYawRad: number;
    handling: WeaponHandlingSnapshot;
  };
  weapon: WeaponRuntimeSnapshot;
  physiology: PhysiologySnapshot;
  medicalInventory: Record<string, number>;
  targets: RangeTargetState[];
  projectiles: Array<{
    id: number;
    x: number;
    y: number;
    z: number;
    prevX: number;
    prevY: number;
    prevZ: number;
    tracerColorHex: string;
    speedMs: number;
    supersonic: boolean;
  }>;
  qualification: QualificationProgressSnapshot;
  lastShotTelemetry: {
    targetLabel: string;
    rangeM: number;
    zone: HitZone;
    impactVelMs: number;
    impactMach: number;
    energyJ: number;
    tofS: number;
    penetrated: boolean;
    dropCm: number;
  } | null;
}

export type SimEvent =
  | { type: 'GUNSHOT'; weaponId: string; audioProfile: string; suppressed: boolean; supersonic: boolean; pos: Vec3 }
  | { type: 'SHELL_EJECT'; weaponClass: string }
  | { type: 'RELOAD_START'; weaponId: string }
  | { type: 'RELOAD_COMPLETE'; weaponId: string }
  | { type: 'DRY_FIRE' }
  | { type: 'SUPERSONIC_CRACK'; mach: number }
  | { type: 'RICOCHET'; pos: Vec3; delayS?: number }
  | { type: 'IMPACT_GROUND'; pos: Vec3; surface: string; explosive: boolean }
  | {
      type: 'IMPACT_TARGET';
      targetId: string;
      targetLabel: string;
      kind: TargetKind;
      zone: HitZone;
      rangeM: number;
      impactVelMs: number;
      energyJ: number;
      tofS: number;
      penetrated: boolean;
      killed: boolean;
      damageApplied: number;
      pos: Vec3;
      impactDir: Vec3;
    }
  | { type: 'STEEL_PING'; rangeM: number; pos: Vec3 }
  | { type: 'EXPLOSION'; pos: Vec3; lethalRadiusM: number }
  | { type: 'PLAYER_TRAUMA'; zone: HitZone; penetrated: boolean; keJ: number; label: string }
  | { type: 'MED_START'; itemId: string; itemName: string }
  | { type: 'MED_COMPLETE'; itemId: string; itemName: string }
  | {
      type: 'PLAYER_MOVEMENT';
      action: 'jump' | 'land' | 'slide' | 'crouch' | 'prone' | 'stand';
      intensity?: number;
    }
  | { type: 'THUNDERCLAP'; delayS: number }
  | { type: 'TYRE_PUNCTURE'; vehicleId: string; wheelId: 'FL' | 'FR' | 'RL' | 'RR'; pos: Vec3 }
  | { type: 'QUALIFICATION_UNLOCKED'; qualId: string; qualName: string };

export type VerificationCategory =
  | 'atmosphere'
  | 'ballistics'
  | 'recoil_feel'
  | 'terminal_armor'
  | 'physiology'
  | 'ue58_engine';

export interface PhysicsBenchmarkResult {
  category: VerificationCategory;
  name: string;
  source: string;
  measured: number;
  expected: number;
  unit: string;
  errPct: number;
  tolPct: number;
  pass: boolean;
}
