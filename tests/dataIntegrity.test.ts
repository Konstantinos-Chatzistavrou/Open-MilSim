import { describe, expect, it } from 'vitest';
import { DT_Ammunition, DT_Roles, DT_Weapons, UE58_DATA_TABLES, validateDataTables } from '../src/data';

const FORBIDDEN_TRADEMARK_TOKENS = [
  'hk416',
  'aug',
  'famas',
  'mcx',
  'scar',
  'sr25',
  'mp5',
  'mp7',
  'p90',
  'kriss',
  'saiga',
  'g19',
  'glock',
  'awm',
  'lapua',
  'ss190',
  'colt',
  'remington',
  'barrett',
  'benelli',
  'beretta',
  'steyr',
  'vintorez',
  'kalashnikov',
  'hunger',
];

describe('Layer 1: UE 5.8 DataTables Integrity', () => {
  it('passes full cross-table referential integrity with 32 weapons and 17 calibers', () => {
    const report = validateDataTables(UE58_DATA_TABLES);
    expect(report.errors).toEqual([]);
    expect(report.valid).toBe(true);
    expect(report.counts.ammo).toBe(17);
    expect(report.counts.weapons).toBe(32);
    expect(report.counts.armor).toBe(6);
    expect(report.counts.medical).toBe(7);
    expect(report.counts.sectors).toBe(3);
    expect(report.counts.roles).toBe(7);
    expect(report.counts.qualifications).toBe(6);
  });

  it('includes the previously missing SV-338 Chassis Rifle', () => {
    expect(DT_Weapons.wpn_bolt_sv338).toBeDefined();
    expect(DT_Weapons.wpn_bolt_sv338.name).toBe('SV-338 Chassis Rifle');
    expect(DT_Weapons.wpn_bolt_sv338.ammoId).toBe('858x70_magnum');
  });

  it('has zero trademarked tokens in weapon IDs, meshStyle IDs, or ammo IDs', () => {
    const idsToCheck = [
      ...Object.keys(DT_Weapons),
      ...Object.values(DT_Weapons).map((w) => w.meshStyle),
      ...Object.values(DT_Weapons).map((w) => w.audioProfile),
      ...Object.keys(DT_Ammunition),
      ...Object.keys(DT_Roles),
    ];

    for (const id of idsToCheck) {
      const lower = id.toLowerCase();
      for (const token of FORBIDDEN_TRADEMARK_TOKENS) {
        expect(lower, `Forbidden token "${token}" found in "${id}"`).not.toContain(token);
      }
    }
  });
});
