// ============================================================================
// LAYER 3A: BallisticQualificationSystem (Phase 21 — MOA & Qualification Drills)
// Pure TypeScript ballistic telemetry & timed marksmanship qualification scorer.
// Reads the verified SimEvent stream with zero DOM/Three.js dependencies.
// ============================================================================

import type { SimEvent, SimSnapshot, Vec3 } from '../core/types';

export type QualificationGrade =
  | 'UNQUALIFIED'
  | 'MARKSMAN'
  | 'SHARPSHOOTER'
  | 'EXPERT';

export interface RecordedHit {
  pos: Vec3;
  distanceM: number;
  windSpeedMps: number;
  timestampS: number;
}

export interface QualificationState {
  drillActive: boolean;
  drillRemainingS: number;
  drillDurationS: number;
  shotsFired: number;
  steelHits: number;
  ricochets: number;
  groundImpacts: number;
  lastHitDistanceM: number | null;
  longestHitM: number;
  /** Extreme spread in Minutes of Angle across the most recent five-hit cluster. */
  groupSizeMoa: number | null;
  score: number;
  grade: QualificationGrade;
}

const DRILL_DURATION_S = 60;
const TARGET_HITS_FOR_MAX = 10;
const MOA_METERS_AT_100M = 0.0290888;

export function evaluateQualificationGrade(
  hits: number,
  shots: number,
  score: number,
): QualificationGrade {
  if (hits < 4 || shots === 0) return 'UNQUALIFIED';
  const accuracy = hits / Math.max(hits, shots);
  if (hits >= 9 && accuracy >= 0.75 && score >= 1400) return 'EXPERT';
  if (hits >= 7 && accuracy >= 0.55 && score >= 950) return 'SHARPSHOOTER';
  if (hits >= 4) return 'MARKSMAN';
  return 'UNQUALIFIED';
}

export class BallisticQualificationSystem {
  private elapsedS = 0;
  private drillActive = false;
  private drillRemainingS = 0;

  private shotsFired = 0;
  private steelHits = 0;
  private ricochets = 0;
  private groundImpacts = 0;

  private lastHitDistanceM: number | null = null;
  private longestHitM = 0;
  private recentHits: RecordedHit[] = [];
  private score = 0;

  public resetStats(): void {
    this.elapsedS = 0;
    this.drillActive = false;
    this.drillRemainingS = 0;
    this.shotsFired = 0;
    this.steelHits = 0;
    this.ricochets = 0;
    this.groundImpacts = 0;
    this.lastHitDistanceM = null;
    this.longestHitM = 0;
    this.recentHits = [];
    this.score = 0;
  }

  public startOrResetDrill(): void {
    this.resetStats();
    this.drillActive = true;
    this.drillRemainingS = DRILL_DURATION_S;
  }

  public stopDrill(): void {
    this.drillActive = false;
    this.drillRemainingS = 0;
  }

  private computeGroupMoa(): number | null {
    if (this.recentHits.length < 5) return null;

    // Keep only a comparable-distance cluster so target transitions do not skew MOA.
    const anchor = this.recentHits[this.recentHits.length - 1];
    const cluster = this.recentHits.filter(
      (hit) => Math.abs(hit.distanceM - anchor.distanceM) <= 35,
    );
    if (cluster.length < 5) return null;

    let maxSpreadM = 0;
    for (let i = 0; i < cluster.length; i++) {
      for (let j = i + 1; j < cluster.length; j++) {
        const a = cluster[i].pos;
        const b = cluster[j].pos;
        const spreadM = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        maxSpreadM = Math.max(maxSpreadM, spreadM);
      }
    }

    const averageDistanceM =
      cluster.reduce((sum, hit) => sum + hit.distanceM, 0) / cluster.length;
    if (averageDistanceM < 5) return null;

    const moa = (maxSpreadM / averageDistanceM) * (100 / MOA_METERS_AT_100M);
    return Math.round(moa * 10) / 10;
  }

  public processEvents(events: SimEvent[], snapshot: SimSnapshot): void {
    if (events.length === 0) return;

    const px = snapshot.player.position.x;
    const py = snapshot.player.position.y + (snapshot.player.eyeHeightM ?? 1.65);
    const pz = snapshot.player.position.z;
    const windSpeed = snapshot.weather.windSpeedMps;

    for (const event of events) {
      if (event.type === 'GUNSHOT') {
        const muzzleDistanceM = Math.hypot(
          event.pos.x - px,
          event.pos.y - py,
          event.pos.z - pz,
        );
        // GUNSHOT positions are muzzle positions; reject distant AI/other emitters.
        if (muzzleDistanceM <= 3) this.shotsFired++;
      } else if (event.type === 'STEEL_PING') {
        const distanceM = Math.hypot(
          event.pos.x - px,
          event.pos.y - py,
          event.pos.z - pz,
        );
        this.steelHits++;
        this.lastHitDistanceM = distanceM;
        this.longestHitM = Math.max(this.longestHitM, distanceM);

        // Distance and crosswind difficulty bonus, capped to avoid runaway scoring.
        const windBonus = 1 + Math.min(0.5, Math.max(0, windSpeed) * 0.03);
        this.score += Math.round((100 + distanceM * 0.45) * windBonus);

        this.recentHits.push({
          pos: { x: event.pos.x, y: event.pos.y, z: event.pos.z },
          distanceM,
          windSpeedMps: windSpeed,
          timestampS: this.elapsedS,
        });
        if (this.recentHits.length > 5) this.recentHits.shift();

        if (this.drillActive && this.steelHits >= TARGET_HITS_FOR_MAX) {
          this.score += Math.round(this.drillRemainingS * 12);
          this.stopDrill();
        }
      } else if (event.type === 'RICOCHET') {
        this.ricochets++;
      } else if (event.type === 'IMPACT_GROUND') {
        this.groundImpacts++;
      }
    }
  }

  public update(dt: number): void {
    const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    this.elapsedS += safeDt;
    if (!this.drillActive) return;

    this.drillRemainingS = Math.max(0, this.drillRemainingS - safeDt);
    if (this.drillRemainingS <= 0) this.stopDrill();
  }

  public getState(): QualificationState {
    return {
      drillActive: this.drillActive,
      drillRemainingS: this.drillRemainingS,
      drillDurationS: DRILL_DURATION_S,
      shotsFired: this.shotsFired,
      steelHits: this.steelHits,
      ricochets: this.ricochets,
      groundImpacts: this.groundImpacts,
      lastHitDistanceM: this.lastHitDistanceM,
      longestHitM: this.longestHitM,
      groupSizeMoa: this.computeGroupMoa(),
      score: this.score,
      grade: evaluateQualificationGrade(this.steelHits, this.shotsFired, this.score),
    };
  }
}
