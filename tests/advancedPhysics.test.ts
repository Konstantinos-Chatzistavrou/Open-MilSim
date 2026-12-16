import { describe, expect, it } from 'vitest';
import {
  SimulationWorld,
  UBallisticPenetrationSubsystem,
  UBlastOverpressureSubsystem,
  UWeaponThermodynamicsSubsystem,
} from '../src/core';
import { DT_Ammunition, DT_Weapons } from '../src/data';

describe('Advanced Physics: Penetration, Friedlander Blast, Thermodynamics & Steel Pendulum', () => {
  it('computes Poncelet wallbang penetration & Haag critical-angle ricochet accurately', () => {
    const ammo556 = DT_Ammunition['556x45_epr'];
    const ammo9mm = DT_Ammunition['9x19_para'];
    const ammo50 = DT_Ammunition['127x99_ball'];

    // 5.56 EPR @ 890 m/s cleanly punches through 45mm timber with retained velocity
    const timber556 = UBallisticPenetrationSubsystem.resolveBarrierImpact(
      ammo556,
      { x: 0, y: 0, z: -890 },
      { x: 0, y: 1.2, z: -22 },
      { x: 0, y: 0, z: 1 },
      0.045,
      'timber',
      () => 0.5,
    );
    expect(timber556.kind).toBe('penetrated');
    expect(timber556.exitVelocityMs).toBeGreaterThan(550);
    expect(timber556.exitVelocityMs).toBeLessThan(890);

    // 9mm FMJ @ 360 m/s is stopped by 10mm structural steel plate
    const steel9mm = UBallisticPenetrationSubsystem.resolveBarrierImpact(
      ammo9mm,
      { x: 0, y: 0, z: -360 },
      { x: 0, y: 1.2, z: -84 },
      { x: 0, y: 0, z: 1 },
      0.01,
      'mild_steel',
      () => 0.5,
    );
    expect(steel9mm.kind).toBe('stopped');

    // .50 BMG @ 880 m/s defeats 10mm mild steel plate cleanly
    const steel50 = UBallisticPenetrationSubsystem.resolveBarrierImpact(
      ammo50,
      { x: 0, y: 0, z: -880 },
      { x: 0, y: 1.2, z: -84 },
      { x: 0, y: 0, z: 1 },
      0.01,
      'mild_steel',
      () => 0.5,
    );
    expect(steel50.kind).toBe('penetrated');
    expect(steel50.exitVelocityMs).toBeGreaterThan(400);

    // Shallow 8-degree grazing hit on mild steel ricochets off surface normal
    const grazing = UBallisticPenetrationSubsystem.resolveBarrierImpact(
      ammo556,
      { x: 850, y: 0, z: -118 },
      { x: 0, y: 1.2, z: -84 },
      { x: 0, y: 0, z: 1 },
      0.01,
      'mild_steel',
      () => 0.5,
    );
    expect(grazing.kind).toBe('ricochet');
    expect(grazing.exitDirection.z).toBeGreaterThan(0);
    expect(grazing.exitVelocityMs).toBeGreaterThan(300);
  });

  it('matches Kingery-Bulmash / Hopkinson-Cranz blast overpressure & Rankine-Hugoniot shock Mach', () => {
    const near = UBlastOverpressureSubsystem.evaluateAtDistance(2.0, 1.0, 340.3, 101.325);
    const mid = UBlastOverpressureSubsystem.evaluateAtDistance(4.0, 1.0, 340.3, 101.325);
    const far = UBlastOverpressureSubsystem.evaluateAtDistance(10.0, 1.0, 340.3, 101.325);

    // Hemispherical 1 kg TNT surface burst benchmarks
    expect(near.peakOverpressureKpa).toBeGreaterThan(180);
    expect(near.peakOverpressureKpa).toBeLessThan(420);
    expect(mid.peakOverpressureKpa).toBeGreaterThan(45);
    expect(mid.peakOverpressureKpa).toBeLessThan(110);
    expect(far.peakOverpressureKpa).toBeGreaterThan(10);
    expect(far.peakOverpressureKpa).toBeLessThan(28);
    expect(near.shockMach).toBeGreaterThan(1.4);
    expect(near.reflectedOverpressureKpa).toBeGreaterThan(near.peakOverpressureKpa * 2);

    // Friedlander curve decays cleanly from P_s at t=0 to 0 at t=t_+
    const p0 = UBlastOverpressureSubsystem.sampleFriedlanderKpa(near.peakOverpressureKpa, near.positiveDurationMs, 0);
    const pEnd = UBlastOverpressureSubsystem.sampleFriedlanderKpa(
      near.peakOverpressureKpa,
      near.positiveDurationMs,
      near.positiveDurationMs,
    );
    expect(p0).toBeCloseTo(near.peakOverpressureKpa, 3);
    expect(pEnd).toBeCloseTo(0, 5);
  });

  it('cools hot weapon barrels faster in wind & rain and drives optical mirage + blackbody glow', () => {
    const wpn = { ...DT_Weapons.wpn_ar_c4a, suppressed: true };
    const calm = {
      barrelTempC: 420,
      suppressorTempC: 480,
      fouling01: 0,
      mirage01: 0,
      glow01: 0,
      cookOffRisk01: 0,
      thermalMoaPenalty: 0,
      coolingWatts: 0,
    };
    const storm = { ...calm };

    for (let i = 0; i < 600; i++) {
      UWeaponThermodynamicsSubsystem.stepThermalNode(calm, wpn, 15, 0, 0, 1 / 60);
      UWeaponThermodynamicsSubsystem.stepThermalNode(storm, wpn, 15, 14, 12, 1 / 60);
    }

    expect(storm.barrelTempC).toBeLessThan(calm.barrelTempC - 12);
    expect(storm.suppressorTempC).toBeLessThan(calm.suppressorTempC - 15);
    expect(calm.mirage01).toBeGreaterThan(storm.mirage01);
    expect(calm.glow01).toBeGreaterThan(0);
    expect(calm.cookOffRisk01).toBeGreaterThan(0);
  });

  it('spawns 4 Proving Ground cover walls and oscillates AR500 steel gong via pendulum physics', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    const snap = sim.getSnapshot();
    expect(snap.barriers.length).toBe(4);

    // Excite the 100m steel gong and verify damped harmonic pendulum swing over 1 second
    const gong = sim.targets.find((t) => t.id === 'steel_100')!;
    gong.gongAngVelRadS = 6.5;
    let peakAngle = 0;
    const idleInput = {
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
      lean: 0 as const,
      switchSlot: null,
    };
    for (let i = 0; i < 60; i++) {
      sim.step(idleInput);
      peakAngle = Math.max(peakAngle, Math.abs(gong.gongAngleRad ?? 0));
    }
    expect(peakAngle).toBeGreaterThan(0.5);
    expect(Math.abs(gong.gongAngVelRadS ?? 0)).toBeLessThan(6.5);
  });
});
