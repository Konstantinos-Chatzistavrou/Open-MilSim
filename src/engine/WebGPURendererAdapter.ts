// ============================================================================
// LAYER 3A: WebGPURendererAdapter (Three.js r187 WebGPU + guarded TSL pipeline)
// Client-only module. Classic WebGL2 remains the final compatibility fallback.
// ============================================================================
import type * as ThreeTypes from 'three';
import { applyTacticalVisionNode, visionModeToIndex, type TacticalVisionMode } from './TacticalVisionNodes';
import { applyCombatTraumaNode } from './CombatTraumaPostFXNodes';
import { applyPhotorealExposureNode } from './PhotorealExposureNodes';

export type GraphicsQuality = 'LOW' | 'MEDIUM' | 'HIGH';
export interface PostFXFrameParams {
  exposure?: number;
  exposureGain?: number;
  microContrast?: number;
  vignetteStrength?: number;
  bloomStrength?: number;
  aoIntensity?: number;
  wetness01?: number;
  suppression01?: number;
  trauma01?: number;
  rainLens01?: number;
  visionMode?: TacticalVisionMode;
}
export interface RendererHandle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  renderer: any;
  isWebGPU: boolean;
  backendLabel: string;
  setQuality: (q: GraphicsQuality) => void;
  setPostFX: (params: PostFXFrameParams) => void;
  precompile: (scene: ThreeTypes.Scene, camera: ThreeTypes.Camera) => Promise<void>;
  bakeEnvironment: (envScene: ThreeTypes.Scene) => ThreeTypes.Texture | null;
  resize: (width: number, height: number) => void;
  render: (scene: ThreeTypes.Scene, camera: ThreeTypes.Camera) => void;
  dispose: () => void;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function createWebGPURenderer(
  canvas: HTMLCanvasElement,
  initialQuality: GraphicsQuality = 'MEDIUM',
): Promise<RendererHandle> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let THREE: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let TSL: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let bloomFn: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let aoFn: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let renderer: any = null;
  let isWebGPU = false;
  let nodeRenderer = false;
  let backendLabel = 'WEBGL2 (r187)';
  let quality = initialQuality;

  const hasNavigatorGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
  try {
    THREE = await withTimeout(import('three/webgpu'), 5000);
    const candidate = new THREE.WebGPURenderer({
      canvas, forceWebGL: !hasNavigatorGpu, antialias: initialQuality !== 'LOW',
      powerPreference: 'high-performance',
    });
    await withTimeout(candidate.init(), 7000);
    renderer = candidate;
    nodeRenderer = true;
    isWebGPU = Boolean(candidate.backend?.isWebGPUBackend);
    backendLabel = isWebGPU ? 'WEBGPU r187' : 'WEBGL2 Node r187';
  } catch {
    try {
      if (!THREE) THREE = await withTimeout(import('three/webgpu'), 5000);
      const candidate = new THREE.WebGPURenderer({ canvas, forceWebGL: true, antialias: initialQuality !== 'LOW' });
      await withTimeout(candidate.init(), 7000);
      renderer = candidate;
      nodeRenderer = true;
      backendLabel = 'WEBGL2 Node Fallback r187';
    } catch {
      THREE = await import('three');
      renderer = new THREE.WebGLRenderer({ canvas, antialias: initialQuality !== 'LOW', powerPreference: 'high-performance' });
      backendLabel = 'WEBGL2 Classic r187';
    }
  }

  // Optional TSL modules are dynamically loaded so older declaration packages
  // cannot make the application fail at compile time. Any runtime/API mismatch
  // leaves the renderer on its stable forward-rendering path.
  if (nodeRenderer) {
    try {
      const [tsl, bloom, gtao] = await Promise.all([
        import('three/tsl'),
                import('three/addons/tsl/display/BloomNode.js'),
                import('three/addons/tsl/display/GTAONode.js'),
      ]);
      TSL = tsl;
      bloomFn = bloom.bloom;
      aoFn = gtao.ao;
    } catch {
      TSL = null;
    }
  }

  if (renderer.toneMapping !== undefined) {
    renderer.toneMapping = THREE.AgXToneMapping ?? THREE.ACESFilmicToneMapping ?? renderer.toneMapping;
    renderer.toneMappingExposure = 1.02;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pipeline: any = null;
  let boundScene: ThreeTypes.Scene | null = null;
  let boundCamera: ThreeTypes.Camera | null = null;
  let pipelineQuality: GraphicsQuality | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let vignetteUniform: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let aoUniform: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let bloomNode: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pmrem: any = null;
  const fx: { exposure: number; exposureGain: number; microContrast: number; vignette: number; bloom: number; ao: number; wetness: number; suppression: number; trauma: number; rainLens: number; visionMode: TacticalVisionMode } = {
    exposure: 1.06, exposureGain: 1.02, microContrast: 0.28, vignette: 0.28, bloom: 0.28, ao: 0.95, wetness: 0, suppression: 0, trauma: 0, rainLens: 0, visionMode: 'normal',
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let visionModeUniform: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let visionTimeUniform: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let suppressionUniform: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let traumaUniform: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let rainLensUniform: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let traumaTimeUniform: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let exposureGainUniform: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let microContrastUniform: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let photoTimeUniform: any = null;

  const buildPipeline = (scene: ThreeTypes.Scene, camera: ThreeTypes.Camera) => {
    pipeline = null;
    bloomNode = null;
    vignetteUniform = null;
    aoUniform = null;
    visionModeUniform = null;
    visionTimeUniform = null;
    suppressionUniform = null;
    traumaUniform = null;
    rainLensUniform = null;
    traumaTimeUniform = null;
    exposureGainUniform = null;
    microContrastUniform = null;
    photoTimeUniform = null;
    boundScene = scene;
    boundCamera = camera;
    pipelineQuality = quality;
    if (!nodeRenderer || !TSL) return;

    try {
      const { pass, mrt, output, emissive, uniform, screenUV, vec2, dot, float, smoothstep, clamp, mix, renderOutput } = TSL;
      const Ctor = THREE.RenderPipeline ?? THREE.PostProcessing;
      if (!Ctor || typeof pass !== 'function' || typeof mrt !== 'function') return;
      const post = new Ctor(renderer);
      const scenePass = pass(scene, camera);
      // Full MRT GTAO runs on HIGH at 0.4x resolution; MEDIUM stays blazing fast for locked 60 FPS
      const useAO = quality === 'HIGH' && typeof aoFn === 'function' && typeof TSL.normalView !== 'undefined';
      scenePass.setMRT(useAO ? mrt({ output, normal: TSL.normalView, emissive }) : mrt({ output, emissive }));
      let color = scenePass.getTextureNode('output');

      if (useAO) {
        const aoPass = aoFn(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), camera);
        if (aoPass?.getTextureNode) {
          if (aoPass.resolutionScale !== undefined) aoPass.resolutionScale = 0.4;
          if (aoPass.radius) aoPass.radius.value = 0.68;
          if (aoPass.scale) aoPass.scale.value = 1.45;
          aoUniform = uniform(fx.ao);
          color = color.mul(mix(float(1), aoPass.getTextureNode().r, aoUniform));
        }
      }

      if (quality !== 'LOW' && typeof bloomFn === 'function') {
        bloomNode = bloomFn(scenePass.getTextureNode('emissive'), fx.bloom, 0.42, 0.08);
        if (bloomNode) color = color.add(bloomNode);
      }

      visionModeUniform = uniform(visionModeToIndex(fx.visionMode));
      visionTimeUniform = uniform(0);
      suppressionUniform = uniform(fx.suppression);
      traumaUniform = uniform(fx.trauma);
      rainLensUniform = uniform(fx.rainLens);
      traumaTimeUniform = uniform(0);
      exposureGainUniform = uniform(fx.exposureGain);
      microContrastUniform = uniform(fx.microContrast);
      photoTimeUniform = uniform(0);
      vignetteUniform = uniform(fx.vignette);
      const uv = screenUV.sub(vec2(0.5, 0.5));
      const radius = dot(uv, uv).sqrt();
      const mask = float(1).sub(smoothstep(0.38, 0.92, radius).mul(vignetteUniform));
      const display = renderOutput(color);
      const graded = clamp(display.rgb.sub(0.5).mul(uniform(1.05)).add(0.5), 0, 1).mul(mask);
      post.outputColorTransform = false;
      const gradedRgb = applyPhotorealExposureNode(TSL, graded, {
        uExposureGain: exposureGainUniform,
        uMicroContrast: microContrastUniform,
        uTime: photoTimeUniform,
      });
      const traumaGraded = applyCombatTraumaNode(TSL, gradedRgb, {
        uSuppression: suppressionUniform,
        uTrauma: traumaUniform,
        uRainLens: rainLensUniform,
        uTime: traumaTimeUniform,
      });
      const visionGraded = applyTacticalVisionNode(TSL, traumaGraded, visionModeUniform, visionTimeUniform);
      post.outputNode = TSL.vec4(visionGraded, display.a);
      pipeline = post;
    } catch {
      // Driver or addon incompatibility: direct renderer.render remains available.
      pipeline = null;
    }
  };

  const setQuality = (next: GraphicsQuality) => {
    quality = next;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    // Cap pixel ratio smartly (Retina 2x DPR = 4x fragment cost); keeps 60 FPS locked while crisp
    const maxDpr = next === 'LOW' ? 0.85 : next === 'MEDIUM' ? 1.0 : 1.25;
    renderer.setPixelRatio(Math.min(dpr, maxDpr));
    if (renderer.shadowMap) {
      renderer.shadowMap.enabled = next !== 'LOW';
      if (THREE.PCFShadowMap !== undefined) renderer.shadowMap.type = THREE.PCFShadowMap;
      else if (THREE.PCFSoftShadowMap !== undefined) renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    if (boundScene && boundCamera && pipelineQuality !== next) buildPipeline(boundScene, boundCamera);
  };

  const setPostFX = (params: PostFXFrameParams) => {
    if (params.exposureGain !== undefined) {
      fx.exposureGain = Math.max(0.55, Math.min(1.65, params.exposureGain));
      if (exposureGainUniform) exposureGainUniform.value = fx.exposureGain;
    }
    if (params.microContrast !== undefined) {
      fx.microContrast = Math.max(0, Math.min(0.35, params.microContrast));
      if (microContrastUniform) microContrastUniform.value = fx.microContrast;
    }
    if (params.exposure !== undefined) {
      fx.exposure = params.exposure;
      if (renderer.toneMappingExposure !== undefined) renderer.toneMappingExposure = params.exposure;
    }
    if (params.vignetteStrength !== undefined) {
      fx.vignette = params.vignetteStrength;
      if (vignetteUniform) vignetteUniform.value = params.vignetteStrength;
    }
    if (params.bloomStrength !== undefined) {
      fx.bloom = params.bloomStrength;
      if (bloomNode?.strength) bloomNode.strength.value = params.bloomStrength;
    }
    if (params.aoIntensity !== undefined) {
      fx.ao = params.aoIntensity;
      if (aoUniform) aoUniform.value = params.aoIntensity;
    }
    if (params.wetness01 !== undefined) fx.wetness = params.wetness01;
    if (params.suppression01 !== undefined) {
      fx.suppression = params.suppression01;
      if (suppressionUniform) suppressionUniform.value = params.suppression01;
    }
    if (params.trauma01 !== undefined) {
      fx.trauma = params.trauma01;
      if (traumaUniform) traumaUniform.value = params.trauma01;
    }
    if (params.rainLens01 !== undefined) {
      fx.rainLens = params.rainLens01;
      if (rainLensUniform) rainLensUniform.value = params.rainLens01;
    }
    if (params.visionMode !== undefined) {
      fx.visionMode = params.visionMode;
      if (visionModeUniform) visionModeUniform.value = visionModeToIndex(params.visionMode);
    }
  };

  const precompile = async (scene: ThreeTypes.Scene, camera: ThreeTypes.Camera) => {
    if (typeof renderer.compileAsync === 'function') {
      try { await withTimeout(renderer.compileAsync(scene, camera), 6000); } catch { /* non-fatal shader warm-up */ }
    }
  };

  const bakeEnvironment = (envScene: ThreeTypes.Scene): ThreeTypes.Texture | null => {
    if (!THREE.PMREMGenerator) return null;
    try {
      if (!pmrem) pmrem = new THREE.PMREMGenerator(renderer);
      const target = pmrem.fromScene(envScene, 0.04);
      return target?.texture ?? null;
    } catch {
      return null;
    }
  };

  setQuality(initialQuality);
  const resize = (width: number, height: number) => {
    if (width > 0 && height > 0) renderer.setSize(width, height, false);
  };
  const render = (scene: ThreeTypes.Scene, camera: ThreeTypes.Camera) => {
    if (scene !== boundScene || camera !== boundCamera || pipelineQuality !== quality) buildPipeline(scene, camera);
    if (visionModeUniform && visionModeUniform.value > 0.5 && visionTimeUniform) visionTimeUniform.value += 0.016;
    if (photoTimeUniform) photoTimeUniform.value += 0.016;
    if ((traumaUniform?.value > 0.01 || rainLensUniform?.value > 0.01) && traumaTimeUniform) traumaTimeUniform.value += 0.016;
    if (pipeline) {
      try { pipeline.render(); return; } catch { pipeline = null; }
    }
    renderer.render(scene, camera);
  };
  const dispose = () => {
    try { pmrem?.dispose?.(); pipeline = null; renderer.dispose?.(); } catch { /* lost GPU context */ }
  };

  return { THREE, renderer, isWebGPU, backendLabel, setQuality, setPostFX, precompile, bakeEnvironment, resize, render, dispose };
}
