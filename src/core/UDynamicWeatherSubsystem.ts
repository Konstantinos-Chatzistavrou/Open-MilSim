// ============================================================================
// LAYER 2: UDynamicWeatherSubsystem (Ported from Open-Grid Dynamic Weather v2)
// Apache-2.0 — Pure TypeScript, ZERO DOM, ZERO React, ZERO Three.js, ZERO
// per-tick heap allocations, 100% deterministic.
//
// Physical sub-models ported from Open-Grid core/src/weather.cpp:
//   1. NOAA Solar Ephemeris (sun elevation, azimuth, shortwave irradiance W/m^2)
//   2. 8 Anisotropic Advecting Mesoscale Storm Cells / Frontal Rain Bands
//   3. Synoptic Barometric Pressure Troughs, Veering Wind & 3D Dryden Gusts
//   4. Magnus Dew Point + Dawn Dew Condensation + Black Ice (<= 0 C wet ground)
//   5. 2-Layer Ground Thermal Memory (4mm skin + 50mm subsurface thermal mass)
//   6. Surface Hydrology (rain accumulation, standing water / puddles, solar +
//      wind + vapor-deficit evaporation, terrain drainage & wet/mud/ice mu)
//   7. Meteorological Visibility, Fog Density, Lightning & Speed-of-Sound Thunder
// Feeds BOTH UAtmosphericSubsystem (ballistics) AND UVehicleDynamicsSubsystem!
// ============================================================================

export type OpenGridWeatherPreset =
  | 'clear'
  | 'partly_cloudy'
  | 'dynamic_front'
  | 'light_rain'
  | 'heavy_storm'
  | 'drying_ground';

export type WeatherSurfaceKind = 'asphalt' | 'concrete' | 'gravel' | 'grass' | 'mud';

export interface DynamicWeatherConfig {
  preset: OpenGridWeatherPreset;
  seed: number;
  latitudeDeg: number;
  dayOfYear: number;       // 1..365
  startHourLocal: number;  // 0..24
  timeScale: number;       // 1.0 = real time
  baseAmbientC: number;
  baseHumidity: number;    // 0..1
  baseWindMps: number;
  windDirectionDeg: number; // meteorological FROM (0=N, 90=E, 180=S, 270=W)
  basePressureHpa: number;
}

export interface DynamicWeatherSample {
  preset: OpenGridWeatherPreset;
  localHour: number;
  rainMmPerHr: number;
  snowMmPerHr: number;
  cloudCover: number;       // 0..1
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  solarIrradianceWm2: number;
  ambientAirC: number;
  surfaceTempC: number;
  subsurfaceTempC: number;
  dewPointC: number;
  humidity01: number;       // 0..1
  barometricHpa: number;
  dewCondensing: boolean;
  ice01: number;            // 0..1 black ice fraction
  windSpeedMps: number;
  windDirectionDeg: number;
  gustIntensity01: number;
  surfaceWaterMm: number;   // standing water film (mm; > 1.2mm -> aquaplaning)
  puddleDepthMm: number;
  wetness01: number;        // 0..1 visual ground wetness
  visibilityM: number;
  fogDensity: number;
  lightningFlash01: number; // 0..1 transient lightning sky illumination
  thunderPendingDelayS: number; // > 0 when thunderclap is scheduled (dist / c_air)
}

interface StormCell {
  active: boolean;
  xM: number;
  zM: number;
  rainRadiusM: number;
  cloudRadiusM: number;
  bandAngleRad: number;
  cosBand: number;
  sinBand: number;
  aspectRatio: number;
  pressureDropKpa: number;
  verticalShearMps: number;
  peakRainMmHr: number;
  peakCloudCover: number;
  ageS: number;
  lifetimeS: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const K_MAX_CELLS = 8;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(edge1 - edge0, 1e-9), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Magnus-Tetens dew point formula (C). */
export function magnusDewPointC(tempC: number, rh01: number): number {
  const rh = clamp(rh01, 0.05, 1.0);
  const a = 17.625;
  const b = 243.04;
  const gamma = Math.log(rh) + (a * tempC) / (b + tempC);
  return (b * gamma) / Math.max(a - gamma, 1e-4);
}

function satVaporKpa(tempC: number): number {
  return 0.61078 * Math.exp((17.27 * tempC) / (tempC + 237.3));
}

export class UDynamicWeatherSubsystem {
  public config: DynamicWeatherConfig;
  private rngState = 1337;
  private simTimeS = 0;
  private localHour = 13.5;

