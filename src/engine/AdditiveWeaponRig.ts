// ============================================================================
// LAYER 3A: AdditiveWeaponRig (Three.js AnimationMixer Additive Weapon Layers)
// Layers smooth warped locomotion base clips (idle/walk/run) and additive clips
// (crouch_brace, fatigue_heave, recoil_kick, slide_cant) via makeClipAdditive
// onto an isolated proxy Object3D so offsets compose cleanly onto weaponRoot
// without fighting optic ADS zeroing or multi-stage reload rigs.
// ============================================================================

import type { SimEvent, SimSnapshot } from '../core/types';
import {
  AdditiveAnimationBlender,
  makeAdditiveLoopClip,
  makeAdditivePoseClip,
  makePosTrack,
  makeQuatTrack,
} from './AdditiveAnimationBlender';

export interface AdditiveWeaponOffset {
  posX: number;
  posY: number;
  posZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

export class AdditiveWeaponRig {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly proxy: any = null;
  private readonly blender: AdditiveAnimationBlender | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly scratchEuler: any = null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any) {
    if (!THREE?.AnimationMixer || !THREE?.AnimationClip || !THREE?.QuaternionKeyframeTrack) return;

    const root = new THREE.Group();
    const rigNode = new THREE.Group();
    rigNode.name = 'wpnRig';
    root.add(rigNode);
    this.proxy = rigNode;
    this.scratchEuler = new THREE.Euler(0, 0, 0, 'YXZ');

    // Base locomotion clips (subtle organic weapon carry rhythm)
    const iT = [0, 0.9, 1.8, 2.7, 3.6];
    const idle = new THREE.AnimationClip('idle', 3.6, [
      makePosTrack(THREE, 'wpnRig', iT, [[0, 0, 0], [0.0022, 0.0030, 0], [0, 0.0005, 0], [-0.0022, 0.0028, 0], [0, 0, 0]]),
      makeQuatTrack(THREE, 'wpnRig', iT, [[0, 0, 0], [0.006, 0.004, -0.005], [0, 0, 0], [0.005, -0.004, 0.005], [0, 0, 0]]),
    ]);

    const wT = [0, 0.24, 0.48, 0.72, 0.96];
    const walk = new THREE.AnimationClip('walk', 0.96, [
      makePosTrack(THREE, 'wpnRig', wT, [[0, 0, 0], [0.008, -0.007, 0.003], [0, 0.002, 0], [-0.008, -0.007, 0.003], [0, 0, 0]]),
      makeQuatTrack(THREE, 'wpnRig', wT, [[0, 0, 0], [-0.012, -0.015, 0.018], [0, 0, 0], [-0.012, 0.015, -0.018], [0, 0, 0]]),
    ]);

    const rT = [0, 0.16, 0.32, 0.48, 0.64];
    const run = new THREE.AnimationClip('run', 0.64, [
      makePosTrack(THREE, 'wpnRig', rT, [[0, -0.012, 0], [0.018, -0.024, 0.008], [0, -0.008, 0], [-0.018, -0.024, 0.008], [0, -0.012, 0]]),
      makeQuatTrack(THREE, 'wpnRig', rT, [[-0.04, 0.08, 0.05], [-0.07, 0.03, 0.09], [-0.03, 0.08, 0.04], [-0.07, 0.13, 0.01], [-0.04, 0.08, 0.05]]),
    ]);

    // Additive pose & impulse layers converted via makeClipAdditive
    const pT = [0, 1 / 30, 2 / 30];
    const crouch_brace = makeAdditivePoseClip(THREE, 'crouch_brace', [
      makePosTrack(THREE, 'wpnRig', pT, [[0, 0, 0], [-0.006, -0.008, 0.008], [-0.006, -0.008, 0.008]]),
      makeQuatTrack(THREE, 'wpnRig', pT, [[0, 0, 0], [0.015, 0, 0.055], [0.015, 0, 0.055]]),
    ]);

    const slide_cant = makeAdditivePoseClip(THREE, 'slide_cant', [
      makePosTrack(THREE, 'wpnRig', pT, [[0, 0, 0], [-0.028, -0.025, 0.015], [-0.028, -0.025, 0.015]]),
      makeQuatTrack(THREE, 'wpnRig', pT, [[0, 0, 0], [0.04, 0.08, 0.32], [0.04, 0.08, 0.32]]),
    ]);

    const fT = [0, 0.35, 0.7, 1.05, 1.4];
    const fatigue_heave = makeAdditiveLoopClip(THREE, 'fatigue_heave', 1.4, [
      makePosTrack(THREE, 'wpnRig', fT, [[0, 0, 0], [0.004, 0.012, 0.004], [0, -0.004, 0], [-0.004, 0.010, 0.003], [0, 0, 0]]),
      makeQuatTrack(THREE, 'wpnRig', fT, [[0, 0, 0], [0.024, 0.008, -0.012], [0, 0, 0], [0.022, -0.008, 0.012], [0, 0, 0]]),
    ]);

    const kT = [0, 0.04, 0.14, 0.28];
    const recoil_kick = makeAdditiveLoopClip(THREE, 'recoil_kick', 0.28, [
      makePosTrack(THREE, 'wpnRig', kT, [[0, 0, 0], [0, 0.008, 0.024], [0, 0.002, 0.007], [0, 0, 0]]),
      makeQuatTrack(THREE, 'wpnRig', kT, [[0, 0, 0], [0.055, 0.008, -0.025], [0.014, -0.004, 0.008], [0, 0, 0]]),
    ]);

    this.blender = new AdditiveAnimationBlender({
      THREE,
      root,
      baseClips: { idle, walk, run },
      additiveClips: { crouch_brace, slide_cant, fatigue_heave, recoil_kick },
      initialBase: 'idle',
    });
  }

