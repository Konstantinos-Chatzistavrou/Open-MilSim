// ============================================================================
// LAYER 2: UProgressionSubsystem (Operator Career XP, Weapon Mastery & Contracts)
// Pure TypeScript — ZERO DOM, ZERO React, ZERO Three.js.
// Handles:
//   - Operator Rank & Career XP (Levels 1..50, E-1 Private -> O-6 Colonel)
//   - Per-Weapon Mastery XP & Weapon Levels (Levels 1..20) unlocking attachments
//   - Daily Tactical Contracts / Objectives with live progress & XP rewards
//   - 3 Custom WARDOGS Loadout Presets (Primary + Secondary + Armor + Role)
//   - Active Sortie Telemetry & After-Action Report (Debrief)
//   - Serializable OperatorProfile JSON for localStorage persistence
// ============================================================================

import { DT_Attachments, DT_Operations, DT_Weapons } from '../data';
import type { AttachmentSpec, WeaponLoadoutConfig } from '../data/schemas';
import type { HitZone, SimEvent } from './types';

export interface RankTierSpec {
  readonly minLevel: number;
  readonly code: string;
  readonly title: string;
}

export const OPERATOR_RANK_TIERS: readonly RankTierSpec[] = [
  { minLevel: 1, code: 'E-1', title: 'PRIVATE' },
  { minLevel: 3, code: 'E-2', title: 'PRIVATE SECOND CLASS' },
  { minLevel: 5, code: 'E-3', title: 'PRIVATE FIRST CLASS' },
  { minLevel: 7, code: 'E-4', title: 'CORPORAL' },
  { minLevel: 10, code: 'E-5', title: 'SERGEANT' },
  { minLevel: 13, code: 'E-6', title: 'STAFF SERGEANT' },
  { minLevel: 16, code: 'E-7', title: 'SERGEANT FIRST CLASS' },
  { minLevel: 20, code: 'E-8', title: 'MASTER SERGEANT' },
  { minLevel: 24, code: 'E-9', title: 'SERGEANT MAJOR' },
  { minLevel: 28, code: 'W-2', title: 'CHIEF WARRANT OFFICER' },
  { minLevel: 32, code: 'O-1', title: 'SECOND LIEUTENANT' },
  { minLevel: 36, code: 'O-2', title: 'FIRST LIEUTENANT' },
  { minLevel: 40, code: 'O-3', title: 'CAPTAIN' },
  { minLevel: 44, code: 'O-4', title: 'MAJOR' },
  { minLevel: 47, code: 'O-5', title: 'LIEUTENANT COLONEL' },
  { minLevel: 50, code: 'O-6', title: 'COLONEL' },
];

export const MAX_OPERATOR_LEVEL = 50;
export const MAX_WEAPON_LEVEL = 20;

export interface WeaponMasteryState {
  xp: number;
  level: number;
  kills: number;
  hits: number;
  headshots: number;
  shotsFired: number;
  longestHitM: number;
}

export interface TacticalContractState {
  id: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  rewardXp: number;
  completed: boolean;
}

export interface CustomLoadoutPreset {
  id: string;
  name: string;
  roleId: string;
  primaryWeaponId: string;
  secondaryWeaponId: string;
  armorId: string;
}

export interface SortieDebriefSnapshot {
  operationId: string;
  operationName: string;
  sectorName: string;
  durationS: number;
  xpEarned: number;
  weaponXpEarned: number;
  shotsFired: number;
  shotsHit: number;
  kills: number;
  headshots: number;
  longestHitM: number;
  tcccSaves: number;
  operatorLevelsGained: number;
  weaponLevelsGained: Array<{ weaponId: string; weaponName: string; newLevel: number }>;
  attachmentsUnlocked: Array<{ weaponId: string; attachmentId: string; attachmentName: string }>;
}

export interface OperatorCareerStats {
  totalShotsFired: number;
  totalShotsHit: number;
  totalKills: number;
  totalHeadshots: number;
  totalSteelHits: number;
  totalTcccSaves: number;
  longestHitM: number;
  sortiesCompleted: number;
}