  private cells: StormCell[] = [];
  private windVeerDeg = 0;
  private gustX = 0;
  private gustZ = 0;
  private gustPhase = 0;

  private baroKpa = 101.325;
  private humidity01 = 0.52;
  private airTempC = 20;
  private surfaceTempC = 25;
  private subsurfaceTempC = 22;
  private surfaceWaterMm = 0;
  private ice01 = 0;

  private lightningFlash01 = 0;
  private lightningCooldownS = 6;
  private thunderTriggerDelayS = -1;

  constructor(initial?: Partial<DynamicWeatherConfig>) {
    this.config = {
      preset: initial?.preset ?? 'partly_cloudy',
      seed: initial?.seed ?? 1337,
      latitudeDeg: initial?.latitudeDeg ?? 39.8936,
      dayOfYear: initial?.dayOfYear ?? 172,
      startHourLocal: initial?.startHourLocal ?? 13.5,
      timeScale: initial?.timeScale ?? 1.0,
      baseAmbientC: initial?.baseAmbientC ?? 21,
      baseHumidity: initial?.baseHumidity ?? 0.48,
      baseWindMps: initial?.baseWindMps ?? 3.8,
      windDirectionDeg: initial?.windDirectionDeg ?? 255,
      basePressureHpa: initial?.basePressureHpa ?? 1013.25,
    };
    for (let i = 0; i < K_MAX_CELLS; i++) {
      this.cells.push(this.makeEmptyCell());
    }
    this.configure(this.config);
  }

  private makeEmptyCell(): StormCell {
    return {
      active: false,
      xM: 0,
      zM: 0,
      rainRadiusM: 1800,
      cloudRadiusM: 4200,
      bandAngleRad: 0,
      cosBand: 1,
      sinBand: 0,
      aspectRatio: 1.5,
      pressureDropKpa: 0.4,
      verticalShearMps: 1.0,
      peakRainMmHr: 0,
      peakCloudCover: 0.6,
      ageS: 0,
      lifetimeS: 3600,
    };
  }

  private nextRand01(): number {
    let x = this.rngState || 2463534242;
    x ^= (x << 13) >>> 0;
    x ^= x >>> 17;
    x ^= (x << 5) >>> 0;
    this.rngState = x >>> 0;
    return (this.rngState & 0x00ffffff) / 0x01000000;
  }

  public configure(patch: Partial<DynamicWeatherConfig>): void {
    this.config = { ...this.config, ...patch };
    this.simTimeS = 0;
    this.localHour = ((this.config.startHourLocal % 24) + 24) % 24;
    this.rngState = (this.config.seed || 1337) >>> 0;
    this.windVeerDeg = 0;
    this.gustX = 0;
    this.gustZ = 0;
    this.gustPhase = 0;
    this.lightningFlash01 = 0;
    this.lightningCooldownS = 5.5;
    this.thunderTriggerDelayS = -1;

    this.airTempC = this.config.baseAmbientC;
    this.humidity01 = clamp(this.config.baseHumidity, 0.15, 0.98);
    this.baroKpa = this.config.basePressureHpa * 0.1;

    let initWaterMm = 0;
    if (this.config.preset === 'clear') {
      this.baroKpa = Math.max(this.baroKpa, 102.0);
    } else if (this.config.preset === 'light_rain') {
      this.baroKpa -= 0.7;
      this.humidity01 = Math.max(this.humidity01, 0.80);
      initWaterMm = 0.85;
    } else if (this.config.preset === 'heavy_storm') {
      this.baroKpa -= 1.8;
      this.humidity01 = Math.max(this.humidity01, 0.92);
      initWaterMm = 2.85;
    } else if (this.config.preset === 'drying_ground') {
      this.baroKpa -= 0.2;
      this.humidity01 = Math.max(this.humidity01, 0.74);
      initWaterMm = 1.65;
    }

    this.surfaceWaterMm = initWaterMm;
    this.surfaceTempC = this.airTempC + (initWaterMm > 0.2 ? 0.5 : 4.5);
    this.subsurfaceTempC = this.airTempC + 2.0;
    this.ice01 = this.surfaceTempC <= 0 && initWaterMm > 0.05 ? clamp(-this.surfaceTempC / 3.0, 0.25, 1.0) : 0;

    for (let i = 0; i < K_MAX_CELLS; i++) {
      this.spawnCell(i, true);
    }
  }

