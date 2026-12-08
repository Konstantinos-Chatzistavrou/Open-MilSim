import { describe, expect, it } from 'vitest';
import { FIXED_SIM_DT, SimulationWorld, UBallisticsWorldSubsystem, UPhysiologySubsystem, UTerminalBallistics } from '../src/core';
import type { HitZone, RangeTargetState, SimInput } from '../src/core';
import { DT_Ammunition, DT_Armor_NIJ010107 } from '../src/data';

const IDLE_INPUT: SimInput = {
  moveX: 0,
  moveZ: 0,
  yawDeltaRad: 0,
  pitchDeltaRad: 0,
  sprint: false,
  ads: false,
  holdBreath: false,
  fireHeld: false,
  fireJustPressed: false,
  reloadPressed: false,
  cycleFireModePressed: false,
  cycleOpticPressed: false,
  zeroUpPressed: false,
  zeroDownPressed: false,
  stanceCrouchPressed: false,
  stancePronePressed: false,
  lean: 0,
  switchSlot: null,
};

describe('Terminal Ballistics, 5-Zone Anatomy & TCCC / ATLS Physiology Verification', () => {
  it('independently registers all 5 anatomical hit zones (head, thorax, abdomen, arms, legs)', () => {
    const target: RangeTargetState = {
      id: 'five_zone_test',
      label: '5-Zone Dummy',
      kind: 'anatomical',
      rangeM: 50,
      position: { x: 0, y: 0, z: -50 },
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

    const rays: Array<{ expected: string; x: number; y: number }> = [
      { expected: 'head', x: 0, y: 1.66 },
      { expected: 'thorax', x: 0, y: 1.32 },
      { expected: 'abdomen', x: 0, y: 0.98 },
      { expected: 'arms', x: -0.29, y: 1.15 },
      { expected: 'arms', x: 0.29, y: 1.15 },
      { expected: 'legs', x: -0.11, y: 0.45 },
      { expected: 'legs', x: 0.11, y: 0.45 },
    ];

    for (const r of rays) {
      const hit = UBallisticsWorldSubsystem.intersectSegmentTarget(
        { x: r.x, y: r.y, z: -40 },
        { x: r.x, y: r.y, z: -60 },
        target,
      );
      expect(hit?.zone, `Expected ${r.expected} at (${r.x}, ${r.y})`).toBe(r.expected);
    }
  });

  it('executes full TCCC arterial hemorrhage -> CAT tourniquet arrest -> Saline IV -> qual_tccc unlock', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_medic');
    sim.triggerTraumaDrill('arterial_arm');
    expect(sim.phys.arterialBleeds).toBe(1);

    // Bleed for 10 seconds -> should lose ~460 mL blood (46 mL/s)
    for (let i = 0; i < 600; i++) sim.step(IDLE_INPUT, FIXED_SIM_DT);
    expect(sim.phys.bloodMl).toBeLessThan(4560);
    expect(sim.phys.bloodMl).toBeGreaterThan(4500);

    // Apply CAT tourniquet (3.0s)
    sim.useMedicalItem('cat_tourniquet');
    let qualUnlocked = false;
    for (let i = 0; i < 200; i++) {
      const evs = sim.step(IDLE_INPUT, FIXED_SIM_DT);
      if (evs.some((e) => e.type === 'QUALIFICATION_UNLOCKED' && e.qualId === 'qual_tccc')) {
        qualUnlocked = true;
      }
    }
    expect(sim.phys.arterialBleeds).toBe(0);
    expect(qualUnlocked).toBe(true);

    // Apply 500mL Saline IV (4.5s) -> restores blood volume to 5000 mL
    const bloodBeforeIV = sim.phys.bloodMl;
    sim.useMedicalItem('saline_iv');
    for (let i = 0; i < 290; i++) sim.step(IDLE_INPUT, FIXED_SIM_DT);
    expect(sim.phys.bloodMl).toBeGreaterThan(bloodBeforeIV + 400);
  });

  it('Pandolf metabolic load strictly increases with external load, speed, uphill slope, and bog terrain', () => {
    const base = UPhysiologySubsystem.computePandolfWatts(78, 10, 1.4, 0, 1.0);
    const heavier = UPhysiologySubsystem.computePandolfWatts(78, 28, 1.4, 0, 1.0);
    const faster = UPhysiologySubsystem.computePandolfWatts(78, 10, 2.5, 0, 1.0);
    const uphill = UPhysiologySubsystem.computePandolfWatts(78, 10, 1.4, 10, 1.0);
    const bog = UPhysiologySubsystem.computePandolfWatts(78, 10, 1.4, 0, 1.8);

    expect(heavier).toBeGreaterThan(base * 1.15);
    expect(faster).toBeGreaterThan(base * 1.5);
    expect(uphill).toBeGreaterThan(base * 1.4);
    expect(bog).toBeGreaterThan(base * 1.25);

    // USARIEM Santee (2001) downhill correction: never drops below resting/standing cost, and steep -15% costs more than gentle -6%
    const down6 = UPhysiologySubsystem.computePandolfWatts(78, 20, 1.5, -6, 1.0);
    const down15 = UPhysiologySubsystem.computePandolfWatts(78, 20, 1.5, -15, 1.0);
    const standing = UPhysiologySubsystem.computePandolfWatts(78, 20, 0, 0, 1.0);
    expect(down6).toBeGreaterThan(standing * 2.0);
    expect(down15).toBeGreaterThan(down6);
  });

  it('matches realistic forensic / IWBA shots-to-kill across calibers, armor plates, and hit zones', () => {
    const countShotsToKill = (ammoId: string, armorId: string, zone: HitZone, impactVelMs: number): number => {
      const ammo = DT_Ammunition[ammoId];
      const armor = DT_Armor_NIJ010107[armorId];
      const target: RangeTargetState = {
        id: 'stk_test',
        label: 'STK Dummy',
        kind: 'anatomical',
        rangeM: 50,
        position: { x: 0, y: 0, z: -50 },
        facingYawRad: 0,
        armorId,
        armorIntegrity: armor.maxIntegrity,
        maxArmorIntegrity: armor.maxIntegrity,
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
      let shots = 0;
      while (target.alive && shots < 25) {
        shots += 1;
        UTerminalBallistics.resolveAnatomicalTargetHit(target, zone, ammo, impactVelMs, ammo.muzzleVelRefMs, 1.0, () => 0.5);
      }
      return shots;
    };

    // 1. Unarmored headshots: 1-shot CNS kill for EVERY centerfire cartridge
    expect(countShotsToKill('9x19_para', 'unarmored', 'head', 350)).toBe(1);
    expect(countShotsToKill('556x45_epr', 'unarmored', 'head', 850)).toBe(1);
    expect(countShotsToKill('858x70_magnum', 'unarmored', 'head', 860)).toBe(1);

    // 2. Unarmored thorax @ 50m: realistic FBI/IWBA hierarchy
    const stk9mm = countShotsToKill('9x19_para', 'unarmored', 'thorax', 350);
    const stk45 = countShotsToKill('1143x23_ball', 'unarmored', 'thorax', 248);
    const stk556 = countShotsToKill('556x45_epr', 'unarmored', 'thorax', 850);
    const stk762 = countShotsToKill('762x51_ball', 'unarmored', 'thorax', 805);
    const stk338 = countShotsToKill('858x70_magnum', 'unarmored', 'thorax', 875);
    const stk50 = countShotsToKill('127x99_ball', 'unarmored', 'thorax', 830);

    expect(stk9mm).toBeGreaterThanOrEqual(3);
    expect(stk9mm).toBeLessThanOrEqual(4);
    expect(stk45).toBeGreaterThanOrEqual(2);
    expect(stk45).toBeLessThanOrEqual(3);
    expect(stk556).toBe(2);
    expect(stk762).toBeLessThanOrEqual(2);
    expect(stk338).toBe(1);
    expect(stk50).toBe(1);

    // 3. NIJ RF2 Armored Thorax @ 50m: 9mm stopped (many shots), 5.56 EPR breaks plate (4-7 shots), 6.8 HP pierces (1-2), .50 BMG 1-shot
    expect(countShotsToKill('9x19_para', 'nij_rf2', 'thorax', 350)).toBeGreaterThanOrEqual(8);
    const stk556VsRf2 = countShotsToKill('556x45_epr', 'nij_rf2', 'thorax', 850);
    expect(stk556VsRf2).toBeGreaterThanOrEqual(4);
    expect(stk556VsRf2).toBeLessThanOrEqual(7);
    expect(countShotsToKill('68x51_hp', 'nij_rf2', 'thorax', 880)).toBeLessThanOrEqual(2);
    expect(countShotsToKill('127x99_ball', 'nij_rf2', 'thorax', 830)).toBe(1);

    // 4. NIJ RF3 Ceramic vs .338 Magnum (2 shots: 1st fractures brittle ceramic, 2nd kills) vs 12.7x99mm (1 shot)
    expect(countShotsToKill('858x70_magnum', 'nij_rf3', 'thorax', 875)).toBe(2);
    expect(countShotsToKill('127x99_ball', 'nij_rf3', 'thorax', 830)).toBe(1);

    // 5. Exposed Abdomen below RF2 plate: 5.56 EPR kills in 2 shots!
    expect(countShotsToKill('556x45_epr', 'nij_rf2', 'abdomen', 850)).toBe(2);

    // 6. Extremities (legs/arms): 5.56 never 1-shots legs (takes 3-6 hits), while 12.7x99mm destroys limbs in 1 hit
    const stk556Legs = countShotsToKill('556x45_epr', 'unarmored', 'legs', 850);
    expect(stk556Legs).toBeGreaterThanOrEqual(3);
    expect(stk556Legs).toBeLessThanOrEqual(6);
    expect(countShotsToKill('127x99_ball', 'unarmored', 'legs', 830)).toBe(1);
  });
});