export interface SerializedOperatorProfile {
  version: number;
  callsign: string;
  operatorXp: number;
  sandboxUnlockAll: boolean;
  selectedOperationId: string;
  selectedSquadId: string;
  activePresetIndex: number;
  career: OperatorCareerStats;
  weapons: Record<string, WeaponMasteryState>;
  contracts: TacticalContractState[];
  presets: CustomLoadoutPreset[];
  weaponConfigs?: Record<string, WeaponLoadoutConfig>;
}

export interface ProgressionSnapshot {
  callsign: string;
  operatorXp: number;
  operatorLevel: number;
  rankCode: string;
  rankTitle: string;
  currentLevelXp: number;
  nextLevelXp: number;
  levelProgress01: number;
  sandboxUnlockAll: boolean;
  selectedOperationId: string;
  selectedSquadId: string;
  activePresetIndex: number;
  career: OperatorCareerStats;
  weapons: Record<string, WeaponMasteryState>;
  contracts: TacticalContractState[];
  presets: CustomLoadoutPreset[];
  lastSortieDebrief: SortieDebriefSnapshot | null;
  activeSortieXp: number;
}

export function xpRequiredForOperatorLevel(level: number): number {
  const lv = Math.max(1, Math.min(MAX_OPERATOR_LEVEL, Math.floor(level)));
  if (lv <= 1) return 0;
  // Smooth military progression curve: Lv2 = 500 XP, Lv5 = 2,600, Lv10 = 8,100, Lv50 = 152,000
  return Math.round(350 * (lv - 1) + 55 * (lv - 1) * (lv - 1));
}

export function operatorLevelFromXp(xp: number): number {
  let lv = 1;
  while (lv < MAX_OPERATOR_LEVEL && xp >= xpRequiredForOperatorLevel(lv + 1)) {
    lv += 1;
  }
  return lv;
}

export function getRankForLevel(level: number): RankTierSpec {
  let chosen = OPERATOR_RANK_TIERS[0];
  for (const tier of OPERATOR_RANK_TIERS) {
    if (level >= tier.minLevel) chosen = tier;
  }
  return chosen;
}

export function xpRequiredForWeaponLevel(level: number): number {
  const lv = Math.max(1, Math.min(MAX_WEAPON_LEVEL, Math.floor(level)));
  if (lv <= 1) return 0;
  // Fast gratifying early weapon unlocks: Lv2 = 220 XP (~2-3 kills), Lv4 (Suppressor) = 900 XP, Lv10 = 4,800 XP
  return Math.round(180 * (lv - 1) + 40 * (lv - 1) * (lv - 1));
}

export function weaponLevelFromXp(xp: number): number {
  let lv = 1;
  while (lv < MAX_WEAPON_LEVEL && xp >= xpRequiredForWeaponLevel(lv + 1)) {
    lv += 1;
  }
  return lv;
}

function createDefaultContracts(): TacticalContractState[] {
  return [
    {
      id: 'ctr_precision_300',
      title: 'LONG-RANGE QUALIFIER',
      description: 'Score 5 confirmed hits at 300m or beyond.',
      target: 5,
      progress: 0,
      rewardXp: 450,
      completed: false,
    },
    {
      id: 'ctr_headshots',
      title: 'SURGICAL PRECISION',
      description: 'Land 3 fatal headshot neutralizations on anatomical targets.',
      target: 3,
      progress: 0,
      rewardXp: 400,
      completed: false,
    },
    {
      id: 'ctr_tccc_drill',
      title: 'COMBAT LIFESAVER',
      description: 'Arrest 1 arterial hemorrhage using a CAT Tourniquet.',
      target: 1,
      progress: 0,
      rewardXp: 350,
      completed: false,
    },
  ];
}

function createDefaultPresets(): CustomLoadoutPreset[] {
  return [
    {
      id: 'preset_1',
      name: 'ASSAULT // C4-A',
      roleId: 'role_rifleman',
      primaryWeaponId: 'wpn_ar_c4a',
      secondaryWeaponId: 'wpn_pist_p9x',
      armorId: 'nij_rf2',
    },
    {
      id: 'preset_2',
      name: 'OVERWATCH // SV-338',
      roleId: 'role_sniper',
      primaryWeaponId: 'wpn_bolt_sv338',
      secondaryWeaponId: 'wpn_pist_m9fs',
      armorId: 'nij_hg2',
    },
    {
      id: 'preset_3',
      name: 'BREACHER // K-545M',
      roleId: 'role_breacher',
      primaryWeaponId: 'wpn_ar_k545m',
      secondaryWeaponId: 'wpn_pist_m1911',
      armorId: 'nij_rf3',
    },
  ];
}