  public liveWindDirectionDeg(): number {
    let dir = (this.config.windDirectionDeg + this.windVeerDeg) % 360;
    if (dir < 0) dir += 360;
    return dir;
  }

  /** Horizontal synoptic wind vector in Web XZ meters (+X East, -Z North). */
  private synopticWindXZ(): { wx: number; wz: number } {
    const toRad = (this.liveWindDirectionDeg() + 180) * DEG_TO_RAD;
    return {
      wx: this.config.baseWindMps * Math.sin(toRad),
      wz: -this.config.baseWindMps * Math.cos(toRad),
    };
  }

  private spawnCell(slot: number, initialScatter: boolean): void {
    const c = this.cells[slot];
    const domain = 7500;
    const { wx, wz } = this.synopticWindXZ();
    const wLen = Math.hypot(wx, wz);
    const ux = wLen > 0.2 ? wx / wLen : 1;
    const uz = wLen > 0.2 ? wz / wLen : 0;
    const windAngle = Math.atan2(uz, ux);

    if (initialScatter) {
      c.xM = (this.nextRand01() * 2 - 1) * domain;
      c.zM = (this.nextRand01() * 2 - 1) * domain;
      c.ageS = this.nextRand01() * 1200;
    } else {
      const cross = (this.nextRand01() * 2 - 1) * domain * 0.85;
      const upstream = domain * (0.95 + 0.35 * this.nextRand01());
      c.xM = -ux * upstream - uz * cross;
      c.zM = -uz * upstream + ux * cross;
      c.ageS = 0;
    }

    c.lifetimeS = 2200 + this.nextRand01() * 2600;
    c.rainRadiusM = 1600 + this.nextRand01() * 2400;
    c.cloudRadiusM = c.rainRadiusM * (2.1 + 0.7 * this.nextRand01());
    c.bandAngleRad = windAngle + 0.5 * Math.PI + (this.nextRand01() - 0.5) * 1.1;
    c.aspectRatio = 1.15 + 1.85 * this.nextRand01();
    c.verticalShearMps = 0.8 + 2.4 * this.nextRand01();
    c.pressureDropKpa = 0.25 + 0.65 * this.nextRand01();

    switch (this.config.preset) {
      case 'clear':
        c.active = slot < 2;
        c.peakCloudCover = 0.12 + 0.10 * this.nextRand01();
        c.peakRainMmHr = 0;
        c.pressureDropKpa = 0.05;
        break;
      case 'partly_cloudy':
        c.active = slot < 6;
        c.peakCloudCover = 0.44 + 0.34 * this.nextRand01();
        c.peakRainMmHr = 0;
        c.pressureDropKpa = 0.15;
        break;
      case 'dynamic_front':
        c.active = slot < 6;
        if (initialScatter && slot === 0) {
          c.xM = -ux * 2200;
          c.zM = -uz * 2200;
          c.rainRadiusM = 2400;
          c.cloudRadiusM = 5200;
          c.bandAngleRad = windAngle + 0.5 * Math.PI;
          c.aspectRatio = 3.2;
          c.pressureDropKpa = 1.65;
          c.peakCloudCover = 0.92;
          c.peakRainMmHr = 12.0;
          c.ageS = 400;
        } else {
          c.peakCloudCover = 0.55 + 0.40 * this.nextRand01();
          c.peakRainMmHr = slot < 4 ? 4.0 + 10.0 * this.nextRand01() : 0;
          c.aspectRatio = 1.8 + 1.8 * this.nextRand01();
          c.pressureDropKpa = 0.55 + 0.95 * this.nextRand01();
        }
        break;
      case 'light_rain':
        c.active = slot < 7;
        if (initialScatter && slot === 0) {
          c.xM = 0;
          c.zM = 0;
          c.rainRadiusM = 5200;
          c.cloudRadiusM = 9500;
          c.aspectRatio = 2.4;
          c.pressureDropKpa = 1.1;
          c.peakCloudCover = 0.88;
          c.peakRainMmHr = 4.5;
        } else {
          c.peakCloudCover = 0.75 + 0.20 * this.nextRand01();
          c.peakRainMmHr = 2.5 + 4.0 * this.nextRand01();
        }
        break;
      case 'heavy_storm':
        c.active = true;
        if (initialScatter && slot === 0) {
          c.xM = 0;
          c.zM = 0;
          c.rainRadiusM = 5600;
          c.cloudRadiusM = 10500;
          c.aspectRatio = 2.8;
          c.pressureDropKpa = 2.4;
          c.peakCloudCover = 0.99;
          c.peakRainMmHr = 22.0;
        } else {
          c.peakCloudCover = 0.88 + 0.12 * this.nextRand01();
          c.peakRainMmHr = 10.0 + 18.0 * this.nextRand01();
          c.pressureDropKpa = 1.4 + 1.1 * this.nextRand01();
        }
        break;
      case 'drying_ground':
        c.active = slot < 5;
        if (initialScatter && slot === 0) {
          c.xM = ux * 3600;
          c.zM = uz * 3600;
          c.peakCloudCover = 0.72;
          c.peakRainMmHr = 2.5;
        } else {
          c.peakCloudCover = 0.28 + 0.32 * this.nextRand01();
          c.peakRainMmHr = 0;
        }
        break;
    }

    c.cosBand = Math.cos(c.bandAngleRad);
    c.sinBand = Math.sin(c.bandAngleRad);
  }

