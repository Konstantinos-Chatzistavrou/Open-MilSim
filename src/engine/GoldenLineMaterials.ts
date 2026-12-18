// ============================================================================
// LAYER 3A: GoldenLineMaterials (SunlitGround, ThinFoliage & BladeGrass Models)
// Adapted from StarKnightt/golden-line (MIT) for Three.js r187 WebGPU / TSL.
// - SunlitGroundMaterial: directional-sun-only lift + specular veil suppression
//   so low golden-hour sun keeps sharp sunlit vs shadowed terrain relief.
// - ThinMaterial: backlit leaf transmission + wrap + suppressed grazing sheen.
// - BladeMaterial: ultra-fast grass lighting model skipping PBR specular and
//   PMREM lookups while keeping shadowed rim, height self-shade & sky ambient.
// ============================================================================

export interface SunlitGroundParams {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  lift?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  glow?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  specular?: any;
}

export interface ThinFoliageParams {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  transmit: any;
  wrap?: number;
  specular?: number;
  skySheen?: number;
}

export interface BladeGrassParams {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  transmit: any;
  wrap?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rim?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  depth?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sky: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fill?: any;
}

export function createSunlitGroundMaterial(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  TSL: any,
  sunlit: SunlitGroundParams,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parameters: Record<string, any> = {},
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const BaseMat = THREE?.MeshStandardNodeMaterial;
  const BaseModel = THREE?.PhysicalLightingModel;
  if (!BaseMat) return null;
  if (!BaseModel || !TSL) return new BaseMat(parameters);

  const { float, normalView, diffuseColor, vec3, max } = TSL;

  class SunlitGroundModel extends BaseModel {
    private readonly params: SunlitGroundParams;
    constructor(params: SunlitGroundParams) {
      super();
      this.params = params;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    direct(input: any, builder: any) {
      super.direct(input, builder);
      const { specular = null } = this.params;
      if (specular) input.reflectedLight.directSpecular.mulAssign(specular);
      if (input.lightNode?.light?.isDirectionalLight !== true) return;
      const { lightDirection, lightColor, reflectedLight } = input;
      const { lift = null, glow = null } = this.params;
      if (lift) {
        const facing = normalView.dot(lightDirection).saturate();
        reflectedLight.directDiffuse.addAssign(
          lightColor.mul(diffuseColor.rgb).mul(max(float(lift).sub(facing), 0).mul(1 / Math.PI)),
        );
      }
      if (glow) {
        reflectedLight.directDiffuse.addAssign(lightColor.mul(vec3(glow)));
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    indirect(builder: any) {
      super.indirect(builder);
      if (this.params.specular) {
        builder.context.reflectedLight.indirectSpecular.mulAssign(this.params.specular);
      }
    }
  }

  class SunlitGroundMaterial extends BaseMat {
    sunlit: SunlitGroundParams;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(opts: Record<string, any>) {
      super(opts);
      this.sunlit = sunlit;
    }
    setupLightingModel() {
      return new SunlitGroundModel(this.sunlit);
    }
  }

  return new SunlitGroundMaterial(parameters);
}

export function createThinFoliageMaterial(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  TSL: any,
  thin: ThinFoliageParams,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parameters: Record<string, any> = {},
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const BaseMat = THREE?.MeshStandardNodeMaterial;
  const BaseModel = THREE?.PhysicalLightingModel;
  if (!BaseMat) return null;
  if (!BaseModel || !TSL) return new BaseMat(parameters);

  const { positionViewDirection, normalView } = TSL;

  class ThinLightingModel extends BaseModel {
    private readonly params: ThinFoliageParams;
    constructor(params: ThinFoliageParams) {
      super();
      this.params = params;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    direct(input: any, builder: any) {
      super.direct(input, builder);
      const { lightDirection, lightColor, reflectedLight } = input;
      const { transmit, wrap = 0.18, specular = 0.12 } = this.params;
      reflectedLight.directSpecular.mulAssign(specular);
      const through = positionViewDirection.dot(lightDirection.negate()).saturate().pow(3.0);
      const back = normalView.dot(lightDirection).mul(-0.7).add(0.3).saturate();
      reflectedLight.directDiffuse.addAssign(lightColor.mul(transmit).mul(through.add(back.mul(wrap))));
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    indirect(builder: any) {
      super.indirect(builder);
      builder.context.reflectedLight.indirectSpecular.mulAssign(this.params.skySheen ?? 0.18);
    }
  }

  class ThinMaterial extends BaseMat {
    thin: ThinFoliageParams;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(opts: Record<string, any>) {
      super(opts);
      this.thin = thin;
    }
    setupLightingModel() {
      return new ThinLightingModel(this.thin);
    }
  }

  return new ThinMaterial(parameters);
}

export function createBladeGrassMaterial(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  TSL: any,
  blade: BladeGrassParams,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parameters: Record<string, any> = {},
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const BaseMat = THREE?.MeshStandardNodeMaterial;
  const BaseModel = THREE?.LightingModel;
  if (!BaseMat) return null;
  if (!BaseModel || !TSL) return new BaseMat(parameters);

  const { positionViewDirection, normalView, diffuseColor } = TSL;

  class BladeLightingModel extends BaseModel {
    private readonly params: BladeGrassParams;
    constructor(params: BladeGrassParams) {
      super();
      this.params = params;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    direct({ lightDirection, lightColor: arriving, reflectedLight, lightNode }: any) {
      const { transmit, wrap = 0.2, rim = null, depth = null } = this.params;
      const lightColor = depth ? arriving.mul(depth) : arriving;
      if (rim && lightNode?.light?.isDirectionalLight === true) {
        reflectedLight.directDiffuse.addAssign(lightColor.mul(rim));
      }
      const facing = normalView.dot(lightDirection).saturate();
      reflectedLight.directDiffuse.addAssign(lightColor.mul(facing).mul(diffuseColor.rgb).mul(1 / Math.PI));
      const through = positionViewDirection.dot(lightDirection.negate()).saturate().pow(3.0);
      const back = normalView.dot(lightDirection).mul(-0.7).add(0.3).saturate();
      reflectedLight.directDiffuse.addAssign(lightColor.mul(transmit).mul(through.add(back.mul(wrap))));
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    indirect(builder: any) {
      const { irradiance, reflectedLight, ambientOcclusion } = builder.context;
      const { sky, fill = null } = this.params;
      const ambient = fill ? irradiance.mul(1 / Math.PI).mul(fill) : irradiance.mul(1 / Math.PI);
      reflectedLight.indirectDiffuse.addAssign(ambient.add(sky).mul(diffuseColor.rgb).mul(ambientOcclusion));
    }
  }

  class BladeMaterial extends BaseMat {
    thin: BladeGrassParams;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(opts: Record<string, any>) {
      super(opts);
      this.thin = blade;
    }
    setupEnvironment() {
      return null;
    }
    setupLightingModel() {
      return new BladeLightingModel(this.thin);
    }
  }

  return new BladeMaterial(parameters);
}
