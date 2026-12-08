import { describe, expect, it } from 'vitest';
import {
  FIXED_SIM_DT,
  runAllWeaponsSanityAudit,
  SimulationWorld,
  UBallisticsWorldSubsystem,
  UWeaponRecoilSubsystem,
} from '../src/core';
import type { SimInput } from '../src/core';
import { DT_Ammunition, DT_Weapons } from '../src/data';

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
  lean: 0,
  switchSlot: null,
};

describe('Arma-4 Recoil Biomechanics, Handling & Look/Feel Verification', () => {
  it('audits every single one of the 32 weapons for valid MV, SAAMI recoil, spring-damper stability, and equip', () => {
    const audit = runAllWeaponsSanityAudit();
    expect(audit.totalChecked).toBe(32);
    expect(audit.failures).toEqual([]);
  });

  it('inline stock (C4-A) produces lower bore-axis pitch torque per N·s than drop-stock rifle (K-76M)', () => {
    const c4a = DT_Weapons.wpn_ar_c4a;
    const k76 = DT_Weapons.wpn_ar_k76m;
    const pC4 = UWeaponRecoilSubsystem.computeParams(c4a, 'stand', true, 100, 1.0);
    const pK76 = UWeaponRecoilSubsystem.computeParams(k76, 'stand', true, 100, 1.0);
    expect(pC4.boreAxisLeverM).toBeLessThan(pK76.boreAxisLeverM);
  });

  it('KR-45 recoil-mitigated vertical bolt has lower bore-axis lever arm than standard SMG', () => {
    const kr45 = UWeaponRecoilSubsystem.computeParams(DT_Weapons.wpn_smg_kr45, 'stand', true, 100, 1.0);
    const vz901 = UWeaponRecoilSubsystem.computeParams(DT_Weapons.wpn_smg_vz901, 'stand', true, 100, 1.0);
    expect(kr45.boreAxisLeverM).toBeLessThan(vz901.boreAxisLeverM);
  });

  it('full-auto 30-round mag dump stays bounded, heats barrel thermally, increases MOA bloom, and settles cleanly', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    sim.equipWeaponInProvingGround('wpn_ar_c4a');
    // Switch from SEMI -> AUTO
    sim.step({ ...IDLE_INPUT, cycleFireModePressed: true }, FIXED_SIM_DT, () => 0.5);
    expect(sim.getSnapshot().weapon.fireMode).toBe('AUTO');

    const startTemp = sim.getSnapshot().weapon.barrelTempC;
    let peakPitch = 0;
    let peakKickBackM = 0;

    // Hold trigger for 2.5 seconds (150 ticks) to dump full 30-round mag at 800 RPM
    for (let i = 0; i < 150; i++) {
      sim.step({ ...IDLE_INPUT, ads: true, fireHeld: true, fireJustPressed: i === 0 }, FIXED_SIM_DT, () => 0.5);
      const snap = sim.getSnapshot();
      peakPitch = Math.max(peakPitch, snap.player.handling.weaponPitchRad);
      peakKickBackM = Math.max(peakKickBackM, snap.player.handling.weaponKickBackM);
    }

    const afterDump = sim.getSnapshot();
    expect(afterDump.weapon.magAmmo).toBe(0);
    expect(afterDump.weapon.barrelTempC).toBeGreaterThan(startTemp + 45);
    expect(afterDump.weapon.thermalMoaPenalty).toBeGreaterThan(0);
    expect(peakPitch).toBeGreaterThan(0.02);
    expect(peakPitch).toBeLessThan(0.35);
    expect(peakKickBackM).toBeGreaterThan(0.01);

    // Let weapon recover for 1.0 second (60 ticks)
    for (let i = 0; i < 60; i++) {
      sim.step({ ...IDLE_INPUT, ads: true }, FIXED_SIM_DT, () => 0.5);
    }
    const settled = sim.getSnapshot();
    expect(Math.abs(settled.player.handling.weaponPitchRad)).toBeLessThan(0.008);
    expect(settled.player.handling.weaponKickBackM).toBeLessThan(0.002);
  });

  it('heavy AMR-50 (13.5 kg) exhibits noticeably higher turn inertia than compact PDW-46 (1.9 kg)', () => {
    const heavySys = new UWeaponRecoilSubsystem();
    const lightSys = new UWeaponRecoilSubsystem();

    for (let i = 0; i < 6; i++) {
      heavySys.tick(FIXED_SIM_DT, DT_Weapons.wpn_amr_50, 'stand', false, 100, 1.0, 0.04, 0, 0, 22);
      lightSys.tick(FIXED_SIM_DT, DT_Weapons.wpn_smg_pdw46, 'stand', false, 100, 1.0, 0.04, 0, 0, 14);
    }

    expect(Math.abs(heavySys.getSnapshot().inertiaYawRad)).toBeGreaterThan(
      Math.abs(lightSys.getSnapshot().inertiaYawRad) * 1.8,
    );
  });

  it('walking produces smooth stride bob while standing still decays bob to zero', () => {
    const sys = new UWeaponRecoilSubsystem();
    let maxBob = 0;
    for (let i = 0; i < 40; i++) {
      sys.tick(FIXED_SIM_DT, DT_Weapons.wpn_ar_c4a, 'stand', false, 100, 1.0, 0, 0, 3.35, 18);
      maxBob = Math.max(maxBob, Math.abs(sys.getSnapshot().bobOffsetY));
    }
    expect(maxBob).toBeGreaterThan(0.004);

    for (let i = 0; i < 45; i++) {
      sys.tick(FIXED_SIM_DT, DT_Weapons.wpn_ar_c4a, 'stand', false, 100, 1.0, 0, 0, 0, 18);
    }
    expect(Math.abs(sys.getSnapshot().bobOffsetY)).toBeLessThan(0.0005);
  });

  it('12-gauge 00 buckshot spawns 9 independent pellets and AT-7 rocket accelerates during sustainer boost', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_breacher');
    sim.step({ ...IDLE_INPUT, fireJustPressed: true, fireHeld: true }, FIXED_SIM_DT, () => 0.5);
    expect(sim.getSnapshot().projectiles.length).toBe(9);

    // AT-7 85mm HEAT rocket boost check
    const at7 = DT_Weapons.wpn_lnch_at7;
    const heat = DT_Ammunition[at7.ammoId];
    const simAt = new SimulationWorld('thessalia_range', 'role_anti_armor');
    simAt.equipWeaponInProvingGround('wpn_lnch_at7');
    simAt.step({ ...IDLE_INPUT, fireJustPressed: true }, FIXED_SIM_DT, () => 0.5);
    const launchSpd = simAt.getSnapshot().projectiles[0].speedMs;
    expect(launchSpd).toBeCloseTo(heat.muzzleVelRefMs, -1);

    // Advance 0.42s (25 ticks) through rocket boost phase
    for (let i = 0; i < 25; i++) {
      simAt.step(IDLE_INPUT, FIXED_SIM_DT, () => 0.5);
    }
    const boostedSpd = simAt.getSnapshot().projectiles[0].speedMs;
    expect(boostedSpd).toBeGreaterThan(240);
  });

  it('speed-of-sound acoustic delay for 500m steel hit arrives ~1.47s after impact, not instantaneously', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_sniper');
    const cAir = sim.atmo.cAirMs;
    // Aim directly at 500m Marksman Steel (x=0, z=-496, player at z=4 => exact 500m!)
    const wpn = DT_Weapons.wpn_bolt_sv338;
    const ammo = DT_Ammunition[wpn.ammoId];
    // Zero to 500m (index 5 in ZERO_STEPS_M: [50,100,200,300,400,500,600,800])
    sim.getActiveSlotState().zeroIdx = 5;
    sim.updateAtmosphere({ windMs: 0 });
    sim.playerPos = { x: 0, y: sim.terrain.getHeight(0, 4), z: 4 };
    sim.yawRad = 0;
    sim.pitchRad = -0.0005;

    let impactTime = -1;
    let pingTime = -1;

    // Fire dead-center with deterministic 0 dispersion
    const origMoa = wpn.moa;
    const zeroPitch = sim.ballistics.getZeroPitchRad(wpn, ammo, 500);
    const origin = { x: 0, y: sim.playerPos.y + 1.25 - wpn.hobM, z: 4 };
    const dir = { x: 0, y: Math.sin(zeroPitch), z: -Math.cos(zeroPitch) };
    const events: ReturnType<SimulationWorld['step']> = [];
    sim.ballistics.spawnProjectile(origin, dir, { ...wpn, moa: 0 }, ammo, true, 0, events, () => 0.5);
    expect(origMoa).toBeGreaterThan(0);

    for (let i = 0; i < 180; i++) {
      const evs = sim.step(IDLE_INPUT, FIXED_SIM_DT, () => 0.5);
      for (const e of evs) {
        if (e.type === 'IMPACT_TARGET' && e.rangeM === 500) impactTime = sim.timeS;
        if (e.type === 'STEEL_PING' && e.rangeM === 500) pingTime = sim.timeS;
      }
      if (pingTime > 0) break;
    }

    expect(impactTime).toBeGreaterThan(0.5);
    expect(pingTime).toBeGreaterThan(impactTime);
    const delay = pingTime - impactTime;
    expect(delay).toBeGreaterThan((500 / cAir) * 0.92);
    expect(delay).toBeLessThan((500 / cAir) * 1.08);
  });

  it('supports realistic Jump (gravity arc & landing dip), Crouch, Prone, and Sprint-into-Tactical-Slide', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    const baseGroundY = sim.playerPos.y;

    // 1. Jump: Space launches vertically against gravity and lands with knee-compression dip
    const jumpEvs = sim.step({ ...IDLE_INPUT, jumpPressed: true }, FIXED_SIM_DT, () => 0.5);
    expect(jumpEvs.some((e) => e.type === 'PLAYER_MOVEMENT' && e.action === 'jump')).toBe(true);
    expect(sim.grounded).toBe(false);
    expect(sim.verticalVelMs).toBeGreaterThan(3.4);

    let peakY = baseGroundY;
    let landed = false;
    for (let i = 0; i < 90; i++) {
      const evs = sim.step(IDLE_INPUT, FIXED_SIM_DT, () => 0.5);
      peakY = Math.max(peakY, sim.playerPos.y);
      if (evs.some((e) => e.type === 'PLAYER_MOVEMENT' && e.action === 'land')) {
        landed = true;
        break;
      }
    }
    expect(peakY - baseGroundY).toBeGreaterThan(0.55);
    expect(peakY - baseGroundY).toBeLessThan(1.3);
    expect(landed).toBe(true);
    expect(sim.grounded).toBe(true);
    expect(sim.landingDipM).toBeLessThan(0);

    // 2. Crouch & Prone transitions lower eyeHeightM accurately
    sim.step({ ...IDLE_INPUT, stanceCrouchPressed: true }, FIXED_SIM_DT, () => 0.5);
    for (let i = 0; i < 40; i++) sim.step(IDLE_INPUT, FIXED_SIM_DT, () => 0.5);
    expect(sim.stance).toBe('crouch');
    expect(sim.eyeHeightM).toBeLessThan(1.15);
    expect(sim.eyeHeightM).toBeGreaterThan(0.95);

    sim.step({ ...IDLE_INPUT, stancePronePressed: true }, FIXED_SIM_DT, () => 0.5);
    for (let i = 0; i < 45; i++) sim.step(IDLE_INPUT, FIXED_SIM_DT, () => 0.5);
    expect(sim.stance).toBe('prone');
    expect(sim.eyeHeightM).toBeLessThan(0.46);

    // Pressing Jump from prone smoothly stands the operator back up
    sim.step({ ...IDLE_INPUT, jumpPressed: true }, FIXED_SIM_DT, () => 0.5);
    expect(sim.stance).toBe('stand');
    expect(sim.grounded).toBe(true);

    // 3. Tactical Combat Slide: Sprinting forward + Crouch launches a fast low slide that settles into crouch
    for (let i = 0; i < 20; i++) {
      sim.step({ ...IDLE_INPUT, moveZ: 1, sprint: true }, FIXED_SIM_DT, () => 0.5);
    }
    const sprintSpeed = sim.speedMs;
    const slideEvs = sim.step(
      { ...IDLE_INPUT, moveZ: 1, sprint: true, stanceCrouchPressed: true },
      FIXED_SIM_DT,
      () => 0.5,
    );
    expect(slideEvs.some((e) => e.type === 'PLAYER_MOVEMENT' && e.action === 'slide')).toBe(true);
    expect(sim.sliding).toBe(true);
    expect(sim.speedMs).toBeGreaterThan(sprintSpeed);

    for (let i = 0; i < 55; i++) {
      sim.step({ ...IDLE_INPUT, moveZ: 1 }, FIXED_SIM_DT, () => 0.5);
    }
    expect(sim.sliding).toBe(false);
    expect(sim.stance).toBe('crouch');
  });

  it('sprint stamina hysteresis prevents 60Hz stutter/glitching when holding sprint continuously in mud/bog', () => {
    const sim = new SimulationWorld('boreal_bog', 'role_rifleman');
    let prevSpeed = 0;
    let sharpReversals = 0;
    let prevDir = 0;

    // Hold Sprint + Forward continuously for 16 full seconds (960 ticks) through bog terrain
    for (let i = 0; i < 960; i++) {
      sim.step({ ...IDLE_INPUT, moveZ: 1, sprint: true }, FIXED_SIM_DT, () => 0.5);
      const delta = sim.speedMs - prevSpeed;
      const dir = Math.abs(delta) > 0.25 ? Math.sign(delta) : 0;
      if (dir !== 0 && prevDir !== 0 && dir !== prevDir) {
        sharpReversals += 1;
      }
      if (dir !== 0) prevDir = dir;
      prevSpeed = sim.speedMs;
    }

    // With Schmitt-trigger stamina hysteresis (exhaust <= 4%, recover >= 24%) + smooth accel,
    // there should be ZERO high-frequency speed reversals/glitches!
    expect(sharpReversals).toBe(0);
  });
});
