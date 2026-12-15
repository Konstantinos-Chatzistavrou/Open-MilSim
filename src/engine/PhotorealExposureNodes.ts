// ============================================================================
// LAYER 3A: PhotorealExposureNodes (Phase 18 — Photographic Grading & Exposure)
// Pure TSL node builder for WebGPURendererAdapter.
// Photographic response only: no HUD, fisheye distortion, or FOV manipulation.
// ============================================================================

export interface PhotorealExposureUniforms {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uExposureGain: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uMicroContrast: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uTime: any;
}

/**
 * Applies a restrained photographic response to a tone-mapped RGB TSL node:
 * exposure gain, highlight shoulder, muted color, micro-contrast, subtle
 * chromatic split tone, fine luminance texture, and minimal corner falloff.
 */
export function applyPhotorealExposureNode(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  TSL: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  inputRgb: any,
  uniforms: PhotorealExposureUniforms,
) {
  const {
    screenUV,
    float,
    vec2,
    vec3,
    dot,
    sin,
    fract,
    mix,
    clamp,
    smoothstep,
  } = TSL;

  const uv = screenUV;
  const centered = uv.sub(vec2(0.5, 0.5));
  const radial = dot(centered, centered).sqrt();

  // Exposure adaptation is supplied as a smoothed frame uniform.
  const exposed = inputRgb.mul(clamp(uniforms.uExposureGain, 0.55, 1.65));

  // Filmic shoulder compresses bright values without lifting the black floor.
  const shoulder = exposed.div(exposed.add(vec3(0.88, 0.88, 0.88))).mul(1.88);
  const rolled = mix(clamp(exposed, 0.0, 1.0), clamp(shoulder, 0.0, 1.0), 0.42);

  // Slightly restrained saturation, weighted with perceptual luminance.
  const luma = dot(rolled, vec3(0.2126, 0.7152, 0.0722));
  const muted = mix(rolled, vec3(luma, luma, luma), 0.18);

  // Smooth S-curve micro-contrast with bounded runtime control.
  const contrastAmt = clamp(uniforms.uMicroContrast, 0.0, 0.35);
  const sCurve = muted.mul(muted).mul(vec3(3.0, 3.0, 3.0).sub(muted.mul(2.0)));
  const contrasted = mix(muted, sCurve, contrastAmt);

  // Very restrained cool-shadow / warm-highlight photographic split tone.
  const shadowTint = vec3(0.96, 0.99, 1.03);
  const highlightTint = vec3(1.02, 1.0, 0.97);
  const splitToned = contrasted.mul(mix(shadowTint, highlightTint, smoothstep(0.15, 0.85, luma)));

  // Fine, low-amplitude luminance texture; strongest in darker regions.
  const grainSeed = dot(uv.mul(vec2(720.0, 405.0)), vec2(12.9898, 78.233))
    .add(uniforms.uTime.mul(41.3));
  const grain = fract(sin(grainSeed).mul(43758.5453)).sub(0.5);
  const shadowGrain = float(1.0).sub(clamp(luma, 0.0, 1.0)).mul(0.5).add(0.5);
  const textured = clamp(
    splitToned.add(vec3(grain, grain, grain).mul(0.018).mul(shadowGrain)),
    0.0,
    1.0,
  );

  // Minimal natural lens falloff only; no geometric distortion or mask.
  const lensFalloff = smoothstep(0.42, 0.85, radial).mul(0.08);
  return clamp(textured.mul(float(1.0).sub(lensFalloff)), 0.0, 1.0);
}
