// ============================================================================
// LAYER 2: UWeaponCustomizationSubsystem (Modular Gunsmith & Ballistic Modifiers)
// Pure TypeScript — ZERO DOM, ZERO React, ZERO Three.js.
// Resolves modular attachments (Optic, Muzzle, Barrel, Underbarrel, Magazine,
// Stock, Tactical Finish) into authentic physical changes on WeaponSpec:
//   - Barrel length (mm) -> real barrel velocity scaling via UBallisticsWorldSubsystem
//   - Mass (kg) -> real SAAMI free-recoil energy & Pandolf metabolic load
//   - Brake gas reduction & suppressor -> real recoil momentum & acoustic suppression
//   - Precision MOA, magazine capacity, reload speed, sway & recoil multipliers
//   - Visual attachment flags for 3D Gunsmith & first-person viewmodel rendering
// ============================================================================

import { DT_Attachments, DT_Weapons } from '../data';
import type {
  AttachmentSlot,
  AttachmentSpec,
  OpticSpec,
  WeaponFinishPreset,
  WeaponLoadoutConfig,
  WeaponSpec,
} from '../data/schemas';

export const DEFAULT_WEAPON_CONFIG: Readonly<WeaponLoadoutConfig> = {
  opticId: 'opt_factory',
  muzzleId: 'muz_factory',
  barrelId: 'brl_factory',
  underbarrelId: 'ub_none',
  magazineId: 'mag_factory',
  stockId: 'stk_factory',
  finishId: 'fin_factory',
};

export const ATTACHMENT_SLOTS: readonly AttachmentSlot[] = [
  'optic',
  'muzzle',
  'barrel',
  'underbarrel',
  'magazine',
  'stock',
  'finish',
];

export interface WeaponVisualAttachments {
  opticStyle: string;
  muzzleStyle: string;
  barrelStyle: string;
  underbarrelStyle: string;
  magazineStyle: string;
  stockStyle: string;
  finishPreset: WeaponFinishPreset;
}

export interface ResolvedWeaponSpec extends WeaponSpec {
  readonly recoilMult: number;
  readonly swayMult: number;
  readonly attachments: Readonly<WeaponLoadoutConfig>;
  readonly visuals: WeaponVisualAttachments;
  readonly customizedCount: number;
}

export function getSlotKey(slot: AttachmentSlot): keyof WeaponLoadoutConfig {
  switch (slot) {
    case 'optic':
      return 'opticId';
    case 'muzzle':
      return 'muzzleId';
    case 'barrel':
      return 'barrelId';
    case 'underbarrel':
      return 'underbarrelId';
    case 'magazine':
      return 'magazineId';
    case 'stock':
      return 'stockId';
    case 'finish':
      return 'finishId';
  }
}

export function getCompatibleAttachments(weapon: WeaponSpec, slot: AttachmentSlot): AttachmentSpec[] {
  return Object.values(DT_Attachments)
    .filter((att) => att.slot === slot && att.compatibleClasses.includes(weapon.weaponClass))
    .sort((a, b) => a.unlockWeaponLevel - b.unlockWeaponLevel);
}

export class UWeaponCustomizationSubsystem {
  private configs = new Map<string, WeaponLoadoutConfig>();

  constructor(initialConfigs?: Record<string, Partial<WeaponLoadoutConfig>>) {
    if (initialConfigs) {
      this.importConfigs(initialConfigs);
    }
  }

  public getConfig(weaponId: string): WeaponLoadoutConfig {
    const existing = this.configs.get(weaponId);
    if (existing) return { ...existing };
    return { ...DEFAULT_WEAPON_CONFIG };
  }

  public setAttachment(weaponId: string, slot: AttachmentSlot, attachmentId: string): boolean {
    const weapon = DT_Weapons[weaponId];
    const att = DT_Attachments[attachmentId];
    if (!weapon || !att) return false;
    if (att.slot !== slot) return false;
    if (!att.compatibleClasses.includes(weapon.weaponClass)) return false;

    const cfg = this.getConfig(weaponId);
    cfg[getSlotKey(slot)] = attachmentId;
    this.configs.set(weaponId, cfg);
    return true;
  }

  public resetWeapon(weaponId: string): void {
    this.configs.set(weaponId, { ...DEFAULT_WEAPON_CONFIG });
  }