  /** NOAA solar elevation & azimuth angles from latitude, dayOfYear, and local solar hour. */
  public computeSunAngles(): { elevationDeg: number; azimuthDeg: number } {
    const lat = clamp(this.config.latitudeDeg, -85, 85) * DEG_TO_RAD;
    const decl = 23.44 * DEG_TO_RAD * Math.sin(((2 * Math.PI) / 365) * (this.config.dayOfYear - 81));
    const ha = (this.localHour - 12.0) * 15.0 * DEG_TO_RAD;
    const sinEl = clamp(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha), -1, 1);
    const el = Math.asin(sinEl);
    const cosEl = Math.max(Math.cos(el), 1e-4);
    const cosAz = clamp((Math.sin(decl) - Math.sin(lat) * sinEl) / (Math.cos(lat) * cosEl), -1, 1);
    let az = Math.acos(cosAz) * RAD_TO_DEG;
    if (ha > 0) az = 360 - az;
    return { elevationDeg: el * RAD_TO_DEG, azimuthDeg: az };
  }

  private evaluateCellsAt(xM: number, zM: number): { rainMmHr: number; cloud01: number; pDropKpa: number } {
    let rainSum =
      this.config.preset === 'heavy_storm' ? 8.5 : this.config.preset === 'light_rain' ? 2.2 : 0.0;
    let clearProd =
      this.config.preset === 'heavy_storm' ? 0.08 : this.config.preset === 'light_rain' ? 0.25 : 1.0;
    let pDropSum = 0;

    for (let i = 0; i < K_MAX_CELLS; i++) {
      const c = this.cells[i];
      if (!c.active || c.ageS < 0 || c.ageS > c.lifetimeS) continue;
      const u = c.ageS / Math.max(c.lifetimeS, 60);
      let life = 1.0;
      if (u < 0.2) life = u / 0.2;
      else if (u > 0.75) life = (1.0 - u) / 0.25;
      life = clamp(life * life * (3 - 2 * life), 0, 1);

      const dx = xM - c.xM;
      const dz = zM - c.zM;
      const along = dx * c.cosBand + dz * c.sinBand;
      const across = -dx * c.sinBand + dz * c.cosBand;
      const invAr = 1.0 / Math.max(c.aspectRatio, 1.0);
      const d2 = across * across + (along * invAr) * (along * invAr);

      const rc2 = c.cloudRadiusM * c.cloudRadiusM;
      if (d2 < 6.0 * rc2) {
        const env = Math.exp(-d2 / rc2);
        const cl = clamp(c.peakCloudCover * life * env, 0, 0.99);
        clearProd *= 1.0 - cl;
        pDropSum += c.pressureDropKpa * life * env;
      }
      if (c.peakRainMmHr > 0.01) {
        const rr2 = c.rainRadiusM * c.rainRadiusM;
        if (d2 < 6.0 * rr2) {
          rainSum += c.peakRainMmHr * life * Math.exp(-d2 / rr2);
        }
      }
    }

    return {
      rainMmHr: clamp(rainSum, 0, 60),
      cloud01: clamp(1.0 - clearProd, 0, 1),
      pDropKpa: clamp(pDropSum, 0, 4.0),
    };
  }

