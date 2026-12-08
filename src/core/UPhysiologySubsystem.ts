// ============================================================================
// LAYER 2: UPhysiologySubsystem (UE 5.8 UActorComponent / Subsystem 1:1)
// Pandolf (1977) Load-Carriage metabolic cost + ATLS 10th Edition Hemorrhagic
// Shock Classification + TCCC timed field medical interventions.
// ZERO stat perks or pay-to-win modifiers (pure milsim physiology).
// ============================================================================

import { DT_Armor_NIJ010107, DT_Medical } from '../data';
import type { ArmorSpec } from '../data/schemas';
import type { ActiveMedicalAction, PhysiologySnapshot, SimEvent } from './types';

export interface ATLSState {
  shockClass: 1 | 2 | 3 | 4;
  hrBase: number;
  sysBp: number;
  diaBp: number;
}

export class UPhysiologySubsystem {
  public armor: ArmorSpec;
  public armorIntegrity: number;
  public bodyMassKg = 78.0;
  public loadKg: number;
  public zones: Record<'head' | 'thorax' | 'abdomen' | 'arms' | 'legs', number>;
  public readonly maxZones: Record<'head' | 'thorax' | 'abdomen' | 'arms' | 'legs', number>;
  public bloodMl = 5000;
  public arterialBleeds = 0;
  public venousBleeds = 0;
  public legFracture = false;
  public painSuppressTimerS = 0;
  public stamina = 100;
  public kcal = 2400;
  public hydrationPct = 100;
  public metabolicWatts = 120;
  public hrBpm = 72;
  public sysBp = 120;
  public diaBp = 80;
  public shockClass: 1 | 2 | 3 | 4 = 1;
  public suppression = 0;
  public activeMed: ActiveMedicalAction | null = null;

  constructor(armorId = 'nij_rf1', loadKg = 18.0) {
    this.armor = DT_Armor_NIJ010107[armorId] ?? DT_Armor_NIJ010107.unarmored;
    this.armorIntegrity = this.armor.maxIntegrity;
    this.loadKg = Math.max(0, loadKg);
    this.maxZones = { head: 35, thorax: 85, abdomen: 70, arms: 60, legs: 65 };
    this.zones = { ...this.maxZones };
  }

  /**
   * Exact Pandolf (1977) Load-Carriage Metabolic Equation (Watts) coupled with
   * USARIEM Santee et al. (2001) Downhill Correction Factor for negative grades (G < 0).
   * Prevents unrealistic metabolic drop on descents and models eccentric braking work.
   */
  public static computePandolfWatts(W: number, L: number, V: number, G: number, eta: number): number {
    const standingBase = 1.5 * W + 2.0 * (W + L) * Math.pow(L / W, 2);
    const pandolf = standingBase + eta * (W + L) * (1.5 * V * V + 0.35 * V * G);
    if (G >= 0 || V <= 0.05) {
      return Math.max(standingBase, pandolf);
    }

    // Santee et al. (2001) USARIEM Downhill Correction Factor
    const cf =
      eta *
      ((G * (W + L) * V) / 3.5 - ((W + L) * Math.pow(G + 6, 2)) / Math.max(1, W) + (25 - V * V));
    const santee = pandolf - cf;

    // Smooth transition over gentle slopes G in [-2%, 0%) so G=0 is continuous with Pandolf
    const blend = Math.min(1, Math.abs(G) / 2.0);
    const combined = pandolf * (1 - blend) + santee * blend;
    return Math.max(standingBase, combined);
  }

  /**
   * Exact ATLS 10th Edition Hemorrhagic Shock Classification (5,000 mL reference adult).
   */
  public static computeATLS(bloodMl: number): ATLSState {
    const lossPct = Math.max(0, (5000 - bloodMl) / 5000) * 100;
    if (lossPct < 15) {
      return { shockClass: 1, hrBase: 72 + lossPct * 1.6, sysBp: 120, diaBp: 80 };
    }
    if (lossPct < 30) {
      return { shockClass: 2, hrBase: 100 + (lossPct - 15) * 1.33, sysBp: 112, diaBp: 82 };
    }
    if (lossPct < 40) {
      return { shockClass: 3, hrBase: 120 + (lossPct - 30) * 2.0, sysBp: 85, diaBp: 60 };
    }
    return {
      shockClass: 4,
      hrBase: 145 + (lossPct - 40) * 1.2,
      sysBp: Math.max(45, 70 - (lossPct - 40) * 1.5),
      diaBp: 40,
    };
  }

  public setArmor(armorId: string): void {
    this.armor = DT_Armor_NIJ010107[armorId] ?? DT_Armor_NIJ010107.unarmored;
    this.armorIntegrity = this.armor.maxIntegrity;
  }

  public setLoadKg(loadKg: number): void {
    this.loadKg = Math.max(0, loadKg);
  }

  public isDead(): boolean {
    return this.bloodMl <= 2200 || this.zones.head <= 0 || this.zones.thorax <= 0;
  }