  public update(snapshot: SimSnapshot, events: readonly SimEvent[], dt: number): AdditiveWeaponOffset {
    if (!this.blender || !this.proxy) {
      return { posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0 };
    }

    const { player, physiology } = snapshot;
    const speed = player.speedMs;
    const nextBase = speed > 4.4 && !player.ads ? 'run' : speed > 0.35 ? 'walk' : 'idle';
    this.blender.setBaseAction(nextBase, nextBase === 'idle' ? 0.28 : 0.20);
    this.blender.setBaseTimeScale(nextBase === 'idle' ? 1 : Math.max(0.7, Math.min(1.45, speed / (nextBase === 'run' ? 5.6 : 2.8))));

    // Additive layers: crouch brace, tactical slide cant, physiological fatigue breathing, and gunfire recoil kick
    const adsDamp = player.ads ? 0.14 : 1.0;
    const crouchWeight = player.stance === 'crouch' ? (player.ads ? 0.18 : 0.85) : 0;
    const fatigueWeight = player.holdingBreath
      ? 0.05
      : Math.max(0, Math.min(1, (1 - physiology.stamina) * 1.15)) * (player.ads ? 0.35 : 0.9);

    this.blender.setAdditiveWeight('crouch_brace', crouchWeight);
    this.blender.setAdditiveWeight('slide_cant', player.sliding ? 1.0 : 0.0);
    this.blender.setAdditiveWeight('fatigue_heave', fatigueWeight);

    for (const ev of events) {
      if (ev.type === 'GUNSHOT') {
        this.blender.pulseAdditive('recoil_kick', 0.24, player.ads ? 0.52 : 1.0);
        break;
      }
    }

    this.blender.update(dt, 14);

    this.scratchEuler.setFromQuaternion(this.proxy.quaternion, 'YXZ');
    return {
      posX: this.proxy.position.x * adsDamp,
      posY: this.proxy.position.y * adsDamp,
      posZ: this.proxy.position.z * adsDamp,
      rotX: this.scratchEuler.x * adsDamp,
      rotY: this.scratchEuler.y * adsDamp,
      rotZ: this.scratchEuler.z * adsDamp,
    };
  }

  public dispose(): void {
    this.blender?.dispose();
  }
}