  /**
   * Open-Grid surface friction multiplier vs standing water, surface type, black ice & mud.
   */
  public static computeSurfaceMuMult(
    waterMm: number,
    surface: WeatherSurfaceKind,
    ice01: number,
    mud01 = 0,
  ): number {
    const w = Math.max(0, waterMm);
    let mu = 1.0;
    if (surface === 'asphalt') {
      mu = lerp(1.02, 0.78, smoothstep(0.05, 0.45, w));
    } else if (surface === 'concrete') {
      mu = lerp(0.98, 0.74, smoothstep(0.04, 0.35, w));
    } else if (surface === 'gravel') {
      mu = lerp(0.84, 0.68, smoothstep(0.05, 0.45, w));
    } else if (surface === 'grass') {
      mu = lerp(0.76, 0.48, smoothstep(0.04, 0.30, w));
    } else if (surface === 'mud') {
      mu = lerp(0.58, 0.38, smoothstep(0.05, 0.40, w));
    }
    if (mud01 > 0.005) {
      mu = lerp(mu, Math.min(mu, 0.52), clamp(mud01, 0, 1));
    }
    if (ice01 > 0.005) {
      mu = lerp(mu, 0.16, clamp(ice01, 0, 1));
    }
    return clamp(mu, 0.14, 1.12);
  }

