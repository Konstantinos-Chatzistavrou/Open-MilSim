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
  /**
   * De Marre Velocity & Obliquity Armor Penetration Scaling:
   *   T_eff = T_ref * (v_impact / v_ref)^(10/7) * (cos(theta))^1.35
   * Matches US Naval / Ordnance De Marre velocity exponent (1.42857) and sloped
   * armor obliquity loss, paired with official NIJ 0101.07 / 0123.00 plate RHA resistance.
   */
  public static computeEffectivePenetrationMmRHA(
    ammo: AmmoSpec,
    impactVelMs: number,
    refMuzzleVelMs: number,
    cosObliquity = 1.0,
  ): number {
    if (ammo.penNIJ === 'AT') {
      // Shaped-charge HEAT jet penetration is standoff/liner-driven, independent of impact velocity
      const clampedCos = Math.max(0.25, Math.min(1.0, Math.abs(cosObliquity)));
      return ammo.armorPenMmRHA * clampedCos;
    }
    const vRatio = Math.max(0.1, impactVelMs / Math.max(1, refMuzzleVelMs));
    const clampedCos = Math.max(0.2, Math.min(1.0, Math.abs(cosObliquity)));
    return ammo.armorPenMmRHA * Math.pow(vRatio, 1.42857) * Math.pow(clampedCos, 1.35);
  }

  public static resolveArmorInteraction(
    armor: ArmorSpec,
    currentIntegrity: number,
    ammo: AmmoSpec,
    impactVelMs: number,
    refMuzzleVelMs: number,
    cosObliquity = 1.0,
  ): { penetrated: boolean; newIntegrity: number; damageMultiplier: number; effectivePenMmRHA: number } {
    const effectivePenMmRHA = UTerminalBallistics.computeEffectivePenetrationMmRHA(
      ammo,
      impactVelMs,
      refMuzzleVelMs,
      cosObliquity,
    );

    if (armor.level <= 0 || currentIntegrity <= 0) {
      return { penetrated: true, newIntegrity: currentIntegrity, damageMultiplier: 1.0, effectivePenMmRHA };
    }

    // Remaining ballistic plate resistance degrades smoothly as plate sustains trauma/cracking
    const integrityRatio = Math.max(0, Math.min(1, currentIntegrity / Math.max(1, armor.maxIntegrity)));
    const effectiveResistanceMm = armor.rhaResistanceMm * (0.35 + 0.65 * integrityRatio);

    if (effectivePenMmRHA <= effectiveResistanceMm && currentIntegrity > 15) {
      const deg = armor.ceramicBrittle ? 28 : 16;
      return {
        penetrated: false,
        newIntegrity: Math.max(0, currentIntegrity - deg),
        damageMultiplier: 0.16, // Behind-Armor Blunt Trauma (BABT / <=44mm Roma Plastilina backface deformation)
        effectivePenMmRHA,
      };
    }

    const deg = armor.ceramicBrittle ? 40 : 30;
    return {
      penetrated: true,
      newIntegrity: Math.max(0, currentIntegrity - deg),
      damageMultiplier: 0.85,
      effectivePenMmRHA,
    };
  }

  /**
   * Forensic / IWBA (Fackler) Wound Ballistics & Shots-To-Kill Solver:
   *  - Head (CNS): any penetrating centerfire round (or buckshot >= 280 J) is 1-shot lethal
   *  - Thorax (85 cap):
   *      * 9x19mm (~535 J): 3-4 hits unarmored, stopped by NIJ HG1+ (BABT only)
   *      * .45 ACP (~485 J, wider cavity): 2-3 hits unarmored
   *      * 5.56 EPR (~1610 J, fragments >1100 J): 2 hits unarmored (<200m), 3 hits >350m
   *      * 7.62x51 / 6.8x51 (~3300-3650 J): 1-2 hits unarmored (1 hit <150m vital disruption)
   *      * .338 Magnum / 12.7x99mm (>6500 J): 1-shot instant lethal thorax/abdomen
   *  - Abdomen (70 cap, exposed below NIJ plate carrier!): lethal when <= 0
   *  - Arms / Legs: realistic extremity trauma + femoral/brachial arterial bleed-out
   *    (never 1-shot kills with rifles/pistols; catastrophic 12.7x99mm / 40mm / 85mm can incapacitate)
   */
  public static resolveAnatomicalTargetHit(
    target: RangeTargetState,
    zone: HitZone,
    ammo: AmmoSpec,
    impactVelMs: number,
    refMuzzleVelMs: number,
    cosObliquity = 1.0,
    rng: () => number = Math.random,
  ): TargetHitResolution {
    const kineticEnergyJ = 0.5 * ammo.massKg * impactVelMs * impactVelMs;
    const fragmented =
      ammo.fragmentationEnergyThresholdJ > 0 && kineticEnergyJ >= ammo.fragmentationEnergyThresholdJ;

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
        cosObliquity,
      );
      penetrated = armorRes.penetrated;
      target.armorIntegrity = armorRes.newIntegrity;
      damageMultiplier = armorRes.damageMultiplier;
    }

    // Physical temporary + permanent wound cavity scaling:
    // Combines base tissue crush (caliber/mass) with kinetic energy & fragmentation yaw bonus
    const velRatio = Math.min(1.15, Math.max(0.22, impactVelMs / Math.max(1, refMuzzleVelMs)));
    const fragBonus = fragmented ? 1.24 : 1.0;

    // Realistic caliber wound-channel calibration against FBI/IWBA data
    let tissueTrauma = ammo.baseDamage * Math.pow(velRatio, 1.15) * fragBonus;
    if (ammo.penNIJ === 'HG1' && ammo.caliberMm < 10) {
      // 9x19mm FMJ: narrower permanent crush cavity (~28-31 trauma -> 3 shots unarmored thorax)
      tissueTrauma *= 0.80;
    } else if (ammo.penNIJ === 'HG2') {
      // 4.6x30 / 5.7x28 small-bore PDW: deep pen, narrow wound channel (~26-29 -> 3-4 shots thorax)
      tissueTrauma *= 0.82;
    } else if (ammo.penNIJ === 'HG1' && ammo.caliberMm >= 10) {
      // .45 ACP 230gr: wider permanent crush channel (~37 -> 2-3 shots thorax)
      tissueTrauma *= 0.84;
    } else if (ammo.id === '556x45_epr' || ammo.id === '545x39_7n6') {
      // 5.56/5.45 intermediate rifles: ~52-58 trauma w/ fragmentation -> 2 clean thorax shots
      tissueTrauma *= 0.86;
    } else if (ammo.id === '762x39_ps') {
      // 7.62x39 PS: ~58-62 -> 2 clean thorax shots
      tissueTrauma *= 0.90;
    } else if (ammo.id === '762x51_ball' || ammo.id === '762x54r_sniper' || ammo.id === '68x51_hp') {
      // Full-power battle rifle / high-pressure 6.8: >= 86 at close/mid range (1 shot unarmored thorax!)
      tissueTrauma *= 0.96;
    }

    const zoneScale: Record<HitZone, number> = {
      head: 3.2, // Any penetrating centerfire headshot destroys CNS (35 cap) in 1 hit
      thorax: 1.0,
      abdomen: 0.88, // Exposed below NIJ plates -> ~2 hits 5.56, 3 hits 9mm, 1 hit .338/12.7
      arms: 0.42,
      legs: 0.48,
      steel: 1.0,
    };

    const damageApplied = tissueTrauma * damageMultiplier * zoneScale[zone];

    if (zone !== 'steel') {
      const prevZoneHp = target.zones[zone];
      target.zones[zone] = Math.max(0, prevZoneHp - damageApplied);

      if (penetrated) {
        // Immediate blood volume loss + arterial/venous bleed induction (real ATLS shock)
        const instantBloodLoss =
          zone === 'thorax'
            ? damageApplied * 14
            : zone === 'abdomen'
              ? damageApplied * 15
              : zone === 'legs'
                ? damageApplied * 13
                : damageApplied * 9;
        target.bloodMl = Math.max(0, target.bloodMl - instantBloodLoss);

        // Overflow extremity trauma (repeated hits on destroyed limb -> systemic hemorrhagic shock)
        if (prevZoneHp <= 0 && (zone === 'arms' || zone === 'legs')) {
          target.bloodMl = Math.max(0, target.bloodMl - damageApplied * 26);
        }

        const zoneArterialMult = zone === 'legs' || zone === 'thorax' || zone === 'abdomen' ? 1.15 : 0.85;
        if (rng() < ammo.arterialChance * zoneArterialMult) {
          target.arterialBleeds = Math.min(3, target.arterialBleeds + 1);
        } else if (rng() < ammo.venousChance) {
          target.venousBleeds = Math.min(3, target.venousBleeds + 1);
        }

        // Catastrophic anti-materiel / explosive limb shock (> 6000 J destroys limb + neurogenic shock)
        if (kineticEnergyJ >= 9000 && (zone === 'arms' || zone === 'legs')) {
          target.bloodMl = Math.min(target.bloodMl, 2100);
        }
      }

      // Lethal incapacitation conditions:
      // 1. CNS destruction (head <= 0)
      // 2. Vital thoracic cavity destruction (thorax <= 0)
      // 3. Severe abdominal / pelvic cavity destruction (abdomen <= 0)
      // 4. ATLS Class IV lethal exsanguination (bloodMl <= 2200 mL)
      if (
        target.zones.head <= 0 ||
        target.zones.thorax <= 0 ||
        target.zones.abdomen <= 0 ||
        target.bloodMl <= 2200
      ) {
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
