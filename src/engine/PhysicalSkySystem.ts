// ============================================================================
// LAYER 3A: PhysicalSkySystem (Golden Line Unified Atmosphere, Sky, Clouds,
// 4-Layer Parallax Far Mountain Ridgelines & Analytic Valley Fog)
// Adapted from StarKnightt/golden-line (MIT) for Open MilSim (Three.js r187).
// Sky dome, chromatic aerial perspective / valley height fog, water sky
// reflections, and dynamic IBL all share ONE set of renderGroup uniforms so
// distant terrain dissolves seamlessly into the exact sky colour behind it.
// ============================================================================

import type { SimSnapshot } from '../core/types';
import { getGoldenLineNoiseTextures } from './GoldenLineNoise';

const DEG_TO_RAD = Math.PI / 180;

interface AtmoKey {
  elev: number;
  sunIntensity: number;
  hemiIntensity: number;
  groundFill: number;
  fogDensity: number;
  valleyDensity: number;
  cloudAmount: number;
  glow: number;
  stars: number;
  sunColor: number;
  skyZenith: number;
  skyMid: number;
  skyHorizonSun: number;
  skyHorizonAway: number;
  skyGlow: number;
  fogSun: number;
  fogAway: number;
  hemiSky: number;
  hemiGround: number;
  cloudLit: number;
  cloudShade: number;
}

