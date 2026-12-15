// ============================================================================
// LAYER 3A: CombatTraumaPostFXNodes (Phase 14 — TSL Suppression, Trauma & Lens Rain)
// Pure TSL node builder for WebGPURendererAdapter.
// ============================================================================

export interface CombatTraumaUniforms {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uSuppression: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uTrauma: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uRainLens: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uTime: any;
}

/**
 * Applies suppression tunnel-vision/desaturation, TCCC trauma heartbeat pulse,
 * and storm rain-on-lens streaks to a tone-mapped RGB TSL node.
 */
export function applyCombatTraumaNode(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  TSL: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  inputRgb: any,
  uniforms: CombatTraumaUniforms,
) {
  const {
    screenUV, float, vec2, vec3, dot, sin, cos, fract, floor, pow, mix, clamp, smoothstep,
  } = TSL;

  const uv = screenUV;
  const centered = uv.sub(vec2(0.5, 0.5));
  const radial = dot(centered, centered).sqrt();

  // Suppression: peripheral tunnel vision and partial desaturation.
  const luma = dot(inputRgb, vec3(0.2126, 0.7152, 0.0722));
  const gray = vec3(luma, luma, luma);
  const supp = clamp(uniforms.uSuppression, 0.0, 1.0);
  const desatRgb = mix(inputRgb, gray, supp.mul(0.58));
  const suppVignette = smoothstep(0.24, 0.72, radial).mul(supp).mul(0.72);
  let outRgb = desatRgb.mul(float(1.0).sub(suppVignette));

  // Trauma: double systolic/diastolic pulse and crimson peripheral tint.
  const trauma = clamp(uniforms.uTrauma, 0.0, 1.0);
  const beatPhase = fract(uniforms.uTime.mul(1.15));
  const beatA = pow(clamp(sin(beatPhase.mul(3.14159).mul(3.2)), 0.0, 1.0), 4.0);
  const beatB = pow(
    clamp(sin(clamp(beatPhase.sub(0.22), 0.0, 1.0).mul(3.14159).mul(3.6)), 0.0, 1.0),
    5.0,
  ).mul(0.65);
  const pulse = clamp(beatA.add(beatB), 0.0, 1.0);
  const edgeRing = smoothstep(0.28, 0.76, radial);
  const traumaMask = clamp(edgeRing.mul(trauma).mul(float(0.45).add(pulse.mul(0.55))), 0.0, 0.85);
  outRgb = mix(outRgb, vec3(0.42, 0.03, 0.03), traumaMask.mul(0.68));

  // Rain lens: deterministic screen-space columns with moving drop heads/trails.
  const rain = clamp(uniforms.uRainLens, 0.0, 1.0);
  const cols = uv.x.mul(26.0);
  const colId = floor(cols);
  const colU = fract(cols).sub(0.5);
  const dropSpeed = float(0.42).add(fract(sin(colId.mul(12.9898)).mul(43758.5453)).mul(0.38));
  const dropY = fract(
    uv.y.add(uniforms.uTime.mul(dropSpeed)).add(fract(cos(colId.mul(78.233)).mul(19341.12))),
  );
  const headX = float(1.0).sub(smoothstep(0.06, 0.22, colU.abs()));
  const headY = smoothstep(0.0, 0.06, dropY).mul(float(1.0).sub(smoothstep(0.06, 0.24, dropY)));
  const droplet = headX.mul(headY).mul(rain);
  outRgb = outRgb.add(vec3(0.22, 0.26, 0.30).mul(droplet));

  return outRgb;
}
