import dtAmmunition from './DT_Ammunition.json';
import dtWeapons from './DT_Weapons.json';
import dtArmor from './DT_Armor_NIJ010107.json';
import dtMedical from './DT_Medical.json';
import dtSectors from './DT_Sectors.json';
import dtRoles from './DT_Roles.json';
import dtQualifications from './DT_Qualifications.json';
import dtVehicles from './DT_Vehicles.json';
import dtAttachments from './DT_Attachments.json';
import type { VehicleSpec } from '../core/UVehicleDynamicsSubsystem';
import type {
  AmmoSpec,
  ArmorSpec,
  AttachmentSpec,
  MedicalItemSpec,
  OpenMilSimDataTables,
  OperationModeSpec,
  QualificationSpec,
  RoleSpec,
  SectorSpec,
  SquadElementSpec,
  WeaponSpec,
} from './schemas';

export * from './schemas';

export const DT_Ammunition = dtAmmunition as Record<string, AmmoSpec>;
export const DT_Weapons = dtWeapons as Record<string, WeaponSpec>;
export const DT_Armor_NIJ010107 = dtArmor as Record<string, ArmorSpec>;
export const DT_Medical = dtMedical as Record<string, MedicalItemSpec>;
export const DT_Sectors = dtSectors as SectorSpec[];
export const DT_Roles = dtRoles as Record<string, RoleSpec>;
export const DT_Qualifications = dtQualifications as Record<string, QualificationSpec>;
export const DT_Vehicles = dtVehicles as VehicleSpec[];
export const DT_Attachments = dtAttachments as Record<string, AttachmentSpec>;

export const DT_Operations: readonly OperationModeSpec[] = [
  {
    id: 'op_proving_ground',
    name: 'COMBINED ARMS PROVING GROUND',
    code: 'OP-01',
    subtitle: 'FREE DEPLOYMENT · 15–800M BALLISTICS + VEHICLES',
    description:
      'Open tactical proving ground with reactive steel IPSC, 5-zone NIJ anatomical dummies, Open-Grid 4x4 vehicles, and live atmosphere.',
    recommendedSectorId: 'thessalia_range',
    xpMultiplier: 1.0,
    targetFocus: 'ALL RANGES · WEAPON MASTERY',
  },
  {
    id: 'op_marksman_trial',
    name: 'LONG-RANGE MARKSMAN QUALIFICATION',
    code: 'OP-02',
    subtitle: '300M–800M WIND & CORIOLIS PRECISION',
    description:
      'High-altitude alpine ridge windage and elevation trial. Bonus XP multiplier on 300m+ and 500m+ precision hits.',
    recommendedSectorId: 'alpine_ridge',
    xpMultiplier: 1.35,
    targetFocus: '300M–800M · +35% XP',
  },
  {
    id: 'op_cqb_killhouse',
    name: 'CLOSE-QUARTERS BALLISTIC DRILL',
    code: 'OP-03',
    subtitle: '15M–60M RAPID ENGAGEMENT & ARMOR TESTING',
    description:
      'Fast-paced close-range anatomical & NIJ HG2/RF1/RF2 penetration drills on 1:1 Limnos airfield terrain.',
    recommendedSectorId: 'lemnos_airfield',
    xpMultiplier: 1.2,
    targetFocus: '15M–60M · +20% XP',
  },
  {
    id: 'op_adverse_weather',
    name: 'ALL-WEATHER TCCC & MOBILITY',
    code: 'OP-04',
    subtitle: 'BOREAL STORM · WET TRACTION & TRAUMA SIM',
    description:
      'Sub-arctic rain, wet mud mobility, ballistic tyre punctures, and live TCCC arterial hemorrhage drills.',
    recommendedSectorId: 'boreal_bog',
    xpMultiplier: 1.25,
    targetFocus: 'STORM OPS · +25% XP',
  },
];