// Golden Line's curated golden-hour -> sunset -> dusk -> blue-hour palette,
// extended cleanly upward to high-noon tactical daylight so any solar hour agrees.
const ATMO_KEYS: AtmoKey[] = [
  {
    elev: -8.0, sunIntensity: 0.26, hemiIntensity: 0.42, groundFill: 1.0, fogDensity: 0.00022, valleyDensity: 0.0014,
    cloudAmount: 0.42, glow: 0.28, stars: 0.85,
    sunColor: 0x7c8cc8, skyZenith: 0x0b1634, skyMid: 0x1c2a54, skyHorizonSun: 0x574a6c, skyHorizonAway: 0x212e55, skyGlow: 0x5c4668,
    fogSun: 0x35344f, fogAway: 0x1f2a4a, hemiSky: 0x394c86, hemiGround: 0x141520, cloudLit: 0x453e60, cloudShade: 0x161d38,
  },
  {
    elev: -4.2, sunIntensity: 0.34, hemiIntensity: 0.50, groundFill: 1.0, fogDensity: 0.00022, valleyDensity: 0.0017,
    cloudAmount: 0.46, glow: 0.55, stars: 0.4,
    sunColor: 0x8a8fd0, skyZenith: 0x142348, skyMid: 0x2e3d6c, skyHorizonSun: 0x9c6270, skyHorizonAway: 0x34426c, skyGlow: 0xb05a58,
    fogSun: 0x584a66, fogAway: 0x2f3b61, hemiSky: 0x4d609c, hemiGround: 0x1d1c28, cloudLit: 0x84607a, cloudShade: 0x222b4a,
  },
  {
    elev: -1.2, sunIntensity: 0.68, hemiIntensity: 0.58, groundFill: 0.96, fogDensity: 0.00024, valleyDensity: 0.0020,
    cloudAmount: 0.50, glow: 0.90, stars: 0.08,
    sunColor: 0xff6a46, skyZenith: 0x233763, skyMid: 0x51598a, skyHorizonSun: 0xe8784e, skyHorizonAway: 0x5d628c, skyGlow: 0xf2663a,
    fogSun: 0x9c6366, fogAway: 0x51587c, hemiSky: 0x6674ae, hemiGround: 0x332a33, cloudLit: 0xe97a6a, cloudShade: 0x353a5c,
  },
  {
    elev: 1.8, sunIntensity: 2.8, hemiIntensity: 0.68, groundFill: 0.84, fogDensity: 0.00024, valleyDensity: 0.0022,
    cloudAmount: 0.50, glow: 1.25, stars: 0,
    sunColor: 0xff7a34, skyZenith: 0x3d5880, skyMid: 0x8a8b92, skyHorizonSun: 0xff8c44, skyHorizonAway: 0x93809e, skyGlow: 0xff7a30,
    fogSun: 0xd57a52, fogAway: 0x7a7494, hemiSky: 0x978cb4, hemiGround: 0x77492f, cloudLit: 0xff8d58, cloudShade: 0x584f73,
  },
  {
    elev: 6.2, sunIntensity: 3.6, hemiIntensity: 0.62, groundFill: 0.68, fogDensity: 0.00022, valleyDensity: 0.0020,
    cloudAmount: 0.48, glow: 1.15, stars: 0,
    sunColor: 0xffac5e, skyZenith: 0x48699c, skyMid: 0x949db2, skyHorizonSun: 0xffbd78, skyHorizonAway: 0xc4aca8, skyGlow: 0xffa653,
    fogSun: 0xea9f68, fogAway: 0xa19dac, hemiSky: 0x93a8d2, hemiGround: 0x7f5b3c, cloudLit: 0xffc08a, cloudShade: 0x7f7890,
  },
  {
    elev: 12.0, sunIntensity: 3.9, hemiIntensity: 0.64, groundFill: 0.64, fogDensity: 0.00020, valleyDensity: 0.0017,
    cloudAmount: 0.45, glow: 1.0, stars: 0,
    sunColor: 0xffc683, skyZenith: 0x537aa9, skyMid: 0xa8b2bb, skyHorizonSun: 0xf6cd98, skyHorizonAway: 0xe3cbac, skyGlow: 0xffbd72,
    fogSun: 0xe9bd8c, fogAway: 0xc3b1a6, hemiSky: 0xb3bbd2, hemiGround: 0x97744a, cloudLit: 0xffe0b6, cloudShade: 0x93929f,
  },
  {
    elev: 26.0, sunIntensity: 4.1, hemiIntensity: 0.68, groundFill: 0.72, fogDensity: 0.00018, valleyDensity: 0.0012,
    cloudAmount: 0.42, glow: 0.72, stars: 0,
    sunColor: 0xffe3b8, skyZenith: 0x3b6ca8, skyMid: 0x8eb1d4, skyHorizonSun: 0xf4dec1, skyHorizonAway: 0xc9d7e3, skyGlow: 0xffdfb0,
    fogSun: 0xe2d2be, fogAway: 0xb7c6d4, hemiSky: 0xa8c2e0, hemiGround: 0x6f5e47, cloudLit: 0xfff2dc, cloudShade: 0x8c97a8,
  },
  {
    elev: 52.0, sunIntensity: 4.3, hemiIntensity: 0.72, groundFill: 0.78, fogDensity: 0.00016, valleyDensity: 0.0008,
    cloudAmount: 0.38, glow: 0.48, stars: 0,
    sunColor: 0xfff4e0, skyZenith: 0x2c5fa3, skyMid: 0x7da7d4, skyHorizonSun: 0xdbe6f0, skyHorizonAway: 0xc5d8ea, skyGlow: 0xffeccf,
    fogSun: 0xd0dce6, fogAway: 0xb4c7d8, hemiSky: 0xa4c4e8, hemiGround: 0x5e5548, cloudLit: 0xffffff, cloudShade: 0x8a97aa,
  },
];

const RIDGE_LAYERS = [
  { ring: 0.52, tile: 9200, drift: 0.5, base: 0.030, rise: 0.036, air: 0.34, woods: 0.0028, at: [0.13, 0.71] },
  { ring: 0.60, tile: 11500, drift: 0.4, base: 0.044, rise: 0.044, air: 0.55, woods: 0.0016, at: [0.57, 0.23] },
  { ring: 0.46, tile: 15000, drift: 0.32, base: 0.058, rise: 0.052, air: 0.74, woods: 0, at: [0.31, 0.47] },
  { ring: 0.40, tile: 19000, drift: 0.26, base: 0.070, rise: 0.062, air: 0.87, woods: 0, at: [0.83, 0.05] },
] as const;

const RIDGE_HIGHEST = Math.max(...RIDGE_LAYERS.map((l) => l.base + l.rise + l.woods * 2)) + 0.004;

