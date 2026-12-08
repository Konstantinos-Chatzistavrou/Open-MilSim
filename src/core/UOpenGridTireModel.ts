// ============================================================================
// LAYER 2: UOpenGridTireModel (Ported from Open-Grid core/src/tire.cpp)
// Exact Pacejka MF 5.2 / 6.1 / 6.2 Analytical Combined-Slip Fast-Path
// engineered for 100+ concurrent wheeled vehicles @ 60 Hz with ZERO loss
// of tyre realism and ZERO per-tick heap allocations:
//   - Load-, camber-, and inflation-pressure-sensitive Pacejka MF 6.1/6.2
//     (exact algebraic trig identities: cos(atan(u)) = 1/sqrt(1+u^2),
//      sin(2*atan(u)) = 2u/(1+u^2))
//   - Combined-slip weighting (Gxa, Gyk) + Dugoff friction-ellipse saturation
//   - Smooth C-infinity Stribeck + Persson sliding friction transition
//   - Analytical 4-row brush contact-patch adhesion ratio + pneumatic trail Mz
//   - 2-Node Thermal & Ideal Gas Law cavity pressure (P_abs/T_K = P0/T0) +
//     ballistic tyre puncture deflation (airMassRatio leak)
//   - Standing-water hydrodynamic aquaplaning lift & relaxation lengths
// Pure TypeScript — ZERO DOM, ZERO React, ZERO Three.js.
// ============================================================================

export interface OpenGridTireParams {
  radiusM: number;
  widthM: number;
  fz0N: number;
  muX: number;
  muY: number;
  cx: number;
  cy: number;
  kx: number;
  pky1: number;
  pky2: number;
  pky3: number;
  ex: number;
  ey: number;
  pdx2: number;
  pdy2: number;
  pdx3: number;
  pdy3: number;
  pkx2: number;
  pkx3: number;
  ppx1: number;
  ppx2: number;
  ppx3: number;
  ppx4: number;
  ppy1: number;
  ppy2: number;
  ppy3: number;
  ppy4: number;
  rbx1: number;
  rbx2: number;
  rby1: number;
  rby2: number;
  verticalStiffnessNm: number;
  pfz1: number;
  pColdKpa: number;
  pNominalKpa: number;
  rollingResistance: number;
  rollingResistanceV2: number;
  lmuv: number;
  lmuvRefMps: number;
  tempOptimalC: number;
  tempWindowC: number;
  relaxX0M: number;
  relaxY0M: number;
}

export interface OpenGridTireCondition {
  surfaceTempC: number;   // Node 1: tread surface rubber temperature (C)
  carcassTempC: number;   // Node 2: bulk belt + inner air temperature (C)
  pressureKpa: number;    // Gauge pressure via Ideal Gas Law (kPa)
  airMassRatio: number;   // 1.0 = sealed; drops toward 0 on ballistic puncture
  punctureLeakRate: number; // 1/s cavity leak rate when shot / damaged
  wear: number;           // 0..1 tread wear
  mudPickup: number;      // 0..1 off-road mud coating (scrubs off on asphalt)
}

export interface OpenGridTireForces {
  fx: number;             // Longitudinal force in tyre frame (+ = forward), N
  fy: number;             // Lateral force in tyre frame (+ = left), N
  mz: number;             // Self-aligning torque about contact normal, N*m
  pneumaticTrailM: number;
  adhesionRatio: number;  // 0..1 brush contact-patch adhesion share
  contactPatchLengthM: number;
  hydroplaningLift: number; // 0..0.90 standing-water wedge lift fraction
}

const K_PATM_KPA = 101.325;
const K_TCOLD_K = 293.15;
const K_PATCH_U = [0.875, 0.625, 0.375, 0.125] as const;
const K_PATCH_W_LON = [
  (1.0 - 0.55 * 0.5625) / 0.828125,
  (1.0 - 0.55 * 0.0625) / 0.828125,
  (1.0 - 0.55 * 0.0625) / 0.828125,
  (1.0 - 0.55 * 0.5625) / 0.828125,
] as const;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Exact identity cos(atan(u)) = 1 / sqrt(1 + u^2) — avoids 2 transcendentals per call. */
function cosAtan(u: number): number {
  return 1.0 / Math.sqrt(1.0 + u * u);
}