function emptyWeaponMastery(): WeaponMasteryState {
  return {
    xp: 0,
    level: 1,
    kills: 0,
    hits: 0,
    headshots: 0,
    shotsFired: 0,
    longestHitM: 0,
  };
}

export class UProgressionSubsystem {
  public callsign = 'WARDOG-01';
  public operatorXp = 0;
  public sandboxUnlockAll = false;
  public selectedOperationId = 'op_proving_ground';
  public selectedSquadId = 'sq_alpha';
  public activePresetIndex = 0;

  public career: OperatorCareerStats = {
    totalShotsFired: 0,
    totalShotsHit: 0,
    totalKills: 0,
    totalHeadshots: 0,
    totalSteelHits: 0,
    totalTcccSaves: 0,
    longestHitM: 0,
    sortiesCompleted: 0,
  };

  private weaponMap = new Map<string, WeaponMasteryState>();
  public contracts: TacticalContractState[] = createDefaultContracts();
  public presets: CustomLoadoutPreset[] = createDefaultPresets();

  // Active sortie session tracker
  private sortieActive = false;
  private sortieStartTimeS = 0;
  private sortieOpId = 'op_proving_ground';
  private sortieSectorName = 'Thessalia Ballistic Proving Ground';
  private sortieXp = 0;
  private sortieWeaponXp = 0;
  private sortieShotsFired = 0;
  private sortieShotsHit = 0;
  private sortieKills = 0;
  private sortieHeadshots = 0;
  private sortieLongestHitM = 0;
  private sortieTcccSaves = 0;
  private sortieOpLevels = 0;
  private sortieWeaponLevelUps: Array<{ weaponId: string; weaponName: string; newLevel: number }> = [];
  private sortieAttachmentsUnlocked: Array<{ weaponId: string; attachmentId: string; attachmentName: string }> = [];

  public lastSortieDebrief: SortieDebriefSnapshot | null = null;

  public getWeaponMastery(weaponId: string): WeaponMasteryState {
    let entry = this.weaponMap.get(weaponId);
    if (!entry) {
      entry = emptyWeaponMastery();
      this.weaponMap.set(weaponId, entry);
    }
    return entry;
  }

  public isAttachmentUnlocked(weaponId: string, attachment: AttachmentSpec): boolean {
    if (this.sandboxUnlockAll) return true;
    const mastery = this.getWeaponMastery(weaponId);
    return mastery.level >= attachment.unlockWeaponLevel;
  }

  public getOperationXpMultiplier(): number {
    const op = DT_Operations.find((o) => o.id === this.selectedOperationId);
    return op?.xpMultiplier ?? 1.0;
  }

  public startSortie(simTimeS: number, sectorName: string): void {
    this.sortieActive = true;
    this.sortieStartTimeS = simTimeS;
    this.sortieOpId = this.selectedOperationId;
    this.sortieSectorName = sectorName;
    this.sortieXp = 0;
    this.sortieWeaponXp = 0;
    this.sortieShotsFired = 0;
    this.sortieShotsHit = 0;
    this.sortieKills = 0;
    this.sortieHeadshots = 0;
    this.sortieLongestHitM = 0;
    this.sortieTcccSaves = 0;
    this.sortieOpLevels = 0;
    this.sortieWeaponLevelUps = [];
    this.sortieAttachmentsUnlocked = [];
  }

