// ============================================================================
// LAYER 1 (UE 5.8 PORTABLE DATA SCHEMAS)
// Mirrors Unreal Engine 5.8 FTableRowBase USTRUCT definitions 1:1.
// ZERO DOM, ZERO React, ZERO Three.js dependencies.
// ============================================================================

export type DragModel = 'G1' | 'G7';
export type NIJRating = 'HG1' | 'HG2' | 'RF1' | 'RF2' | 'RF3' | 'RF3+' | 'FRAG' | 'AT';
export type WeaponClass = 'AR' | 'BR' | 'DMR' | 'SNIPER' | 'SMG' | 'LMG' | 'SHOTGUN' | 'PISTOL' | 'LAUNCHER';
export type FireMode = 'SEMI' | 'BURST' | 'AUTO' | 'BOLT' | 'PUMP' | 'SINGLE';
export type LoadoutSlot = 'primary' | 'secondary' | 'launcher';
export type AttachmentSlot = 'optic' | 'muzzle' | 'barrel' | 'underbarrel' | 'magazine' | 'stock' | 'finish';
export type WeaponFinishPreset =
  | 'factory'
  | 'cerakote_fde'
  | 'cerakote_od'
  | 'gunmetal_anodized'
  | 'cerakote_alpine'
  | 'cerakote_multicam';

export interface AttachmentSpec {
  readonly id: string;
  readonly slot: AttachmentSlot;
  readonly name: string;
  readonly shortName: string;
  readonly unlockWeaponLevel: number;
  readonly compatibleClasses: readonly WeaponClass[];
  readonly deltaMassKg: number;
  readonly deltaMoa: number;
  readonly deltaBarrelMm: number;
  readonly deltaReloadMult: number;
  readonly deltaMagMult: number;
  readonly deltaBrakeGasReduction: number;
  readonly recoilMult: number;
  readonly swayMult: number;
  readonly suppressedOverride?: boolean;
  readonly opticSpec?: OpticSpec;
  readonly finishPreset?: WeaponFinishPreset;
  readonly visualStyle: string;
  readonly description: string;
}

export interface WeaponLoadoutConfig {
  opticId: string;
  muzzleId: string;
  barrelId: string;
  underbarrelId: string;
  magazineId: string;
  stockId: string;
  finishId: string;
}

export interface OperationModeSpec {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  readonly subtitle: string;
  readonly description: string;
  readonly recommendedSectorId: string;
  readonly xpMultiplier: number;
  readonly targetFocus: string;
}

export interface SquadElementSpec {
  readonly id: string;
  readonly name: string;
  readonly callsign: string;
  readonly faction: string;
  readonly defaultRoleId: string;
  readonly description: string;
  readonly members: readonly { callsign: string; role: string; status: 'READY' | 'IN BRIEFING' | 'STANDBY' }[];
}

export interface OpticSpec {
  readonly name: string;
  readonly magnification: number;
  readonly isScope: boolean;
  readonly fovDeg: number;
}

export interface AmmoSpec {
  readonly id: string;
  readonly name: string;
  readonly caliberMm: number;
  readonly diameterIn: number;
  readonly lengthIn: number;
  readonly massGrains: number;
  readonly massKg: number;
  readonly dragModel: DragModel;
  readonly bcG7: number;
  readonly bcG1: number;
  readonly muzzleVelRefMs: number;
  readonly refBarrelMm: number;
  readonly barrelExponent: number;
  readonly powderTempSensitivityMsPerC: number;
  readonly powderChargeGrains: number;
  readonly gasVelMultiplier: number;
  readonly penNIJ: NIJRating;
  readonly armorPenMmRHA: number;
  readonly fragmentationEnergyThresholdJ: number;
  readonly baseDamage: number;
  readonly arterialChance: number;
  readonly venousChance: number;
  readonly supersonic: boolean;
  readonly tracerColorHex: string;
  readonly pellets?: number;
  readonly spreadMOA?: number;
  readonly explosiveLethalM?: number;
  readonly explosiveFragM?: number;
  readonly boostVelMs?: number;
}

export interface WeaponSpec {
  readonly id: string;
  readonly name: string;
  readonly weaponClass: WeaponClass;
  readonly slot: LoadoutSlot;
  readonly ammoId: string;
  readonly rpm: number;
  readonly magSize: number;
  readonly massKg: number;
  readonly barrelMm: number;
  readonly twistIn: number;
  readonly hobM: number;
  readonly moa: number;
  readonly brakeGasReduction: number;
  readonly suppressorGasFactor: number;
  readonly thermalMassJK: number;
  readonly modes: readonly FireMode[];
  readonly suppressed: boolean;
  readonly audioProfile: string;
  readonly meshStyle: string;
  readonly reloadSec: number;
  readonly optics: readonly OpticSpec[];
}

export interface ArmorSpec {
  readonly id: string;
  readonly name: string;
  readonly level: number;
  readonly massKg: number;
  readonly maxIntegrity: number;
  readonly rhaResistanceMm: number;
  readonly stops: readonly NIJRating[];
  readonly ceramicBrittle: boolean;
  readonly description: string;
}

export interface MedicalItemSpec {
  readonly id: string;
  readonly name: string;
  readonly useSec: number;
  readonly massKg: number;
  readonly kcal: number;
  readonly h2oMl: number;
  readonly category: 'trauma' | 'fluid' | 'analgesic' | 'sustenance';
  readonly description: string;
}

export interface SectorSpec {
  readonly id: string;
  readonly name: string;
  readonly theater: string;
  readonly description: string;
  readonly seed: number;
  readonly latDeg: number;
  readonly lonDeg: number;
  readonly osmRadiusM: number;
  readonly altM: number;
  readonly tempC: number;
  readonly rhPct: number;
  readonly pressureHpa: number;
  readonly windMs: number;
  readonly windAzDeg: number;
  readonly terrainEta: number;
  readonly skyHex: string;
  readonly fogHex: string;
  readonly fogDensity: number;
}

export interface RoleSpec {
  readonly id: string;
  readonly name: string;
  readonly callsignCode: string;
  readonly description: string;
  readonly requiredQualificationId: string | null;
  readonly primaryWeaponId: string;
  readonly secondaryWeaponId: string;
  readonly armorId: string;
  readonly standardIssueMags: number;
  readonly medicalKit: Readonly<Record<string, number>>;
}

export interface QualificationSpec {
  readonly id: string;
  readonly name: string;
  readonly category: 'core' | 'marksmanship' | 'medical' | 'heavy' | 'recon';
  readonly description: string;
  readonly requirementText: string;
  readonly unlocksRoleIds: readonly string[];
  readonly unlocksRangeMeters: number;
}

export interface OpenMilSimDataTables {
  readonly schemaVersion: string;
  readonly DT_Ammunition: Readonly<Record<string, AmmoSpec>>;
  readonly DT_Weapons: Readonly<Record<string, WeaponSpec>>;
  readonly DT_Armor_NIJ010107: Readonly<Record<string, ArmorSpec>>;
  readonly DT_Medical: Readonly<Record<string, MedicalItemSpec>>;
  readonly DT_Sectors: readonly SectorSpec[];
  readonly DT_Roles: Readonly<Record<string, RoleSpec>>;
  readonly DT_Qualifications: Readonly<Record<string, QualificationSpec>>;
}
