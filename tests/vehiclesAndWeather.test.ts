import { describe, expect, it } from 'vitest';
import {
  FIXED_SIM_DT,
  SimulationWorld,
  UDynamicWeatherSubsystem,
  UOpenGridTireModel,
  UVehicleDynamicsSubsystem,
  UWorldTerrainMath,
  type OpenGridTireForces,
  type SimInput,
} from '../src/core';
import { DT_Vehicles } from '../src/data';

const IDLE_INPUT: SimInput = {
  moveX: 0,
  moveZ: 0,
  yawDeltaRad: 0,
  pitchDeltaRad: 0,
  sprint: false,
  ads: false,
  holdBreath: false,
  fireHeld: false,
  fireJustPressed: false,
  reloadPressed: false,
  cycleFireModePressed: false,
  cycleOpticPressed: false,
  zeroUpPressed: false,
  zeroDownPressed: false,
  stanceCrouchPressed: false,
  stancePronePressed: false,
  jumpPressed: false,
  interactPressed: false,
  lean: 0,
  switchSlot: null,
};

function makeOut(): OpenGridTireForces {
  return {
    fx: 0,
    fy: 0,
    mz: 0,
    pneumaticTrailM: 0,
    adhesionRatio: 1,
    contactPatchLengthM: 0,
    hydroplaningLift: 0,
  };
}