  public finishSortie(simTimeS: number): SortieDebriefSnapshot | null {
    if (!this.sortieActive) return this.lastSortieDebrief;
    this.sortieActive = false;
    const durationS = Math.max(0, simTimeS - this.sortieStartTimeS);
    if (this.sortieShotsFired === 0 && this.sortieXp === 0 && durationS < 3) {
      return this.lastSortieDebrief;
    }
    this.career.sortiesCompleted += 1;
    const op = DT_Operations.find((o) => o.id === this.sortieOpId);
    this.lastSortieDebrief = {
      operationId: this.sortieOpId,
      operationName: op?.name ?? 'COMBINED ARMS PROVING GROUND',
      sectorName: this.sortieSectorName,
      durationS,
      xpEarned: this.sortieXp,
      weaponXpEarned: this.sortieWeaponXp,
      shotsFired: this.sortieShotsFired,
      shotsHit: this.sortieShotsHit,
      kills: this.sortieKills,
      headshots: this.sortieHeadshots,
      longestHitM: this.sortieLongestHitM,
      tcccSaves: this.sortieTcccSaves,
      operatorLevelsGained: this.sortieOpLevels,
      weaponLevelsGained: [...this.sortieWeaponLevelUps],
      attachmentsUnlocked: [...this.sortieAttachmentsUnlocked],
    };
    return this.lastSortieDebrief;
  }

  public recordShotFired(weaponId: string): void {
    this.career.totalShotsFired += 1;
    const w = this.getWeaponMastery(weaponId);
    w.shotsFired += 1;
    if (this.sortieActive) this.sortieShotsFired += 1;
  }

  public recordTargetImpact(
    weaponId: string,
    zone: HitZone,
    rangeM: number,
    killed: boolean,
    events: SimEvent[],
  ): void {
    const mult = this.getOperationXpMultiplier();
    const w = this.getWeaponMastery(weaponId);
    const roundedRange = Math.round(rangeM);

    this.career.totalShotsHit += 1;
    w.hits += 1;
    if (zone === 'steel') this.career.totalSteelHits += 1;
    if (roundedRange > this.career.longestHitM) this.career.longestHitM = roundedRange;
    if (roundedRange > w.longestHitM) w.longestHitM = roundedRange;
    if (this.sortieActive) {
      this.sortieShotsHit += 1;
      if (roundedRange > this.sortieLongestHitM) this.sortieLongestHitM = roundedRange;
    }

    let opXp = zone === 'steel' ? 35 : 40;
    let wpnXp = zone === 'steel' ? 45 : 50;
    let reason = zone === 'steel' ? `STEEL IMPACT ${roundedRange}M` : `TARGET HIT ${roundedRange}M`;

    if (killed) {
      this.career.totalKills += 1;
      w.kills += 1;
      if (this.sortieActive) this.sortieKills += 1;
      opXp += 100;
      wpnXp += 120;
      reason = `NEUTRALIZATION ${roundedRange}M`;
    }

    if (zone === 'head') {
      if (killed) {
        this.career.totalHeadshots += 1;
        w.headshots += 1;
        if (this.sortieActive) this.sortieHeadshots += 1;
        this.advanceContract('ctr_headshots', 1, events);
      }
      opXp += 65;
      wpnXp += 75;
      reason = `HEADSHOT ${roundedRange}M`;
    }

    if (roundedRange >= 500) {
      opXp += 110;
      wpnXp += 125;
      reason = `EXTREME LONGSHOT ${roundedRange}M`;
    } else if (roundedRange >= 300) {
      opXp += 60;
      wpnXp += 70;
      if (!killed && zone !== 'head') reason = `LONGSHOT ${roundedRange}M`;
    }

    if (roundedRange >= 295) {
      this.advanceContract('ctr_precision_300', 1, events);
    }

    const finalOpXp = Math.round(opXp * mult);
    const finalWpnXp = Math.round(wpnXp * mult);

    this.grantOperatorXp(finalOpXp, reason, events, weaponId, finalWpnXp);
    this.grantWeaponXp(weaponId, finalWpnXp, events);
  }

  public recordTcccSave(events: SimEvent[]): void {
    this.career.totalTcccSaves += 1;
    if (this.sortieActive) this.sortieTcccSaves += 1;
    const xp = Math.round(150 * this.getOperationXpMultiplier());
    this.grantOperatorXp(xp, 'TCCC ARTERIAL ARREST', events);
    this.advanceContract('ctr_tccc_drill', 1, events);
  }

  public recordQualificationBonus(qualName: string, events: SimEvent[]): void {
    this.grantOperatorXp(250, `QUALIFICATION: ${qualName.toUpperCase()}`, events);
  }

