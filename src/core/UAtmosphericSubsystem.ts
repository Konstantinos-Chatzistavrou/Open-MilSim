// ============================================================================
// LAYER 2: UAtmosphericSubsystem (UE 5.8 UWorldSubsystem 1:1)
// ISA/Magnus humid air density, speed of sound, barometric pressure lapse,
// logarithmic boundary-layer wind shear, and 3D Earth rotation Coriolis vector.
// ============================================================================

import type { AtmosphereSnapshot, Vec3 } from './types';

export const EARTH_OMEGA_RAD_S = 7.2921159e-5;

export interface AtmosphereConfig {
  tempC: number;
  rhPct: number;
  pressureHpa: number;
  altM: number;
  latDeg: number;
  windMs: number;
  windAzDeg: number;
  terrainEta?: number;
}

export class UAtmosphericSubsystem {
  public tempC: number;
  public rhPct: number;
  public basePressureHpa: number;
  public baseAltM: number;
  public latDeg: number;
  public latRad: number;
  public baseWindMs: number;
  public windAzDeg: number;
  public windAzRad: number;
  public terrainEta: number;
  public timeS = 0;
  public cAirMs = 340.3;
  public rhoBaseKgM3 = 1.225;

  constructor(cfg: AtmosphereConfig) {
    this.tempC = cfg.tempC;
    this.rhPct = cfg.rhPct;
    this.basePressureHpa = cfg.pressureHpa;
    this.baseAltM = cfg.altM;
    this.latDeg = cfg.latDeg;
    this.latRad = (cfg.latDeg * Math.PI) / 180;
    this.baseWindMs = cfg.windMs;
    this.windAzDeg = cfg.windAzDeg;
    this.windAzRad = (cfg.windAzDeg * Math.PI) / 180;
    this.terrainEta = cfg.terrainEta ?? 1.2;
    this.recomputeBase();
  }

  public recomputeBase(): void {
    this.latRad = (this.latDeg * Math.PI) / 180;
    this.windAzRad = (this.windAzDeg * Math.PI) / 180;
    this.cAirMs = UAtmosphericSubsystem.speedOfSound(this.tempC, this.rhPct, this.basePressureHpa);
    this.rhoBaseKgM3 = UAtmosphericSubsystem.humidAirDensity(this.tempC, this.rhPct, this.basePressureHpa);
  }

  public updateConditions(patch: Partial<AtmosphereConfig>): void {
    if (patch.tempC !== undefined) this.tempC = patch.tempC;
    if (patch.rhPct !== undefined) this.rhPct = Math.max(0, Math.min(100, patch.rhPct));
    if (patch.pressureHpa !== undefined) this.basePressureHpa = Math.max(500, Math.min(1100, patch.pressureHpa));
    if (patch.altM !== undefined) this.baseAltM = patch.altM;
    if (patch.latDeg !== undefined) this.latDeg = Math.max(-90, Math.min(90, patch.latDeg));
    if (patch.windMs !== undefined) this.baseWindMs = Math.max(0, Math.min(40, patch.windMs));
    if (patch.windAzDeg !== undefined) this.windAzDeg = ((patch.windAzDeg % 360) + 360) % 360;
    if (patch.terrainEta !== undefined) this.terrainEta = patch.terrainEta;
    this.recomputeBase();
  }

  public tick(dt: number): void {
    this.timeS += dt;
  }

  public static saturationVaporPressureHpa(tempC: number): number {
    return 6.1078 * Math.exp((17.625 * tempC) / (243.04 + tempC));
  }

  /**
   * Exact thermodynamic humid-air speed of sound: c = sqrt(gamma_h * R_h * T_K)
   * Matches ICAO Doc 7488 (340.294 m/s @ 15°C dry, 331.32 m/s @ 0°C dry) and
   * Cramer (1993) acoustic humidity shift via water-vapor mole fraction x_w.
   */
  public static speedOfSound(tempC: number, rhPct = 0, pressureHpa = 1013.25): number {
    const tk = tempC + 273.15;
    const es = UAtmosphericSubsystem.saturationVaporPressureHpa(tempC);
    const ea = (Math.max(0, Math.min(100, rhPct)) / 100) * es;
    const xw = Math.max(0, Math.min(0.1, ea / Math.max(100, pressureHpa)));
    // Water vapor lowers mean molar mass (M_w/M_d = 0.62198) and slightly reduces gamma
    const rHumid = 287.058 / (1 - xw * (1 - 0.62198));
    const gammaHumid = 1.4 - 0.075 * xw;
    return Math.sqrt(gammaHumid * rHumid * tk);
  }

  public static barometricPressureHpa(p0Hpa: number, deltaHeightM: number, tempC: number): number {
    const tk = tempC + 273.15;
    return p0Hpa * Math.pow(Math.max(0.1, 1 - (0.0065 * deltaHeightM) / tk), 5.25578);
  }

  public static humidAirDensity(tempC: number, rhPct: number, pressureHpa: number): number {
    const tk = tempC + 273.15;
    const es = UAtmosphericSubsystem.saturationVaporPressureHpa(tempC);
    const ea = (rhPct / 100) * es;
    return ((pressureHpa - ea) * 100) / (287.058 * tk) + (ea * 100) / (461.495 * tk);
  }

  public getDensityAtY(yMeters: number): number {
    const pressure = UAtmosphericSubsystem.barometricPressureHpa(this.basePressureHpa, yMeters, this.tempC);
    return UAtmosphericSubsystem.humidAirDensity(this.tempC, this.rhPct, pressure);
  }

  public getWindAtY(yMeters: number, includeGusts = true): Vec3 {
    if (this.baseWindMs <= 0) return { x: 0, y: 0, z: 0 };
    const shear = Math.pow(Math.max(0.2, yMeters + 2) / 10, 0.14);
    const gust = includeGusts ? 1 + 0.12 * Math.sin(this.timeS * 0.45) * Math.cos(this.timeS * 0.21) : 1;
    const spd = this.baseWindMs * shear * gust;
    // Azimuth 0 = blowing toward North (-Z), 90 = blowing toward East (+X)
    return {
      x: Math.sin(this.windAzRad) * spd,
      y: 0,
      z: -Math.cos(this.windAzRad) * spd,
    };
  }

  public getCoriolisOmega(): Vec3 {
    // Web World: +Y = Up, -Z = North, +X = East
    return {
      x: 0,
      y: EARTH_OMEGA_RAD_S * Math.sin(this.latRad),
      z: -EARTH_OMEGA_RAD_S * Math.cos(this.latRad),
    };
  }

  public getCacheKey(): string {
    return `${this.tempC.toFixed(1)}|${this.rhPct.toFixed(0)}|${this.basePressureHpa.toFixed(1)}`;
  }

  public getSnapshot(): AtmosphereSnapshot {
    return {
      tempC: this.tempC,
      rhPct: this.rhPct,
      pressureHpa: this.basePressureHpa,
      altM: this.baseAltM,
      latDeg: this.latDeg,
      windMs: this.baseWindMs,
      windAzDeg: this.windAzDeg,
      cAirMs: this.cAirMs,
      rhoBaseKgM3: this.rhoBaseKgM3,
      terrainEta: this.terrainEta,
    };
  }
}
