// ============================================================================
// LAYER 3A: AdditiveAnimationBlender (Three.js AnimationMixer + Additive Clips)
// Implements the Three.js `webgl_animation_skinning_additive_blending` pattern:
// - Base locomotion clips crossfade cleanly via crossFadeTo(..., duration, true)
//   with optional loop-boundary synchronization.
// - Additive pose & gesture clips converted via THREE.AnimationUtils.makeClipAdditive
//   (and subclip for single-frame poses) layer simultaneously over any base clip
//   with smoothly damped setEffectiveWeight().
// ============================================================================

export interface AdditiveBlenderConfig {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  root: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  baseClips: Record<string, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  additiveClips: Record<string, any>;
  initialBase?: string;
}

export function makeQuatTrack(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
  nodeName: string,
  times: number[],
  eulers: Array<[number, number, number]>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const values: number[] = [];
  for (const [rx, ry, rz] of eulers) {
    euler.set(rx, ry, rz, 'XYZ');
    quat.setFromEuler(euler);
    values.push(quat.x, quat.y, quat.z, quat.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, values);
}

export function makePosTrack(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
  nodeName: string,
  times: number[],
  positions: Array<[number, number, number]>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const values: number[] = [];
  for (const [x, y, z] of positions) values.push(x, y, z);
  return new THREE.VectorKeyframeTrack(`${nodeName}.position`, times, values);
}

/** Converts a 3-keyframe clip (frame 0 = neutral ref, frames 1..2 = target pose) into a static additive pose subclip. */
export function makeAdditivePoseClip(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
  name: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tracks: any[],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const raw = new THREE.AnimationClip(name, 0.1, tracks);
  if (THREE.AnimationUtils?.makeClipAdditive) {
    THREE.AnimationUtils.makeClipAdditive(raw, 0, raw, 30);
    if (THREE.AnimationUtils.subclip) {
      return THREE.AnimationUtils.subclip(raw, name, 1, 2, 30);
    }
  }
  return raw;
}

/** Converts a looping motion clip (frame 0 = neutral ref) into a looping additive clip. */
export function makeAdditiveLoopClip(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
  name: string,
  duration: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tracks: any[],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const clip = new THREE.AnimationClip(name, duration, tracks);
  if (THREE.AnimationUtils?.makeClipAdditive) {
    THREE.AnimationUtils.makeClipAdditive(clip, 0, clip, 30);
  }
  return clip;
}

export class AdditiveAnimationBlender {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public readonly mixer: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly baseActions = new Map<string, any>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly additiveActions = new Map<string, any>();
  private readonly additiveTarget = new Map<string, number>();
  private readonly additiveCurrent = new Map<string, number>();
  private readonly pulseRemaining = new Map<string, number>();
  private currentBase: string;
  private activeTimeScale = 1;

  constructor(cfg: AdditiveBlenderConfig) {
    const { THREE, root, baseClips, additiveClips, initialBase } = cfg;
    this.mixer = new THREE.AnimationMixer(root);
    const baseNames = Object.keys(baseClips);
    this.currentBase = initialBase && baseClips[initialBase] ? initialBase : (baseNames[0] ?? '');

    for (const [name, clip] of Object.entries(baseClips)) {
      const action = this.mixer.clipAction(clip);
      if (THREE.NormalAnimationBlendMode !== undefined) {
        action.blendMode = THREE.NormalAnimationBlendMode;
      }
      action.enabled = true;
      action.setEffectiveTimeScale(1);
      action.setEffectiveWeight(name === this.currentBase ? 1 : 0);
      action.play();
      this.baseActions.set(name, action);
    }

    for (const [name, clip] of Object.entries(additiveClips)) {
      const action = this.mixer.clipAction(clip);
      if (THREE.AdditiveAnimationBlendMode !== undefined) {
        action.blendMode = THREE.AdditiveAnimationBlendMode;
      }
      action.enabled = true;
      action.setEffectiveTimeScale(1);
      action.setEffectiveWeight(0);
      action.play();
      this.additiveActions.set(name, action);
      this.additiveTarget.set(name, 0);
      this.additiveCurrent.set(name, 0);
    }
  }

  public getBaseState(): string {
    return this.currentBase;
  }

  public setBaseAction(name: string, duration = 0.26): void {
    if (name === this.currentBase) return;
    const endAction = this.baseActions.get(name);
    if (!endAction) return;
    const startAction = this.baseActions.get(this.currentBase);
    this.currentBase = name;

    endAction.enabled = true;
    endAction.setEffectiveTimeScale(this.activeTimeScale);
    endAction.setEffectiveWeight(1);
    endAction.time = 0;

    if (startAction && typeof startAction.crossFadeTo === 'function') {
      startAction.crossFadeTo(endAction, duration, true);
    } else if (startAction) {
      startAction.setEffectiveWeight(0);
    }
  }

  public setAdditiveWeight(name: string, weight: number): void {
    if (!this.additiveActions.has(name)) return;
    this.additiveTarget.set(name, Math.max(0, Math.min(1, weight)));
  }

  public pulseAdditive(name: string, durationSec = 0.35, weight = 1): void {
    const action = this.additiveActions.get(name);
    if (!action) return;
    action.time = 0;
    this.additiveTarget.set(name, Math.max(0, Math.min(1, weight)));
    this.pulseRemaining.set(name, durationSec);
  }

  public setBaseTimeScale(scale: number): void {
    this.activeTimeScale = Math.max(0.2, Math.min(2.2, scale));
    const cur = this.baseActions.get(this.currentBase);
    if (cur) cur.setEffectiveTimeScale(this.activeTimeScale);
  }

  public update(dt: number, blendRate = 10): void {
    const safeDt = Math.max(0, Math.min(0.06, Number.isFinite(dt) ? dt : 0));

    for (const [name, rem] of Array.from(this.pulseRemaining.entries())) {
      const next = rem - safeDt;
      if (next <= 0) {
        this.pulseRemaining.delete(name);
        this.additiveTarget.set(name, 0);
      } else {
        this.pulseRemaining.set(name, next);
      }
    }

    const k = 1 - Math.exp(-safeDt * blendRate);
    for (const [name, action] of this.additiveActions.entries()) {
      const cur = this.additiveCurrent.get(name) ?? 0;
      const tgt = this.additiveTarget.get(name) ?? 0;
      const next = Math.abs(tgt - cur) < 0.002 ? tgt : cur + (tgt - cur) * k;
      this.additiveCurrent.set(name, next);
      action.enabled = true;
      action.setEffectiveWeight(next);
    }

    this.mixer.update(safeDt);
  }

  public dispose(): void {
    this.mixer?.stopAllAction?.();
    this.baseActions.clear();
    this.additiveActions.clear();
    this.additiveTarget.clear();
    this.additiveCurrent.clear();
    this.pulseRemaining.clear();
  }
}