  private advanceContract(contractId: string, delta: number, events: SimEvent[]): void {
    const c = this.contracts.find((item) => item.id === contractId);
    if (!c || c.completed) return;
    c.progress = Math.min(c.target, c.progress + delta);
    if (c.progress >= c.target) {
      c.completed = true;
      events.push({
        type: 'CONTRACT_COMPLETED',
        contractId: c.id,
        title: c.title,
        rewardXp: c.rewardXp,
      });
      this.grantOperatorXp(c.rewardXp, `CONTRACT: ${c.title}`, events);
    }
  }

  public grantOperatorXp(
    amount: number,
    reason: string,
    events: SimEvent[],
    weaponId?: string,
    weaponXpAmount = 0,
  ): void {
    if (amount <= 0) return;
    const prevLevel = operatorLevelFromXp(this.operatorXp);
    this.operatorXp += amount;
    if (this.sortieActive) this.sortieXp += amount;

    events.push({
      type: 'XP_GAINED',
      amount,
      weaponXp: weaponXpAmount,
      weaponId,
      reason,
    });

    const nextLevel = operatorLevelFromXp(this.operatorXp);
    if (nextLevel > prevLevel) {
      if (this.sortieActive) this.sortieOpLevels += nextLevel - prevLevel;
      const rank = getRankForLevel(nextLevel);
      events.push({
        type: 'LEVEL_UP',
        newLevel: nextLevel,
        rankCode: rank.code,
        rankTitle: rank.title,
      });
    }
  }

  public grantWeaponXp(weaponId: string, amount: number, events: SimEvent[]): void {
    if (amount <= 0) return;
    const wpn = DT_Weapons[weaponId];
    if (!wpn) return;
    const mastery = this.getWeaponMastery(weaponId);
    const prevLevel = mastery.level;
    mastery.xp += amount;
    mastery.level = weaponLevelFromXp(mastery.xp);
    if (this.sortieActive) this.sortieWeaponXp += amount;

    if (mastery.level > prevLevel) {
      events.push({
        type: 'WEAPON_LEVEL_UP',
        weaponId,
        weaponName: wpn.name,
        newLevel: mastery.level,
      });
      if (this.sortieActive) {
        this.sortieWeaponLevelUps.push({ weaponId, weaponName: wpn.name, newLevel: mastery.level });
      }
      // Emit newly unlocked attachments for this weapon class between prevLevel+1 and mastery.level
      for (const att of Object.values(DT_Attachments)) {
        if (
          att.compatibleClasses.includes(wpn.weaponClass) &&
          att.unlockWeaponLevel > prevLevel &&
          att.unlockWeaponLevel <= mastery.level
        ) {
          events.push({
            type: 'ATTACHMENT_UNLOCKED',
            weaponId,
            weaponName: wpn.name,
            attachmentId: att.id,
            attachmentName: att.name,
            slot: att.slot,
          });
          if (this.sortieActive) {
            this.sortieAttachmentsUnlocked.push({
              weaponId,
              attachmentId: att.id,
              attachmentName: att.name,
            });
          }
        }
      }
    }
  }

  public setCallsign(name: string): void {
    const clean = name.trim().toUpperCase().slice(0, 18);
    if (clean.length > 0) this.callsign = clean;
  }

  public updatePreset(index: number, patch: Partial<CustomLoadoutPreset>): void {
    if (index < 0 || index >= this.presets.length) return;
    this.presets[index] = { ...this.presets[index], ...patch };
  }

