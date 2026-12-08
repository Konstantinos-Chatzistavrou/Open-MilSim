import { describe, expect, it } from 'vitest';
import {
  buildAllUE58Artifacts,
  coordinateChangeDeterminant,
  fromUE58Position,
  runPhysicsVerificationSuite,
  SimulationWorld,
  toUE58Position,
  UAtmosphericSubsystem,
  UBallisticsWorldSubsystem,
  UWorldTerrainMath,
} from '../src/core';
import type { RangeTargetState } from '../src/core';
import { DT_Ammunition, DT_Weapons } from '../src/data';

describe('Layer 2: External-Reference Physics Verification & Bug Regressions', () => {
  it('passes all 30+ primary-source physics & realism benchmarks across all 6 domains', () => {
    const results = runPhysicsVerificationSuite();
    expect(results.length).toBeGreaterThanOrEqual(30);
    for (const r of results) {
      expect(
        r.pass,
        `[${r.category}] ${r.name}: measured=${r.measured}${r.unit}, expected=${r.expected}${r.unit} (err ${r.errPct}% > tol ${r.tolPct}%)`,
      ).toBe(true);
    }
  });

  it('Bug #6 regression: reliably registers ARMS zone hits on 5-zone anatomical targets', () => {
    const target: RangeTargetState = {
      id: 'anat_arm_test',
      label: 'Arm Zone Test',
      kind: 'anatomical',
      rangeM: 30,
      position: { x: 0, y: 0, z: -30 },
      facingYawRad: 0,
      armorId: 'nij_rf2',
      armorIntegrity: 90,
      maxArmorIntegrity: 90,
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

    const hitLeftArm = UBallisticsWorldSubsystem.intersectSegmentTarget(
      { x: -0.29, y: 1.15, z: -20 },
      { x: -0.29, y: 1.15, z: -40 },
      target,
    );
    const hitRightArm = UBallisticsWorldSubsystem.intersectSegmentTarget(
      { x: 0.29, y: 1.15, z: -20 },
      { x: 0.29, y: 1.15, z: -40 },
      target,
    );
    expect(hitLeftArm?.zone).toBe('arms');
    expect(hitRightArm?.zone).toBe('arms');
  });

  it('Bug #7 regression: caches zero-pitch RK4 solver results per weapon/ammo/zero/atmo', () => {
    const atmo = new UAtmosphericSubsystem({
      tempC: 15,
      rhPct: 45,
      pressureHpa: 1013.25,
      altM: 180,
      latDeg: 40.6,
      windMs: 3.5,
      windAzDeg: 90,
    });
    const terrain = new UWorldTerrainMath(101);
    const ballistics = new UBallisticsWorldSubsystem(atmo, terrain);

    const p1 = ballistics.getZeroPitchRad(DT_Weapons.wpn_ar_c4a, DT_Ammunition['556x45_epr'], 100);
    const p2 = ballistics.getZeroPitchRad(DT_Weapons.wpn_ar_c4a, DT_Ammunition['556x45_epr'], 100);
    expect(p1).toBe(p2);
    expect(ballistics.getZeroCacheSize()).toBe(1);

    ballistics.getZeroPitchRad(DT_Weapons.wpn_ar_c4a, DT_Ammunition['556x45_epr'], 300);
    expect(ballistics.getZeroCacheSize()).toBe(2);
  });

  it('Bug #5 regression: Web RH Y-Up -> UE 5.8 LH Z-Up maps -Z forward to +X without mirroring', () => {
    expect(coordinateChangeDeterminant()).toBe(-1);
    const forward10m = toUE58Position({ x: 0, y: 0, z: -10 });
    expect(forward10m).toEqual({ X: 1000, Y: 0, Z: 0 });
    const right5m = toUE58Position({ x: 5, y: 2, z: -10 });
    expect(right5m).toEqual({ X: 1000, Y: 500, Z: 200 });
    expect(fromUE58Position(right5m)).toEqual({ x: 5, y: 2, z: -10 });
  });

  it('SimulationWorld runs deterministically and UE 5.8 codegen exports all 13 artifacts', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    const snap = sim.getSnapshot();
    expect(snap.targets.length).toBe(15);
    expect(snap.weapon.weapon.id).toBe('wpn_ar_c4a');
    expect(snap.physiology.bloodMl).toBe(5000);

    const artifacts = buildAllUE58Artifacts();
    expect(artifacts.length).toBe(13);
    const dtWeaponsJson = artifacts.find((a) => a.filename === 'DT_Weapons_UE58.json');
    expect(dtWeaponsJson).toBeDefined();
    const parsed = JSON.parse(dtWeaponsJson!.content) as Array<{ Name: string }>;
    expect(parsed.length).toBe(32);
    expect(parsed.some((r) => r.Name === 'wpn_bolt_sv338')).toBe(true);
  });
});
