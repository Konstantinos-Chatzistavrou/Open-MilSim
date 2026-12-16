// ============================================================================
// LAYER 2: UWeaponThermodynamicsSubsystem (Two-Node Barrel + Suppressor Thermal Model)
// Pure TypeScript — ZERO DOM, ZERO React, ZERO Three.js.
// Physics modeled:
//   - Two-node lumped thermal capacitance (Barrel Bore Wall + Suppressor Baffle Stack)
//   - Forced convective cooling coupled to live wind speed (Re^0.8) & rain evaporative cooling
//   - Stefan-Boltzmann radiative cooling: Q_rad = eps * sigma * A * (T^4 - T_amb^4)
//   - Visible blackbody glow intensity (> 380 C dull cherry -> 750 C bright orange)
//   - Scope optical mirage shimmer (suppressed by crosswind clearing the thermal plume)
//   - Closed-bolt chamber cook-off risk above 265 C & bore fouling accumulation
// ============================================================================

import type { WeaponSpec } from '../data/schemas';

export const STEFAN_BOLTZMANN = 5.670374419e-8; // W / (m^2 * K^4)

export interface ThermalSlotState {
  barrelTempC: number;
  suppressorTempC: number;
  fouling01: number; // 0..1 bore/gas carbon fouling
  mirage01: number; // 0..1 optical heat shimmer intensity over barrel
  glow01: number; // 0..1 visible blackbody barrel/can emission
  cookOffRisk01: number; // 0..1 risk of spontaneous chamber ignition
  thermalMoaPenalty: number; // MOA group expansion from hot barrel harmonics
  coolingWatts: number; // Live total convective + radiative cooling power (W)
}

export class UWeaponThermodynamicsSubsystem {
  /**
   * Computes real convective + evaporative + Stefan-Boltzmann radiative cooling
   * for a weapon barrel and optional suppressor in live weather conditions.
   */
  public static stepThermalNode(
    state: ThermalSlotState,
    weapon: WeaponSpec,
    ambientTempC: number,
    windMs: number,
    rainMmPerHr: number,
    dt: number,
  ): void {
    const barrelLenM = Math.max(0.11, weapon.barrelMm * 0.001);
    const barrelOuterDiamM = weapon.weaponClass === 'SNIPER' || weapon.weaponClass === 'LMG' ? 0.024 : 0.019;
    const areaBarrelM2 = Math.PI * barrelOuterDiamM * barrelLenM;

    // Forced convection coefficient h (W / m^2*K): natural (~10) + wind (~v^0.8) + rain evaporative boost
    const hConv =
      11.5 +
      9.2 * Math.pow(Math.max(0, windMs), 0.8) +
      16.0 * Math.pow(Math.max(0, rainMmPerHr), 0.55);

    const tBarrelK = state.barrelTempC + 273.15;
    const tAmbK = ambientTempC + 273.15;
    const emissivity = 0.78; // Parkerized / anodized barrel steel

    const qConvBarrelW = hConv * areaBarrelM2 * (state.barrelTempC - ambientTempC);
    const qRadBarrelW =
      emissivity * STEFAN_BOLTZMANN * areaBarrelM2 * (Math.pow(tBarrelK, 4) - Math.pow(tAmbK, 4));

    // Conduction between barrel and suppressor mount when suppressed
    let qConductionW = 0;
    if (weapon.suppressed) {
      qConductionW = 2.6 * (state.suppressorTempC - state.barrelTempC);
      const areaCanM2 = Math.PI * 0.044 * 0.195;
      const canThermalMassJK = 210;
      const tCanK = state.suppressorTempC + 273.15;
      const qConvCanW = hConv * 1.15 * areaCanM2 * (state.suppressorTempC - ambientTempC);
      const qRadCanW =
        0.84 * STEFAN_BOLTZMANN * areaCanM2 * (Math.pow(tCanK, 4) - Math.pow(tAmbK, 4));
      const dTCan = (-(qConvCanW + qRadCanW + qConductionW) / canThermalMassJK) * dt;
      state.suppressorTempC = Math.max(ambientTempC, state.suppressorTempC + dTCan);
    } else {
      state.suppressorTempC = ambientTempC;
    }

    const totalBarrelCoolW = qConvBarrelW + qRadBarrelW - qConductionW;
    const thermalMass = Math.max(180, weapon.thermalMassJK);
    state.barrelTempC = Math.max(ambientTempC, state.barrelTempC - (totalBarrelCoolW / thermalMass) * dt);
    state.coolingWatts = Math.max(0, qConvBarrelW + qRadBarrelW);

    // Optical heat mirage rises above barrel/suppressor; crosswind sweeps the plume away
    const hotPeakC = weapon.suppressed ? Math.max(state.barrelTempC, state.suppressorTempC) : state.barrelTempC;
    const deltaHotC = Math.max(0, hotPeakC - ambientTempC);
    const windDispersion = 1 / (1 + Math.max(0, windMs) * 0.24);
    state.mirage01 = Math.max(0, Math.min(1, ((deltaHotC - 35) / 185) * windDispersion));

    // Visible blackbody glow starts ~380°C (Draper point ~525°C, faint red visible in twilight/dark from ~390°C)
    state.glow01 = Math.max(0, Math.min(1, (hotPeakC - 380) / 360));

    // Closed-bolt chamber cook-off risk (M4/AR closed-bolt cook-off onset ~265-285°C; open-bolt LMG resists cook-off!)
    const isOpenBolt = weapon.weaponClass === 'LMG';
    const cookOnsetC = isOpenBolt ? 460 : 265;
    state.cookOffRisk01 = Math.max(0, Math.min(1, (state.barrelTempC - cookOnsetC) / 95));

    // Barrel harmonic thermal MOA shift
    const thermalOverC = Math.max(0, state.barrelTempC - (ambientTempC + 45));
    state.thermalMoaPenalty = Number((thermalOverC * 0.015 + state.fouling01 * 0.28).toFixed(3));
  }

  /**
   * Injects exact propellant thermal energy from one discharged cartridge into
   * the barrel wall (and suppressor baffles if suppressed).
   */
  public static applyShotHeat(
    state: ThermalSlotState,
    weapon: WeaponSpec,
    muzzleKineticEnergyJ: number,
  ): void {
    // ~28% of total chemical energy transfers to bore wall (muzzle KE ≈ 32% of chemical energy -> ~0.88x KE)
    const barrelHeatJ = muzzleKineticEnergyJ * 0.88;
    state.barrelTempC += barrelHeatJ / Math.max(180, weapon.thermalMassJK);

    if (weapon.suppressed) {
      // Flow-through suppressor traps hot expanding muzzle gases (~0.62x KE into 210 J/K titanium stack)
      state.suppressorTempC += (muzzleKineticEnergyJ * 0.62) / 210;
    }

    // Backpressure carbon fouling accumulates faster with suppressor
    const foulingStep = weapon.suppressed ? 0.0045 : 0.0018;
    state.fouling01 = Math.min(1, state.fouling01 + foulingStep);
  }
}