  public resetHealthy(): void {
    this.zones = { ...this.maxZones };
    this.armorIntegrity = this.armor.maxIntegrity;
    this.bloodMl = 5000;
    this.arterialBleeds = 0;
    this.venousBleeds = 0;
    this.legFracture = false;
    this.painSuppressTimerS = 0;
    this.stamina = 100;
    this.kcal = 2400;
    this.hydrationPct = 100;
    this.hrBpm = 72;
    this.sysBp = 120;
    this.diaBp = 80;
    this.shockClass = 1;
    this.suppression = 0;
    this.activeMed = null;
  }

  public startMedicalItem(itemId: string, events: SimEvent[]): boolean {
    if (this.activeMed) return false;
    const item = DT_Medical[itemId];
    if (!item) return false;
    this.activeMed = {
      itemId: item.id,
      itemName: item.name,
      remainingS: item.useSec,
      totalS: item.useSec,
    };
    events.push({ type: 'MED_START', itemId: item.id, itemName: item.name });
    return true;
  }

  public tick(
    dt: number,
    speedMs: number,
    gradePct: number,
    eta: number,
    sprinting: boolean,
    events: SimEvent[],
    onArterialArrested?: () => void,
  ): void {
    const clampedGrade = Math.max(-5, Math.min(20, gradePct));
    this.metabolicWatts = UPhysiologySubsystem.computePandolfWatts(
      this.bodyMassKg,
      this.loadKg,
      speedMs,
      clampedGrade,
      eta,
    );

    // 1 W = 0.86042 kcal/hr; 10x time compression for readable field pacing
    const kcalPerSec = ((this.metabolicWatts * 0.86042) / 3600) * 10;
    this.kcal = Math.max(0, this.kcal - kcalPerSec * dt);
    this.hydrationPct = Math.max(0, this.hydrationPct - (this.metabolicWatts / 9500) * dt);

    if (sprinting && speedMs > 1.5) {
      const stamDrain = this.metabolicWatts / 68;
      this.stamina = Math.max(0, this.stamina - stamDrain * dt);
    } else {
      const recovery = this.hydrationPct < 30 ? 6.5 : 14.0;
      this.stamina = Math.min(100, this.stamina + recovery * dt);
    }

    const bloodLossRateMlS = this.arterialBleeds * 46 + this.venousBleeds * 14;
    this.bloodMl = Math.max(0, this.bloodMl - bloodLossRateMlS * dt);

    const atls = UPhysiologySubsystem.computeATLS(this.bloodMl);
    this.shockClass = atls.shockClass;
    this.sysBp = Math.round(atls.sysBp);
    this.diaBp = Math.round(atls.diaBp);

    const targetHr = Math.min(190, atls.hrBase + (sprinting ? 38 : 0) + this.suppression * 34);
    this.hrBpm += (targetHr - this.hrBpm) * Math.min(1, dt * 2.0);
    this.suppression = Math.max(0, this.suppression - 0.35 * dt);
    if (this.painSuppressTimerS > 0) {
      this.painSuppressTimerS = Math.max(0, this.painSuppressTimerS - dt);
    }

    if (this.activeMed) {
      this.activeMed.remainingS -= dt;
      if (this.activeMed.remainingS <= 0) {
        const id = this.activeMed.itemId;
        const item = DT_Medical[id];
        if (id === 'cat_tourniquet' && this.arterialBleeds > 0) {
          this.arterialBleeds = Math.max(0, this.arterialBleeds - 1);
          onArterialArrested?.();
        } else if (id === 'hemostatic_gauze') {
          this.venousBleeds = Math.max(0, this.venousBleeds - 1);
        } else if (id === 'field_splint') {
          this.legFracture = false;
        } else if (id === 'saline_iv') {
          this.bloodMl = Math.min(5000, this.bloodMl + 500);
        } else if (id === 'analgesic_autoinj') {
          this.painSuppressTimerS = 90;
        }
        if (item?.kcal) this.kcal = Math.min(3000, this.kcal + item.kcal);
        if (item?.h2oMl) this.hydrationPct = Math.max(0, Math.min(100, this.hydrationPct + item.h2oMl / 15));
        events.push({ type: 'MED_COMPLETE', itemId: id, itemName: this.activeMed.itemName });
        this.activeMed = null;
      }
    }
  }

  public getSnapshot(): PhysiologySnapshot {
    return {
      armor: this.armor,
      armorIntegrity: this.armorIntegrity,
      loadKg: this.loadKg,
      zones: { ...this.zones },
      maxZones: { ...this.maxZones },
      bloodMl: this.bloodMl,
      arterialBleeds: this.arterialBleeds,
      venousBleeds: this.venousBleeds,
      legFracture: this.legFracture,
      painSuppressTimerS: this.painSuppressTimerS,
      stamina: this.stamina,
      kcal: this.kcal,
      hydrationPct: this.hydrationPct,
      metabolicWatts: this.metabolicWatts,
      hrBpm: this.hrBpm,
      sysBp: this.sysBp,
      diaBp: this.diaBp,
      shockClass: this.shockClass,
      suppression: this.suppression,
      activeMed: this.activeMed ? { ...this.activeMed } : null,
      dead: this.isDead(),
    };
  }
}
