// ============================================================================
// LAYER 3A: WebGPURendererAdapter (Three.js r187 WebGPU + WebGL2 Fallback)
// Client-only module. Completely decoupled from Layer 1 Data & Layer 2 Core.
// ============================================================================

import type * as ThreeTypes from 'three';

export type GraphicsQuality = 'LOW' | 'MEDIUM' | 'HIGH';

export interface RendererHandle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  renderer: any;
  isWebGPU: boolean;
  backendLabel: string;
  setQuality: (q: GraphicsQuality) => void;
  resize: (width: number, height: number) => void;
  render: (scene: ThreeTypes.Scene, camera: ThreeTypes.Camera) => void;
  dispose: () => void;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms)),
  ]);
}

export async function createWebGPURenderer(
  canvas: HTMLCanvasElement,
  initialQuality: GraphicsQuality = 'MEDIUM',
): Promise<RendererHandle> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let THREE: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let renderer: any = null;
  let isWebGPU = false;
  let backendLabel = 'WEBGL2 (r187)';

  const hasNavigatorGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;

  // 1. Primary path: Three.js r187 WebGPURenderer (only attempt native WebGPU when navigator.gpu exists)
  try {
    THREE = await withTimeout(import('three/webgpu'), 5000);
    const webgpuRenderer = new THREE.WebGPURenderer({
      canvas,
      forceWebGL: !hasNavigatorGpu,
      antialias: initialQuality !== 'LOW',
      powerPreference: 'high-performance',
    });
    await withTimeout(webgpuRenderer.init(), 5000);
    renderer = webgpuRenderer;
    isWebGPU = Boolean(webgpuRenderer.backend?.isWebGPUBackend);
    backendLabel = isWebGPU ? 'WEBGPU (r187)' : 'WEBGL2 via WebGPURenderer (r187)';
  } catch {
    // 2. Fallback path: WebGPURenderer forced to WebGL2
    try {
      if (!THREE) THREE = await withTimeout(import('three/webgpu'), 5000);
      const glRenderer = new THREE.WebGPURenderer({
        canvas,
        forceWebGL: true,
        antialias: initialQuality !== 'LOW',
      });
      await withTimeout(glRenderer.init(), 5000);
      renderer = glRenderer;
      isWebGPU = false;
      backendLabel = 'WEBGL2 Fallback (r187)';
    } catch {
      // 3. Final fallback: Classic Three.js WebGLRenderer
      THREE = await import('three');
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: initialQuality !== 'LOW',
        powerPreference: 'high-performance',
      });
      isWebGPU = false;
      backendLabel = 'WEBGL2 Classic (r187)';
    }
  }

  if (renderer.toneMapping !== undefined && THREE.ACESFilmicToneMapping !== undefined) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
  }

  const setQuality = (q: GraphicsQuality) => {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const cap = q === 'LOW' ? 1.0 : q === 'MEDIUM' ? 1.4 : 1.85;
    renderer.setPixelRatio(Math.min(dpr, cap));
    if (renderer.shadowMap) {
      renderer.shadowMap.enabled = q === 'HIGH';
      if (THREE.PCFShadowMap !== undefined) {
        renderer.shadowMap.type = THREE.PCFShadowMap;
      }
    }
  };

  setQuality(initialQuality);

  const resize = (width: number, height: number) => {
    if (width <= 0 || height <= 0) return;
    renderer.setSize(width, height, false);
  };

  const render = (scene: ThreeTypes.Scene, camera: ThreeTypes.Camera) => {
    renderer.render(scene, camera);
  };

  const dispose = () => {
    try {
      renderer.dispose?.();
    } catch {
      // Ignore cleanup errors on already-lost GPU contexts
    }
  };

  return {
    THREE,
    renderer,
    isWebGPU,
    backendLabel,
    setQuality,
    resize,
    render,
    dispose,
  };
}