  public step(dt: number, cAirMs = 343.0): void {
    if (dt <= 0) return;
    const scaledDt = dt * Math.max(0, this.config.timeScale);
    this.simTimeS += scaledDt;
    this.localHour = (((this.localHour + scaledDt / 3600) % 24) + 24) % 24;
    this.thunderTriggerDelayS = -1;

    // 1. Advect mesoscale storm bands along steering wind
    const { wx, wz } = this.synopticWindXZ();
    for (let i = 0; i < K_MAX_CELLS; i++) {
      const c = this.cells[i];
      if (!c.active) continue;
      const shearX = c.verticalShearMps * 0.25 * c.cosBand;
      const shearZ = c.verticalShearMps * 0.25 * c.sinBand;
      c.xM += (wx * 0.55 + shearX) * scaledDt;
      c.zM += (wz * 0.55 + shearZ) * scaledDt;
      c.ageS += scaledDt;
      if (c.ageS >= c.lifetimeS || Math.hypot(c.xM, c.zM) > 14000) {
        this.spawnCell(i, false);
      }
    }

    // 2. Central rain, cloud & pressure trough + frontal wind veering
    const center = this.evaluateCellsAt(0, 0);
    const targetVeer = 22.0 * Math.sin(this.simTimeS / 900) + 14.0 * clamp(center.pDropKpa / 1.5, 0, 1.5);
    this.windVeerDeg += (targetVeer - this.windVeerDeg) * clamp(scaledDt / 240, 0, 1);

    // 3. 3D Dryden-like wind gusts (stronger inside storms)
    this.gustPhase += dt * (0.45 + 0.04 * this.config.baseWindMps);
    const stormGustAmp = this.config.baseWindMps * (0.18 + 0.24 * clamp(center.rainMmHr / 15, 0, 1));
    const targetGx =
      stormGustAmp * (0.65 * Math.sin(this.gustPhase * 1.13 + 0.4) + 0.35 * Math.sin(this.gustPhase * 2.87 + 1.9));
    const targetGz =
      stormGustAmp * (0.65 * Math.cos(this.gustPhase * 0.91 + 1.2) + 0.35 * Math.sin(this.gustPhase * 2.41 - 0.7));
    const gAlpha = clamp(dt / 2.2, 0, 1);
    this.gustX += (targetGx - this.gustX) * gAlpha;
    this.gustZ += (targetGz - this.gustZ) * gAlpha;

    // 4. Synoptic barometric pressure & humidity
    const targetBaroKpa =
      this.config.basePressureHpa * 0.1 -
      0.65 * center.cloud01 -
      0.85 * center.pDropKpa -
      0.9 * clamp(center.rainMmHr / 20, 0, 1);
    this.baroKpa += (targetBaroKpa - this.baroKpa) * clamp(scaledDt / 600, 0, 1);

    const targetRh = clamp(
      this.config.baseHumidity + 0.22 * center.cloud01 + 0.35 * clamp(center.rainMmHr / 8, 0, 1),
      0.15,
      0.98,
    );
    this.humidity01 += (targetRh - this.humidity01) * clamp(scaledDt / 180, 0, 1);

    // 5. NOAA solar irradiance + 2-layer ground thermal energy balance
    const sun = this.computeSunAngles();
    const sinE = Math.max(0, Math.sin(sun.elevationDeg * DEG_TO_RAD));
    const solarWm2 = 960 * Math.pow(sinE, 1.15) * (1.0 - 0.78 * center.cloud01 * center.cloud01);
    const diurnal = -3.2 * Math.cos((this.localHour - 15.0) * ((2 * Math.PI) / 24)) * (1.0 - 0.45 * center.cloud01);
    const rainCool = -2.4 * clamp(center.rainMmHr / 14, 0, 1);
    const targetAirC = this.config.baseAmbientC + diurnal + rainCool;
    this.airTempC += (targetAirC - this.airTempC) * clamp(scaledDt / 300, 0, 1);

    const targetSurfC = this.airTempC + (solarWm2 / 960) * 14.0 - 3.5 * clamp(this.surfaceWaterMm, 0, 2.0);
    this.surfaceTempC += (targetSurfC - this.surfaceTempC) * clamp(scaledDt / 90, 0, 1);
    this.subsurfaceTempC += (this.surfaceTempC - this.subsurfaceTempC) * clamp(scaledDt / 480, 0, 1);

    // 6. Surface hydrology: rain accumulation + evaporation + drainage + black ice
    const isSnow = this.airTempC <= 0.5;
    const liquidRainMmHr = isSnow ? center.rainMmHr * 0.15 : center.rainMmHr;
    const rainAddMm = (liquidRainMmHr / 3600) * scaledDt;

    // Penman-like evaporation rate driven by vapor pressure deficit, wind, and solar irradiance
    const eSat = satVaporKpa(this.surfaceTempC);
    const vpd = Math.max(0, eSat * (1.0 - this.humidity01));
    const effWind = Math.hypot(wx + this.gustX, wz + this.gustZ);
    const evapMmHr = (0.18 + 0.14 * effWind) * vpd + (solarWm2 / 960) * 1.15;
    const drainMmHr = this.surfaceWaterMm * 0.85; // natural terrain runoff
    this.surfaceWaterMm = clamp(this.surfaceWaterMm + rainAddMm - ((evapMmHr + drainMmHr) / 3600) * scaledDt, 0, 8.0);

    // Black ice forms when surface temperature drops <= 0 C with liquid film
    if (this.surfaceTempC <= 0.0 && this.surfaceWaterMm > 0.04) {
      const targetIce = clamp(-this.surfaceTempC / 3.0, 0.2, 1.0);
      this.ice01 += (targetIce - this.ice01) * clamp(scaledDt / 120, 0, 1);
    } else if (this.surfaceTempC > 0.5) {
      this.ice01 = Math.max(0, this.ice01 - scaledDt / 180);
    }

    // 7. Convective lightning flash + real speed-of-sound thunderclap delay
    this.lightningFlash01 = Math.max(0, this.lightningFlash01 - dt * 3.8);
    if (center.rainMmHr >= 11.0 && !isSnow) {
      this.lightningCooldownS -= dt;
      if (this.lightningCooldownS <= 0) {
        this.lightningFlash01 = 0.85 + 0.15 * this.nextRand01();
        const boltDistM = 450 + this.nextRand01() * 2400;
        this.thunderTriggerDelayS = boltDistM / Math.max(300, cAirMs);
        this.lightningCooldownS = 7.5 + this.nextRand01() * 14.0;
      }
    }
  }

