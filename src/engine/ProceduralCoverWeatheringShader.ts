// ============================================================================
// LAYER 3A: ProceduralCoverWeatheringShader (Phase 20 — TSL Cover Weathering)
// World-space procedural concrete & weathered steel node materials for
// barriers, bunkers, walls, and range targets (zero external textures).
// ============================================================================

import type { SimSnapshot } from '../core/types';

export interface WeatheredMaterialHandle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  concreteMat: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  steelMat: any;
  update: (snapshot: SimSnapshot) => void;
  dispose: () => void;
}

export async function createWeatheredCoverMaterials(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
): Promise<WeatheredMaterialHandle | null> {
  if (!THREE?.MeshStandardNodeMaterial) return null;

  try {
    const TSL = await import('three/tsl');
    const { positionWorld, normalWorld, uniform, float, vec3, sin, cos, abs, mix, clamp, smoothstep } = TSL;

    const uWetness = uniform(0.0);
    const uRain01 = uniform(0.0);
    const wp = positionWorld;
    const nw = normalWorld;

    const macroNoise = sin(wp.x.mul(0.85).add(wp.z.mul(0.72)))
      .mul(cos(wp.y.mul(1.15).sub(wp.x.mul(0.45))))
      .mul(0.5).add(0.5);
    const medNoise = sin(wp.x.mul(3.4).sub(wp.z.mul(2.9)).add(wp.y.mul(2.1)))
      .mul(0.5).add(0.5);
    const microGrain = sin(wp.x.mul(19).add(wp.y.mul(23)).sub(wp.z.mul(17)))
      .mul(0.5).add(0.5);

    const streakWave = sin(wp.x.mul(7.5).add(wp.z.mul(7.5)).add(macroNoise.mul(2.8)))
      .mul(0.5).add(0.5);
    const isVertical = float(1).sub(smoothstep(0.45, 0.85, abs(nw.y)));
    const rainStreaks = smoothstep(0.55, 0.92, streakWave).mul(isVertical);
    const groundDamp = float(1).sub(smoothstep(0, 0.75, wp.y.max(0)));

    const dryConcrete = vec3(0.50, 0.49, 0.46);
    const grimeConcrete = vec3(0.28, 0.27, 0.24);
    const blotchMix = clamp(macroNoise.mul(0.45).add(medNoise.mul(0.25)).add(microGrain.mul(0.12)), 0, 1);

    let concreteCol: any = mix(grimeConcrete, dryConcrete, blotchMix);
    concreteCol = concreteCol.mul(float(1).sub(rainStreaks.mul(0.22)));
    concreteCol = concreteCol.mul(float(1).sub(groundDamp.mul(0.28)));
    const topEdgeBleach = smoothstep(0.82, 0.98, nw.y).mul(0.08);
    concreteCol = mix(concreteCol, vec3(0.66, 0.65, 0.61), topEdgeBleach);
    const wetDarken = float(1).sub(uWetness.mul(0.36)).sub(rainStreaks.mul(uRain01).mul(0.14));
    concreteCol = concreteCol.mul(clamp(wetDarken, 0.42, 1));

    const baseRough = clamp(float(0.92).sub(medNoise.mul(0.12)).sub(microGrain.mul(0.06)), 0.72, 0.96);
    const wetRoughDrop = uWetness.mul(0.48).add(rainStreaks.mul(uRain01).mul(0.22));
    const concreteRough = clamp(baseRough.sub(wetRoughDrop), 0.16, 0.96);

    const concreteMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0.02 });
    concreteMat.colorNode = concreteCol;
    concreteMat.roughnessNode = concreteRough;

    const rustMask = smoothstep(0.58, 0.88, macroNoise.mul(0.65).add(medNoise.mul(0.35)));
    const steelBase = vec3(0.30, 0.32, 0.34);
    const rustCol = vec3(0.36, 0.21, 0.14);
    let steelCol: any = mix(steelBase, rustCol, rustMask.mul(0.55));
    steelCol = steelCol.mul(float(1).sub(uWetness.mul(0.2)));
    const steelRough = clamp(mix(float(0.42), float(0.84), rustMask).sub(uWetness.mul(0.26)), 0.14, 0.92);
    const steelMetal = clamp(float(0.82).sub(rustMask.mul(0.52)), 0.18, 0.88);

    const steelMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.48, metalness: 0.78 });
    steelMat.colorNode = steelCol;
    steelMat.roughnessNode = steelRough;
    steelMat.metalnessNode = steelMetal;

    const update = (snapshot: SimSnapshot) => {
      uWetness.value = Math.max(0, Math.min(1, snapshot.weather.wetness01));
      uRain01.value = Math.max(0, Math.min(1, snapshot.weather.rainMmPerHr / 14));
    };
    const dispose = () => {
      concreteMat.dispose?.();
      steelMat.dispose?.();
    };

    return { concreteMat, steelMat, update, dispose };
  } catch {
    return null;
  }
}
