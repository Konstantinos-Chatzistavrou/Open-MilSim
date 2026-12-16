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

  // Filmic shoulder with crisp deep black toe (kills washed-out milky shadows)
  const toe = clamp(exposed.sub(vec3(0.015, 0.015, 0.015)).mul(1.035), 0.0, 4.0);
  const shoulder = toe.div(toe.add(vec3(0.78, 0.78, 0.78))).mul(1.78);
  const rolled = mix(clamp(toe, 0.0, 1.0), clamp(shoulder, 0.0, 1.0), 0.52);

  // Gritty tactical color response (Battlefield / Arma Reforger film stock)
  const luma = dot(rolled, vec3(0.2126, 0.7152, 0.0722));
  const muted = mix(rolled, vec3(luma, luma, luma), 0.14);

  // Smooth S-curve micro-contrast with bounded runtime control.
  const contrastAmt = clamp(uniforms.uMicroContrast.add(0.08), 0.0, 0.42);
  const sCurve = muted.mul(muted).mul(vec3(3.0, 3.0, 3.0).sub(muted.mul(2.0)));
  const contrasted = mix(muted, sCurve, contrastAmt);

  // Cinematic cool-slate shadow / warm-sunlit highlight photographic split tone.
  const shadowTint = vec3(0.92, 0.97, 1.05);
  const highlightTint = vec3(1.05, 1.01, 0.94);
  const splitToned = contrasted.mul(mix(shadowTint, highlightTint, smoothstep(0.12, 0.82, luma)));

  // Fine, low-amplitude film/sensor grain; strongest in darker regions.
  const grainSeed = dot(uv.mul(vec2(720.0, 405.0)), vec2(12.9898, 78.233))
    .add(uniforms.uTime.mul(41.3));
  const grain = fract(sin(grainSeed).mul(43758.5453)).sub(0.5);
  const shadowGrain = float(1.0).sub(clamp(luma, 0.0, 1.0)).mul(0.5).add(0.5);
  const textured = clamp(
    splitToned.add(vec3(grain, grain, grain).mul(0.022).mul(shadowGrain)),
    0.0,
    1.0,
  );

  // Natural optical lens corner falloff
  const lensFalloff = smoothstep(0.38, 0.86, radial).mul(0.14);
  return clamp(textured.mul(float(1.0).sub(lensFalloff)), 0.0, 1.0);
}