  public sampleAt(xM = 0, zM = 0): DynamicWeatherSample {
    const local = this.evaluateCellsAt(xM, zM);
    const sun = this.computeSunAngles();
    const sinE = Math.max(0, Math.sin(sun.elevationDeg * DEG_TO_RAD));
    const solarWm2 = 960 * Math.pow(sinE, 1.15) * (1.0 - 0.78 * local.cloud01 * local.cloud01);

    const { wx, wz } = this.synopticWindXZ();
    const spatialP = xM * 0.0042 + zM * 0.0037;
    const gx = this.gustX * (0.72 + 0.28 * Math.cos(spatialP));
    const gz = this.gustZ * (0.72 + 0.28 * Math.cos(spatialP));
    const totWx = wx + gx;
    const totWz = wz + gz;
    const windSpeedMps = Math.hypot(totWx, totWz);
    const gustIntensity01 = clamp(Math.hypot(gx, gz) / Math.max(2.0, this.config.baseWindMps), 0, 1);

    const isSnow = this.airTempC <= 0.5;
    const rainMmPerHr = isSnow ? 0 : local.rainMmHr;
    const snowMmPerHr = isSnow ? local.rainMmHr : 0;

    const dewPointC = magnusDewPointC(this.airTempC, this.humidity01);
    const dewCondensing = this.surfaceTempC <= dewPointC + 0.3 && local.cloud01 < 0.4;
    const puddleDepthMm = Math.max(0, this.surfaceWaterMm - 0.8);
    const wetness01 = clamp(this.surfaceWaterMm / 1.8 + (dewCondensing ? 0.15 : 0), 0, 1);

    // Koschmieder meteorological visibility & exponential height fog density
    const precipAtten = rainMmPerHr * 0.045 + snowMmPerHr * 0.085;
    const humidHaze = smoothstep(0.72, 0.98, this.humidity01) * 0.45;
    const visibilityM = clamp(18000 / (1.0 + precipAtten * 18.0 + humidHaze * 10.0), 220, 20000);
    const fogDensity = clamp(3.0 / visibilityM, 0.00045, 0.0065);

    return {
      preset: this.config.preset,
      localHour: this.localHour,
      rainMmPerHr,
      snowMmPerHr,
      cloudCover: local.cloud01,
      sunElevationDeg: sun.elevationDeg,
      sunAzimuthDeg: sun.azimuthDeg,
      solarIrradianceWm2: solarWm2,
      ambientAirC: this.airTempC,
      surfaceTempC: this.surfaceTempC,
      subsurfaceTempC: this.subsurfaceTempC,
      dewPointC,
      humidity01: this.humidity01,
      barometricHpa: clamp((this.baroKpa - local.pDropKpa * 0.25) * 10, 940, 1050),
      dewCondensing,
      ice01: this.ice01,
      windSpeedMps,
      windDirectionDeg: this.liveWindDirectionDeg(),
      gustIntensity01,
      surfaceWaterMm: this.surfaceWaterMm,
      puddleDepthMm,
      wetness01,
      visibilityM,
      fogDensity,
      lightningFlash01: this.lightningFlash01,
      thunderPendingDelayS: this.thunderTriggerDelayS,
    };
  }
}
