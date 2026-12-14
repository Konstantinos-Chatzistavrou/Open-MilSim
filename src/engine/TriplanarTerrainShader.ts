// ============================================================================
// LAYER 3A: TriplanarTerrainShader (Phase 5 — TSL World-Space Terrain + Puddles)
// Standalone WebGPU r187 node material factory for ProvingGroundScene.
// Blends world-space terrain detail, slope rock, reflective puddles and ice.
// ============================================================================

import type { SimSnapshot } from '../core/types';

export interface TriplanarTerrainHandle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  material: any;
  update: (snapshot: SimSnapshot, dt: number) => void;
  dispose: () => void;
}

export interface TriplanarTerrainPalette {
  grassHex?: number;
  soilHex?: number;
  rockHex?: number;
  roadHex?: number;
}

export async function createTriplanarTerrainMaterial(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
  palette: TriplanarTerrainPalette = {},
): Promise<TriplanarTerrainHandle | null> {
  if (!THREE?.MeshStandardNodeMaterial) return null;

  try {
    const TSL = await import('three/tsl');
    const {
      positionWorld, normalWorld, uniform, float, vec3, sin, cos, abs,
      mix, clamp, smoothstep,
    } = TSL;

    const uTime = uniform(0);
    const uWetness = uniform(0);
    const uPuddleDepth = uniform(0);
    const uRainRate = uniform(0);
    const uIce = uniform(0);

    const cGrass = new THREE.Color(palette.grassHex ?? 0x4b5c37);
    const cSoil = new THREE.Color(palette.soilHex ?? 0x524535);
    const cRock = new THREE.Color(palette.rockHex ?? 0x615f59);
    const cRoad = new THREE.Color(palette.roadHex ?? 0x3b3d3e);

    const grassCol = vec3(cGrass.r, cGrass.g, cGrass.b);
    const soilCol = vec3(cSoil.r, cSoil.g, cSoil.b);
    const rockCol = vec3(cRock.r, cRock.g, cRock.b);
    const roadCol = vec3(cRoad.r, cRoad.g, cRoad.b);
    const wp = positionWorld;
    const wn = normalWorld;

    const macroA = sin(wp.x.mul(0.055)).mul(cos(wp.z.mul(0.048)));
    const macroB = sin(wp.x.mul(0.13).add(wp.z.mul(0.11))).mul(0.5);
    const macroNoise = clamp(macroA.add(macroB).mul(0.35).add(0.5), 0.0, 1.0);

    const detailXZ = sin(wp.x.mul(3.7)).mul(cos(wp.z.mul(3.9)))
      .add(sin(wp.x.mul(9.2).sub(wp.z.mul(8.6))).mul(0.5));
    const detailXY = sin(wp.x.mul(4.1)).mul(cos(wp.y.mul(5.3)));
    const detailZY = sin(wp.z.mul(4.1)).mul(cos(wp.y.mul(5.3)));
    const blendY = clamp(abs(wn.y), 0.0, 1.0);
    const blendX = clamp(abs(wn.x), 0.0, 1.0);
    const microGrain = detailXZ.mul(blendY)
      .add(detailXY.mul(float(1.0).sub(blendY)).mul(float(1.0).sub(blendX)))
      .add(detailZY.mul(blendX))
      .mul(0.09);

    const rockMask = float(1.0).sub(smoothstep(0.72, 0.89, wn.y));
    const inRoadX = float(1.0).sub(smoothstep(21.0, 25.0, abs(wp.x)));
    const inRoadZ = smoothstep(-825.0, -815.0, wp.z)
      .mul(float(1.0).sub(smoothstep(-16.0, -10.0, wp.z)));
    const roadMask = clamp(inRoadX.mul(inRoadZ), 0.0, 1.0);

    const groundCol = mix(soilCol, grassCol, macroNoise);
    const slopeCol = mix(groundCol, rockCol, rockMask);
    const baseAlbedo = mix(slopeCol, roadCol, roadMask.mul(0.72)).add(vec3(microGrain));

    const flatness = smoothstep(0.92, 0.99, wn.y);
    const puddleNoise = sin(wp.x.mul(0.24)).mul(cos(wp.z.mul(0.21)))
      .add(sin(wp.x.mul(0.53).add(wp.z.mul(0.47))).mul(0.45))
      .mul(0.5).add(0.5);
    const puddleThreshold = float(0.86).sub(clamp(uPuddleDepth.mul(0.28), 0.0, 0.58));
    const puddleMask = smoothstep(
      puddleThreshold, puddleThreshold.add(0.12), puddleNoise,
    ).mul(flatness).mul(smoothstep(0.05, 0.35, uPuddleDepth));

    const rippleWave = sin(
      wp.x.mul(14.0).add(wp.z.mul(11.0)).sub(uTime.mul(9.5)),
    ).mul(0.5).add(0.5);
    const rainRipple = rippleWave.mul(clamp(uRainRate.mul(0.08), 0.0, 1.0)).mul(puddleMask);

    const wetDarken = float(1.0).sub(uWetness.mul(0.26)).sub(puddleMask.mul(0.24));
    const iceTint = vec3(0.72, 0.82, 0.9);
    const finalColor = mix(baseAlbedo.mul(wetDarken), iceTint, uIce.mul(0.35));

    const dryRough = mix(mix(float(0.9), float(0.82), rockMask), float(0.74), roadMask);
    const wetRough = mix(dryRough, float(0.32), uWetness);
    const puddleRough = mix(wetRough, float(0.05).add(rainRipple.mul(0.08)), puddleMask);
    const finalRoughness = mix(puddleRough, float(0.1), uIce);
    const finalMetalness = clamp(puddleMask.mul(0.14).add(uIce.mul(0.12)), 0.0, 0.25);

    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0.02 });
    material.colorNode = finalColor;
    material.roughnessNode = finalRoughness;
    material.metalnessNode = finalMetalness;

    let elapsedS = 0;
    const update = (snapshot: SimSnapshot, dt: number) => {
      elapsedS += Math.max(0, dt);
      uTime.value = elapsedS;
      uWetness.value = snapshot.weather.wetness01;
      // Weather reports standing water in millimetres; map ~0–4 mm to 0–1 for shader thresholds.
      uPuddleDepth.value = Math.min(1, Math.max(0, snapshot.weather.puddleDepthMm / 4));
      uRainRate.value = snapshot.weather.rainMmPerHr;
      uIce.value = snapshot.weather.ice01;
    };
    const dispose = () => material.dispose?.();
    return { material, update, dispose };
  } catch {
    return null;
  }
}
