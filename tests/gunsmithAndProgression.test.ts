import { describe, expect, it } from 'vitest';
import {
  SimulationWorld,
  UWeaponCustomizationSubsystem,
  type SimEvent,
} from '../src/core';
import { DT_Attachments, DT_Operations, DT_Squads, DT_Weapons } from '../src/data';

const FORBIDDEN_TRADEMARK_TOKENS = [
  'eotech',
  'acog',
  'trijicon',
  'magpul',
  'surefire',
  'silencerco',
  'hk416',
  'glock',
  'kalashnikov',
];

describe('WARDOGS Gunsmith Customization & XP Progression', () => {
  it('has valid DT_Attachments with zero trademarked brand tokens', () => {
    const all = Object.values(DT_Attachments);
    expect(all.length).toBeGreaterThanOrEqual(25);
    for (const att of all) {
      const hay = `${att.id} ${att.name} ${att.description}`.toLowerCase();
      for (const token of FORBIDDEN_TRADEMARK_TOKENS) {
        expect(hay, `Forbidden token "${token}" found in ${att.id}`).not.toContain(token);
      }
    }
  });

  it('enforces weapon XP unlock gates and opens all mods in sandbox mode', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    // At Weapon Lv.1, Lv.4 Flow-Through Suppressor must be locked
    expect(sim.equipWeaponAttachment('wpn_ar_c4a', 'muzzle', 'muz_suppressor_flow')).toBe(false);
    // Lv.1 1x Reflex is immediately unlocked
    expect(sim.equipWeaponAttachment('wpn_ar_c4a', 'optic', 'opt_reflex_1x')).toBe(true);

    // Enabling Sandbox Unlock allows equipping any compatible attachment immediately
    sim.setSandboxUnlockAll(true);
    expect(sim.equipWeaponAttachment('wpn_ar_c4a', 'muzzle', 'muz_suppressor_flow')).toBe(true);
    expect(sim.getSnapshot().weapon.weapon.suppressed).toBe(true);
  });

  it('applies real physical ballistic, recoil, weight, and mag deltas from Gunsmith attachments', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    sim.setSandboxUnlockAll(true);
    const baseline = sim.getSnapshot();

    expect(sim.equipWeaponAttachment('wpn_ar_c4a', 'barrel', 'brl_match_heavy')).toBe(true);
    expect(sim.equipWeaponAttachment('wpn_ar_c4a', 'muzzle', 'muz_brake_dual')).toBe(true);
    expect(sim.equipWeaponAttachment('wpn_ar_c4a', 'underbarrel', 'ub_vertical_grip')).toBe(true);
    expect(sim.equipWeaponAttachment('wpn_ar_c4a', 'magazine', 'mag_extended')).toBe(true);
    expect(sim.equipWeaponAttachment('wpn_ar_c4a', 'finish', 'fin_fde')).toBe(true);

    const modded = sim.getSnapshot();
    expect(modded.weapon.weapon.barrelMm).toBe(baseline.weapon.weapon.barrelMm + 65);
    expect(modded.weapon.effectiveMuzzleVelMs).toBeGreaterThan(baseline.weapon.effectiveMuzzleVelMs);
    expect(modded.weapon.weapon.moa).toBeLessThan(baseline.weapon.weapon.moa);
    expect(modded.weapon.recoilEnergyJ).toBeLessThan(baseline.weapon.recoilEnergyJ);
    expect(modded.weapon.weapon.magSize).toBeGreaterThan(baseline.weapon.weapon.magSize);
    expect(modded.weapon.magAmmo).toBe(modded.weapon.weapon.magSize);
    expect(modded.physiology.loadKg).toBeGreaterThan(baseline.physiology.loadKg);
    expect(modded.weapon.weapon.visuals.finishPreset).toBe('cerakote_fde');
    expect(modded.weapon.weapon.customizedCount).toBe(5);

    // Rejects incompatible attachments (e.g., 12x sniper scope on a pistol)
    const cust = new UWeaponCustomizationSubsystem();
    expect(cust.setAttachment('wpn_pist_p9x', 'optic', 'opt_ffp_12x')).toBe(false);
    expect(cust.setAttachment('wpn_pist_p9x', 'muzzle', 'muz_suppressor_flow')).toBe(true);
  });

  it('awards Operator XP, Weapon Mastery XP, unlocks attachments, completes contracts & sortie debrief, and persists profile', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    sim.setSelectedOperation('op_marksman_trial', false); // 1.35x XP multiplier
    sim.startSortie();

    const events: SimEvent[] = [];
    // Score 5 longshot headshot kills at 520m with C4-A
    for (let i = 0; i < 5; i++) {
      sim.progression.recordShotFired('wpn_ar_c4a');
      sim.progression.recordTargetImpact('wpn_ar_c4a', 'head', 520, true, events);
    }

    expect(events.some((e) => e.type === 'XP_GAINED')).toBe(true);
    expect(events.some((e) => e.type === 'LEVEL_UP')).toBe(true);
    expect(events.some((e) => e.type === 'WEAPON_LEVEL_UP')).toBe(true);
    expect(events.some((e) => e.type === 'ATTACHMENT_UNLOCKED')).toBe(true);
    expect(events.some((e) => e.type === 'CONTRACT_COMPLETED')).toBe(true);

    const snap = sim.getSnapshot();
    expect(snap.progression.operatorLevel).toBeGreaterThan(1);
    expect(snap.progression.weapons.wpn_ar_c4a.level).toBeGreaterThanOrEqual(4);
    // Lv. 4 Suppressor is now naturally unlocked via Weapon XP!
    expect(sim.equipWeaponAttachment('wpn_ar_c4a', 'muzzle', 'muz_suppressor_flow')).toBe(true);

    const debrief = sim.finishSortie();
    expect(debrief).not.toBeNull();
    expect(debrief!.kills).toBe(5);
    expect(debrief!.headshots).toBe(5);
    expect(debrief!.longestHitM).toBe(520);
    expect(debrief!.xpEarned).toBeGreaterThan(1000);

    // Full profile serialization & import round-trip
    sim.setOperatorCallsign('ALPHA-ZERO');
    const saved = sim.exportOperatorProfile();
    const sim2 = new SimulationWorld('thessalia_range', 'role_rifleman');
    sim2.importOperatorProfile(saved);
    const snap2 = sim2.getSnapshot();
    expect(snap2.progression.callsign).toBe('ALPHA-ZERO');
    expect(snap2.progression.operatorXp).toBe(snap.progression.operatorXp);
    expect(snap2.weapon.weapon.suppressed).toBe(true);
  });

  it('supports WARDOGS operations, squad elements, and 3 custom loadout presets', () => {
    expect(DT_Operations.length).toBe(4);
    expect(DT_Squads.length).toBe(3);

    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    sim.setSelectedSquad('sq_recon', true);
    expect(sim.getSnapshot().weapon.weapon.id).toBe(DT_Weapons.wpn_bolt_sv338.id);

    expect(sim.applyLoadoutPreset(2)).toBe(true);
    expect(sim.getSnapshot().weapon.weapon.id).toBe('wpn_ar_k545m');
    expect(sim.getSnapshot().physiology.armor.id).toBe('nij_rf3');

    sim.equipWeaponInProvingGround('wpn_dmr_m110s');
    expect(sim.saveCurrentToPreset(0, 'CUSTOM DMR')).toBe(true);
    expect(sim.getSnapshot().progression.presets[0].primaryWeaponId).toBe('wpn_dmr_m110s');
  });
});
