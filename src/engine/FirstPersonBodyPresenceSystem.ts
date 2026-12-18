// ============================================================================
// LAYER 3A: FirstPersonBodyPresenceSystem (Articulated Additive Animation Rig)
// Procedural tactical operator torso, 2-segment legs & shadow-caster silhouette
// powered by Three.js AnimationMixer + THREE.AnimationUtils.makeClipAdditive:
// - Warped base crossfades: idle <-> walk <-> run <-> slide
// - Additive layers: crouch_pose, prone_pose, lean_left, lean_right, fatigue_breath
// ============================================================================

import type { SimSnapshot } from '../core/types';
import type { GraphicsQuality } from './WebGPURendererAdapter';
import {
  AdditiveAnimationBlender,
  makeAdditiveLoopClip,
  makeAdditivePoseClip,
  makePosTrack,
  makeQuatTrack,
} from './AdditiveAnimationBlender';

export class FirstPersonBodyPresenceSystem {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private scene: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private rootGroup: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private hipsPivot: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private torsoPivot: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private leftLegPivot: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private rightLegPivot: any = null;
  private blender: AdditiveAnimationBlender | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private geometries: any[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private materials: any[] = [];

  private quality: GraphicsQuality = 'MEDIUM';
  private stridePhase = 0;
  private lastX = 0;
  private lastZ = 0;
  private hasLastPos = false;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, scene: any, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.scene = scene;
    this.quality = quality;
    this.buildRig();
  }

