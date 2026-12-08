// ============================================================================
// LAYER 3A: WeaponAnimationController (Multi-Stage Keyframed Procedural Rig)
// Computes exact local viewmodel & sub-part transforms (receiver, magazine,
// reciprocating/lift bolt, shotgun pump forend, LMG feed cover / break barrel)
// and emits synchronized foley cues on animation stage transitions.
// ============================================================================

import type { SimEvent, SimSnapshot, Stance } from '../core/types';
import type { WeaponClass } from '../data/schemas';

export type WeaponFoleyCue = 'mag_out' | 'mag_in' | 'bolt_rack' | 'pump' | 'inspect';

export interface Vec3Anim {
  x: number;
  y: number;
  z: number;
}

export interface WeaponAnimPose {
  posOffset: Vec3Anim;
  rotOffset: Vec3Anim;
  magOffset: Vec3Anim;
  magRot: Vec3Anim;
  boltOffset: Vec3Anim;
  boltRot: Vec3Anim;
  pumpOffset: Vec3Anim;
  topCoverRot: Vec3Anim;
  reloadStage: number; // 0 = none, 1..5 = tactical reload stage
  inspectActive: boolean;
  sprintBlend: number;
}

export interface WeaponAnimStepResult {
  pose: WeaponAnimPose;
  cues: WeaponFoleyCue[];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function easeInOutQuad(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function pulse(t: number, start: number, peak: number, end: number): number {
  if (t <= start || t >= end) return 0;
  if (t < peak) return smoothstep(start, peak, t);
  return 1 - smoothstep(peak, end, t);
}

export class WeaponAnimationController {
  // Persistent state across frames
  private lastWeaponId = '';
  private lastStance: Stance = 'stand';

  // Equip / Draw raise animation
  private equipTimerS = 0;
  private readonly equipDurationS = 0.44;

  // Stance transition dip
  private stanceDipTimerS = 0;
  private stanceDipDirection = 1; // +1 dropping lower, -1 standing up
  private readonly stanceDipDurationS = 0.36;

  // Weapon inspect animation (2.4s showcase)
  private inspectActive = false;
  private inspectElapsedS = 0;
  private readonly inspectDurationS = 2.4;
  private inspectCuePending = false;

  // Reload stage cue tracking (fires each cue once per reload cycle)
  private wasReloading = false;
  private firedReloadCues = new Set<string>();

  // Post-shot bolt / pump action cycling
  private actionCycleTimerS = 0;
  private actionCycleDurationS = 0.55;
  private actionCycleKind: 'none' | 'bolt' | 'pump' = 'none';
  private actionCueFired = false;

  // Smoothly blended sprint low-ready factor (0..1)
  private sprintBlend = 0;

  public triggerInspect(): void {
    this.inspectActive = true;
    this.inspectElapsedS = 0;
    this.inspectCuePending = true;
  }

  public cancelInspect(): void {
    this.inspectActive = false;
    this.inspectElapsedS = 0;
    this.inspectCuePending = false;
  }

  public triggerEquip(): void {
    this.equipTimerS = this.equipDurationS;
    this.cancelInspect();
  }

  public isInspecting(): boolean {
    return this.inspectActive;
  }

  public update(snapshot: SimSnapshot, events: readonly SimEvent[], dt: number): WeaponAnimStepResult {
    const cues: WeaponFoleyCue[] = [];
    const safeDt = Math.min(0.05, Math.max(0.0001, dt));

    const wpn = snapshot.weapon.weapon;
    const wpnClass: WeaponClass = wpn.weaponClass;
    const isBoltRifle = wpn.modes.includes('BOLT') || (wpnClass === 'SNIPER' && wpn.rpm < 55);
    const isPumpShotgun = wpnClass === 'SHOTGUN' && wpn.modes.includes('PUMP');
    const isTubeShotgun =
      wpnClass === 'SHOTGUN' && (isPumpShotgun || wpn.meshStyle.includes('tactical') || wpn.meshStyle.includes('pump'));
    const isEastStyle = wpn.meshStyle.includes('east');
    const isBreakLauncher = wpnClass === 'LAUNCHER' && wpn.meshStyle.includes('break');

    // 1. Detect weapon switch -> equip draw animation
    if (this.lastWeaponId !== wpn.id) {
      if (this.lastWeaponId !== '') {
        this.triggerEquip();
      }
      this.lastWeaponId = wpn.id;
      this.actionCycleKind = 'none';
      this.actionCycleTimerS = 0;
      this.firedReloadCues.clear();
    }

    // 2. Detect stance transitions -> damped dip/rise impulse
    if (this.lastStance !== snapshot.player.stance) {
      const rank = (s: Stance) => (s === 'stand' ? 2 : s === 'crouch' ? 1 : 0);
      this.stanceDipDirection = rank(snapshot.player.stance) < rank(this.lastStance) ? 1 : -1;
      this.stanceDipTimerS = this.stanceDipDurationS;
      this.lastStance = snapshot.player.stance;
    }

    // 3. Detect gunfire events -> cancel inspect & trigger bolt/pump cycling
    let firedThisFrame = false;
    for (const ev of events) {
      if (ev.type === 'GUNSHOT') {
        firedThisFrame = true;
        if (isBoltRifle) {
          this.actionCycleKind = 'bolt';
          this.actionCycleDurationS = Math.min(1.15, Math.max(0.65, (60 / Math.max(20, wpn.rpm)) * 0.72));
          this.actionCycleTimerS = 0.0001;
          this.actionCueFired = false;
        } else if (isPumpShotgun) {
          this.actionCycleKind = 'pump';
          this.actionCycleDurationS = Math.min(0.62, Math.max(0.36, (60 / Math.max(40, wpn.rpm)) * 0.65));
          this.actionCycleTimerS = 0.0001;
          this.actionCueFired = false;
        }
      }
    }

    // Cancel inspect on combat actions
    if (firedThisFrame || snapshot.player.ads || snapshot.weapon.reloading || snapshot.player.speedMs > 4.2) {
      this.cancelInspect();
    }

    // Reset reload cue tracker on reload boundary
    if (snapshot.weapon.reloading && !this.wasReloading) {
      this.firedReloadCues.clear();
      this.actionCycleKind = 'none';
      this.actionCycleTimerS = 0;
    } else if (!snapshot.weapon.reloading && this.wasReloading) {
      this.firedReloadCues.clear();
    }
    this.wasReloading = snapshot.weapon.reloading;

    // Emit inspect start cue if pending
    if (this.inspectCuePending && this.inspectActive) {
      cues.push('inspect');
      this.inspectCuePending = false;
    }

    // Initialize additive pose accumulators
    const posOffset: Vec3Anim = { x: 0, y: 0, z: 0 };
    const rotOffset: Vec3Anim = { x: 0, y: 0, z: 0 };
    const magOffset: Vec3Anim = { x: 0, y: 0, z: 0 };
    const magRot: Vec3Anim = { x: 0, y: 0, z: 0 };
    const boltOffset: Vec3Anim = { x: 0, y: 0, z: 0 };
    const boltRot: Vec3Anim = { x: 0, y: 0, z: 0 };
    const pumpOffset: Vec3Anim = { x: 0, y: 0, z: 0 };
    const topCoverRot: Vec3Anim = { x: 0, y: 0, z: 0 };
    let reloadStage = 0;

    // ------------------------------------------------------------------------
    // A. EQUIP / DRAW RAISE ANIMATION
    // ------------------------------------------------------------------------
    if (this.equipTimerS > 0) {
      this.equipTimerS = Math.max(0, this.equipTimerS - safeDt);
      const t = 1 - this.equipTimerS / this.equipDurationS; // 0 -> 1
      const inv = 1 - easeOutCubic(t);
      const settleBounce = Math.sin(t * Math.PI * 2.2) * Math.exp(-t * 4.5) * 0.018;
      posOffset.x += inv * 0.06;
      posOffset.y += -inv * 0.24 + settleBounce;
      posOffset.z += inv * 0.09;
      rotOffset.x += -inv * 0.58 + settleBounce * 1.6;
      rotOffset.y += inv * 0.28;
      rotOffset.z += inv * 0.34;
    }

    // ------------------------------------------------------------------------
    // B. STANCE TRANSITION DIP
    // ------------------------------------------------------------------------
    if (this.stanceDipTimerS > 0) {
      this.stanceDipTimerS = Math.max(0, this.stanceDipTimerS - safeDt);
      const t = 1 - this.stanceDipTimerS / this.stanceDipDurationS;
      const env = Math.sin(t * Math.PI) * Math.exp(-t * 1.8);
      posOffset.y += -0.038 * env * this.stanceDipDirection;
      rotOffset.x += -0.065 * env * this.stanceDipDirection;
      rotOffset.z += 0.075 * env * this.stanceDipDirection;
    }

    // ------------------------------------------------------------------------
    // C. SPRINT TACTICAL LOW-READY POSE (smooth speed ramp — zero mud flicker)
    // ------------------------------------------------------------------------
    const sprintSpeedRamp =
      !snapshot.player.ads &&
      !snapshot.weapon.reloading &&
      !snapshot.player.sliding &&
      !this.inspectActive &&
      snapshot.player.stance === 'stand'
        ? smoothstep(3.55, 4.45, snapshot.player.speedMs)
        : 0;
    this.sprintBlend += (sprintSpeedRamp - this.sprintBlend) * Math.min(1, safeDt * 8.5);

    if (this.sprintBlend > 0.002) {
      const sb = this.sprintBlend;
      const stride = Math.sin(snapshot.timeS * 11.2);
      const strideCos = Math.cos(snapshot.timeS * 5.6);
      if (wpnClass === 'PISTOL') {
        // High/compressed ready tuck for sidearms
        posOffset.x += (-0.06 + strideCos * 0.016) * sb;
        posOffset.y += (-0.08 + Math.abs(stride) * 0.015) * sb;
        posOffset.z += (0.04) * sb;
        rotOffset.x += (-0.34 + stride * 0.04) * sb;
        rotOffset.y += (0.38 + strideCos * 0.05) * sb;
        rotOffset.z += (0.28) * sb;
      } else {
        // Classic tactical low-ready rifle cant across chest
        posOffset.x += (-0.11 + strideCos * 0.022) * sb;
        posOffset.y += (-0.105 + Math.abs(stride) * 0.018) * sb;
        posOffset.z += (0.045) * sb;
        rotOffset.x += (-0.28 + stride * 0.035) * sb;
        rotOffset.y += (0.58 + strideCos * 0.045) * sb;
        rotOffset.z += (0.36 + strideCos * 0.04) * sb;
      }
    }

    // ------------------------------------------------------------------------
    // D. POST-SHOT BOLT ACTION & PUMP ACTION CYCLING
    // ------------------------------------------------------------------------
    if (this.actionCycleKind !== 'none' && !snapshot.weapon.reloading) {
      this.actionCycleTimerS += safeDt;
      const u = clamp01(this.actionCycleTimerS / this.actionCycleDurationS);

      if (this.actionCycleKind === 'bolt') {
        // Stage: 0..0.20 lift bolt handle -> 0.20..0.52 pull rearward -> 0.52..0.82 push forward -> 0.82..1.00 lock down
        if (u >= 0.18 && !this.actionCueFired) {
          cues.push('bolt_rack');
          this.actionCueFired = true;
        }
        const lift = smoothstep(0.04, 0.20, u) * (1 - smoothstep(0.80, 0.96, u));
        const pull = pulse(u, 0.18, 0.50, 0.82);

        boltRot.z += lift * 1.12; // ~64 deg bolt handle lift
        boltOffset.z += pull * 0.095;

        // Subtle shooter shoulder/cant motion while working the bolt
        const cantEnv = pulse(u, 0.0, 0.48, 1.0);
        posOffset.x += cantEnv * 0.016;
        posOffset.y += -cantEnv * 0.012;
        posOffset.z += pull * 0.018;
        rotOffset.z += cantEnv * 0.15;
        rotOffset.x += (pull * 0.055) - (lift * 0.025);
      } else if (this.actionCycleKind === 'pump') {
        // Forend pump stroke rearward then crisp lock forward
        if (u >= 0.14 && !this.actionCueFired) {
          cues.push('pump');
          this.actionCueFired = true;
        }
        const stroke = pulse(u, 0.08, 0.46, 0.92);
        const lockSnap = pulse(u, 0.78, 0.88, 1.0);

        pumpOffset.z += stroke * 0.115;
        boltOffset.z += stroke * 0.075;

        posOffset.z += stroke * 0.024 - lockSnap * 0.012;
        posOffset.y += -stroke * 0.016 + lockSnap * 0.008;
        rotOffset.x += stroke * 0.09 - lockSnap * 0.04;
        rotOffset.z += stroke * 0.12;
      }

      if (this.actionCycleTimerS >= this.actionCycleDurationS) {
        this.actionCycleKind = 'none';
        this.actionCycleTimerS = 0;
      }
    }

    // ------------------------------------------------------------------------
    // E. 5-STAGE CLASS-SPECIFIC TACTICAL RELOAD
    // ------------------------------------------------------------------------
    if (snapshot.weapon.reloading) {
      const p = clamp01(snapshot.weapon.reloadProgress);
      const emitOnce = (tag: string, cue: WeaponFoleyCue) => {
        if (!this.firedReloadCues.has(tag)) {
          this.firedReloadCues.add(tag);
          cues.push(cue);
        }
      };

      reloadStage = p < 0.18 ? 1 : p < 0.42 ? 2 : p < 0.68 ? 3 : p < 0.87 ? 4 : 5;

      if (wpnClass === 'LMG') {
        // LMG 5-Stage: Lift top feed cover -> drop ammo box -> seat fresh box -> slam cover + rack -> settle
        const holdCant = smoothstep(0.0, 0.14, p) * (1 - smoothstep(0.86, 1.0, p));
        const coverOpen = smoothstep(0.08, 0.22, p) * (1 - smoothstep(0.68, 0.78, p));
        const coverSlam = pulse(p, 0.74, 0.78, 0.84);

        topCoverRot.x += coverOpen * 1.08; // Lift feed tray cover up ~62 deg

        // Box drop & replace
        if (p >= 0.24) emitOnce('lmg_out', 'mag_out');
        if (p >= 0.56) emitOnce('lmg_in', 'mag_in');
        if (p >= 0.76) emitOnce('lmg_rack', 'bolt_rack');

        const magDrop = smoothstep(0.22, 0.38, p) * (1 - smoothstep(0.46, 0.60, p));
        const seatBump = pulse(p, 0.56, 0.61, 0.68);
        const rackPull = pulse(p, 0.78, 0.84, 0.90);

        magOffset.y += -magDrop * 0.26;
        magOffset.x += -magDrop * 0.05;
        magRot.z += magDrop * 0.24;

        boltOffset.z += rackPull * 0.095;

        posOffset.x += -0.04 * holdCant;
        posOffset.y += -0.055 * holdCant + seatBump * 0.022 - coverSlam * 0.026;
        posOffset.z += 0.03 * holdCant + rackPull * 0.02;
        rotOffset.x += 0.14 * holdCant - coverSlam * 0.09 + rackPull * 0.05;
        rotOffset.y += 0.12 * holdCant;
        rotOffset.z += 0.34 * holdCant + rackPull * 0.08;
      } else if (wpnClass === 'PISTOL') {
        // PISTOL 5-Stage: Slide lock back -> mag eject -> fresh mag slam -> slide release snap -> present
        const cantEnv = smoothstep(0.0, 0.14, p) * (1 - smoothstep(0.84, 1.0, p));
        const slideLocked = smoothstep(0.04, 0.12, p) * (1 - smoothstep(0.74, 0.79, p));
        const slideSnap = pulse(p, 0.76, 0.79, 0.85);

        if (p >= 0.18) emitOnce('pist_out', 'mag_out');
        if (p >= 0.56) emitOnce('pist_in', 'mag_in');
        if (p >= 0.75) emitOnce('pist_rack', 'bolt_rack');

        const magDrop = smoothstep(0.16, 0.34, p) * (1 - smoothstep(0.44, 0.60, p));
        const magSlam = pulse(p, 0.56, 0.61, 0.69);

        boltOffset.z += slideLocked * 0.052;
        magOffset.y += -magDrop * 0.24;
        magOffset.z += magDrop * 0.055; // Follows grip rake angle

        posOffset.x += -0.05 * cantEnv;
        posOffset.y += -0.04 * cantEnv + magSlam * 0.028 - slideSnap * 0.01;
        posOffset.z += 0.05 * cantEnv - slideSnap * 0.014;
        rotOffset.x += 0.28 * cantEnv + magSlam * 0.12 - slideSnap * 0.06;
        rotOffset.y += 0.18 * cantEnv;
        rotOffset.z += 0.42 * cantEnv;
      } else if (wpnClass === 'LAUNCHER') {
        // LAUNCHER: Break-action hinge & 40mm shell OR shoulder rocket rear tube load
        const env = smoothstep(0.0, 0.15, p) * (1 - smoothstep(0.86, 1.0, p));
        if (p >= 0.22) emitOnce('lnch_out', 'mag_out');
        if (p >= 0.56) emitOnce('lnch_in', 'mag_in');
        if (p >= 0.78) emitOnce('lnch_rack', 'bolt_rack');

        const shellMove = smoothstep(0.22, 0.40, p) * (1 - smoothstep(0.48, 0.64, p));
        const lockBump = pulse(p, 0.76, 0.81, 0.88);

        if (isBreakLauncher) {
          const hingeOpen = smoothstep(0.10, 0.24, p) * (1 - smoothstep(0.72, 0.82, p));
          topCoverRot.x += -hingeOpen * 0.68; // Barrel tilts downward ~39 deg
          magOffset.z += shellMove * 0.16;
          magOffset.y += -shellMove * 0.06;
          posOffset.y += -0.07 * env + lockBump * 0.024;
          rotOffset.x += 0.18 * env + lockBump * 0.11;
          rotOffset.z += 0.28 * env;
        } else {
          // Recoilless tube tilt down to load rocket from rear
          magOffset.z += shellMove * 0.34;
          posOffset.x += -0.06 * env;
          posOffset.y += -0.11 * env + lockBump * 0.02;
          posOffset.z += 0.06 * env;
          rotOffset.x += -0.44 * env + lockBump * 0.08;
          rotOffset.y += 0.32 * env;
          rotOffset.z += 0.22 * env;
        }
      } else if (isTubeShotgun) {
        // TUBE / PUMP SHOTGUN: Roll ejection/loading port up, insert shells, then pump forend
        const cantEnv = smoothstep(0.0, 0.14, p) * (1 - smoothstep(0.86, 1.0, p));
        if (p >= 0.24) emitOnce('sg_in_1', 'mag_in');
        if (p >= 0.46) emitOnce('sg_in_2', 'mag_in');
        if (p >= 0.70) emitOnce('sg_pump', isPumpShotgun ? 'pump' : 'bolt_rack');

        const shellBump1 = pulse(p, 0.22, 0.28, 0.35);
        const shellBump2 = pulse(p, 0.44, 0.50, 0.57);
        const shellBump3 = pulse(p, 0.58, 0.63, 0.69);
        const bumps = shellBump1 + shellBump2 + shellBump3;
        const pumpStroke = pulse(p, 0.70, 0.78, 0.88);

        pumpOffset.z += pumpStroke * 0.11;
        boltOffset.z += pumpStroke * 0.07;

        posOffset.x += -0.05 * cantEnv;
        posOffset.y += -0.05 * cantEnv + bumps * 0.018;
        posOffset.z += 0.04 * cantEnv + pumpStroke * 0.025;
        rotOffset.x += 0.26 * cantEnv + bumps * 0.05 + pumpStroke * 0.07;
        rotOffset.y += 0.24 * cantEnv;
        rotOffset.z += 0.72 * cantEnv; // ~41 deg loading roll
      } else if (isBoltRifle) {
        // BOLT SNIPER 5-Stage: Cant -> detach box mag -> seat fresh mag -> cycle bolt -> settle
        const cantEnv = smoothstep(0.0, 0.15, p) * (1 - smoothstep(0.88, 1.0, p));
        if (p >= 0.18) emitOnce('bolt_out', 'mag_out');
        if (p >= 0.50) emitOnce('bolt_in', 'mag_in');
        if (p >= 0.68) emitOnce('bolt_rack', 'bolt_rack');

        const magDrop = smoothstep(0.16, 0.34, p) * (1 - smoothstep(0.42, 0.56, p));
        const seatBump = pulse(p, 0.52, 0.56, 0.64);
        const boltLift = smoothstep(0.65, 0.71, p) * (1 - smoothstep(0.84, 0.90, p));
        const boltPull = pulse(p, 0.70, 0.78, 0.86);

        magOffset.y += -magDrop * 0.24;
        boltRot.z += boltLift * 1.12;
        boltOffset.z += boltPull * 0.095;

        posOffset.x += -0.04 * cantEnv;
        posOffset.y += -0.05 * cantEnv + seatBump * 0.022;
        posOffset.z += 0.03 * cantEnv + boltPull * 0.018;
        rotOffset.x += 0.18 * cantEnv + seatBump * 0.07 + boltPull * 0.05;
        rotOffset.y += 0.16 * cantEnv;
        rotOffset.z += 0.44 * cantEnv;
      } else {
        // STANDARD 5-STAGE TACTICAL RELOAD (AR / BR / DMR / SMG / Box Shotgun):
        // 1. Cant rifle 26° (~0.454 rad)
        // 2. Release & drop magazine ('mag_out')
        // 3. Insert fresh magazine with seat bump ('mag_in')
        // 4. Slap bolt catch / rack charging handle ('bolt_rack')
        // 5. Settle back to cheek weld
        const cantEnv = smoothstep(0.0, 0.16, p) * (1 - smoothstep(0.85, 1.0, p));

        if (p >= 0.18) emitOnce('std_out', 'mag_out');
        if (p >= 0.56) emitOnce('std_in', 'mag_in');
        if (p >= 0.70) emitOnce('std_rack', 'bolt_rack');

        const magDrop = smoothstep(0.16, 0.36, p) * (1 - smoothstep(0.44, 0.60, p));
        const seatBump = pulse(p, 0.56, 0.61, 0.69);
        const boltRack = pulse(p, 0.70, 0.77, 0.85);

        magOffset.y += -magDrop * 0.27;
        magOffset.z += isEastStyle ? -magDrop * 0.05 : magDrop * 0.015;
        magRot.x += isEastStyle ? -magDrop * 0.48 : magDrop * 0.12; // Rock-and-lock tilt on AK pattern

        boltOffset.z += boltRack * 0.088;

        posOffset.x += -0.048 * cantEnv;
        posOffset.y += -0.052 * cantEnv + seatBump * 0.026 - boltRack * 0.008;
        posOffset.z += 0.032 * cantEnv + boltRack * 0.022;
        rotOffset.x += 0.19 * cantEnv + seatBump * 0.085 + boltRack * 0.055;
        rotOffset.y += 0.17 * cantEnv - boltRack * 0.05;
        rotOffset.z += 0.454 * cantEnv + seatBump * 0.05 - boltRack * 0.09; // Exact 26 deg cant!
      }
    }

    // ------------------------------------------------------------------------
    // F. WEAPON INSPECT SHOWCASE (2.4s smooth left tilt -> right flip -> return)
    // ------------------------------------------------------------------------
    if (this.inspectActive) {
      this.inspectElapsedS += safeDt;
      const u = clamp01(this.inspectElapsedS / this.inspectDurationS);

      // Phase 1 (0.00..0.38): bring inboard & tilt left to inspect receiver/bolt
      // Phase 2 (0.38..0.76): smoothly flip right to inspect optic/rail/barrel
      // Phase 3 (0.76..1.00): smooth return to cheek weld
      const liftEnv = smoothstep(0.0, 0.16, u) * (1 - smoothstep(0.82, 1.0, u));
      const leftPhase = smoothstep(0.04, 0.24, u) * (1 - smoothstep(0.36, 0.54, u));
      const rightPhase = smoothstep(0.40, 0.58, u) * (1 - smoothstep(0.74, 0.94, u));
      const gentleDrift = Math.sin(u * Math.PI * 2) * 0.012;

      posOffset.x += (-0.085 * leftPhase - 0.045 * rightPhase) + gentleDrift;
      posOffset.y += (0.052 * liftEnv) + Math.sin(u * Math.PI * 3) * 0.005;
      posOffset.z += 0.085 * liftEnv;

      rotOffset.x += (0.14 * leftPhase + 0.18 * rightPhase);
      rotOffset.y += (0.72 * leftPhase - 0.52 * rightPhase);
      rotOffset.z += (0.64 * leftPhase - 0.48 * rightPhase);

      // Slight bolt press-check glimpse during left showcase
      const checkBolt = pulse(u, 0.18, 0.26, 0.34);
      boltOffset.z += easeInOutQuad(checkBolt) * 0.025;

      if (this.inspectElapsedS >= this.inspectDurationS) {
        this.inspectActive = false;
        this.inspectElapsedS = 0;
      }
    }

    return {
      pose: {
        posOffset,
        rotOffset,
        magOffset,
        magRot,
        boltOffset,
        boltRot,
        pumpOffset,
        topCoverRot,
        reloadStage,
        inspectActive: this.inspectActive,
        sprintBlend: this.sprintBlend,
      },
      cues,
    };
  }
}
