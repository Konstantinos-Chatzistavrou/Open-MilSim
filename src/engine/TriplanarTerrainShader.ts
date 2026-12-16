// ============================================================================
// LAYER 3A: TriplanarTerrainShader (Photorealistic Poly Haven CC0 PBR Terrain)
// Standalone WebGPU r187 node material factory for ProvingGroundScene.
// Uses real photogrammetry PBR diffuse & roughness maps (aerial_grass_rock,
// aerial_rocks_02, gravel, brown_mud_02) with dual-scale rotated world-space
// UV blending (eliminating any visible tiling or moire) + live wet puddles/ice.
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
      const loader = new THREE.TextureLoader();
      const tex = loader.load(url);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 8;
      if (isColor && THREE.SRGBColorSpace !== undefined) {
        tex.colorSpace = THREE.SRGBColorSpace;
      }
      loadedTextures.push(tex);
      return tex;
    };

    const grassDiff = loadTex('/textures/pbr/aerial_grass_rock_diff.jpg', true);
    const grassRough = loadTex('/textures/pbr/aerial_grass_rock_rough.jpg', false);
    const grassNor = loadTex('/textures/pbr/aerial_grass_rock_nor.jpg', false);
    const rockDiff = loadTex('/textures/pbr/aerial_rocks_02_diff.jpg', true);
    const rockRough = loadTex('/textures/pbr/aerial_rocks_02_rough.jpg', false);
    const gravelDiff = loadTex('/textures/pbr/gravel_diff.jpg', true);
    const gravelRough = loadTex('/textures/pbr/gravel_rough.jpg', false);
    const mudDiff = loadTex('/textures/pbr/brown_mud_02_diff.jpg', true);

    const uTime = uniform(0);
    const uWetness = uniform(0);
    const uPuddleDepth = uniform(0);
    const uRainRate = uniform(0);
    const uIce = uniform(0);

    const cGrass = new THREE.Color(palette.grassHex ?? 0x4b5c37);
    const cSoil = new THREE.Color(palette.soilHex ?? 0x524535);
    const cRock = new THREE.Color(palette.rockHex ?? 0x615f59);
    const cRoad = new THREE.Color(palette.roadHex ?? 0x4a4742);

    const grassTint = vec3(cGrass.r, cGrass.g, cGrass.b);
    const soilTint = vec3(cSoil.r, cSoil.g, cSoil.b);
    const rockTint = vec3(cRock.r, cRock.g, cRock.b);
    const roadTint = vec3(cRoad.r, cRoad.g, cRoad.b);

    const wp = positionWorld;
    const wn = normalWorld;

    // Dual-scale rotated world-space UVs completely eliminate tiling grids and moire patterns
    const uvClose = vec2(wp.x.mul(0.115), wp.z.mul(0.115));
    // 37-degree rotated macro UV (cos 37° = 0.7986, sin 37° = 0.6018)
    const rx = wp.x.mul(0.7986).sub(wp.z.mul(0.6018));
    const rz = wp.x.mul(0.6018).add(wp.z.mul(0.7986));
    const uvMacro = vec2(rx.mul(0.026), rz.mul(0.026));
    const uvRock = vec2(wp.x.mul(0.068).add(wp.y.mul(0.085)), wp.z.mul(0.068).add(wp.y.mul(0.06)));
    const uvGravel = vec2(wp.x.mul(0.19), wp.z.mul(0.19));

    // Smooth non-periodic macro patch weight (very low frequency organic hills/meadows, zero grid)
    const patchA = sin(wp.x.mul(0.017).add(wp.z.mul(0.011))).mul(cos(wp.z.mul(0.015).sub(wp.x.mul(0.009))));
    const patchB = sin(rx.mul(0.031).sub(rz.mul(0.023))).mul(0.5);
    const macroPatch = clamp(patchA.add(patchB).mul(0.42).add(0.5), 0.0, 1.0);

    // Slope rock mask & firing-lane gravel road mask
    const rockMask = float(1.0).sub(smoothstep(0.74, 0.91, wn.y));
    const inRoadX = float(1.0).sub(smoothstep(18.5, 24.5, abs(wp.x)));
    const inRoadZ = smoothstep(-825.0, -812.0, wp.z).mul(float(1.0).sub(smoothstep(-10.0, 2.0, wp.z)));
    const roadMask = clamp(inRoadX.mul(inRoadZ), 0.0, 1.0);

    let grassCol;
    let mudCol;
    let rockCol;
    let roadCol;
    let sampledRough;

    if (grassDiff && rockDiff && gravelDiff && mudDiff) {
      // Blend close & rotated macro photogrammetry samples for seamless real-world earth
      const grassNear = texture(grassDiff, uvClose).rgb;
      const grassFar = texture(grassDiff, uvMacro).rgb;
      grassCol = mix(grassNear, grassFar, float(0.42)).mul(mix(vec3(1.0, 1.0, 1.0), grassTint.mul(1.85), float(0.28)));

      const mudNear = texture(mudDiff, uvClose.mul(0.85)).rgb;
      const mudFar = texture(mudDiff, uvMacro).rgb;
      mudCol = mix(mudNear, mudFar, float(0.45)).mul(0.92);

      const rockNear = texture(rockDiff, uvRock).rgb;
      const rockFar = texture(rockDiff, uvMacro.mul(1.2)).rgb;
      rockCol = mix(rockNear, rockFar, float(0.4)).mul(0.95);

      const gravNear = texture(gravelDiff, uvGravel).rgb;
      const gravFar = texture(gravelDiff, uvMacro.mul(1.7)).rgb;
      roadCol = mix(gravNear, gravFar, float(0.38)).mul(0.86);

      const rGrass = grassRough ? texture(grassRough, uvClose).r : float(0.88);
      const rRock = rockRough ? texture(rockRough, uvRock).r : float(0.82);
      const rGrav = gravelRough ? texture(gravelRough, uvGravel).r : float(0.80);
      sampledRough = mix(mix(rGrass, rRock, rockMask), rGrav, roadMask);
    } else {
      grassCol = grassTint;
      mudCol = soilTint;
      rockCol = rockTint;
      roadCol = roadTint;
      sampledRough = mix(mix(float(0.9), float(0.82), rockMask), float(0.78), roadMask);
    }

    // Subtle organic variation so distant hills never look flat
    const hillShade = clamp(float(0.88).add(macroPatch.mul(0.24)), 0.78, 1.12);
    const groundCol = mix(mudCol, grassCol, smoothstep(0.22, 0.78, macroPatch)).mul(hillShade);
    const slopeCol = mix(groundCol, rockCol, rockMask);
    const baseAlbedo = mix(slopeCol, roadCol, roadMask.mul(0.86));

    // Weather-driven rainwater puddles & wet sheen
    const flatness = smoothstep(0.92, 0.99, wn.y);
    const puddleNoise = sin(rx.mul(0.11)).mul(cos(rz.mul(0.13)))
      .add(sin(wp.x.mul(0.27).add(wp.z.mul(0.23))).mul(0.45))
      .mul(0.5)
      .add(0.5);
    const puddleThreshold = float(0.86).sub(clamp(uPuddleDepth.mul(0.28), 0.0, 0.58));
    const puddleMask = smoothstep(puddleThreshold, puddleThreshold.add(0.12), puddleNoise)
      .mul(flatness)
      .mul(smoothstep(0.05, 0.35, uPuddleDepth));

    const rippleWave = sin(wp.x.mul(12.0).add(wp.z.mul(9.5)).sub(uTime.mul(8.5)))
      .mul(0.5)
      .add(0.5);
    const rainRipple = rippleWave.mul(clamp(uRainRate.mul(0.08), 0.0, 1.0)).mul(puddleMask);

    const wetDarken = float(1.0).sub(uWetness.mul(0.28)).sub(puddleMask.mul(0.26));
    const iceTint = vec3(0.72, 0.82, 0.9);
    const finalColor = mix(baseAlbedo.mul(wetDarken), iceTint, uIce.mul(0.35));

    const dryRough = clamp(sampledRough.mul(0.95).add(0.05), 0.45, 0.98);
    const wetRough = mix(dryRough, float(0.28), uWetness);
    const puddleRough = mix(wetRough, float(0.05).add(rainRipple.mul(0.08)), puddleMask);
    const finalRoughness = mix(puddleRough, float(0.1), uIce);
    const finalMetalness = clamp(puddleMask.mul(0.16).add(uIce.mul(0.12)), 0.0, 0.25);

    const material = new THREE.MeshStandardNodeMaterial({
      roughness: 0.9,
      metalness: 0.02,
      normalMap: grassNor ?? undefined,
      normalScale: grassNor ? new THREE.Vector2(0.85, 0.85) : undefined,
    });
    if (grassNor) {
      grassNor.repeat.set(36, 72);
    }
    material.colorNode = finalColor;
    material.roughnessNode = finalRoughness;
    material.metalnessNode = finalMetalness;

    let elapsedS = 0;
    const update = (snapshot: SimSnapshot, dt: number) => {
      elapsedS += Math.max(0, dt);
      uTime.value = elapsedS;
      uWetness.value = snapshot.weather.wetness01;
      uPuddleDepth.value = Math.min(1, Math.max(0, snapshot.weather.puddleDepthMm / 4));
      uRainRate.value = snapshot.weather.rainMmPerHr;
      uIce.value = snapshot.weather.ice01;
    };
    const dispose = () => {
      material.dispose?.();
      for (const t of loadedTextures) t.dispose?.();
    };
    return { material, update, dispose };
  } catch {
    return null;
  }
}