  private trackGeo<T>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private buildRig(): void {
    const THREE = this.THREE;
    const root = new THREE.Group();
    root.name = 'FirstPersonBodyRig';

    const carrierMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x3b4033, roughness: 0.86, metalness: 0.04,
    }));
    const pouchMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x4b4537, roughness: 0.88, metalness: 0.05,
    }));
    const trouserMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x33372e, roughness: 0.9, metalness: 0.02,
    }));
    const bootMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x1e1d1b, roughness: 0.72, metalness: 0.08,
    }));

    const hipsPivot = new THREE.Group();
    hipsPivot.name = 'opHips';
    hipsPivot.position.set(0, 0.88, 0.12);
    root.add(hipsPivot);

    const torsoPivot = new THREE.Group();
    torsoPivot.name = 'opTorso';
    hipsPivot.add(torsoPivot);

    const chestGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.44, 0.22));
    const chestMesh = new THREE.Mesh(chestGeo, carrierMat);
    chestMesh.position.set(0, 0.30, 0.02);
    torsoPivot.add(chestMesh);

    const pouchGeo = this.trackGeo(new THREE.BoxGeometry(0.082, 0.15, 0.055));
    for (let i = -1; i <= 1; i++) {
      const pouch = new THREE.Mesh(pouchGeo, pouchMat);
      pouch.position.set(i * 0.095, 0.21, -0.105);
      torsoPivot.add(pouch);
    }

    const beltGeo = this.trackGeo(new THREE.BoxGeometry(0.35, 0.14, 0.21));
    const beltMesh = new THREE.Mesh(beltGeo, pouchMat);
    beltMesh.position.set(0, 0.03, 0.01);
    torsoPivot.add(beltMesh);

    // 2-segment legs: thigh -> articulated knee/shin -> tactical boot
    const thighGeo = this.trackGeo(new THREE.CylinderGeometry(0.078, 0.068, 0.42, 8));
    thighGeo.translate(0, -0.21, 0);
    const shinGeo = this.trackGeo(new THREE.CylinderGeometry(0.066, 0.056, 0.40, 8));
    shinGeo.translate(0, -0.20, 0);
    const bootGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.11, 0.27));
    bootGeo.translate(0, -0.40, -0.055);

    const makeLeg = (name: string, shinName: string, sx: number) => {
      const leg = new THREE.Group();
      leg.name = name;
      leg.position.set(sx, -0.03, -0.01);
      leg.add(new THREE.Mesh(thighGeo, trouserMat));

      const shin = new THREE.Group();
      shin.name = shinName;
      shin.position.set(0, -0.41, 0);
      shin.add(new THREE.Mesh(shinGeo, trouserMat));
      shin.add(new THREE.Mesh(bootGeo, bootMat));
      leg.add(shin);
      hipsPivot.add(leg);
      return leg;
    };

    const leftLeg = makeLeg('opLegL', 'opShinL', -0.105);
    const rightLeg = makeLeg('opLegR', 'opShinR', 0.105);

    this.rootGroup = root;
    this.hipsPivot = hipsPivot;
    this.torsoPivot = torsoPivot;
    this.leftLegPivot = leftLeg;
    this.rightLegPivot = rightLeg;

    this.initAdditiveBlender(THREE, root);
    this.applyShadowFlags();
    this.scene.add(root);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private initAdditiveBlender(THREE: any, root: any): void {
    if (!THREE?.AnimationMixer || !THREE?.AnimationClip || !THREE?.QuaternionKeyframeTrack) return;

    // Base clips: idle, walk, run, slide (note: operator faces -Z so forward leg swing is +X rotation)
    const iT = [0, 1.2, 2.4];
    const idle = new THREE.AnimationClip('idle', 2.4, [
      makePosTrack(THREE, 'opHips', iT, [[0, 0.88, 0.12], [0, 0.892, 0.12], [0, 0.88, 0.12]]),
      makeQuatTrack(THREE, 'opTorso', iT, [[0.02, 0, 0], [-0.01, 0, 0], [0.02, 0, 0]]),
      makeQuatTrack(THREE, 'opLegL', iT, [[0, 0, 0], [0, 0, 0], [0, 0, 0]]),
      makeQuatTrack(THREE, 'opShinL', iT, [[-0.04, 0, 0], [-0.04, 0, 0], [-0.04, 0, 0]]),
      makeQuatTrack(THREE, 'opLegR', iT, [[0, 0, 0], [0, 0, 0], [0, 0, 0]]),
      makeQuatTrack(THREE, 'opShinR', iT, [[-0.04, 0, 0], [-0.04, 0, 0], [-0.04, 0, 0]]),
    ]);

    const wT = [0, 0.24, 0.48, 0.72, 0.96];
    const walk = new THREE.AnimationClip('walk', 0.96, [
      makePosTrack(THREE, 'opHips', wT, [[0, 0.86, 0.12], [0, 0.90, 0.12], [0, 0.86, 0.12], [0, 0.90, 0.12], [0, 0.86, 0.12]]),
      makeQuatTrack(THREE, 'opTorso', wT, [[0.04, 0.05, 0], [0.02, 0, 0], [0.04, -0.05, 0], [0.02, 0, 0], [0.04, 0.05, 0]]),
      makeQuatTrack(THREE, 'opLegL', wT, [[0.46, 0, 0], [-0.06, 0, 0], [-0.44, 0, 0], [0.12, 0, 0], [0.46, 0, 0]]),
      makeQuatTrack(THREE, 'opShinL', wT, [[-0.14, 0, 0], [-0.10, 0, 0], [-0.24, 0, 0], [-0.74, 0, 0], [-0.14, 0, 0]]),
      makeQuatTrack(THREE, 'opLegR', wT, [[-0.44, 0, 0], [0.12, 0, 0], [0.46, 0, 0], [-0.06, 0, 0], [-0.44, 0, 0]]),
      makeQuatTrack(THREE, 'opShinR', wT, [[-0.24, 0, 0], [-0.74, 0, 0], [-0.14, 0, 0], [-0.10, 0, 0], [-0.24, 0, 0]]),
    ]);

    const rT = [0, 0.16, 0.32, 0.48, 0.64];
    const run = new THREE.AnimationClip('run', 0.64, [
      makePosTrack(THREE, 'opHips', rT, [[0, 0.83, 0.12], [0, 0.91, 0.12], [0, 0.83, 0.12], [0, 0.91, 0.12], [0, 0.83, 0.12]]),
      makeQuatTrack(THREE, 'opTorso', rT, [[-0.14, 0.08, 0], [-0.11, 0, 0], [-0.14, -0.08, 0], [-0.11, 0, 0], [-0.14, 0.08, 0]]),
      makeQuatTrack(THREE, 'opLegL', rT, [[0.78, 0, 0], [-0.05, 0, 0], [-0.72, 0, 0], [0.24, 0, 0], [0.78, 0, 0]]),
      makeQuatTrack(THREE, 'opShinL', rT, [[-0.26, 0, 0], [-0.20, 0, 0], [-0.45, 0, 0], [-1.20, 0, 0], [-0.26, 0, 0]]),
      makeQuatTrack(THREE, 'opLegR', rT, [[-0.72, 0, 0], [0.24, 0, 0], [0.78, 0, 0], [-0.05, 0, 0], [-0.72, 0, 0]]),
      makeQuatTrack(THREE, 'opShinR', rT, [[-0.45, 0, 0], [-1.20, 0, 0], [-0.26, 0, 0], [-0.20, 0, 0], [-0.45, 0, 0]]),
    ]);

    const sT = [0, 0.5];
    const slide = new THREE.AnimationClip('slide', 0.5, [
      makePosTrack(THREE, 'opHips', sT, [[0, 0.36, 0.22], [0, 0.36, 0.22]]),
      makeQuatTrack(THREE, 'opTorso', sT, [[0.42, 0, -0.14], [0.42, 0, -0.14]]),
      makeQuatTrack(THREE, 'opLegL', sT, [[1.15, 0, 0], [1.15, 0, 0]]),
      makeQuatTrack(THREE, 'opShinL', sT, [[-0.18, 0, 0], [-0.18, 0, 0]]),
      makeQuatTrack(THREE, 'opLegR', sT, [[0.25, 0, 0], [0.25, 0, 0]]),
      makeQuatTrack(THREE, 'opShinR', sT, [[-1.35, 0, 0], [-1.35, 0, 0]]),
    ]);

    // Additive pose & breathing layers via THREE.AnimationUtils.makeClipAdditive
    const pT = [0, 1 / 30, 2 / 30];
    const crouch_pose = makeAdditivePoseClip(THREE, 'crouch_pose', [
      makePosTrack(THREE, 'opHips', pT, [[0, 0.88, 0.12], [0, 0.56, 0.18], [0, 0.56, 0.18]]),
      makeQuatTrack(THREE, 'opTorso', pT, [[0, 0, 0], [-0.22, 0, 0], [-0.22, 0, 0]]),
      makeQuatTrack(THREE, 'opLegL', pT, [[0, 0, 0], [0.68, 0, 0], [0.68, 0, 0]]),
      makeQuatTrack(THREE, 'opShinL', pT, [[0, 0, 0], [-1.15, 0, 0], [-1.15, 0, 0]]),
      makeQuatTrack(THREE, 'opLegR', pT, [[0, 0, 0], [0.68, 0, 0], [0.68, 0, 0]]),
      makeQuatTrack(THREE, 'opShinR', pT, [[0, 0, 0], [-1.15, 0, 0], [-1.15, 0, 0]]),
    ]);

    const prone_pose = makeAdditivePoseClip(THREE, 'prone_pose', [
      makePosTrack(THREE, 'opHips', pT, [[0, 0.88, 0.12], [0, 0.22, 0.28], [0, 0.22, 0.28]]),
      makeQuatTrack(THREE, 'opTorso', pT, [[0, 0, 0], [-Math.PI * 0.46, 0, 0], [-Math.PI * 0.46, 0, 0]]),
      makeQuatTrack(THREE, 'opLegL', pT, [[0, 0, 0], [-Math.PI * 0.46, 0, 0], [-Math.PI * 0.46, 0, 0]]),
      makeQuatTrack(THREE, 'opLegR', pT, [[0, 0, 0], [-Math.PI * 0.46, 0, 0], [-Math.PI * 0.46, 0, 0]]),
    ]);

    const lean_left = makeAdditivePoseClip(THREE, 'lean_left', [
      makeQuatTrack(THREE, 'opTorso', pT, [[0, 0, 0], [0, 0, 0.26], [0, 0, 0.26]]),
    ]);

    const lean_right = makeAdditivePoseClip(THREE, 'lean_right', [
      makeQuatTrack(THREE, 'opTorso', pT, [[0, 0, 0], [0, 0, -0.26], [0, 0, -0.26]]),
    ]);

    const bT = [0, 0.45, 0.9];
    const fatigue_breath = makeAdditiveLoopClip(THREE, 'fatigue_breath', 0.9, [
      makeQuatTrack(THREE, 'opTorso', bT, [[0, 0, 0], [-0.045, 0, 0], [0, 0, 0]]),
    ]);

    this.blender = new AdditiveAnimationBlender({
      THREE,
      root,
      baseClips: { idle, walk, run, slide },
      additiveClips: { crouch_pose, prone_pose, lean_left, lean_right, fatigue_breath },
      initialBase: 'idle',
    });
  }

  private applyShadowFlags(): void {
    if (!this.rootGroup || typeof this.rootGroup.traverse !== 'function') return;
    const cast = this.quality !== 'LOW';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this.rootGroup.traverse((node: any) => {
      if (node?.isMesh) {
        node.castShadow = cast;
        node.receiveShadow = true;
      }
    });
  }

  public setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    this.applyShadowFlags();
  }

  public reattachToScene(): void {
    if (this.rootGroup && this.rootGroup.parent !== this.scene) {
      this.scene.add(this.rootGroup);
    }
    this.hasLastPos = false;
  }

  public update(snapshot: SimSnapshot, dt: number): void {
    if (!this.rootGroup || !this.torsoPivot || !this.leftLegPivot || !this.rightLegPivot) return;

    const clampedDt = Math.max(0.001, Math.min(0.05, Number.isFinite(dt) ? dt : 0.001));
    const { player, physiology } = snapshot;
    const px = player.position.x;
    const py = player.position.y;
    const pz = player.position.z;

    let speedMs = 0;
    if (this.hasLastPos) {
      speedMs = Math.hypot(px - this.lastX, pz - this.lastZ) / clampedDt;
    } else {
      this.hasLastPos = true;
    }
    this.lastX = px;
    this.lastZ = pz;

    this.rootGroup.position.set(px, py, pz);
    this.rootGroup.rotation.set(0, player.yawRad, 0);

    const eyeH = player.eyeHeightM ?? 1.65;
    const isProne = eyeH < 0.78 || player.stance === 'prone';
    const crouchBlend = isProne ? 0 : Math.max(0, Math.min(1, (1.55 - eyeH) / 0.55));

    if (this.blender) {
      const nextBase = player.sliding
        ? 'slide'
        : isProne
        ? 'idle'
        : speedMs > 4.2
        ? 'run'
        : speedMs > 0.3
        ? 'walk'
        : 'idle';
      this.blender.setBaseAction(nextBase, nextBase === 'slide' ? 0.16 : 0.24);
      this.blender.setBaseTimeScale(
        nextBase === 'walk' ? Math.max(0.7, Math.min(1.4, speedMs / 2.6))
        : nextBase === 'run' ? Math.max(0.8, Math.min(1.5, speedMs / 5.4))
        : 1,
      );

      this.blender.setAdditiveWeight('crouch_pose', player.sliding ? 0 : crouchBlend);
      this.blender.setAdditiveWeight('prone_pose', isProne ? 1 : 0);
      this.blender.setAdditiveWeight('lean_left', Math.max(0, -(player.lean ?? 0)));
      this.blender.setAdditiveWeight('lean_right', Math.max(0, player.lean ?? 0));
      this.blender.setAdditiveWeight('fatigue_breath', Math.max(0, Math.min(1, 1 - (physiology?.stamina ?? 1))));
      this.blender.update(clampedDt, 12);
      return;
    }

    // Fallback when AnimationMixer is unavailable in minimal mocks
    if (isProne) {
      this.hipsPivot?.position.set(0, 0.22, 0.18);
      this.torsoPivot.rotation.set(-Math.PI * 0.47, 0, 0);
      this.leftLegPivot.rotation.set(0, 0, 0);
      this.rightLegPivot.rotation.set(0, 0, 0);
      return;
    }

    this.hipsPivot?.position.set(0, 0.88 - crouchBlend * 0.34, 0.12 + crouchBlend * 0.08);
    this.torsoPivot.rotation.set(-crouchBlend * 0.22, 0, 0);

    const move01 = Math.max(0, Math.min(1, speedMs / 5));
    if (move01 > 0.04) this.stridePhase += clampedDt * (3.2 + move01 * 6.8);
    else this.stridePhase *= Math.exp(-8 * clampedDt);

    const swing = Math.sin(this.stridePhase) * 0.46 * move01;
    const baseKneeBend = crouchBlend * 0.35;
    this.leftLegPivot.rotation.set(swing + baseKneeBend, 0, 0);
    this.rightLegPivot.rotation.set(-swing + baseKneeBend, 0, 0);
  }

  public dispose(): void {
    this.blender?.dispose();
    this.blender = null;
    if (this.rootGroup) {
      this.scene.remove(this.rootGroup);
      this.rootGroup = null;
    }
    for (const geometry of this.geometries) geometry?.dispose?.();
    for (const material of this.materials) material?.dispose?.();
    this.geometries = [];
    this.materials = [];
    this.hipsPivot = null;
    this.torsoPivot = null;
    this.leftLegPivot = null;
    this.rightLegPivot = null;
  }
}