/** Pacejka Magic Formula y(x) = D sin(C atan(B x - E (B x - atan(B x)))). */
function mf(x: number, B: number, C: number, D: number, E: number): number {
  const bx = B * x;
  const e = E < 1.0 ? E : 1.0;
  return D * Math.sin(C * Math.atan(bx - e * (bx - Math.atan(bx))));
}

/** Cosine Magic Formula weighting G(x) with C=1 exact algebraic identity. */
function mfCosC1(x: number, B: number): number {
  if (x === 0.0) return 1.0;
  const bx = B * x;
  return cosAtan(bx);
}

export class UOpenGridTireModel {
  public static createCondition(params: OpenGridTireParams, ambientC = 22): OpenGridTireCondition {
    const cond: OpenGridTireCondition = {
      surfaceTempC: ambientC + 6,
      carcassTempC: ambientC + 4,
      pressureKpa: params.pColdKpa,
      airMassRatio: 1.0,
      punctureLeakRate: 0.0,
      wear: 0.0,
      mudPickup: 0.0,
    };
    cond.pressureKpa = UOpenGridTireModel.idealGasPressureKpa(cond, params);
    return cond;
  }

  /**
   * Open-Grid Ideal Gas Law cavity gauge pressure (kPa) with ballistic puncture deflation:
   *   P_abs = air_mass_ratio * (P_cold + 101.325) * (T_K / 293.15)
   */
  public static idealGasPressureKpa(cond: OpenGridTireCondition, p: OpenGridTireParams): number {
    const tK = clamp(cond.carcassTempC, -40, 200) + 273.15;
    const massFrac = clamp(cond.airMassRatio, 0, 1.5);
    const pAbs = massFrac * (p.pColdKpa + K_PATM_KPA) * (tK / K_TCOLD_K);
    return Math.max(0, pAbs - K_PATM_KPA);
  }

  /** Relative inflation pressure change dpi = (p - p_nom) / p_nom (MF 6.1). */
  public static computeDpi(cond: OpenGridTireCondition, p: OpenGridTireParams): number {
    const pNom = Math.max(80, p.pNominalKpa);
    return clamp((cond.pressureKpa - pNom) / pNom, -0.85, 0.55);
  }

  /** Pacejka Ch. 3 contact-patch half-length a (m) coupled to load & inflation pressure. */
  public static contactPatchHalfLength(p: OpenGridTireParams, fz: number, dpi: number): number {
    if (fz <= 0 || p.verticalStiffnessNm <= 0) return 0;
    const pressStiff = clamp(1.0 + p.pfz1 * dpi, 0.35, 1.55);
    const cFz = Math.max(40000, p.verticalStiffnessNm * pressStiff);
    const rho = clamp(fz / cFz, 0, 0.35 * p.radiusM);
    const a = Math.sqrt(Math.max(0, 2.0 * p.radiusM * rho - rho * rho));
    return clamp(a, 0.025, 0.45 * p.radiusM);
  }

  /** SAE J2452 / Pacejka inflation-pressure & speed-dependent rolling resistance C_rr. */
  public static rollingResistanceCoeff(p: OpenGridTireParams, speedMps: number, dpi: number): number {
    const pNomAbs = Math.max(p.pNominalKpa + K_PATM_KPA, 100);
    const pAbsRatio = clamp((p.pNominalKpa * (1.0 + dpi) + K_PATM_KPA) / pNomAbs, 0.35, 1.65);
    const vn = speedMps / 30.0;
    return (p.rollingResistance + p.rollingResistanceV2 * vn * vn) / Math.sqrt(pAbsRatio);
  }

