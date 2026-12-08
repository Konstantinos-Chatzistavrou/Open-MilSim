import dtAmmunition from './DT_Ammunition.json';
import dtWeapons from './DT_Weapons.json';
import dtArmor from './DT_Armor_NIJ010107.json';
import dtMedical from './DT_Medical.json';
import dtSectors from './DT_Sectors.json';
import dtRoles from './DT_Roles.json';
import dtQualifications from './DT_Qualifications.json';
import dtVehicles from './DT_Vehicles.json';
import type { VehicleSpec } from '../core/UVehicleDynamicsSubsystem';
import type {
  AmmoSpec,
  ArmorSpec,
  MedicalItemSpec,
  OpenMilSimDataTables,
  QualificationSpec,
  RoleSpec,
  SectorSpec,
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
