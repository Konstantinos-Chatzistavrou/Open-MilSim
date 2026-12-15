// ============================================================================
// LAYER 3A: TacticalVisionNodes (Phase 9 — TSL NVG & FLIR Post-Processing)
// Pure TSL node builder for WebGPURendererAdapter.
// Modes: 0 = normal, 1 = nvg_wp, 2 = nvg_gp, 3 = thermal_wh.
// ============================================================================

export type TacticalVisionMode = 'normal' | 'nvg_wp' | 'nvg_gp' | 'thermal_wh';

export const VISION_MODE_ORDER: readonly TacticalVisionMode[] = [
  'normal',
  'nvg_wp',
  'nvg_gp',
  'thermal_wh',
];

export function visionModeToIndex(mode: TacticalVisionMode): number {
  switch (mode) {
    case 'nvg_wp':
      return 1;
    case 'nvg_gp':
      return 2;
    case 'thermal_wh':
      return 3;
    default:
      return 0;
  }
}

export function nextVisionMode(current: TacticalVisionMode): TacticalVisionMode {
  const idx = VISION_MODE_ORDER.indexOf(current);
  return VISION_MODE_ORDER[(idx + 1) % VISION_MODE_ORDER.length];
}

export function visionModeLabel(mode: TacticalVisionMode): string {
  switch (mode) {
    case 'nvg_wp':
      return 'NVG // WHITE PHOSPHOR';
    case 'nvg_gp':
      return 'NVG // GEN-3 GREEN';
    case 'thermal_wh':
      return 'FLIR // WHITE-HOT';
    default:
      return 'OPTICS // DAY';
  }
}

/**
 * Wraps a tone-mapped RGB/RGBA TSL node with zero-branch mode blending for
 * White Phosphor NVG, Green Phosphor NVG, and FLIR White-Hot Thermal.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyTacticalVisionNode(TSL: any, inputRgb: any, uModeIndex: any, uTime: any) {
  const {
    screenUV,
    float,
    vec2,
    vec3,
    dot,
    sin,
    fract,
    pow,
    mix,
    clamp,
    smoothstep,
    abs,
  } = TSL;

  const uv = screenUV;
  const centered = uv.sub(vec2(0.5, 0.5));
  const radial = dot(centered, centered).sqrt();

  // Perceptual luminance
  const luma = dot(inputRgb, vec3(0.2126, 0.7152, 0.0722));

  // Animated high-frequency phosphor scintillation grain
  const grainSeed = dot(uv.mul(vec2(480.0, 270.0)), vec2(12.9898, 78.233)).add(uTime.mul(43.7));
  const grain = fract(sin(grainSeed).mul(43758.5453)).sub(0.5);

  // Image intensification curve (lifts darks strongly, compresses brights)
  const nvgGain = clamp(pow(clamp(luma.mul(2.85).add(0.04), 0.0, 1.0), 0.72).add(grain.mul(0.095)), 0.0, 1.0);
  // Circular NVG tube vignette (ascending smoothstep edges only)
  const tubeMask = float(1.0).sub(smoothstep(0.36, 0.56, radial));

  // Mode 1: White Phosphor (cyan-white)
  const wpCol = vec3(0.76, 0.94, 1.0).mul(nvgGain).mul(tubeMask);

  // Mode 2: Gen-3 Green Phosphor (P43)
  const gpCol = vec3(0.22, 1.0, 0.34).mul(nvgGain).mul(tubeMask);

  // Mode 3: FLIR White-Hot Thermal with subtle microbolometer scanlines
  const scanline = sin(uv.y.mul(540.0)).mul(0.025);
  const thermalContrast = clamp(luma.sub(0.22).mul(1.85).add(0.25).add(grain.mul(0.035)).add(scanline), 0.0, 1.0);
  const hotHighlight = smoothstep(0.68, 0.92, luma);
  const thermalBase = vec3(thermalContrast.mul(0.90), thermalContrast.mul(0.92), thermalContrast.mul(0.94));
  const flirCol = clamp(thermalBase.add(vec3(1.0, 1.0, 1.0).mul(hotHighlight.mul(0.12))), 0.0, 1.0)
    .mul(float(1.0).sub(smoothstep(0.45, 0.78, radial).mul(0.35)));

  // Smooth selector masks avoid dynamic branching in WGSL/GLSL.
  const isWp = float(1.0).sub(smoothstep(0.25, 0.75, abs(uModeIndex.sub(1.0))));
  const isGp = float(1.0).sub(smoothstep(0.25, 0.75, abs(uModeIndex.sub(2.0))));
  const isFlir = float(1.0).sub(smoothstep(0.25, 0.75, abs(uModeIndex.sub(3.0))));

  let outRgb = mix(inputRgb, wpCol, isWp);
  outRgb = mix(outRgb, gpCol, isGp);
  outRgb = mix(outRgb, flirCol, isFlir);

  return outRgb;
}
