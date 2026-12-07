// ============================================================================
// LAYER 2: URoleQualificationSubsystem (Horizontal Progression Subsystem)
// Enforces Open-MilSim's core design rule:
//   - Standard-issue kits are free every deployment (zero credit/gear gap)
//   - Progression unlocks horizontal roles & range qualifications ONLY
//   - Zero recoil/damage/HP stat perks
// ============================================================================

import { DT_Qualifications, DT_Roles } from '../data';
import type { RoleSpec } from '../data/schemas';
import type { QualificationProgressSnapshot, SimEvent } from './types';

export class URoleQualificationSubsystem {
  public unlockedQualificationIds: Set<string>;
  public activeRoleId: string;
  public hits300mPlus = 0;
  public hits500mPlus = 0;
  public hitsWithin50m = 0;
  public roundsFired = 0;
  public arterialBleedsTreated = 0;

  constructor(initialQuals: string[] = ['qual_basic_infantry']) {
    this.unlockedQualificationIds = new Set(initialQuals);
    this.unlockedQualificationIds.add('qual_basic_infantry');
    this.activeRoleId = 'role_rifleman';
  }

  public isRoleUnlocked(roleId: string): boolean {
    const role = DT_Roles[roleId];
    if (!role) return false;
    if (!role.requiredQualificationId) return true;
    return this.unlockedQualificationIds.has(role.requiredQualificationId);
  }

  public getActiveRole(): RoleSpec {
    return DT_Roles[this.activeRoleId] ?? DT_Roles.role_rifleman;
  }

  public selectRole(roleId: string, provingGroundOverride = false): RoleSpec | null {
    const role = DT_Roles[roleId];
    if (!role) return null;
    if (!provingGroundOverride && !this.isRoleUnlocked(roleId)) return null;
    this.activeRoleId = role.id;
    return role;
  }

  public recordShotFired(events: SimEvent[]): void {
    this.roundsFired += 1;
    if (this.roundsFired >= 30) {
      this.tryUnlock('qual_heavy_weapons', events);
    }
  }

  public recordTargetHit(rangeM: number, events: SimEvent[]): void {
    if (rangeM <= 55) {
      this.hitsWithin50m += 1;
      if (this.hitsWithin50m >= 3) this.tryUnlock('qual_cqb', events);
    }
    if (rangeM >= 295) {
      this.hits300mPlus += 1;
      if (this.hits300mPlus >= 3) this.tryUnlock('qual_marksman', events);
    }
    if (rangeM >= 495) {
      this.hits500mPlus += 1;
      if (this.hits500mPlus >= 2) this.tryUnlock('qual_long_range', events);
    }
  }

  public recordArterialBleedTreated(events: SimEvent[]): void {
    this.arterialBleedsTreated += 1;
    if (this.arterialBleedsTreated >= 1) {
      this.tryUnlock('qual_tccc', events);
    }
  }

  private tryUnlock(qualId: string, events: SimEvent[]): void {
    if (this.unlockedQualificationIds.has(qualId)) return;
    const qual = DT_Qualifications[qualId];
    if (!qual) return;
    this.unlockedQualificationIds.add(qualId);
    events.push({ type: 'QUALIFICATION_UNLOCKED', qualId: qual.id, qualName: qual.name });
  }

  public getSnapshot(): QualificationProgressSnapshot {
    return {
      unlockedQualificationIds: Array.from(this.unlockedQualificationIds),
      activeRoleId: this.activeRoleId,
      hits300mPlus: this.hits300mPlus,
      hits500mPlus: this.hits500mPlus,
      hitsWithin50m: this.hitsWithin50m,
      roundsFired: this.roundsFired,
      arterialBleedsTreated: this.arterialBleedsTreated,
    };
  }
}
