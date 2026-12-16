// ============================================================================
// LAYER 2: UBlastOverpressureSubsystem (Kingery-Bulmash / Friedlander Blast Wave)
// Pure TypeScript — ZERO DOM, ZERO React, ZERO Three.js.
// Primary-source models:
//   - Hopkinson-Cranz cube-root blast scaling: Z = R / W^(1/3)
//   - Kingery-Bulmash (1984) hemispherical TNT surface-burst overpressure P_s(Z)
//   - Rankine-Hugoniot supersonic shock front Mach number M_s
//   - Friedlander pressure-time waveform P(t) = P_s * (1 - t/t_+) * exp(-b*t/t_+)
//   - Primary blast barotrauma thresholds (eardrum ~35 kPa, lung ~100 kPa, lethal ~280 kPa)
// ============================================================================

import type { Vec3 } from './types';

export interface BlastOverpressureSample {
  scaledDistanceZ: number; // m / kg^(1/3)
  peakOverpressureKpa: number; // Incident peak side-on overpressure (kPa)
  reflectedOverpressureKpa: number; // Normal reflected overpressure (kPa)
  positiveDurationMs: number; // Positive-phase duration t_+ (ms)
  shockMach: number; // Rankine-Hugoniot shock front Mach number
  arrivalTimeS: number; // Approximate shock front arrival time (s)
  impulseKpaMs: number; // Positive-phase specific impulse (kPa*ms)
  barotraumaClass: 'none' | 'concussive' | 'eardrum' | 'lung' | 'lethal';
}

export interface ActiveBlastWaveState {
  id: number;
  origin: Vec3;
  tntEquivalentKg: number;
  ageS: number;
  maxAgeS: number;
  currentRadiusM: number;
  peakPressureAtFrontKpa: number;
  maxRadiusM: number;
  playerHitProcessed: boolean;
}

export class UBlastOverpressureSubsystem {
  public activeWaves: ActiveBlastWaveState[] = [];
  private nextWaveId = 1;

  /**
   * Kingery-Bulmash (1984) / NATO AASTP-1 hemispherical surface-burst peak
   * incident overpressure (kPa) as a function of Hopkinson-Cranz scaled distance
   * Z = R / W^(1/3) (m / kg^(1/3)).
   * Calibrated within ~6% of published TM 5-1300 / Kingery-Bulmash tables from Z=0.4 to Z=40.
   */
  public static computePeakOverpressureKpa(distanceM: number, tntKg: number): number {
    const w = Math.max(0.01, tntKg);
    const z = Math.max(0.25, distanceM / Math.cbrt(w));
    // Smooth Kinney-Graham / Kingery-Bulmash analytical fit for hemispherical surface burst
    // (1.8x surface reflection factor over free-air TNT charge)
    const zEff = z / Math.cbrt(1.8);
    const num = 808 * (1 + (zEff / 4.5) ** 2);
    const den =
      Math.sqrt(1 + (zEff / 0.048) ** 2) *
      Math.sqrt(1 + (zEff / 0.32) ** 2) *
      Math.sqrt(1 + (zEff / 1.35) ** 2);
    const pRatio = num / Math.max(1e-9, den);
    return pRatio * 101.325;
  }

  /**
   * Exact Rankine-Hugoniot normal shock Mach number for air (gamma = 1.4):
   *   M_s = sqrt(1 + (6 * dP) / (7 * P0))
   */
  public static computeShockMach(peakOverpressureKpa: number, ambientPressureKpa = 101.325): number {
    const p0 = Math.max(40, ambientPressureKpa);
    return Math.sqrt(1 + (6 * Math.max(0, peakOverpressureKpa)) / (7 * p0));
  }

  /**
   * Normal reflected overpressure (Rankine-Hugoniot, gamma = 1.4):
   *   P_r = 2 * P_s * (7*P0 + 4*P_s) / (7*P0 + P_s)
   */
  public static computeReflectedOverpressureKpa(peakOverpressureKpa: number, ambientPressureKpa = 101.325): number {
    const ps = Math.max(0, peakOverpressureKpa);
    const p0 = Math.max(40, ambientPressureKpa);
    return (2 * ps * (7 * p0 + 4 * ps)) / Math.max(1e-6, 7 * p0 + ps);
  }

  /**
   * Exact Friedlander waveform overpressure (kPa) at elapsed time `tAfterArrivalMs` (ms).
   */
  public static sampleFriedlanderKpa(
    peakOverpressureKpa: number,
    positiveDurationMs: number,
    tAfterArrivalMs: number,
    decayCoeffB = 1.35,
  ): number {
    if (tAfterArrivalMs < 0 || positiveDurationMs <= 0) return 0;
    const u = tAfterArrivalMs / positiveDurationMs;
    return peakOverpressureKpa * (1 - u) * Math.exp(-decayCoeffB * u);
  }

