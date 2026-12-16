// ============================================================================
// LAYER 3A: ProceduralCoverWeatheringShader (Photogrammetry Concrete & Steel)
// World-space TSL weathered concrete & rusted steel node materials backed by
// real Poly Haven CC0 brushed_concrete & rusty_metal_02 PBR maps + dynamic
// rain streaks, ground damp AO, and wetness roughness response.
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
    const {
      positionWorld,
      normalWorld,
      uniform,
      float,
      vec2,
      vec3,
      sin,
      cos,
      abs,
      mix,
      clamp,
      smoothstep,
      texture,
    } = TSL;

    const loadedTextures: Array<{ dispose?: () => void }> = [];
    const loadTex = (url: string, isColor: boolean) => {
      if (typeof window === 'undefined' || !THREE.TextureLoader) return null;
      const tex = new THREE.TextureLoader().load(url);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 8;
      if (isColor && THREE.SRGBColorSpace !== undefined) tex.colorSpace = THREE.SRGBColorSpace;
      loadedTextures.push(tex);
      return tex;
    };

    const concDiff = loadTex('/textures/pbr/brushed_concrete_diff.jpg', true);
    const concNor = loadTex('/textures/pbr/brushed_concrete_nor.jpg', false);
    const concRough = loadTex('/textures/pbr/brushed_concrete_rough.jpg', false);
    const steelDiff = loadTex('/textures/pbr/rusty_metal_02_diff.jpg', true);
    const steelNor = loadTex('/textures/pbr/rusty_metal_02_nor.jpg', false);
    const steelRoughTex = loadTex('/textures/pbr/rusty_metal_02_rough.jpg', false);

    const uWetness = uniform(0.0);
    const uRain01 = uniform(0.0);
    const wp = positionWorld;
    const nw = normalWorld;

    // World-space triplanar-ish UV for concrete pads, pillars & cover walls
    const isTop = smoothstep(0.55, 0.85, abs(nw.y));
    const uvHoriz = vec2(wp.x.mul(0.32), wp.z.mul(0.32));
    const uvVert = vec2(wp.x.add(wp.z).mul(0.36), wp.y.mul(0.36));
    const concUv = mix(uvVert, uvHoriz, isTop);

    const macroNoise = sin(wp.x.mul(0.65).add(wp.z.mul(0.52)))
      .mul(cos(wp.y.mul(0.95).sub(wp.x.mul(0.35))))
      .mul(0.5)
      .add(0.5);
    const streakWave = sin(wp.x.mul(5.5).add(wp.z.mul(5.5)).add(macroNoise.mul(2.4)))
      .mul(0.5)
      .add(0.5);
    const isVertical = float(1).sub(isTop);
    const rainStreaks = smoothstep(0.55, 0.92, streakWave).mul(isVertical);
    const groundDamp = float(1).sub(smoothstep(0, 0.65, wp.y.max(0)));

    let concreteCol;
    let baseConcRough;
    if (concDiff) {
      // Sample real photogrammetry brushed concrete + subtle dirt/oil variation
      const texCol = texture(concDiff, concUv).rgb;
      const dirtTint = mix(vec3(0.72, 0.70, 0.66), vec3(0.92, 0.90, 0.86), macroNoise);
      concreteCol = texCol.mul(dirtTint);
      baseConcRough = concRough ? clamp(texture(concRough, concUv).r.mul(0.95).add(0.08), 0.65, 0.98) : float(0.88);
    } else {
      concreteCol = mix(vec3(0.30, 0.29, 0.27), vec3(0.46, 0.45, 0.42), macroNoise);
      baseConcRough = float(0.88);
    }

    concreteCol = concreteCol.mul(float(1).sub(rainStreaks.mul(0.24)));
    concreteCol = concreteCol.mul(float(1).sub(groundDamp.mul(0.22)));
    const wetDarken = float(1).sub(uWetness.mul(0.38)).sub(rainStreaks.mul(uRain01).mul(0.14));
    concreteCol = concreteCol.mul(clamp(wetDarken, 0.38, 1));
    const concreteRough = clamp(baseConcRough.sub(uWetness.mul(0.48)).sub(rainStreaks.mul(uRain01).mul(0.2)), 0.16, 0.96);

    const concreteMat = new THREE.MeshStandardNodeMaterial({
      roughness: 0.90,
      metalness: 0.02,
      normalMap: concNor ?? undefined,
      normalScale: concNor ? new THREE.Vector2(0.85, 0.85) : undefined,
    });
    if (concNor) concNor.repeat.set(6, 3);
    concreteMat.colorNode = concreteCol;
    concreteMat.roughnessNode = concreteRough;

    let steelCol;
    let baseSteelRough;
    if (steelDiff) {
      const sTex = texture(steelDiff, concUv.mul(1.25)).rgb;
      steelCol = sTex.mul(vec3(0.62, 0.64, 0.66));
      baseSteelRough = steelRoughTex ? clamp(texture(steelRoughTex, concUv.mul(1.25)).r, 0.32, 0.92) : float(0.56);
    } else {
      steelCol = mix(vec3(0.22, 0.24, 0.26), vec3(0.30, 0.20, 0.15), macroNoise.mul(0.5));
      baseSteelRough = float(0.54);
    }
    steelCol = steelCol.mul(float(1).sub(uWetness.mul(0.22)));
    const steelRough = clamp(baseSteelRough.sub(uWetness.mul(0.28)), 0.14, 0.92);

    const steelMat = new THREE.MeshStandardNodeMaterial({
      roughness: 0.52,
      metalness: 0.72,
      normalMap: steelNor ?? undefined,
      normalScale: steelNor ? new THREE.Vector2(0.7, 0.7) : undefined,
    });
    if (steelNor) steelNor.repeat.set(4, 4);
    steelMat.colorNode = steelCol;
    steelMat.roughnessNode = steelRough;

    const update = (snapshot: SimSnapshot) => {
      uWetness.value = Math.max(0, Math.min(1, snapshot.weather.wetness01));
      uRain01.value = Math.max(0, Math.min(1, snapshot.weather.rainMmPerHr / 14));
    };
    const dispose = () => {
      concreteMat.dispose?.();
      steelMat.dispose?.();
      for (const t of loadedTextures) t.dispose?.();
    };

    return { concreteMat, steelMat, update, dispose };
  } catch {
    return null;
  }
}
