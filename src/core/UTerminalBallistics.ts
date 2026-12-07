// ============================================================================
// LAYER 2: UTerminalBallistics (UE 5.8 Terminal Wound & Armor Solver 1:1)
// NIJ 0101.07 armor penetration, ceramic brittleness, Behind-Armor Blunt
// Trauma (BABT), kinetic fragmentation threshold, and 5-zone anatomical damage.
// ============================================================================

import { DT_Armor_NIJ010107 } from '../data';
import type { AmmoSpec, ArmorSpec } from '../data/schemas';
import type { HitZone, RangeTargetState, SimEvent } from './types';

export interface TargetHitResolution {
  penetrated: boolean;
  damageApplied: number;
  kineticEnergyJ: number;
  fragmented: boolean;
}

export class UTerminalBallistics {
  public static resolveArmorInteraction(
    armor: ArmorSpec,
    currentIntegrity: number,
    ammo: AmmoSpec,
    impactVelMs: number,
    refMuzzleVelMs: number,
  ): { penetrated: boolean; newIntegrity: number; damageMultiplier: number } {
    if (armor.level <= 0 || currentIntegrity <= 0) {
      return { penetrated: true, newIntegrity: currentIntegrity, damageMultiplier: 1.0 };
    }

    const stoppedByRating = armor.stops.includes(ammo.penNIJ);
    // High velocity or degraded plate can defeat marginal armor
    const velocityFactor = impactVelMs / Math.max(1, refMuzzleVelMs);
    if (stoppedByRating && currentIntegrity > 15 && velocityFactor <= 1.15) {
      const deg = armor.ceramicBrittle ? 28 : 16;
      return {
        penetrated: false,
        newIntegrity: Math.max(0, currentIntegrity - deg),
        damageMultiplier: 0.16, // Behind-Armor Blunt Trauma (BABT)
      };
    }

    const deg = armor.ceramicBrittle ? 40 : 30;
    return {
      penetrated: true,
      newIntegrity: Math.max(0, currentIntegrity - deg),
      damageMultiplier: 0.85,
    };
  }

  public static resolveAnatomicalTargetHit(
    target: RangeTargetState,
    zone: HitZone,
    ammo: AmmoSpec,
    impactVelMs: number,
    refMuzzleVelMs: number,
  ): TargetHitResolution {
    const kineticEnergyJ = 0.5 * ammo.massKg * impactVelMs * impactVelMs;
    const fragmented =
      ammo.fragmentationEnergyThresholdJ > 0 && kineticEnergyJ >= ammo.fragmentationEnergyThresholdJ;
    const fragBonus = fragmented ? 1.25 : 1.0;

    let penetrated = true;
    let damageMultiplier = 1.0;

    if (zone === 'thorax') {
      const armor = DT_Armor_NIJ010107[target.armorId] ?? DT_Armor_NIJ010107.unarmored;
      const armorRes = UTerminalBallistics.resolveArmorInteraction(
        armor,
        target.armorIntegrity,
        ammo,
        impactVelMs,
        refMuzzleVelMs,
      );
      penetrated = armorRes.penetrated;
      target.armorIntegrity = armorRes.newIntegrity;
      damageMultiplier = armorRes.damageMultiplier;
    }

    const zoneScale: Record<HitZone, number> = {
      head: 2.4,
      thorax: 1.0,
      abdomen: 0.92,
      arms: 0.55,
      legs: 0.65,
      steel: 1.0,
    };

    const velRatio = Math.min(1.2, Math.max(0.2, impactVelMs / Math.max(1, refMuzzleVelMs)));
    const damageApplied = ammo.baseDamage * velRatio * fragBonus * damageMultiplier * zoneScale[zone];

    if (zone !== 'steel') {
      target.zones[zone] = Math.max(0, target.zones[zone] - damageApplied);
      if (target.zones.head <= 0 || target.zones.thorax <= 0) {
        target.alive = false;
        target.knockdownTimerS = target.resetAfterS;
      }
    } else {
      target.knockdownTimerS = Math.min(target.resetAfterS, 2.2);
    }

    target.hitCount += 1;
    target.lastHitZone = zone;
    target.lastHitVelMs = impactVelMs;
    target.lastHitEnergyJ = kineticEnergyJ;
    target.lastHitPenetrated = penetrated;

    return { penetrated, damageApplied, kineticEnergyJ, fragmented };
  }

  public static resolvePlayerTrauma(
    phys: {
      armor: ArmorSpec;
      armorIntegrity: number;
      zones: Record<'head' | 'thorax' | 'abdomen' | 'arms' | 'legs', number>;
      arterialBleeds: number;
      venousBleeds: number;
      legFracture: boolean;
      suppression: number;
    },
    zone: 'head' | 'thorax' | 'abdomen' | 'arms' | 'legs',
    ammo: AmmoSpec,
    impactVelMs: number,
    refMuzzleVelMs: number,
    events: SimEvent[],
    rng: () => number = Math.random,
    label = 'Ballistic Impact',
  ): TargetHitResolution {
    const kineticEnergyJ = 0.5 * ammo.massKg * impactVelMs * impactVelMs;
    const fragmented =
      ammo.fragmentationEnergyThresholdJ > 0 && kineticEnergyJ >= ammo.fragmentationEnergyThresholdJ;

    let penetrated = true;
    let damageMultiplier = 1.0;

    if (zone === 'thorax') {
      const armorRes = UTerminalBallistics.resolveArmorInteraction(
        phys.armor,
        phys.armorIntegrity,
        ammo,
        impactVelMs,
        refMuzzleVelMs,
      );
      penetrated = armorRes.penetrated;
      phys.armorIntegrity = armorRes.newIntegrity;
      damageMultiplier = armorRes.damageMultiplier;
    }

    const velRatio = Math.min(1.15, Math.max(0.25, impactVelMs / Math.max(1, refMuzzleVelMs)));
    const damageApplied = ammo.baseDamage * velRatio * (fragmented ? 1.2 : 1.0) * damageMultiplier;
    phys.zones[zone] = Math.max(0, phys.zones[zone] - damageApplied);

    if (penetrated) {
      if (rng() < ammo.arterialChance) {
        phys.arterialBleeds = Math.min(3, phys.arterialBleeds + 1);
      } else if (rng() < ammo.venousChance) {
        phys.venousBleeds = Math.min(3, phys.venousBleeds + 1);
      }
      if (zone === 'legs' && rng() < 0.45) {
        phys.legFracture = true;
      }
    }

    phys.suppression = Math.min(1, phys.suppression + 0.38);
    events.push({
      type: 'PLAYER_TRAUMA',
      zone,
      penetrated,
      keJ: Math.round(kineticEnergyJ),
      label,
    });

    return { penetrated, damageApplied, kineticEnergyJ, fragmented };
  }
}