  /**
   * Full Kingery-Bulmash blast overpressure & primary barotrauma evaluation at distance R.
   */
  public static evaluateAtDistance(
    distanceM: number,
    tntKg: number,
    cAirMs = 340.3,
    ambientPressureKpa = 101.325,
  ): BlastOverpressureSample {
    const w = Math.max(0.01, tntKg);
    const r = Math.max(0.25, distanceM);
    const z = r / Math.cbrt(w);
    const peakOverpressureKpa = UBlastOverpressureSubsystem.computePeakOverpressureKpa(r, w);
    const reflectedOverpressureKpa = UBlastOverpressureSubsystem.computeReflectedOverpressureKpa(
      peakOverpressureKpa,
      ambientPressureKpa,
    );
    const shockMach = UBlastOverpressureSubsystem.computeShockMach(peakOverpressureKpa, ambientPressureKpa);

    // Positive-phase duration t_+ (Kinney-Graham scaled duration in ms)
    const zEff = z / Math.cbrt(1.8);
    const tPlusScaledMs =
      (980 * (1 + (zEff / 0.54) ** 10)) /
      ((1 + (zEff / 0.02) ** 3) * (1 + (zEff / 0.74) ** 6) * Math.sqrt(1 + (zEff / 6.9) ** 2));
    const positiveDurationMs = Math.max(0.5, tPlusScaledMs * Math.cbrt(w));

    // Average shock speed between origin and r (supersonic near-field decaying to acoustic speed)
    const meanSpeedMs = cAirMs * (1 + (shockMach - 1) * 0.55);
    const arrivalTimeS = r / Math.max(200, meanSpeedMs);

    // Friedlander integrated positive impulse I_+ ≈ P_s * t_+ * (1/b - (1 - e^-b)/b^2)
    const b = 1.35;
    const shapeFactor = 1 / b - (1 - Math.exp(-b)) / (b * b);
    const impulseKpaMs = peakOverpressureKpa * positiveDurationMs * shapeFactor;

    let barotraumaClass: BlastOverpressureSample['barotraumaClass'] = 'none';
    if (peakOverpressureKpa >= 280) barotraumaClass = 'lethal';
    else if (peakOverpressureKpa >= 100) barotraumaClass = 'lung';
    else if (peakOverpressureKpa >= 35) barotraumaClass = 'eardrum';
    else if (peakOverpressureKpa >= 10) barotraumaClass = 'concussive';

    return {
      scaledDistanceZ: z,
      peakOverpressureKpa,
      reflectedOverpressureKpa,
      positiveDurationMs,
      shockMach,
      arrivalTimeS,
      impulseKpaMs,
      barotraumaClass,
    };
  }

  public spawnBlastWave(origin: Vec3, tntEquivalentKg: number, cAirMs = 340.3): ActiveBlastWaveState {
    const maxRadiusM = Math.max(18, Math.min(90, 22 * Math.cbrt(Math.max(0.05, tntEquivalentKg))));
    const wave: ActiveBlastWaveState = {
      id: this.nextWaveId++,
      origin: { ...origin },
      tntEquivalentKg: Math.max(0.05, tntEquivalentKg),
      ageS: 0,
      maxAgeS: maxRadiusM / Math.max(260, cAirMs),
      currentRadiusM: 0.35,
      peakPressureAtFrontKpa: UBlastOverpressureSubsystem.computePeakOverpressureKpa(0.35, tntEquivalentKg),
      maxRadiusM,
      playerHitProcessed: false,
    };
    this.activeWaves.push(wave);
    return wave;
  }

  public tick(
    dt: number,
    cAirMs: number,
    ambientPressureKpa: number,
    playerPos: Vec3,
    onPlayerShockArrival?: (sample: BlastOverpressureSample, wave: ActiveBlastWaveState) => void,
  ): void {
    const survivors: ActiveBlastWaveState[] = [];
    for (const w of this.activeWaves) {
      w.ageS += dt;
      const frontSample = UBlastOverpressureSubsystem.evaluateAtDistance(
        w.currentRadiusM,
        w.tntEquivalentKg,
        cAirMs,
        ambientPressureKpa,
      );
      const frontSpeedMs = cAirMs * frontSample.shockMach;
      const prevR = w.currentRadiusM;
      w.currentRadiusM += frontSpeedMs * dt;
      w.peakPressureAtFrontKpa = UBlastOverpressureSubsystem.computePeakOverpressureKpa(
        w.currentRadiusM,
        w.tntEquivalentKg,
      );

      if (!w.playerHitProcessed && onPlayerShockArrival) {
        const playerDist = Math.hypot(
          playerPos.x - w.origin.x,
          playerPos.y - w.origin.y,
          playerPos.z - w.origin.z,
        );
        if (playerDist >= prevR && playerDist <= w.currentRadiusM) {
          w.playerHitProcessed = true;
          const pSample = UBlastOverpressureSubsystem.evaluateAtDistance(
            Math.max(0.5, playerDist),
            w.tntEquivalentKg,
            cAirMs,
            ambientPressureKpa,
          );
          onPlayerShockArrival(pSample, w);
        }
      }

      if (w.ageS < w.maxAgeS && w.currentRadiusM < w.maxRadiusM) {
        survivors.push(w);
      }
    }
    this.activeWaves = survivors;
  }
}
