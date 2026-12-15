// ============================================================================
// LAYER 3A: ProceduralWeaponMotionSystem (Phase 15 — Sway, Recoil & Shake)
// Standalone, zero-allocation spring-damper solver for first-person weapon feel.
// Pure TypeScript math: no Three.js, DOM, or per-frame object allocation.
// ============================================================================

import type { SimEvent, SimSnapshot } from '../core/types';

export interface WeaponMotionParams {
  /** Aim-down-sights blend [0..1] */
  ads01?: number;
  /** Horizontal movement speed in m/s */
  moveSpeedMs?: number;
  /** Remaining stamina [0..1] (1 = rested) */
  stamina01?: number;
  /** True while holding breath to steady aim */
  breathHold?: boolean;
  /** Mouse/look yaw delta this frame (radians) */
  lookDeltaYaw?: number;
  /** Mouse/look pitch delta this frame (radians) */
  lookDeltaPitch?: number;
}

export interface WeaponMotionOutput {
  posX: number;
  posY: number;
  posZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  camShakePitch: number;
  camShakeYaw: number;
  camShakeRoll: number;
}

interface SpringState {
  value: number;
  vel: number;
}

function stepSpring(s: SpringState, stiffness: number, damping: number, dt: number): number {
  const force = -stiffness * s.value - damping * s.vel;
  s.vel += force * dt;
  s.value += s.vel * dt;
  return s.value;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function signedNoise(seed: number): number {
  // Deterministic bounded pseudo-noise; avoids Math.random and external state.
  const n = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (n - Math.floor(n)) * 2 - 1;
}

export class ProceduralWeaponMotionSystem {
  private elapsedS = 0;
  private walkPhase = 0;
  private recoilKickZ: SpringState = { value: 0, vel: 0 };
  private recoilPitch: SpringState = { value: 0, vel: 0 };
  private recoilRoll: SpringState = { value: 0, vel: 0 };
  private shakePitch: SpringState = { value: 0, vel: 0 };
  private shakeYaw: SpringState = { value: 0, vel: 0 };
  private shakeRoll: SpringState = { value: 0, vel: 0 };
  private lagYaw = 0;
  private lagPitch = 0;
  private lastX = 0;
  private lastZ = 0;
  private hasLastPos = false;
  private lastYaw = 0;
  private lastPitch = 0;
  private hasLastLook = false;

  private readonly out: WeaponMotionOutput = {
    posX: 0, posY: 0, posZ: 0,
    rotX: 0, rotY: 0, rotZ: 0,
    camShakePitch: 0, camShakeYaw: 0, camShakeRoll: 0,
  };

  public reset(): void {
    this.elapsedS = 0;
    this.walkPhase = 0;
    this.recoilKickZ.value = this.recoilKickZ.vel = 0;
    this.recoilPitch.value = this.recoilPitch.vel = 0;
    this.recoilRoll.value = this.recoilRoll.vel = 0;
    this.shakePitch.value = this.shakePitch.vel = 0;
    this.shakeYaw.value = this.shakeYaw.vel = 0;
    this.shakeRoll.value = this.shakeRoll.vel = 0;
    this.lagYaw = 0;
    this.lagPitch = 0;
    this.hasLastPos = false;
    this.hasLastLook = false;
  }

  public processEvents(events: readonly SimEvent[], snapshot: SimSnapshot, ads01 = 0): void {
    const adsScale = 1 - clamp01(ads01) * 0.42;
    const px = snapshot.player.position.x;
    const py = snapshot.player.position.y;
    const pz = snapshot.player.position.z;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'GUNSHOT') {
        const dx = ev.pos.x - px;
        const dy = ev.pos.y - (py + 1.2);
        const dz = ev.pos.z - pz;
        if (dx * dx + dy * dy + dz * dz <= 9) {
          const suppScale = ev.suppressed ? 0.82 : 1;
          const seed = snapshot.tickCount * 0.173 + ev.pos.x * 1.31 + ev.pos.y * 2.17 + ev.pos.z * 3.11;
          this.recoilKickZ.vel += 0.58 * adsScale * suppScale;
          this.recoilPitch.vel += 0.62 * adsScale * suppScale;
          this.recoilRoll.vel += signedNoise(seed) * 0.225 * adsScale;
          this.shakePitch.vel += 0.14 * adsScale * suppScale;
          this.shakeYaw.vel += signedNoise(seed + 19.7) * 0.04 * adsScale;
        }
      } else if (ev.type === 'EXPLOSION') {
        const dx = ev.pos.x - px;
        const dy = ev.pos.y - py;
        const dz = ev.pos.z - pz;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const maxShockDist = Math.max(25, ev.lethalRadiusM * 6.5);
        if (dist < maxShockDist) {
          const intensity = Math.pow(1 - dist / maxShockDist, 1.8);
          const seed = snapshot.tickCount * 0.271 + ev.pos.x * 1.73 + ev.pos.y * 2.31 + ev.pos.z * 3.97;
          this.shakePitch.vel += signedNoise(seed) * 0.7 * intensity - 0.49 * intensity;
          this.shakeYaw.vel += signedNoise(seed + 11.3) * 0.6 * intensity;
          this.shakeRoll.vel += signedNoise(seed + 23.9) * 0.8 * intensity;
        }
      }
    }
  }

  public update(
    snapshot: SimSnapshot,
    dt: number,
    params: WeaponMotionParams = {},
  ): WeaponMotionOutput {
    const clampedDt = Math.max(0.001, Math.min(0.05, dt));
    this.elapsedS += clampedDt;

    const ads01 = clamp01(params.ads01 ?? 0);
    const stamina01 = clamp01(params.stamina01 ?? 1);
    const breathHold = Boolean(params.breathHold);

    let speedMs = params.moveSpeedMs;
    if (speedMs === undefined) {
      const px = snapshot.player.position.x;
      const pz = snapshot.player.position.z;
      speedMs = this.hasLastPos ? Math.hypot(px - this.lastX, pz - this.lastZ) / clampedDt : 0;
      this.lastX = px;
      this.lastZ = pz;
      this.hasLastPos = true;
    }
    const move01 = clamp01(speedMs / 5.5);

    const kickZ = stepSpring(this.recoilKickZ, 195, 22, clampedDt);
    const recPitch = stepSpring(this.recoilPitch, 165, 19, clampedDt);
    const recRoll = stepSpring(this.recoilRoll, 140, 17, clampedDt);
    const camPitch = stepSpring(this.shakePitch, 145, 16, clampedDt);
    const camYaw = stepSpring(this.shakeYaw, 135, 16, clampedDt);
    const camRoll = stepSpring(this.shakeRoll, 125, 15, clampedDt);

    const fatigueMult = 1 + (1 - stamina01) * 1.45;
    const adsTighten = 1 - ads01 * 0.72;
    const holdTighten = breathHold ? 0.22 : 1;
    const swayAmp = 0.0055 * fatigueMult * adsTighten * holdTighten;
    const breathFreq = 1.35 + (1 - stamina01) * 1.1;
    const swayX = Math.sin(this.elapsedS * breathFreq) * swayAmp;
    const swayY = Math.sin(this.elapsedS * breathFreq * 2) * swayAmp * 0.65;

    this.walkPhase += clampedDt * (2.8 + move01 * 7.2);
    const bobScale = move01 * (1 - ads01 * 0.68);
    const bobX = Math.cos(this.walkPhase) * 0.012 * bobScale;
    const bobY = Math.abs(Math.sin(this.walkPhase)) * -0.014 * bobScale;
    const bobRoll = Math.cos(this.walkPhase) * 0.022 * bobScale;

    const lookYaw = params.lookDeltaYaw ?? (this.hasLastLook ? snapshot.player.yawRad - this.lastYaw : 0);
    const lookPitch = params.lookDeltaPitch ?? (this.hasLastLook ? snapshot.player.pitchRad - this.lastPitch : 0);
    this.lastYaw = snapshot.player.yawRad;
    this.lastPitch = snapshot.player.pitchRad;
    this.hasLastLook = true;
    const targetLagYaw = Math.max(-0.08, Math.min(0.08, -lookYaw * 1.6));
    const targetLagPitch = Math.max(-0.06, Math.min(0.06, -lookPitch * 1.4));
    const lagLerp = Math.min(1, clampedDt * 12);
    this.lagYaw += (targetLagYaw - this.lagYaw) * lagLerp;
    this.lagPitch += (targetLagPitch - this.lagPitch) * lagLerp;
    const lagScale = 1 - ads01 * 0.65;

    this.out.posX = swayX + bobX + this.lagYaw * 0.14 * lagScale;
    this.out.posY = swayY + bobY + this.lagPitch * 0.12 * lagScale;
    this.out.posZ = Math.max(-0.02, Math.min(0.11, kickZ));
    this.out.rotX = recPitch + this.lagPitch * lagScale + swayY * 1.2;
    this.out.rotY = this.lagYaw * lagScale + swayX * 1.4;
    this.out.rotZ = recRoll + bobRoll - this.lagYaw * 0.55 * lagScale;
    this.out.camShakePitch = camPitch;
    this.out.camShakeYaw = camYaw;
    this.out.camShakeRoll = camRoll;
    return this.out;
  }
}