export const DT_Squads: readonly SquadElementSpec[] = [
  {
    id: 'sq_alpha',
    name: 'ALPHA-1 ASSAULT',
    callsign: 'WARDOG 1-1',
    faction: 'NATO COMBINED TASK FORCE',
    defaultRoleId: 'role_rifleman',
    description: 'Frontline infantry fireteam optimized for versatile 5.56mm & 7.62mm engagements.',
    members: [
      { callsign: 'YOU // WARDOG-1', role: 'TEAM LEAD', status: 'READY' },
      { callsign: 'VIPER-2', role: 'AUTOMATIC RIFLEMAN', status: 'READY' },
      { callsign: 'KESTREL-3', role: 'COMBAT MEDIC', status: 'READY' },
      { callsign: 'ANVIL-4', role: 'BREACHER', status: 'STANDBY' },
    ],
  },
  {
    id: 'sq_recon',
    name: 'GHOST-2 RECON',
    callsign: 'SPECTRE 2-1',
    faction: 'SPECIAL RECONNAISSANCE',
    defaultRoleId: 'role_sniper',
    description: 'Long-range precision overwatch specializing in 500–800m DOPE solutions and suppressed fire.',
    members: [
      { callsign: 'YOU // SPECTRE-1', role: 'PRECISION SHOOTER', status: 'READY' },
      { callsign: 'FALCON-2', role: 'SPOTTER / LRF', status: 'READY' },
      { callsign: 'NOMAD-3', role: 'DESIGNATED MARKSMAN', status: 'IN BRIEFING' },
    ],
  },
  {
    id: 'sq_heavy',
    name: 'IRON-3 SUPPORT',
    callsign: 'HAMMER 3-1',
    faction: 'MECHANIZED INFANTRY',
    defaultRoleId: 'role_auto_rifleman',
    description: 'Heavy suppressive fire, anti-armor ordnance, and Open-Grid wheeled scout mobility.',
    members: [
      { callsign: 'YOU // HAMMER-1', role: 'HEAVY WEAPONS', status: 'READY' },
      { callsign: 'TITAN-2', role: 'ANTI-ARMOR', status: 'READY' },
      { callsign: 'WARDEN-3', role: 'VEHICLE COMMANDER', status: 'READY' },
    ],
  },
];

export const UE58_DATA_TABLES: OpenMilSimDataTables = {
  schemaVersion: 'UE5.8-OpenMilSim-v1.0',
  DT_Ammunition,
  DT_Weapons,
  DT_Armor_NIJ010107,
  DT_Medical,
  DT_Sectors,
  DT_Roles,
  DT_Qualifications,
};

export interface DataIntegrityReport {
  valid: boolean;
  errors: string[];
  counts: {
    ammo: number;
    weapons: number;
    armor: number;
    medical: number;
    sectors: number;
    roles: number;
    qualifications: number;
  };
}

export function validateDataTables(tables: OpenMilSimDataTables = UE58_DATA_TABLES): DataIntegrityReport {
  const errors: string[] = [];

  for (const [id, ammo] of Object.entries(tables.DT_Ammunition)) {
    if (ammo.id !== id) errors.push(`Ammo key mismatch: ${id} !== ${ammo.id}`);
    if (ammo.massKg <= 0 || ammo.bcG7 <= 0 || ammo.bcG1 <= 0) {
      errors.push(`Invalid ballistic constants on ammo ${id}`);
    }
    const expectsSupersonic = ammo.muzzleVelRefMs >= 340.3;
    if (ammo.supersonic !== expectsSupersonic) {
      errors.push(`Supersonic flag mismatch on ammo ${id}: ${ammo.muzzleVelRefMs} m/s vs supersonic=${ammo.supersonic}`);
    }
  }

  const usedAmmo = new Set<string>();
  for (const [id, wpn] of Object.entries(tables.DT_Weapons)) {
    if (wpn.id !== id) errors.push(`Weapon key mismatch: ${id} !== ${wpn.id}`);
    if (!tables.DT_Ammunition[wpn.ammoId]) {
      errors.push(`Weapon ${id} references unknown ammoId ${wpn.ammoId}`);
    } else {
      usedAmmo.add(wpn.ammoId);
    }
    if (wpn.optics.length === 0) errors.push(`Weapon ${id} has no optics defined`);
  }

  for (const ammoId of Object.keys(tables.DT_Ammunition)) {
    if (!usedAmmo.has(ammoId)) {
      errors.push(`Unused ammo entry in DT_Ammunition: ${ammoId}`);
    }
  }

  for (const [id, role] of Object.entries(tables.DT_Roles)) {
    if (!tables.DT_Weapons[role.primaryWeaponId]) errors.push(`Role ${id} unknown primaryWeaponId ${role.primaryWeaponId}`);
    if (!tables.DT_Weapons[role.secondaryWeaponId]) errors.push(`Role ${id} unknown secondaryWeaponId ${role.secondaryWeaponId}`);
    if (!tables.DT_Armor_NIJ010107[role.armorId]) errors.push(`Role ${id} unknown armorId ${role.armorId}`);
    if (role.requiredQualificationId && !tables.DT_Qualifications[role.requiredQualificationId]) {
      errors.push(`Role ${id} unknown qualification ${role.requiredQualificationId}`);
    }
    for (const medId of Object.keys(role.medicalKit)) {
      if (!tables.DT_Medical[medId]) errors.push(`Role ${id} unknown medical item ${medId}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    counts: {
      ammo: Object.keys(tables.DT_Ammunition).length,
      weapons: Object.keys(tables.DT_Weapons).length,
      armor: Object.keys(tables.DT_Armor_NIJ010107).length,
      medical: Object.keys(tables.DT_Medical).length,
      sectors: tables.DT_Sectors.length,
      roles: Object.keys(tables.DT_Roles).length,
      qualifications: Object.keys(tables.DT_Qualifications).length,
    },
  };
}