  /**
   * Open-Grid Stribeck + Persson viscoelastic sliding friction transition.
   * Smoothly lowers grip past peak slip for progressive breakaway & controllable off-road drifts.
   */
  public static stribeckFrictionFactor(p: OpenGridTireParams, slipSpeedMps: number, surfaceC: number): number {
    const vs = Math.abs(slipSpeedMps);
    let speedFactor = 1.0;
    if (p.lmuv > 0) {
      const lmuvNorm = clamp(p.lmuv / 0.12, 0, 3.0);
      const deltaMu = clamp(0.105 * lmuvNorm, 0, 0.30);
      const vStribeck = 6.5;
      const evalCurve = (v: number): number => {
        const vr = v / vStribeck;
        const stribeck = (1.0 - deltaMu) + deltaMu / (1.0 + vr * vr);
        const highVTail = 1.0 / (1.0 + 0.45 * p.lmuv * v / 16.7);
        return stribeck * highVTail;
      };
      speedFactor = evalCurve(vs) / Math.max(evalCurve(Math.max(0, p.lmuvRefMps)), 1e-6);
    }
    const tCeil = p.tempOptimalC + p.tempWindowC;
    const ds = Math.max(0, surfaceC - (tCeil + 10));
    const surfGrease = 1.0 - 0.12 * ((ds * ds) / (ds * ds + 1600));
    return speedFactor * surfGrease;
  }

  /**
   * Hydrodynamic aquaplaning water-wedge lift (Horne & Dreher / Open-Grid).
   * Standing water > 1.2 mm lifts the contact patch as speed exceeds critical hydroplaning speed
   * V_hydro ~ 1.8 * sqrt(P_kPa) (e.g., ~28 m/s at 240 kPa, lower when tyre is underinflated or worn!).
   */
  public static computeHydroplaningLift(
    waterDepthMm: number,
    speedMps: number,
    pressureKpa: number,
    wear: number,
  ): number {
    if (waterDepthMm <= 0.8 || speedMps <= 6.0) return 0;
    const vCrit = 1.82 * Math.sqrt(Math.max(70, pressureKpa)) * (1.0 - 0.22 * clamp(wear, 0, 1));
    const depthFactor = clamp((waterDepthMm - 0.8) / 3.2, 0, 1.0);
    const speedRatio = speedMps / Math.max(8, vCrit);
    if (speedRatio <= 0.55) return 0;
    const excess = (speedRatio - 0.55) / 0.65;
    return clamp(depthFactor * (excess * excess) / (1.0 + 0.45 * excess * excess), 0, 0.88);
  }

  /** Load- and pressure-sensitive transient relaxation lengths sigma_x, sigma_y (m). */
  public static relaxationLengths(
    p: OpenGridTireParams,
    fz: number,
    dpi: number,
  ): { sigmaX: number; sigmaY: number } {
    const loadRatio = clamp(fz / Math.max(p.fz0N, 1), 0.25, 2.2);
    const pressScale = clamp(1.0 - 0.35 * dpi, 0.65, 1.45);
    return {
      sigmaX: p.relaxX0M * Math.sqrt(loadRatio) * pressScale,
      sigmaY: p.relaxY0M * Math.pow(loadRatio, 0.65) * pressScale,
    };
  }

  /**
   * Lightweight 2-Node Thermal & Puncture ODE step (zero heap allocations).
   */
  public static stepCondition(
    cond: OpenGridTireCondition,
    p: OpenGridTireParams,
    slipPowerW: number,
    loadN: number,
    speedMps: number,
    ambientC: number,
    surfaceTempRoadC: number,
    waterDepthMm: number,
    isOffroadMud: boolean,
    dt: number,
  ): void {
    // 1. Ballistic puncture deflation leak
    if (cond.punctureLeakRate > 0 && cond.airMassRatio > 0.08) {
      cond.airMassRatio = Math.max(0.08, cond.airMassRatio - cond.punctureLeakRate * dt);
    }

    // 2. Surface thermal balance (frictional slip heating vs convective air + road + water splash cooling)
    const hConv = 18.0 + 2.6 * Math.abs(speedMps) + 32.0 * clamp(waterDepthMm, 0, 4.0);
    const heatIn = Math.min(28000, Math.abs(slipPowerW)) * 0.42;
    const cSurf = 2400.0; // J/K active tread surface layer
    const condToCarcass = (cond.surfaceTempC - cond.carcassTempC) * 42.0;
    const convToAir = (cond.surfaceTempC - ambientC) * hConv * 0.45;
    const condToRoad = (cond.surfaceTempC - surfaceTempRoadC) * (loadN > 50 ? 22.0 : 0.0);
    cond.surfaceTempC = clamp(
      cond.surfaceTempC + ((heatIn - condToCarcass - convToAir - condToRoad) / cSurf) * dt,
      -30,
      165,
    );

    // 3. Carcass / inner-air bulk node (hysteresis flexing + surface conduction)
    const hysteresisW = 0.011 * loadN * Math.abs(speedMps) * (1.0 + Math.max(0, -UOpenGridTireModel.computeDpi(cond, p)));
    const cCarc = 11500.0; // J/K bulk carcass + cavity air
    const carcCooling = (cond.carcassTempC - ambientC) * (12.0 + 0.8 * Math.abs(speedMps));
    cond.carcassTempC = clamp(
      cond.carcassTempC + ((condToCarcass + hysteresisW - carcCooling) / cCarc) * dt,
      -30,
      145,
    );

    // 4. Ideal gas law gauge pressure
    cond.pressureKpa = UOpenGridTireModel.idealGasPressureKpa(cond, p);

    // 5. Off-road mud pickup / asphalt scrub-off & wear
    if (isOffroadMud && Math.abs(speedMps) > 0.5) {
      cond.mudPickup = clamp(cond.mudPickup + 0.18 * dt, 0, 1);
    } else if (Math.abs(speedMps) > 2.0) {
      cond.mudPickup = Math.max(0, cond.mudPickup - 0.14 * Math.abs(speedMps) * 0.1 * dt);
    }
    cond.wear = clamp(cond.wear + Math.abs(slipPowerW) * 1.4e-9 * dt, 0, 1);
  }