export interface GoldenLineAtmosphereAPI {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uniforms: Record<string, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  hazeColor: (rd: any) => any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  aerialAt: (world: any) => any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  skyReflect: (rd: any) => any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fogNode: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  envScene: any;
  follow: (
    camPos: { x: number; y: number; z: number },
    camera?: { fov?: number },
    bufferHeight?: number,
  ) => void;
}

export interface PhysicalSkyHandle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mesh: any;
  atmosphere: GoldenLineAtmosphereAPI;
  update: (
    snapshot: SimSnapshot,
    dt: number,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    scene?: any,
  ) => void;
  dispose: () => void;
}

export async function createPhysicalSkyDome(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
  _radius = 1100,
): Promise<PhysicalSkyHandle | null> {
  if (!THREE?.MeshBasicNodeMaterial) return null;

  try {
    const TSL = await import('three/tsl');
    const {
      Fn,
      If,
      vec2,
      vec3,
      vec4,
      float,
      exp,
      abs,
      select,
      max,
      min,
      dot,
      mix,
      pow,
      smoothstep,
      length,
      normalize,
      positionWorld,
      positionLocal,
      cameraPosition,
      positionWorldDirection,
      output,
      texture,
      time,
      fract,
      floor,
      sin,
      step,
      uniform,
      renderGroup,
      cameraProjectionMatrix,
      modelViewMatrix,
    } = TSL;

    // Crucial Three.js r187 pattern: every global uniform shared by scene.fogNode and
    // static meshes MUST belong to renderGroup so updates upload every frame.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = <T,>(value: T): any => {
      const node = uniform(value);
      return typeof node.setGroup === 'function' && renderGroup ? node.setGroup(renderGroup) : node;
    };

    const textures = getGoldenLineNoiseTextures(THREE);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const noiseTex: any = texture(textures.noise);

    const u = {
      sunDir: g(new THREE.Vector3(0.45, 0.22, -0.86).normalize()),
      sunFlat: g(new THREE.Vector2(0.46, -0.89).normalize()),
      sunColor: g(new THREE.Color(0xffc683)),
      sunIntensity: g(3.8),
      sunVisible: g(1),
      zenith: g(new THREE.Color(0x537aa9)),
      mid: g(new THREE.Color(0xa8b2bb)),
      horizonSun: g(new THREE.Color(0xf6cd98)),
      horizonAway: g(new THREE.Color(0xe3cbac)),
      glow: g(new THREE.Color(0xffbd72)),
      glowStrength: g(1.0),
      fogSun: g(new THREE.Color(0xe9bd8c)),
      fogAway: g(new THREE.Color(0xc3b1a6)),
      fogDensity: g(0.00026),
      valleyDensity: g(0.0014),
      valleyBase: g(-8.0),
      valleyFalloff: g(1 / 22),
      cloudLit: g(new THREE.Color(0xffe0b6)),
      cloudShade: g(new THREE.Color(0x93929f)),
      cloudAmount: g(0.46),
      cloudShift: g(new THREE.Vector2(0, 0)),
      stars: g(0),
      groundBounce: g(new THREE.Color(0x6e5538)),
      bounce: g(new THREE.Color(0.14, 0.10, 0.06)),
      groundFill: g(0.68),
      lightning: g(0),
      hazeScale: g(1.0),
    };

    const skyPixel = g(0.0009);
    const ridgeShifts = RIDGE_LAYERS.map((layer) => g(new THREE.Vector2(layer.at[0], layer.at[1])));

    /** Colour of the air looking along rd: what distant terrain dissolves into. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hazeColor = Fn(([rd]: [any]) => {
      const flat = normalize(rd.xz.add(vec2(1e-5, 0)));
      const toward = max(dot(flat, u.sunFlat), 0).toVar();
      const side = pow(toward, 3);
      const base = mix(u.fogAway, u.fogSun, side).toVar();
      const mu = max(dot(rd, u.sunDir), 0).toVar();
      base.addAssign(u.glow.mul(pow(mu, 7).mul(0.2).add(pow(mu, 48).mul(0.42))).mul(u.glowStrength));
      base.addAssign(vec3(0.55, 0.68, 0.92).mul(u.lightning.mul(0.55)));
      return base;
    });

    /** Optical depth of valley mist integrated analytically along the view ray. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const valleyDepth = Fn(([ro, rd, dist]: [any, any, any]) => {
      const k = u.valleyFalloff;
      const x = max(k.mul(rd.y).mul(dist), -40.0).toVar();
      const flat = abs(x).lessThan(1e-3);
      const safeX = select(flat, float(1.0), x);
      const factor = select(flat, float(1.0).sub(x.mul(0.5)), float(1.0).sub(exp(safeX.negate())).div(safeX));
      const atEye = exp(min(k.negate().mul(ro.y.sub(u.valleyBase)), 2.2));
      return u.valleyDensity.mul(atEye).mul(dist).mul(factor);
    });

    /** Transmittance and in-scattered colour between camera and world point (for water/birds). */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const aerialAt = Fn(([world]: [any]) => {
      const v = world.sub(cameraPosition).toVar();
      const dist = length(v).toVar();
      const rd = v.div(max(dist, 1e-4)).toVar();
      const air = max(dist.sub(28), 0);
      const depth = u.fogDensity.mul(air).add(valleyDepth(cameraPosition, rd, dist).mul(smoothstep(24, 240, dist)));
      const T = exp(vec3(0.9, 1.0, 1.16).mul(depth.mul(u.hazeScale)).negate()).toVar();
      return vec4(hazeColor(rd), dot(T, vec3(1 / 3)));
    });

    /** Unified scene.fogNode: chromatic extinction + exponential valley height mist. */
    const fogNode = Fn(() => {
      const v = positionWorld.sub(cameraPosition).toVar();
      const dist = length(v).toVar();
      const rd = v.div(max(dist, 1e-4)).toVar();
      const air = max(dist.sub(28), 0);
      const depth = u.fogDensity.mul(air).add(valleyDepth(cameraPosition, rd, dist).mul(smoothstep(24, 240, dist)));
      const T = exp(vec3(0.9, 1.0, 1.16).mul(depth.mul(u.hazeScale)).negate()).toVar();
      return vec4(output.rgb.mul(T).add(hazeColor(rd).mul(T.oneMinus())), output.a);
    })();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cloudDensity = Fn(([p]: [any]) => {
      const a = noiseTex.sample(p).r;
      const b = noiseTex.sample(p.mul(3.17).add(vec2(0.31, 0.77))).g;
      const c = noiseTex.sample(p.mul(9.3)).b;
      return a.mul(0.68).add(b.mul(0.24)).add(c.mul(0.08));
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const paintFarRidges = (rd: any, sky: any, pixel: any) => {
      const flat = normalize(rd.xz.add(vec2(1e-5, 0))).toVar();
      const toward = dot(flat, u.sunFlat).toVar();
      const nearSun = pow(max(toward, 0.0), 5).toVar();
      const air = hazeColor(rd).toVar();
      const mu = max(dot(rd, u.sunDir), 0).toVar();
      const el = rd.y.toVar();
      const land = u.groundBounce.mul(0.42).add(u.fogAway.mul(0.08)).toVar();
      const colour = sky.toVar();

      If(el.lessThan(RIDGE_HIGHEST), () => {
        for (let i = RIDGE_LAYERS.length - 1; i >= 0; i--) {
          const layer = RIDGE_LAYERS[i];
          const p = flat.mul(layer.ring).add(ridgeShifts[i]).toVar();
          const s = noiseTex.sample(p).level(i < 2 ? 1.0 : 1.4).toVar();
          const broad = smoothstep(0.22, 0.8, s.r);
          const peaks = float(1).sub(abs(s.g.mul(2).sub(1)));
          const shape = broad.mul(0.78).add(peaks.mul(peaks).mul(0.22));
          const saddle = float(1).sub(exp(toward.sub(1).mul(16)).mul(0.42));
          const height = shape.mul(layer.rise).add(layer.base).mul(saddle).toVar();
          const serrated = layer.woods
            ? height.add(
                noiseTex.sample(p.mul(7)).level(0.6).b
                  .sub(0.45)
                  .mul(layer.woods * 2.2)
                  .mul(smoothstep(0.34, 0.62, s.g).mul(0.75).add(0.25)),
              )
            : height;
          const under = height.sub(el).toVar();
          const cover = smoothstep(pixel.negate(), pixel, serrated.sub(el));
          const amount = float(layer.air).add(nearSun.mul((1 - layer.air) * 0.42));
          const ground = i < 2
            ? land.mul(
                noiseTex.sample(p.mul(5).add(vec2(el.mul(9.0), el.mul(-23.0)))).level(1.0).g
                  .sub(0.5)
                  .mul(1.1)
                  .add(1),
              )
            : land;
          const body = mix(ground, air, amount).toVar();
          const mist = air.mul(1.06).add(u.glow.mul(nearSun).mul(0.05));
          const pooled = [0.44, 0.58, 0.70, 0.74][i];
          const patchy = noiseTex.sample(p.mul(2.3).add(vec2(el.mul(5.0), el.mul(-11.0)))).level(1.2).r.mul(0.7).add(0.65);
          body.assign(mix(body, mist, smoothstep(0.003, 0.03 + i * 0.004, under).mul(pooled).mul(patchy).saturate()));
          body.addAssign(
            u.glow.mul(u.glowStrength).mul(pow(mu, 22)).mul(exp(max(under, 0).mul(-420))).mul((1 - layer.air) * 0.42),
          );
          body.assign(mix(body, air, smoothstep(0.011, -0.002, el)));
          colour.assign(mix(colour, body, cover));
        }
      });
      return colour;
    };

    const makeSky = ({
      disc,
      clouds,
      ground,
      bars = clouds,
      far = false,
      pixel = null,
    }: {
      disc: boolean;
      clouds: boolean;
      ground: boolean;
      bars?: boolean;
      far?: boolean;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      pixel?: any;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) => Fn(([dirIn]: [any]) => {
      const rd = normalize(dirIn).toVar();
      const el = rd.y.toVar();
      const up = max(el, 0).toVar();
      const flat = normalize(rd.xz.add(vec2(1e-5, 0)));
      const side = pow(max(dot(flat, u.sunFlat).mul(0.5).add(0.5), 0.0), 3.2).toVar();
      const horizon = mix(u.horizonAway, u.horizonSun, side);
      const col = mix(horizon, u.mid, smoothstep(0.0, 0.24, up)).toVar();
      col.assign(mix(col, u.zenith, smoothstep(0.08, 0.78, up)));

      const mu = max(dot(rd, u.sunDir), 0).toVar();
      const glare = pow(mu, 5).mul(0.2).add(pow(mu, 28).mul(0.42)).add(pow(mu, 240).mul(1.1));
      col.addAssign(u.glow.mul(glare).mul(u.glowStrength));
      col.addAssign(u.glow.mul(exp(up.mul(-13)).mul(side).mul(0.22)).mul(u.glowStrength));

      if (clouds) {
        const proj = rd.xz.div(up.add(0.11)).toVar();
        const p = proj.mul(0.115).add(u.cloudShift).toVar();
        const d0 = cloudDensity(p).toVar();
        const d1 = cloudDensity(p.add(u.sunFlat.mul(0.012)));
        const cover = u.cloudAmount;
        const body = smoothstep(float(0.74).sub(cover.mul(0.38)), float(0.9).sub(cover.mul(0.28)), d0).toVar();
        const lit = d0.sub(d1).mul(7).add(0.45).clamp(0, 1);
        const thin = body.mul(body.oneMinus()).mul(4);
        const cumulus = mix(u.cloudShade, u.cloudLit, lit).toVar();
        cumulus.addAssign(u.glow.mul(pow(mu, 10).mul(thin).mul(1.5).add(pow(mu, 3).mul(0.1))).mul(u.glowStrength));
        const fade = smoothstep(0.012, 0.2, up);
        col.assign(mix(col, cumulus, body.mul(fade).mul(0.92)));

        // High cirrus streaks
        const q = proj.mul(vec2(0.032, 0.115)).add(u.cloudShift.mul(0.4)).add(vec2(0.37, 0.13));
        const streak = noiseTex.sample(q).g.mul(0.7).add(noiseTex.sample(q.mul(4.1)).b.mul(0.3));
        const veil = smoothstep(0.56, 0.86, streak).mul(smoothstep(0.05, 0.3, up)).mul(0.5).mul(body.oneMinus());
        col.assign(mix(col, u.cloudLit.mul(1.08).add(u.glow.mul(pow(mu, 4).mul(0.35))), veil));
      }

      if (bars) {
        const reach = up.add(0.085);
        const along = dot(rd.xz, u.sunFlat).div(reach).toVar();
        const across = rd.x.mul(u.sunFlat.y).sub(rd.z.mul(u.sunFlat.x)).div(reach).toVar();
        const drift = u.cloudShift.mul(0.55);
        const field = noiseTex.sample(vec2(across.mul(0.042), along.mul(0.21)).add(drift)).g.mul(0.68)
          .add(noiseTex.sample(vec2(across.mul(0.15), along.mul(0.62)).add(drift.mul(1.6)).add(vec2(0.43, 0.29))).b.mul(0.32)).toVar();
        const body = smoothstep(0.545, 0.72, field);
        const band = smoothstep(0.03, 0.085, up).mul(smoothstep(0.46, 0.17, up));
        const burning = u.cloudLit.mul(1.1).add(
          u.glow.mul(pow(mu, 3).mul(0.42).add(pow(mu, 16).mul(0.75))).mul(u.glowStrength),
        );
        const dull = mix(col, u.cloudShade, 0.42);
        const bar = mix(dull, burning, smoothstep(0.6, 0.76, field));
        col.assign(mix(col, bar, body.mul(band).mul(0.78)));
      }

      // Lock horizon cleanly to hazeColor(rd) so terrain dissolves with zero seam
      col.assign(mix(hazeColor(rd), col, smoothstep(0.0, 0.075, up)));

      if (ground) {
        col.assign(mix(col, u.groundBounce, smoothstep(0.0, 0.22, el.negate())));
      } else {
        col.assign(mix(col, hazeColor(rd), step(el, 0)));
      }

      if (disc) {
        const ang = length(rd.sub(u.sunDir)).toVar();
        const core = exp(ang.mul(ang).mul(-1 / (0.0082 * 0.0082))).mul(18);
        const halo = exp(ang.mul(-1 / 0.019)).mul(2.2).add(exp(ang.mul(-1 / 0.075)).mul(0.38));
        const tint = mix(u.sunColor, vec3(1.0, 0.93, 0.82), exp(ang.mul(-70)).mul(0.55));
        col.addAssign(tint.mul(core.add(halo)).mul(u.sunVisible).mul(smoothstep(-0.004, 0.006, el)));

        // Twinkling stars when dusk/night settles
        const cell = rd.mul(380).toVar();
        const h = fract(sin(dot(floor(cell), vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
        const dotShape = smoothstep(0.38, 0.0, length(fract(cell).sub(0.5)));
        const twinkle = sin(time.mul(2.3).add(h.mul(400))).mul(0.25).add(0.75);
        col.addAssign(
          vec3(0.75, 0.82, 1.0)
            .mul(smoothstep(0.9965, 1.0, h).mul(dotShape).mul(twinkle).mul(u.stars).mul(smoothstep(0.06, 0.35, up)).mul(1.6)),
        );
      }

      if (far) {
        col.assign(paintFarRidges(rd, col, pixel));
        col.addAssign(
          u.glow.mul(pow(mu, 60).mul(0.14).add(pow(mu, 12).mul(0.03))).mul(u.glowStrength).mul(u.sunVisible),
        );
      }

      col.addAssign(vec3(0.72, 0.84, 1.0).mul(u.lightning.mul(1.1)));
      return col;
    });

    const skyVisible = makeSky({ disc: true, clouds: true, ground: false, far: true, pixel: skyPixel });
    const skyReflect = makeSky({ disc: false, clouds: true, ground: false, bars: false });
    const skyEnvironment = makeSky({ disc: false, clouds: true, ground: true });

    // Drawn after opaque world with z = w so the rich sky only shades visible sky pixels.
    const domeGeo = new THREE.SphereGeometry(1, 48, 24);
    const domeMat = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    domeMat.colorNode = skyVisible(positionLocal);
    domeMat.vertexNode = Fn(() => {
      const clip = cameraProjectionMatrix.mul(vec4(modelViewMatrix.mul(vec4(positionLocal, 0)).xyz, 1));
      return vec4(clip.xy, clip.w, clip.w);
    })();

    const mesh = new THREE.Mesh(domeGeo, domeMat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1000;
    mesh.name = 'golden_line_sky';

    const envScene = new THREE.Scene();
    envScene.backgroundNode = skyEnvironment(positionWorldDirection);

    const linearKeys = ATMO_KEYS.map((k) => ({
      ...k,
      sunColorC: new THREE.Color(k.sunColor),
      skyZenithC: new THREE.Color(k.skyZenith),
      skyMidC: new THREE.Color(k.skyMid),
      skyHorizonSunC: new THREE.Color(k.skyHorizonSun),
      skyHorizonAwayC: new THREE.Color(k.skyHorizonAway),
      skyGlowC: new THREE.Color(k.skyGlow),
      fogSunC: new THREE.Color(k.fogSun),
      fogAwayC: new THREE.Color(k.fogAway),
      hemiSkyC: new THREE.Color(k.hemiSky),
      hemiGroundC: new THREE.Color(k.hemiGround),
      cloudLitC: new THREE.Color(k.cloudLit),
      cloudShadeC: new THREE.Color(k.cloudShade),
    }));

    const stormCool = new THREE.Color(0x46515f);
    const stormFog = new THREE.Color(0x5b6775);
    const tmpCol = new THREE.Color();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let boundScene: any = null;

    const follow = (
      camPos: { x: number; y: number; z: number },
      camera?: { fov?: number },
      bufferHeight = 900,
    ) => {
      for (let i = 0; i < RIDGE_LAYERS.length; i++) {
        const layer = RIDGE_LAYERS[i];
        const x = (camPos.x * layer.drift) / layer.tile + layer.at[0];
        const z = (camPos.z * layer.drift) / layer.tile + layer.at[1];
        ridgeShifts[i].value.set(x - Math.floor(x), z - Math.floor(z));
      }
      const fov = camera?.fov ?? 68;
      skyPixel.value = (Math.tan((fov * Math.PI) / 360) * 2) / Math.max(1, bufferHeight);
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const update = (snapshot: SimSnapshot, dt: number, scene?: any) => {
      const { weather, player, sector } = snapshot;

      const elevDeg = weather.sunElevationDeg;
      const elevRad = elevDeg * DEG_TO_RAD;
      const azRad = weather.sunAzimuthDeg * DEG_TO_RAD;
      const fx = Math.sin(azRad);
      const fz = -Math.cos(azRad);
      u.sunDir.value.set(Math.cos(elevRad) * fx, Math.sin(elevRad), Math.cos(elevRad) * fz).normalize();
      u.sunFlat.value.set(fx, fz).normalize();

      // Interpolate Golden Line palette keyed on solar elevation
      let idx = 0;
      while (idx < linearKeys.length - 2 && elevDeg > linearKeys[idx + 1].elev) idx++;
      const a = linearKeys[idx];
      const b = linearKeys[idx + 1];
      const rawT = Math.max(0, Math.min(1, (elevDeg - a.elev) / Math.max(0.01, b.elev - a.elev)));
      const smoothT = rawT * rawT * (3 - 2 * rawT);
      const t = rawT * 0.65 + smoothT * 0.35;
      const lerpNum = (x: number, y: number) => x + (y - x) * t;

      const storm = Math.min(1, weather.rainMmPerHr / 14 + Math.max(0, weather.cloudCover - 0.45) * 0.85);
      const cloudCover = Math.max(0.18, Math.min(0.95, weather.cloudCover * 0.85 + lerpNum(a.cloudAmount, b.cloudAmount) * 0.25));
      const sunVis = Math.max(0, Math.min(1, (elevDeg + 1.2) / 3.0)) * (1 - storm * 0.78);

      u.sunColor.value.copy(a.sunColorC).lerp(b.sunColorC, t);
      u.sunIntensity.value = lerpNum(a.sunIntensity, b.sunIntensity) * (1 - storm * 0.55);
      u.sunVisible.value = sunVis;

      u.zenith.value.copy(a.skyZenithC).lerp(b.skyZenithC, t).lerp(stormCool, storm * 0.58);
      u.mid.value.copy(a.skyMidC).lerp(b.skyMidC, t).lerp(stormCool, storm * 0.62);
      u.horizonSun.value.copy(a.skyHorizonSunC).lerp(b.skyHorizonSunC, t).multiplyScalar(1.08).lerp(stormFog, storm * 0.68);
      u.horizonAway.value.copy(a.skyHorizonAwayC).lerp(b.skyHorizonAwayC, t).lerp(stormFog, storm * 0.64);
      u.glow.value.copy(a.skyGlowC).lerp(b.skyGlowC, t);
      u.glowStrength.value = lerpNum(a.glow, b.glow) * (1 - storm * 0.72);

      u.fogSun.value.copy(a.fogSunC).lerp(b.fogSunC, t).lerp(stormFog, storm * 0.68);
      u.fogAway.value.copy(a.fogAwayC).lerp(b.fogAwayC, t).lerp(stormFog, storm * 0.65);

      const baseFog = Math.max(lerpNum(a.fogDensity, b.fogDensity), (sector.fogDensity + weather.fogDensity) * 0.42);
      u.fogDensity.value = Math.min(0.0055, baseFog);
      const valleyBaseDensity = lerpNum(a.valleyDensity, b.valleyDensity);
      const humidBoost = 0.65 + weather.humidity01 * 0.7 + (weather.dewCondensing ? 0.35 : 0);
      u.valleyDensity.value = Math.min(0.0045, valleyBaseDensity * humidBoost);
      u.valleyBase.value = player.position.y - 18;

      u.cloudLit.value.copy(a.cloudLitC).lerp(b.cloudLitC, t).lerp(stormFog, storm * 0.55);
      u.cloudShade.value.copy(a.cloudShadeC).lerp(b.cloudShadeC, t).lerp(stormCool, storm * 0.55);
      u.cloudAmount.value = cloudCover;
      u.stars.value = lerpNum(a.stars, b.stars) * (1 - cloudCover * 0.85);
      u.lightning.value = weather.lightningFlash01;

      tmpCol.copy(a.hemiGroundC).lerp(b.hemiGroundC, t);
      u.groundBounce.value.copy(tmpCol).multiplyScalar(0.8);
      u.bounce.value.copy(u.sunColor.value).multiplyScalar(u.sunIntensity.value * 0.032 * sunVis);
      u.groundFill.value = lerpNum(a.groundFill, b.groundFill);

      // Wind-driven cloud advection
      const windRad = (weather.windDirectionDeg + 180) * DEG_TO_RAD;
      const cloudSpeed = 0.00032 + Math.min(0.0012, weather.windSpeedMps * 0.00006);
      u.cloudShift.value.x += dt * Math.sin(windRad) * cloudSpeed;
      u.cloudShift.value.y += dt * -Math.cos(windRad) * cloudSpeed;

      follow(player.position);

      if (scene) {
        boundScene = scene;
        if (scene.fogNode !== fogNode) {
          scene.fogNode = fogNode;
        }
        if (scene.fog?.color) {
          scene.fog.color.copy(u.fogAway.value).lerp(u.fogSun.value, 0.45);
        }
      }
    };

    const dispose = () => {
      if (boundScene && boundScene.fogNode === fogNode) {
        boundScene.fogNode = null;
      }
      boundScene = null;
      domeGeo.dispose?.();
      domeMat.dispose?.();
    };

    const atmosphere: GoldenLineAtmosphereAPI = {
      uniforms: u,
      hazeColor,
      aerialAt,
      skyReflect,
      fogNode,
      envScene,
      follow,
    };

    return { mesh, atmosphere, update, dispose };
  } catch {
    return null;
  }
}