  public resolveWeapon(weaponId: string, overrideConfig?: Partial<WeaponLoadoutConfig>): ResolvedWeaponSpec {
    const base = DT_Weapons[weaponId] ?? DT_Weapons.wpn_ar_c4a;
    const cfg: WeaponLoadoutConfig = {
      ...this.getConfig(base.id),
      ...(overrideConfig ?? {}),
    };

    const selected: AttachmentSpec[] = [];
    for (const slot of ATTACHMENT_SLOTS) {
      const id = cfg[getSlotKey(slot)];
      const att = DT_Attachments[id];
      if (att && att.slot === slot && att.compatibleClasses.includes(base.weaponClass)) {
        selected.push(att);
      } else {
        // Fallback to default for this slot
        const defId = DEFAULT_WEAPON_CONFIG[getSlotKey(slot)];
        cfg[getSlotKey(slot)] = defId;
        const defAtt = DT_Attachments[defId];
        if (defAtt) selected.push(defAtt);
      }
    }

    let deltaMassKg = 0;
    let deltaMoa = 0;
    let deltaBarrelMm = 0;
    let reloadMult = 1.0;
    let magMult = 1.0;
    let deltaBrake = 0;
    let recoilMult = 1.0;
    let swayMult = 1.0;
    let suppressed = base.suppressed;
    let finishPreset: WeaponFinishPreset = 'factory';
    let customOptic: OpticSpec | undefined;

    for (const att of selected) {
      deltaMassKg += att.deltaMassKg;
      deltaMoa += att.deltaMoa;
      deltaBarrelMm += att.deltaBarrelMm;
      reloadMult *= att.deltaReloadMult;
      magMult *= att.deltaMagMult;
      deltaBrake += att.deltaBrakeGasReduction;
      recoilMult *= att.recoilMult;
      swayMult *= att.swayMult;
      if (att.suppressedOverride !== undefined) {
        suppressed = att.suppressedOverride;
      }
      if (att.finishPreset) {
        finishPreset = att.finishPreset;
      }
      if (att.opticSpec) {
        customOptic = att.opticSpec;
      }
    }

    // Build optics array: if custom optic selected, put it as primary optic [0] while preserving backup irons/secondary
    let optics: readonly OpticSpec[] = base.optics;
    if (customOptic) {
      const secondaryBackup = base.optics.find((o) => o.isScope !== customOptic!.isScope);
      optics = secondaryBackup ? [customOptic, secondaryBackup] : [customOptic, base.optics[0]];
    }

    // Physical safety bounds
    const barrelMm = Math.max(95, Math.round(base.barrelMm + deltaBarrelMm));
    const massKg = Math.max(0.55, Number((base.massKg + deltaMassKg).toFixed(2)));
    const moa = Math.max(0.28, Number((base.moa + deltaMoa).toFixed(2)));
    const magSize = base.weaponClass === 'LAUNCHER'
      ? base.magSize
      : Math.max(1, Math.round(base.magSize * magMult));
    const reloadSec = Math.max(0.95, Number((base.reloadSec * reloadMult).toFixed(2)));
    const brakeGasReduction = Math.max(0, Math.min(0.62, Number((base.brakeGasReduction + deltaBrake).toFixed(3))));
    const thermalMassJK = Math.max(
      200,
      Math.round(base.thermalMassJK * (1 + (deltaBarrelMm > 0 ? deltaBarrelMm / 450 : deltaBarrelMm / 700))),
    );

    const optAtt = DT_Attachments[cfg.opticId];
    const muzAtt = DT_Attachments[cfg.muzzleId];
    const brlAtt = DT_Attachments[cfg.barrelId];
    const ubAtt = DT_Attachments[cfg.underbarrelId];
    const magAtt = DT_Attachments[cfg.magazineId];
    const stkAtt = DT_Attachments[cfg.stockId];

    let customizedCount = 0;
    for (const slot of ATTACHMENT_SLOTS) {
      const k = getSlotKey(slot);
      if (cfg[k] !== DEFAULT_WEAPON_CONFIG[k]) customizedCount += 1;
    }

    return {
      ...base,
      barrelMm,
      massKg,
      moa,
      magSize,
      reloadSec,
      suppressed,
      brakeGasReduction,
      thermalMassJK,
      optics,
      recoilMult: Math.max(0.48, Math.min(1.35, Number(recoilMult.toFixed(3)))),
      swayMult: Math.max(0.45, Math.min(1.35, Number(swayMult.toFixed(3)))),
      attachments: cfg,
      visuals: {
        opticStyle: optAtt?.visualStyle ?? 'factory',
        muzzleStyle: muzAtt?.visualStyle ?? 'factory',
        barrelStyle: brlAtt?.visualStyle ?? 'factory',
        underbarrelStyle: ubAtt?.visualStyle ?? 'none',
        magazineStyle: magAtt?.visualStyle ?? 'factory',
        stockStyle: stkAtt?.visualStyle ?? 'factory',
        finishPreset,
      },
      customizedCount,
    };
  }

  public exportConfigs(): Record<string, WeaponLoadoutConfig> {
    const out: Record<string, WeaponLoadoutConfig> = {};
    for (const [k, v] of this.configs.entries()) {
      out[k] = { ...v };
    }
    return out;
  }

  public importConfigs(data: Record<string, Partial<WeaponLoadoutConfig>>): void {
    this.configs.clear();
    for (const [weaponId, partial] of Object.entries(data)) {
      if (!DT_Weapons[weaponId]) continue;
      this.configs.set(weaponId, {
        ...DEFAULT_WEAPON_CONFIG,
        ...partial,
      });
    }
  }
}