describe('Open-Grid MF 6.1/6.2 Tyre Physics, Dynamic Weather v2 & 100-Player Scale', () => {
  it('reproduces Pacejka MF 6.1/6.2 load sensitivity, combined-slip friction ellipse, aquaplaning & Ideal Gas puncture', () => {
    const tire = DT_Vehicles[0].tire;
    const cond = UOpenGridTireModel.createCondition(tire, 22);
    const out1 = makeOut();
    const out2 = makeOut();

    // 1. Load sensitivity: doubling vertical load yields < 2x lateral force
    UOpenGridTireModel.evaluateInto(tire, cond, 0, Math.tan(0.12), 4000, 1.0, 0, 1.2, 20, 0, out1);
    UOpenGridTireModel.evaluateInto(tire, cond, 0, Math.tan(0.12), 8000, 1.0, 0, 1.2, 20, 0, out2);
    expect(out1.fy).toBeGreaterThan(2500);
    expect(out2.fy).toBeGreaterThan(out1.fy);
    expect(out2.fy / out1.fy).toBeLessThan(1.96);

    // 2. Combined slip: heavy longitudinal slip (kappa = 0.25) reduces lateral cornering force via Gyk
    const outCombined = makeOut();
    UOpenGridTireModel.evaluateInto(tire, cond, 0.25, Math.tan(0.12), 8000, 1.0, 0, 4.0, 20, 0, outCombined);
    expect(Math.abs(outCombined.fx)).toBeGreaterThan(3000);
    expect(Math.abs(outCombined.fy)).toBeLessThan(Math.abs(out2.fy));

    // 3. Hydrodynamic aquaplaning on 3.5 mm puddle at 32 m/s
    const outHydro = makeOut();
    UOpenGridTireModel.evaluateInto(tire, cond, 0, Math.tan(0.12), 8000, 0.8, 0, 1.5, 32, 3.5, outHydro);
    expect(outHydro.hydroplaningLift).toBeGreaterThan(0.25);
    expect(Math.abs(outHydro.fy)).toBeLessThan(Math.abs(out2.fy) * 0.65);

    // 4. Ideal Gas Law pressure & ballistic puncture deflation
    const pHealthy = cond.pressureKpa;
    expect(pHealthy).toBeGreaterThan(220);
    cond.punctureLeakRate = 0.45;
    for (let i = 0; i < 120; i++) {
      UOpenGridTireModel.stepCondition(cond, tire, 1500, 8000, 15, 22, 26, 0, false, FIXED_SIM_DT);
    }
    expect(cond.airMassRatio).toBeLessThan(0.25);
    expect(cond.pressureKpa).toBeLessThan(pHealthy * 0.2);
  });

  it('runs Open-Grid Dynamic Weather v2 (NOAA sun, storm hydrology, black ice & evaporation)', () => {
    const weather = new UDynamicWeatherSubsystem({
      preset: 'heavy_storm',
      latitudeDeg: 39.89,
      dayOfYear: 172,
      startHourLocal: 12.0,
      baseAmbientC: 20,
      baseHumidity: 0.72,
      baseWindMps: 8.0,
    });

    const stormSample = weather.sampleAt(0, 0);
    expect(stormSample.sunElevationDeg).toBeGreaterThan(60); // summer solstice noon in Greece
    expect(stormSample.rainMmPerHr).toBeGreaterThan(10);
    expect(stormSample.surfaceWaterMm).toBeGreaterThan(1.5);
    expect(stormSample.visibilityM).toBeLessThan(2000);

    // Freezing wet road forms black ice and slashes grip toward ~0.16x
    weather.configure({ preset: 'light_rain', baseAmbientC: -4, timeScale: 60 });
    for (let i = 0; i < 180; i++) weather.step(FIXED_SIM_DT);
    const iceSample = weather.sampleAt(0, 0);
    expect(iceSample.ice01).toBeGreaterThan(0.2);
    const iceMu = UDynamicWeatherSubsystem.computeSurfaceMuMult(
      iceSample.surfaceWaterMm,
      'asphalt',
      iceSample.ice01,
    );
    expect(iceMu).toBeLessThan(0.65);

    // Drying ground evaporates water under sunny wind
    weather.configure({ preset: 'drying_ground', baseAmbientC: 26, baseHumidity: 0.4, baseWindMps: 6, timeScale: 120 });
    const beforeWater = weather.sampleAt(0, 0).surfaceWaterMm;
    for (let i = 0; i < 240; i++) weather.step(FIXED_SIM_DT);
    const afterWater = weather.sampleAt(0, 0).surfaceWaterMm;
    expect(afterWater).toBeLessThan(beforeWater);
  });

  it('handles 100 concurrent wheeled vehicles (400 Pacejka MF 6.2 tyres) @ 60 Hz well within frame budget', () => {
    const terrain = new UWorldTerrainMath(101);
    const weather = new UDynamicWeatherSubsystem({ preset: 'light_rain' });
    const wSample = weather.sampleAt(0, 0);
    const fleet = new UVehicleDynamicsSubsystem();

    for (let i = 0; i < 100; i++) {
      const spec = DT_Vehicles[i % DT_Vehicles.length];
      const row = Math.floor(i / 10);
      const col = i % 10;
      fleet.spawnVehicle(`veh_${i}`, spec, -90 + col * 18, -30 - row * 25, 0, terrain, 20);
    }
    expect(fleet.vehicles.length).toBe(100);

    const t0 = performance.now();
    const ticks = 60; // 1 full simulated second for all 100 vehicles = 24,000 wheel evaluations
    for (let tick = 0; tick < ticks; tick++) {
      for (let i = 0; i < 100; i++) {
        const isHeroOrNearby = i < 10; // 10 nearby @ 4 substeps + 90 distant @ 1 substep
        fleet.stepVehicle(
          fleet.vehicles[i],
          { throttle: 0.75, brake: 0, steer: i % 3 === 0 ? 0.25 : -0.15, handbrake: 0 },
          FIXED_SIM_DT,
          terrain,
          wSample,
          1.225,
          isHeroOrNearby,
        );
      }
    }
    const elapsedMs = performance.now() - t0;
    const msPerTick = elapsedMs / ticks;

    // 100 vehicles per 60Hz tick must finish well below the 16.67ms frame budget!
    expect(msPerTick).toBeLessThan(10.0);
    // Verify 3.25-ton armored 4x4 & ATV actually accelerated realistically on wet grass in 1.0s
    expect(fleet.vehicles[0].speedMs).toBeGreaterThan(2.5);
    expect(fleet.vehicles[50].speedMs).toBeGreaterThan(1.8);
    expect(Math.abs(fleet.vehicles[0].yawRad)).toBeGreaterThan(0.05);
  });

  it('allows operator to enter M4x4 Tactical Utility in SimulationWorld, drive, puncture tyre, and exit cleanly', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    expect(sim.vehicles.vehicles.length).toBe(2);

    // Move right beside the parked M4x4 (x = 13.5, z = 2.0) and press F (interactPressed)
    sim.playerPos = { x: 11.5, y: sim.terrain.getHeight(11.5, 2.0), z: 2.0 };
    sim.step({ ...IDLE_INPUT, interactPressed: true }, FIXED_SIM_DT, () => 0.5);
    expect(sim.inVehicleId).toBe('pg_m4x4_1');

    // Drive forward & turn left for 1.5s
    const startZ = sim.vehicles.vehicles[0].position.z;
    for (let i = 0; i < 90; i++) {
      sim.step({ ...IDLE_INPUT, moveZ: 1, moveX: -0.35 }, FIXED_SIM_DT, () => 0.5);
    }
    expect(sim.vehicles.vehicles[0].speedMs).toBeGreaterThan(5.0);
    expect(sim.vehicles.vehicles[0].position.z).toBeLessThan(startZ - 3.0);

    // Puncture front-left tyre and exit vehicle
    sim.vehicles.punctureWheel('pg_m4x4_1', 0, 0.5);
    for (let i = 0; i < 60; i++) sim.step(IDLE_INPUT, FIXED_SIM_DT, () => 0.5);
    expect(sim.vehicles.vehicles[0].wheels[0].condition.pressureKpa).toBeLessThan(160);

    sim.step({ ...IDLE_INPUT, interactPressed: true }, FIXED_SIM_DT, () => 0.5);
    expect(sim.inVehicleId).toBeNull();
  });
});