  public getSnapshot(): ProgressionSnapshot {
    const operatorLevel = operatorLevelFromXp(this.operatorXp);
    const rank = getRankForLevel(operatorLevel);
    const curFloor = xpRequiredForOperatorLevel(operatorLevel);
    const nextFloor =
      operatorLevel >= MAX_OPERATOR_LEVEL ? curFloor : xpRequiredForOperatorLevel(operatorLevel + 1);
    const span = Math.max(1, nextFloor - curFloor);
    const progress01 =
      operatorLevel >= MAX_OPERATOR_LEVEL ? 1 : Math.max(0, Math.min(1, (this.operatorXp - curFloor) / span));

    const weaponsObj: Record<string, WeaponMasteryState> = {};
    for (const [k, v] of this.weaponMap.entries()) {
      weaponsObj[k] = { ...v };
    }

    return {
      callsign: this.callsign,
      operatorXp: this.operatorXp,
      operatorLevel,
      rankCode: rank.code,
      rankTitle: rank.title,
      currentLevelXp: this.operatorXp - curFloor,
      nextLevelXp: operatorLevel >= MAX_OPERATOR_LEVEL ? 0 : nextFloor - curFloor,
      levelProgress01: progress01,
      sandboxUnlockAll: this.sandboxUnlockAll,
      selectedOperationId: this.selectedOperationId,
      selectedSquadId: this.selectedSquadId,
      activePresetIndex: this.activePresetIndex,
      career: { ...this.career },
      weapons: weaponsObj,
      contracts: this.contracts.map((c) => ({ ...c })),
      presets: this.presets.map((p) => ({ ...p })),
      lastSortieDebrief: this.lastSortieDebrief ? { ...this.lastSortieDebrief } : null,
      activeSortieXp: this.sortieXp,
    };
  }

  public exportProfile(weaponConfigs?: Record<string, WeaponLoadoutConfig>): SerializedOperatorProfile {
    const weapons: Record<string, WeaponMasteryState> = {};
    for (const [k, v] of this.weaponMap.entries()) {
      weapons[k] = { ...v };
    }
    return {
      version: 1,
      callsign: this.callsign,
      operatorXp: this.operatorXp,
      sandboxUnlockAll: this.sandboxUnlockAll,
      selectedOperationId: this.selectedOperationId,
      selectedSquadId: this.selectedSquadId,
      activePresetIndex: this.activePresetIndex,
      career: { ...this.career },
      weapons,
      contracts: this.contracts.map((c) => ({ ...c })),
      presets: this.presets.map((p) => ({ ...p })),
      weaponConfigs,
    };
  }

  public importProfile(data: Partial<SerializedOperatorProfile>): void {
    if (!data || typeof data !== 'object') return;
    if (typeof data.callsign === 'string' && data.callsign.trim()) {
      this.callsign = data.callsign.trim().toUpperCase().slice(0, 18);
    }
    if (typeof data.operatorXp === 'number' && Number.isFinite(data.operatorXp) && data.operatorXp >= 0) {
      this.operatorXp = Math.floor(data.operatorXp);
    }
    if (typeof data.sandboxUnlockAll === 'boolean') {
      this.sandboxUnlockAll = data.sandboxUnlockAll;
    }
    if (typeof data.selectedOperationId === 'string') {
      this.selectedOperationId = data.selectedOperationId;
    }
    if (typeof data.selectedSquadId === 'string') {
      this.selectedSquadId = data.selectedSquadId;
    }
    if (typeof data.activePresetIndex === 'number' && data.activePresetIndex >= 0 && data.activePresetIndex < 3) {
      this.activePresetIndex = data.activePresetIndex;
    }
    if (data.career && typeof data.career === 'object') {
      this.career = { ...this.career, ...data.career };
    }
    if (data.weapons && typeof data.weapons === 'object') {
      this.weaponMap.clear();
      for (const [weaponId, st] of Object.entries(data.weapons)) {
        if (!DT_Weapons[weaponId] || !st) continue;
        const xp = Math.max(0, Math.floor(st.xp ?? 0));
        this.weaponMap.set(weaponId, {
          xp,
          level: weaponLevelFromXp(xp),
          kills: Math.max(0, Math.floor(st.kills ?? 0)),
          hits: Math.max(0, Math.floor(st.hits ?? 0)),
          headshots: Math.max(0, Math.floor(st.headshots ?? 0)),
          shotsFired: Math.max(0, Math.floor(st.shotsFired ?? 0)),
          longestHitM: Math.max(0, Math.floor(st.longestHitM ?? 0)),
        });
      }
    }
    if (Array.isArray(data.contracts) && data.contracts.length > 0) {
      this.contracts = data.contracts.map((c) => ({ ...c }));
    }
    if (Array.isArray(data.presets) && data.presets.length === 3) {
      this.presets = data.presets.map((p) => ({ ...p }));
    }
  }
}