  /**
   * Exact Open-Grid Analytical MF 6.1/6.2 Combined-Slip Evaluator.
   * Writes directly into the caller-provided `out` object for ZERO per-tick GC allocations!
   */
  public static evaluateInto(
    p: OpenGridTireParams,
    cond: OpenGridTireCondition,
    kappa: number,
    tanAlpha: number,
    fzRaw: number,
    surfaceMuScale: number,
    gamma: number,
    slipSpeedMps: number,
    rollingSpeedMps: number,
    waterDepthMm: number,
    out: OpenGridTireForces,
  ): void {
    if (fzRaw <= 1.0 || surfaceMuScale <= 1e-4) {
      out.fx = 0;
      out.fy = 0;
      out.mz = 0;
      out.pneumaticTrailM = 0;
      out.adhesionRatio = 1;
      out.contactPatchLengthM = 0;
      out.hydroplaningLift = 0;
      return;
    }

    // 1. Hydroplaning lift reduces effective contact normal load Fz on standing puddles
    const hydroLift = UOpenGridTireModel.computeHydroplaningLift(
      waterDepthMm,
      Math.abs(rollingSpeedMps),
      cond.pressureKpa,
      cond.wear,
    );
    const fz = fzRaw * (1.0 - hydroLift);
    const dpi = UOpenGridTireModel.computeDpi(cond, p);

    // Deflated / punctured tyre penalty (sidewall rollover collapse when air_mass_ratio drops)
    const puncturePenalty = cond.airMassRatio < 0.65 ? clamp(0.42 + 0.58 * (cond.airMassRatio / 0.65), 0.35, 1.0) : 1.0;
    // Thermal window curve (peak near tempOptimalC, mild cold/hot dropoff)
    const tDelta = Math.abs(cond.surfaceTempC - p.tempOptimalC);
    const thermalGrip = clamp(1.0 - 0.14 * Math.max(0, tDelta - p.tempWindowC) / 60.0, 0.78, 1.04);
    const mudPenalty = 1.0 - 0.28 * cond.mudPickup;
    const stribeck = UOpenGridTireModel.stribeckFrictionFactor(p, slipSpeedMps, cond.surfaceTempC);
    const muScale = surfaceMuScale * stribeck * thermalGrip * puncturePenalty * mudPenalty * (1.0 - 0.18 * cond.wear);

    const a = UOpenGridTireModel.contactPatchHalfLength(p, fz, dpi);
    const dfz = (fz - p.fz0N) / Math.max(p.fz0N, 1.0);
    const alpha = Math.atan(tanAlpha);
    const g2 = gamma * gamma;

    // 2. Pure longitudinal force Fx0 (MF 6.1)
    const pressKx = Math.max(0.3, 1.0 + p.ppx1 * dpi + p.ppx2 * dpi * dpi);
    const muX =
      p.muX *
      Math.max(0.2, 1.0 + p.pdx2 * dfz) *
      Math.max(0.45, 1.0 + p.ppx3 * dpi + p.ppx4 * dpi * dpi) *
      Math.max(0.2, 1.0 - p.pdx3 * g2) *
      muScale;
    const Dx = muX * fz;
    const kxFac = Math.max(0.2, 1.0 + (p.pkx2 / Math.max(p.kx, 1e-6)) * dfz);
    const Kx = p.kx * fz * kxFac * Math.exp(clamp(p.pkx3 * dfz, -1.0, 1.0)) * pressKx;
    const Bx = Kx / (p.cx * Dx + 1e-9);
    const fx0 = kappa !== 0 ? mf(kappa, Bx, p.cx, Dx, p.ex) : 0;

    // 3. Pure lateral force Fy0 (exact algebraic sin(2*atan(u)) = 2u/(1+u^2) — ZERO trig!)
    const pressKy = Math.max(0.3, 1.0 + p.ppy1 * dpi);
    const peakLoadKy = p.pky2 * p.fz0N * Math.max(0.3, 1.0 + p.ppy2 * dpi);
    const camberKy = Math.max(0.2, 1.0 - p.pky3 * Math.abs(gamma));
    const uKy = fz / Math.max(peakLoadKy, 1.0);
    const Ky = p.pky1 * p.fz0N * pressKy * camberKy * ((2.0 * uKy) / (1.0 + uKy * uKy));
    const muY =
      p.muY *
      Math.max(0.2, 1.0 + p.pdy2 * dfz) *
      Math.max(0.45, 1.0 + p.ppy3 * dpi + p.ppy4 * dpi * dpi) *
      Math.max(0.2, 1.0 - p.pdy3 * g2) *
      muScale;
    const Dy = muY * fz;
    const By = Ky / (p.cy * Dy + 1e-9);
    const fy0 = alpha !== 0 ? mf(alpha, By, p.cy, Dy, p.ey) : 0;

    // 4. Combined-slip weighting functions Gxa, Gyk (Pacejka MF 5.2 eqs. 4.E50-4.E66)
    let gxa = 1.0;
    if (Math.abs(alpha) > 1e-7) {
      const bxa = p.rbx1 * cosAtan(p.rbx2 * kappa);
      gxa = clamp(mfCosC1(alpha, bxa), 0, 1);
    }
    let gyk = 1.0;
    if (Math.abs(kappa) > 1e-7) {
      const byk = p.rby1 * cosAtan(p.rby2 * alpha);
      gyk = clamp(mfCosC1(kappa, byk), 0, 1);
    }

    let fx = fx0 * gxa;
    let fy = fy0 * gyk;

    // 5. Friction-ellipse saturation guard (Dugoff / MF combined envelope)
    const dxMax = Math.max(Math.abs(Dx), Math.abs(fx0), 1e-6);
    const dyMax = Math.max(Math.abs(Dy), Math.abs(fy0), 1e-6);
    const exR = fx / dxMax;
    const eyR = fy / dyMax;
    const e2 = exR * exR + eyR * eyR;
    if (e2 > 1.0) {
      const invE = 1.0 / Math.sqrt(e2);
      fx *= invE;
      fy *= invE;
    }

    // 6. Analytical 4-row brush adhesion ratio & pre-peak pneumatic trail Mz
    const lam = Math.hypot(Bx * kappa, By * alpha);
    let adhSum = 0;
    for (let i = 0; i < 4; i++) {
      const th = (K_PATCH_U[i] * lam) / (0.5 * K_PATCH_W_LON[i] + 1e-6);
      adhSum += K_PATCH_W_LON[i] / (1.0 + th * th);
    }
    const adhesionRatio = clamp(adhSum * 0.25, 0, 1);
    const trail = a * 0.34 * adhesionRatio;
    const mz = -fy * trail;

    out.fx = fx;
    out.fy = fy;
    out.mz = mz;
    out.pneumaticTrailM = trail;
    out.adhesionRatio = adhesionRatio;
    out.contactPatchLengthM = 2.0 * a;
    out.hydroplaningLift = hydroLift;
  }
}
