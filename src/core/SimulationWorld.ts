// ============================================================================
// LAYER 2: SimulationWorld (Fixed 60 Hz Deterministic Coordinator)
// Pure TypeScript — ZERO DOM, ZERO React, ZERO Three.js.
// Orchestrates all UE 5.8 Subsystems for the Boot Camp & Proving Ground:
//   - UAtmosphericSubsystem
//   - UWorldTerrainMath
//   - UBallisticsWorldSubsystem
//   - UTerminalBallistics
//   - UPhysiologySubsystem
//   - URoleQualificationSubsystem
// ============================================================================

import {
  DT_Ammunition,
  DT_Armor_NIJ010107,
  DT_Attachments,
  DT_Medical,
  DT_Operations,
  DT_Roles,
  DT_Sectors,
  DT_Squads,
  DT_Vehicles,
  DT_Weapons,
} from '../data';
import type { AmmoSpec, AttachmentSlot, FireMode, SectorSpec } from '../data/schemas';
import { toUE58Transform } from './coordinates';
import type {
  DopeTable,
  HitZone,
  RangeTargetState,
  SimEvent,
  SimInput,
  SimSnapshot,
  Stance,
  Vec3,
} from './types';
import { UAtmosphericSubsystem, type AtmosphereConfig } from './UAtmosphericSubsystem';
import type { BallisticBarrierState } from './UBallisticPenetrationSubsystem';
import { UBallisticsWorldSubsystem } from './UBallisticsWorldSubsystem';
import { UBlastOverpressureSubsystem } from './UBlastOverpressureSubsystem';
import {
  UDynamicWeatherSubsystem,
  type DynamicWeatherSample,
  type OpenGridWeatherPreset,
} from './UDynamicWeatherSubsystem';
import { UPhysiologySubsystem } from './UPhysiologySubsystem';
import {
  UProgressionSubsystem,
  type SerializedOperatorProfile,
  type SortieDebriefSnapshot,
} from './UProgressionSubsystem';
import { URoleQualificationSubsystem } from './URoleQualificationSubsystem';
import { UTerminalBallistics } from './UTerminalBallistics';
import { UVehicleDynamicsSubsystem } from './UVehicleDynamicsSubsystem';
import {
  UWeaponCustomizationSubsystem,
  type ResolvedWeaponSpec,
} from './UWeaponCustomizationSubsystem';
import { UWeaponRecoilSubsystem } from './UWeaponRecoilSubsystem';
import {
  UWeaponThermodynamicsSubsystem,
  type ThermalSlotState,
} from './UWeaponThermodynamicsSubsystem';
import type { RealWorldDemGrid } from './UGeoProjectionSubsystem';
import { UWorldTerrainMath } from './UWorldTerrainMath';

export const FIXED_SIM_DT = 1 / 60;
export const ZERO_STEPS_M = [50, 100, 200, 300, 400, 500, 600, 800] as const;

interface EquippedSlotState {
  weaponId: string;
  magAmmo: number;
  reserveAmmo: number;
  fireModeIdx: number;
  opticIdx: number;
  zeroIdx: number;
  barrelTempC: number;
  thermal: ThermalSlotState;
}

export class SimulationWorld {
  public sector: SectorSpec;
  public atmo: UAtmosphericSubsystem;
  public weather: UDynamicWeatherSubsystem;
  public vehicles: UVehicleDynamicsSubsystem;
  public terrain: UWorldTerrainMath;
  public ballistics: UBallisticsWorldSubsystem;
  public blast: UBlastOverpressureSubsystem;
  public phys: UPhysiologySubsystem;
  public quals: URoleQualificationSubsystem;
  public customization: UWeaponCustomizationSubsystem;
  public progression: UProgressionSubsystem;
  public recoil: UWeaponRecoilSubsystem;

  public inVehicleId: string | null = null;
  private weatherDrivesAtmo = false;
  private cachedWeatherSample: DynamicWeatherSample;

  public timeS = 0;
  public tickCount = 0;

  // Player kinematic state
  public playerPos: Vec3 = { x: 0, y: 0, z: 4 };
  public yawRad = 0; // 0 = facing North (-Z downrange)
  public pitchRad = 0;
  public stance: Stance = 'stand';
  public eyeHeightM = 1.62;
  public grounded = true;
  public verticalVelMs = 0;
  public velX = 0;
  public velZ = 0;
  public sliding = false;
  public slideTimerS = 0;
  private slideDurationS = 0.68;
  private slideCooldownS = 0;
  private slideDirX = 0;
  private slideDirZ = -1;
  private slideSpeedMs = 0;
  public landingDipM = 0;
  public lean = 0;
  private sprintExhausted = false;
  public speedMs = 0;
  public ads = false;
  public holdingBreath = false;
  public breathReserve = 1.0;

  // Weapon sway & recoil state
  public recoilPitchRad = 0;
  public recoilYawRad = 0;
  public swayOffsetX = 0;
  public swayOffsetY = 0;
  private fireCooldownS = 0;
  private burstRemaining = 0;
  private reloadTimerS = 0;
  private reloadTotalS = 0;

  // Equipped primary & secondary slots (Proving Ground allows testing all 32 weapons)
  private activeSlot: 'primary' | 'secondary' = 'primary';
  private slots: Record<'primary' | 'secondary', EquippedSlotState>;
  public medicalInventory: Record<string, number> = {};

  // Proving Ground targets (no PvE AI hostiles — steel plates & 5-zone anatomical dummies)
  public targets: RangeTargetState[] = [];
  public barriers: BallisticBarrierState[] = [];
  public lastShotTelemetry: SimSnapshot['lastShotTelemetry'] = null;
  public lastBarrierTelemetry: SimSnapshot['lastBarrierTelemetry'] = null;
  public lastBlastTelemetry: SimSnapshot['lastBlastTelemetry'] = null;

  constructor(sectorId = 'thessalia_range', roleId = 'role_rifleman') {
    this.sector = DT_Sectors.find((s) => s.id === sectorId) ?? DT_Sectors[0];
    this.atmo = new UAtmosphericSubsystem({
      tempC: this.sector.tempC,
      rhPct: this.sector.rhPct,
      pressureHpa: this.sector.pressureHpa,
      altM: this.sector.altM,
      latDeg: this.sector.latDeg,
      windMs: this.sector.windMs,
      windAzDeg: this.sector.windAzDeg,
      terrainEta: this.sector.terrainEta,
    });
    this.terrain = new UWorldTerrainMath(this.sector.seed);
    this.weather = new UDynamicWeatherSubsystem({
      preset: this.sector.id === 'boreal_bog' ? 'light_rain' : 'partly_cloudy',
      seed: this.sector.seed,
      latitudeDeg: this.sector.latDeg,
      baseAmbientC: this.sector.tempC,
      baseHumidity: this.sector.rhPct / 100,
      baseWindMps: this.sector.windMs,
      windDirectionDeg: this.sector.windAzDeg,
      basePressureHpa: this.sector.pressureHpa,
    });
    this.cachedWeatherSample = this.weather.sampleAt(0, 0);
    this.vehicles = new UVehicleDynamicsSubsystem();
    this.ballistics = new UBallisticsWorldSubsystem(this.atmo, this.terrain);
    this.blast = new UBlastOverpressureSubsystem();
    this.quals = new URoleQualificationSubsystem();
    this.customization = new UWeaponCustomizationSubsystem();
    this.progression = new UProgressionSubsystem();
    this.recoil = new UWeaponRecoilSubsystem();

    const role = DT_Roles[roleId] ?? DT_Roles.role_rifleman;
    this.quals.selectRole(role.id, true);

    this.slots = {
      primary: this.makeSlotState(role.primaryWeaponId, role.standardIssueMags),
      secondary: this.makeSlotState(role.secondaryWeaponId, 3),
    };
    this.medicalInventory = { ...role.medicalKit };
    this.phys = new UPhysiologySubsystem(role.armorId, this.computeTotalLoadKg(role.armorId));

    this.playerPos = { x: 0, y: this.terrain.getHeight(0, 4), z: 4 };
    this.buildProvingGroundTargets();
    this.spawnProvingGroundVehicles();
  }

  public spawnProvingGroundVehicles(): void {
    this.vehicles.vehicles = [];
    this.inVehicleId = null;
    const m4x4 = DT_Vehicles.find((v) => v.id === 'veh_m4x4_scout') ?? DT_Vehicles[0];
    const atv = DT_Vehicles.find((v) => v.id === 'veh_recon_atv') ?? DT_Vehicles[1];
    if (m4x4) {
      this.vehicles.spawnVehicle('pg_m4x4_1', m4x4, 13.5, 2.0, 0, this.terrain, this.sector.tempC);
    }
    if (atv) {
      this.vehicles.spawnVehicle('pg_atv_1', atv, -13.5, 2.0, 0, this.terrain, this.sector.tempC);
    }
  }

  public setWeatherPreset(preset: OpenGridWeatherPreset, localHour?: number): void {
    this.weatherDrivesAtmo = true;
    this.weather.configure({
      preset,
      ...(localHour !== undefined ? { startHourLocal: localHour } : {}),
    });
    this.cachedWeatherSample = this.weather.sampleAt(this.playerPos.x, this.playerPos.z);
    this.atmo.updateConditions({
      tempC: this.cachedWeatherSample.ambientAirC,
      rhPct: Math.round(this.cachedWeatherSample.humidity01 * 100),
      pressureHpa: this.cachedWeatherSample.barometricHpa,
      windMs: this.cachedWeatherSample.windSpeedMps,
      windAzDeg: this.cachedWeatherSample.windDirectionDeg,
    });
    this.ballistics.clearZeroCache();
  }

  public setLocalTimeHour(hour: number): void {
    this.weather.configure({ startHourLocal: hour });
    this.cachedWeatherSample = this.weather.sampleAt(this.playerPos.x, this.playerPos.z);
  }

  private makeSlotState(weaponId: string, mags: number): EquippedSlotState {
    const wpn = this.customization.resolveWeapon(weaponId);
    return {
      weaponId: wpn.id,
      magAmmo: wpn.magSize,
      reserveAmmo: wpn.magSize * Math.max(2, mags),
      fireModeIdx: 0,
      opticIdx: 0,
      zeroIdx: 1, // 100m default zero
      barrelTempC: this.atmo.tempC,
      thermal: {
        barrelTempC: this.atmo.tempC,
        suppressorTempC: this.atmo.tempC,
        fouling01: 0,
        mirage01: 0,
        glow01: 0,
        cookOffRisk01: 0,
        thermalMoaPenalty: 0,
        coolingWatts: 0,
      },
    };
  }

  private computeTotalLoadKg(armorId: string): number {
    const armor = DT_Armor_NIJ010107[armorId] ?? DT_Armor_NIJ010107.unarmored;
    const pWpn = this.customization.resolveWeapon(this.slots.primary.weaponId);
    const sWpn = this.customization.resolveWeapon(this.slots.secondary.weaponId);
    let medMass = 0;
    for (const [id, qty] of Object.entries(this.medicalInventory)) {
      medMass += (DT_Medical[id]?.massKg ?? 0) * qty;
    }
    const baseGearKg = 4.2; // helmet, sling, radio, pouches
    return armor.massKg + (pWpn?.massKg ?? 3.2) + (sWpn?.massKg ?? 0.9) + medMass + baseGearKg;
  }

  /**
   * Spawns the Proving Ground firing lanes along -Z:
   *  - Close CQB & Anatomical Ballistic Dummies at 15m, 30m, 60m, 100m, 200m, 300m
   *    (testing unarmored, NIJ HG2, NIJ RF1, NIJ RF2, NIJ RF3 plates + full 5 zones incl. arms)
   *  - Reactive Steel IPSC & Gong targets at 25m, 50m, 100m, 200m, 300m, 400m, 500m, 600m, 800m
   */
  public buildProvingGroundTargets(): void {
    const specs: Array<{
      id: string;
      label: string;
      kind: RangeTargetState['kind'];
      x: number;
      z: number;
      rangeM: number;
      armorId: string;
    }> = [
      // Anatomical 5-zone test dummies (left/center-left lanes)
      { id: 'anat_15', label: '15m CQB Dummy (Unarmored)', kind: 'anatomical', x: -10, z: -11, rangeM: 15, armorId: 'unarmored' },
      { id: 'anat_30', label: '30m Ballistic Dummy (NIJ HG2)', kind: 'anatomical', x: -6, z: -26, rangeM: 30, armorId: 'nij_hg2' },
      { id: 'anat_60', label: '60m Ballistic Dummy (NIJ RF1)', kind: 'anatomical', x: -8, z: -56, rangeM: 60, armorId: 'nij_rf1' },
      { id: 'anat_100', label: '100m Ballistic Dummy (NIJ RF2)', kind: 'anatomical', x: -5, z: -96, rangeM: 100, armorId: 'nij_rf2' },
      { id: 'anat_200', label: '200m Ballistic Dummy (NIJ RF2)', kind: 'anatomical', x: -7, z: -196, rangeM: 200, armorId: 'nij_rf2' },
      { id: 'anat_300', label: '300m Ballistic Dummy (NIJ RF3)', kind: 'anatomical', x: -5, z: -296, rangeM: 300, armorId: 'nij_rf3' },
      // Reactive Steel IPSC & Long-Range Gongs (center/right lanes)
      { id: 'steel_25', label: '25m Steel IPSC', kind: 'steel_ipsc', x: 5, z: -21, rangeM: 25, armorId: 'unarmored' },
      { id: 'steel_50', label: '50m Steel IPSC', kind: 'steel_ipsc', x: 8, z: -46, rangeM: 50, armorId: 'unarmored' },
      { id: 'steel_100', label: '100m Zeroing Gong', kind: 'steel_gong', x: 0, z: -96, rangeM: 100, armorId: 'unarmored' },
      { id: 'steel_200', label: '200m Steel IPSC', kind: 'steel_ipsc', x: 4, z: -196, rangeM: 200, armorId: 'unarmored' },
      { id: 'steel_300', label: '300m Qual Steel', kind: 'steel_ipsc', x: 0, z: -296, rangeM: 300, armorId: 'unarmored' },
      { id: 'steel_400', label: '400m Steel Gong', kind: 'steel_gong', x: 6, z: -396, rangeM: 400, armorId: 'unarmored' },
      { id: 'steel_500', label: '500m Marksman Steel', kind: 'steel_ipsc', x: 0, z: -496, rangeM: 500, armorId: 'unarmored' },
      { id: 'steel_600', label: '600m Long-Range Gong', kind: 'steel_gong', x: -6, z: -596, rangeM: 600, armorId: 'unarmored' },
      { id: 'steel_800', label: '800m Extreme Steel IPSC', kind: 'steel_ipsc', x: 0, z: -796, rangeM: 800, armorId: 'unarmored' },
    ];

    this.targets = specs.map((s) => {
      const armor = DT_Armor_NIJ010107[s.armorId] ?? DT_Armor_NIJ010107.unarmored;
      const y = this.terrain.getHeight(s.x, s.z);
      return {
        id: s.id,
        label: s.label,
        kind: s.kind,
        rangeM: s.rangeM,
        position: { x: s.x, y, z: s.z },
        facingYawRad: 0, // facing back toward +Z firing line
        armorId: s.armorId,
        armorIntegrity: armor.maxIntegrity,
        maxArmorIntegrity: armor.maxIntegrity,
        bloodMl: 5000,
        arterialBleeds: 0,
        venousBleeds: 0,
        zones: { head: 35, thorax: 85, abdomen: 70, arms: 60, legs: 65 },
        maxZones: { head: 35, thorax: 85, abdomen: 70, arms: 60, legs: 65 },
        alive: true,
        hitCount: 0,
        lastHitZone: null,
        lastHitVelMs: 0,
        lastHitEnergyJ: 0,
        lastHitPenetrated: true,
        knockdownTimerS: 0,
        resetAfterS: 5.0,
        gongAngleRad: 0,
        gongAngVelRadS: 0,
      };
    });

    // Structural Ballistic Cover Barriers (FM 3-06.11 Penetration & Ricochet Testing Lane)
    const barrierSpecs: Array<{
      id: string;
      label: string;
      material: BallisticBarrierState['material'];
      x: number;
      z: number;
      widthM: number;
      heightM: number;
      thicknessM: number;
    }> = [
      { id: 'bar_timber_22', label: '45mm Timber Wall', material: 'timber', x: 11.5, z: -22, widthM: 2.2, heightM: 2.0, thicknessM: 0.045 },
      { id: 'bar_masonry_42', label: '140mm Cinderblock Wall', material: 'brick_masonry', x: 13.0, z: -42, widthM: 2.4, heightM: 2.0, thicknessM: 0.14 },
      { id: 'bar_sandbag_64', label: '280mm Sandbag Bunker', material: 'sandbag', x: 14.5, z: -64, widthM: 2.6, heightM: 1.75, thicknessM: 0.28 },
      { id: 'bar_steel_84', label: '10mm Mild Steel Plate', material: 'mild_steel', x: 16.0, z: -84, widthM: 2.0, heightM: 2.0, thicknessM: 0.01 },
    ];
    this.barriers = barrierSpecs.map((b) => ({
      id: b.id,
      label: b.label,
      material: b.material,
      center: { x: b.x, y: this.terrain.getHeight(b.x, b.z), z: b.z },
      widthM: b.widthM,
      heightM: b.heightM,
      thicknessM: b.thicknessM,
      integrityPct: 100,
      hitsCount: 0,
      penetrationsCount: 0,
    }));
  }

  public resetAllTargets(): void {
    for (const t of this.targets) {
      t.alive = true;
      t.armorIntegrity = t.maxArmorIntegrity;
      t.bloodMl = 5000;
      t.arterialBleeds = 0;
      t.venousBleeds = 0;
      t.zones = { ...t.maxZones };
      t.knockdownTimerS = 0;
      t.gongAngleRad = 0;
      t.gongAngVelRadS = 0;
    }
    for (const b of this.barriers) {
      b.integrityPct = 100;
      b.hitsCount = 0;
      b.penetrationsCount = 0;
    }
  }

  public applyRealWorldDem(demGrid: RealWorldDemGrid | null): void {
    this.terrain.setDemGrid(demGrid);
    this.playerPos.y = this.terrain.getHeight(this.playerPos.x, this.playerPos.z);
    for (const t of this.targets) {
      t.position.y = this.terrain.getHeight(t.position.x, t.position.z);
    }
    for (const b of this.barriers) {
      b.center.y = this.terrain.getHeight(b.center.x, b.center.z);
    }
    for (const v of this.vehicles.vehicles) {
      v.position.y = this.terrain.getHeight(v.position.x, v.position.z);
    }
  }

  public setSector(sectorId: string): void {
    const found = DT_Sectors.find((s) => s.id === sectorId);
    if (!found) return;
    this.sector = found;
    this.atmo.updateConditions({
      tempC: found.tempC,
      rhPct: found.rhPct,
      pressureHpa: found.pressureHpa,
      altM: found.altM,
      latDeg: found.latDeg,
      windMs: found.windMs,
      windAzDeg: found.windAzDeg,
      terrainEta: found.terrainEta,
    });
    this.terrain = new UWorldTerrainMath(found.seed);
    this.weather.configure({
      preset: found.id === 'boreal_bog' ? 'light_rain' : 'partly_cloudy',
      seed: found.seed,
      latitudeDeg: found.latDeg,
      baseAmbientC: found.tempC,
      baseHumidity: found.rhPct / 100,
      baseWindMps: found.windMs,
      windDirectionDeg: found.windAzDeg,
      basePressureHpa: found.pressureHpa,
    });
    this.weatherDrivesAtmo = false;
    this.cachedWeatherSample = this.weather.sampleAt(0, 0);
    this.ballistics = new UBallisticsWorldSubsystem(this.atmo, this.terrain);
    this.playerPos = { x: 0, y: this.terrain.getHeight(0, 4), z: 4 };
    this.buildProvingGroundTargets();
    this.spawnProvingGroundVehicles();
  }

  /**
   * Teleports the proving ground to any real-world WGS84 coordinate for 1:1 OSM + DEM
   * replication, updating Coriolis latitude and ICAO barometric pressure from altitude.
   */
  public setCustomRealWorldLocation(
    latDeg: number,
    lonDeg: number,
    name: string,
    baseAltM?: number,
  ): void {
    const clampedLat = Math.max(-85, Math.min(85, latDeg));
    const clampedLon = Math.max(-180, Math.min(180, lonDeg));
    const altM = Math.max(0, Math.round(baseAltM ?? 120));
    const seed = Math.abs(Math.round(clampedLat * 1000) * 31 + Math.round(clampedLon * 1000) * 17) || 777;
    // ICAO standard atmosphere barometric estimate at altitude
    const pressureHpa = Math.round(1013.25 * Math.pow(1 - 2.25577e-5 * altM, 5.25588));
    const isColdLat = Math.abs(clampedLat) > 58;
    const isHighAlt = altM > 1100;

    this.sector = {
      id: `custom_${clampedLat.toFixed(4)}_${clampedLon.toFixed(4)}`,
      name: name.trim() || `Custom AO (${clampedLat.toFixed(4)}°, ${clampedLon.toFixed(4)}°)`,
      theater: `1:1 Real-World OSM (${clampedLat.toFixed(4)}°, ${clampedLon.toFixed(4)}°)`,
      description:
        'Live 1:1 OpenStreetMap (ODbL 1.0) building footprints, roads, forests, Copernicus DEM elevation, and Sentinel-2 cloudless imagery.',
      seed,
      tempC: isColdLat ? -4 : isHighAlt ? 7 : 19,
      rhPct: isColdLat ? 72 : 50,
      pressureHpa,
      altM,
      latDeg: clampedLat,
      lonDeg: clampedLon,
      osmRadiusM: 480,
      windMs: isHighAlt ? 7.5 : 4.0,
      windAzDeg: 245,
      terrainEta: 0.16,
      skyHex: isColdLat ? '#94a8bc' : '#7fb1df',
      fogHex: isColdLat ? '#adbccc' : '#9bb4c8',
      fogDensity: isColdLat ? 0.0014 : 0.00085,
    };

    this.atmo.updateConditions({
      tempC: this.sector.tempC,
      rhPct: this.sector.rhPct,
      pressureHpa: this.sector.pressureHpa,
      altM: this.sector.altM,
      latDeg: this.sector.latDeg,
      windMs: this.sector.windMs,
      windAzDeg: this.sector.windAzDeg,
      terrainEta: this.sector.terrainEta,
    });
    this.terrain = new UWorldTerrainMath(this.sector.seed);
    this.weather.configure({
      preset: 'partly_cloudy',
      seed: this.sector.seed,
      latitudeDeg: this.sector.latDeg,
      baseAmbientC: this.sector.tempC,
      baseHumidity: this.sector.rhPct / 100,
      baseWindMps: this.sector.windMs,
      windDirectionDeg: this.sector.windAzDeg,
      basePressureHpa: this.sector.pressureHpa,
    });
    this.weatherDrivesAtmo = false;
    this.cachedWeatherSample = this.weather.sampleAt(0, 0);
    this.ballistics = new UBallisticsWorldSubsystem(this.atmo, this.terrain);
    this.playerPos = { x: 0, y: this.terrain.getHeight(0, 4), z: 4 };
    this.buildProvingGroundTargets();
    this.spawnProvingGroundVehicles();
  }

  public updateAtmosphere(patch: Partial<AtmosphereConfig>): void {
    this.atmo.updateConditions(patch);
    this.weather.configure({
      ...(patch.tempC !== undefined ? { baseAmbientC: patch.tempC } : {}),
      ...(patch.rhPct !== undefined ? { baseHumidity: patch.rhPct / 100 } : {}),
      ...(patch.pressureHpa !== undefined ? { basePressureHpa: patch.pressureHpa } : {}),
      ...(patch.windMs !== undefined ? { baseWindMps: patch.windMs } : {}),
      ...(patch.windAzDeg !== undefined ? { windDirectionDeg: patch.windAzDeg } : {}),
    });
    this.weatherDrivesAtmo = false;
    this.cachedWeatherSample = this.weather.sampleAt(this.playerPos.x, this.playerPos.z);
    this.ballistics.clearZeroCache();
  }

  public equipRole(roleId: string, provingGroundOverride = true): boolean {
    const role = this.quals.selectRole(roleId, provingGroundOverride);
    if (!role) return false;
    this.slots.primary = this.makeSlotState(role.primaryWeaponId, role.standardIssueMags);
    this.slots.secondary = this.makeSlotState(role.secondaryWeaponId, 3);
    this.activeSlot = 'primary';
    this.medicalInventory = { ...role.medicalKit };
    this.phys.setArmor(role.armorId);
    this.phys.setLoadKg(this.computeTotalLoadKg(role.armorId));
    this.reloadTimerS = 0;
    return true;
  }

  public equipWeaponInProvingGround(weaponId: string): boolean {
    const wpn = DT_Weapons[weaponId];
    if (!wpn) return false;
    const targetSlot: 'primary' | 'secondary' = wpn.slot === 'secondary' ? 'secondary' : 'primary';
    this.slots[targetSlot] = this.makeSlotState(wpn.id, wpn.weaponClass === 'LAUNCHER' ? 4 : 6);
    this.activeSlot = targetSlot;
    this.phys.setLoadKg(this.computeTotalLoadKg(this.phys.armor.id));
    this.reloadTimerS = 0;
    return true;
  }

  public equipArmor(armorId: string): boolean {
    if (!DT_Armor_NIJ010107[armorId]) return false;
    this.phys.setArmor(armorId);
    this.phys.setLoadKg(this.computeTotalLoadKg(armorId));
    return true;
  }

  public equipWeaponAttachment(weaponId: string, slot: AttachmentSlot, attachmentId: string): boolean {
    const att = DT_Attachments[attachmentId];
    if (!att) return false;
    if (!this.progression.isAttachmentUnlocked(weaponId, att)) return false;
    const ok = this.customization.setAttachment(weaponId, slot, attachmentId);
    if (!ok) return false;
    this.syncEquippedSlotsAfterCustomization(weaponId);
    return true;
  }

  public resetWeaponAttachments(weaponId: string): void {
    this.customization.resetWeapon(weaponId);
    this.syncEquippedSlotsAfterCustomization(weaponId);
  }

  private syncEquippedSlotsAfterCustomization(weaponId: string): void {
    const resolved = this.customization.resolveWeapon(weaponId);
    for (const key of ['primary', 'secondary'] as const) {
      const slotState = this.slots[key];
      if (slotState.weaponId === weaponId) {
        slotState.magAmmo = resolved.magSize;
        slotState.reserveAmmo = resolved.magSize * (key === 'primary' ? 6 : 4);
        slotState.opticIdx = 0;
      }
    }
    this.phys.setLoadKg(this.computeTotalLoadKg(this.phys.armor.id));
    this.ballistics.clearZeroCache();
  }

  public setSandboxUnlockAll(enabled: boolean): void {
    this.progression.sandboxUnlockAll = enabled;
  }

  public setOperatorCallsign(callsign: string): void {
    this.progression.setCallsign(callsign);
  }

  public setSelectedOperation(operationId: string, switchRecommendedSector = false): void {
    const op = DT_Operations.find((o) => o.id === operationId);
    if (!op) return;
    this.progression.selectedOperationId = op.id;
    if (switchRecommendedSector && op.recommendedSectorId !== this.sector.id) {
      this.setSector(op.recommendedSectorId);
    }
  }

  public setSelectedSquad(squadId: string, equipDefaultRole = false): void {
    const sq = DT_Squads.find((s) => s.id === squadId);
    if (!sq) return;
    this.progression.selectedSquadId = sq.id;
    if (equipDefaultRole) {
      this.equipRole(sq.defaultRoleId, true);
    }
  }

  public applyLoadoutPreset(index: number): boolean {
    const preset = this.progression.presets[index];
    if (!preset) return false;
    this.progression.activePresetIndex = index;
    const role = DT_Roles[preset.roleId] ?? DT_Roles.role_rifleman;
    this.quals.selectRole(role.id, true);
    this.slots.primary = this.makeSlotState(preset.primaryWeaponId, role.standardIssueMags);
    this.slots.secondary = this.makeSlotState(preset.secondaryWeaponId, 3);
    this.activeSlot = 'primary';
    this.medicalInventory = { ...role.medicalKit };
    this.phys.setArmor(preset.armorId);
    this.phys.setLoadKg(this.computeTotalLoadKg(preset.armorId));
    this.reloadTimerS = 0;
    return true;
  }

  public saveCurrentToPreset(index: number, customName?: string): boolean {
    if (index < 0 || index >= this.progression.presets.length) return false;
    const pWpn = DT_Weapons[this.slots.primary.weaponId];
    this.progression.activePresetIndex = index;
    this.progression.updatePreset(index, {
      ...(customName ? { name: customName.trim().toUpperCase().slice(0, 22) } : { name: `CUSTOM ${index + 1} // ${(pWpn?.name ?? 'KIT').split(' ')[0].toUpperCase()}` }),
      roleId: this.quals.activeRoleId,
      primaryWeaponId: this.slots.primary.weaponId,
      secondaryWeaponId: this.slots.secondary.weaponId,
      armorId: this.phys.armor.id,
    });
    return true;
  }

  public startSortie(): void {
    this.progression.startSortie(this.timeS, this.sector.name);
  }

  public finishSortie(): SortieDebriefSnapshot | null {
    return this.progression.finishSortie(this.timeS);
  }

  public exportOperatorProfile(): SerializedOperatorProfile {
    return this.progression.exportProfile(this.customization.exportConfigs());
  }

  public importOperatorProfile(profile: Partial<SerializedOperatorProfile>): void {
    if (profile.weaponConfigs) {
      this.customization.importConfigs(profile.weaponConfigs);
    }
    this.progression.importProfile(profile);
    this.syncEquippedSlotsAfterCustomization(this.slots.primary.weaponId);
    this.syncEquippedSlotsAfterCustomization(this.slots.secondary.weaponId);
  }

  public useMedicalItem(itemId: string): SimEvent[] {
    const events: SimEvent[] = [];
    const qty = this.medicalInventory[itemId] ?? 0;
    if (qty <= 0) return events;
    if (this.phys.startMedicalItem(itemId, events)) {
      this.medicalInventory[itemId] = qty - 1;
      this.phys.setLoadKg(this.computeTotalLoadKg(this.phys.armor.id));
    }
    return events;
  }

  /**
   * Simulates a controlled ballistic trauma drill on the player so TCCC medical
   * interventions and ATLS hemorrhagic shock can be trained without PvE AI enemies.
   */
  public triggerTraumaDrill(kind: 'arterial_arm' | 'thorax_plate_test' | 'leg_fracture'): SimEvent[] {
    const events: SimEvent[] = [];
    const ammo = DT_Ammunition['556x45_epr'];
    if (kind === 'arterial_arm') {
      this.phys.zones.arms = Math.max(15, this.phys.zones.arms - 26);
      this.phys.arterialBleeds = Math.min(3, this.phys.arterialBleeds + 1);
      this.phys.suppression = Math.min(1, this.phys.suppression + 0.45);
      events.push({
        type: 'PLAYER_TRAUMA',
        zone: 'arms',
        penetrated: true,
        keJ: 1420,
        label: 'TCCC Drill: Arterial Brachial Hemorrhage',
      });
    } else if (kind === 'leg_fracture') {
      this.phys.zones.legs = Math.max(15, this.phys.zones.legs - 30);
      this.phys.venousBleeds = Math.min(3, this.phys.venousBleeds + 1);
      this.phys.legFracture = true;
      events.push({
        type: 'PLAYER_TRAUMA',
        zone: 'legs',
        penetrated: true,
        keJ: 1180,
        label: 'TCCC Drill: Tibial Fracture + Venous Bleed',
      });
    } else {
      UTerminalBallistics.resolvePlayerTrauma(
        this.phys,
        'thorax',
        ammo,
        820,
        ammo.muzzleVelRefMs,
        events,
        () => 0.4,
        'NIJ Plate Ballistic Test (5.56 EPR @ 100m)',
      );
    }
    return events;
  }

  public healAndResupply(): void {
    this.phys.resetHealthy();
    const role = this.quals.getActiveRole();
    this.medicalInventory = { ...role.medicalKit };
    const pWpn = this.customization.resolveWeapon(this.slots.primary.weaponId);
    const sWpn = this.customization.resolveWeapon(this.slots.secondary.weaponId);
    this.slots.primary.magAmmo = pWpn.magSize;
    this.slots.primary.reserveAmmo = pWpn.magSize * 6;
    this.slots.secondary.magAmmo = sWpn.magSize;
    this.slots.secondary.reserveAmmo = sWpn.magSize * 4;
    this.phys.setLoadKg(this.computeTotalLoadKg(this.phys.armor.id));
  }

  public getActiveSlotState(): EquippedSlotState {
    return this.slots[this.activeSlot];
  }

  public getActiveWeaponAndAmmo(): { weapon: ResolvedWeaponSpec; ammo: AmmoSpec; slotState: EquippedSlotState } {
    const slotState = this.slots[this.activeSlot];
    const weapon = this.customization.resolveWeapon(slotState.weaponId);
    const ammo = DT_Ammunition[weapon.ammoId] ?? DT_Ammunition['556x45_epr'];
    return { weapon, ammo, slotState };
  }

  public getCurrentDopeTable(): DopeTable {
    const { weapon, ammo, slotState } = this.getActiveWeaponAndAmmo();
    const zeroDistM = ZERO_STEPS_M[slotState.zeroIdx] ?? 100;
    return UBallisticsWorldSubsystem.generateDopeTable(weapon, ammo, zeroDistM, this.atmo);
  }

  public step(input: SimInput, dt = FIXED_SIM_DT, rng: () => number = Math.random): SimEvent[] {
    const events: SimEvent[] = [];
    this.timeS += dt;
    this.tickCount += 1;
    this.atmo.tick(dt);

    // 0. Open-Grid Dynamic Weather v2 tick + coupling into ballistics atmosphere
    this.weather.step(dt, this.atmo.cAirMs);
    this.cachedWeatherSample = this.weather.sampleAt(this.playerPos.x, this.playerPos.z);
    if (this.cachedWeatherSample.thunderPendingDelayS > 0) {
      events.push({ type: 'THUNDERCLAP', delayS: this.cachedWeatherSample.thunderPendingDelayS });
    }
    if (this.weatherDrivesAtmo && this.tickCount % 6 === 0) {
      this.atmo.updateConditions({
        tempC: this.cachedWeatherSample.ambientAirC,
        rhPct: Math.round(this.cachedWeatherSample.humidity01 * 100),
        pressureHpa: this.cachedWeatherSample.barometricHpa,
        windMs: this.cachedWeatherSample.windSpeedMps,
        windAzDeg: this.cachedWeatherSample.windDirectionDeg,
      });
    }

    // 0b. Enter / Exit nearby wheeled tactical vehicle (F key / Interact)
    if (input.interactPressed) {
      if (this.inVehicleId) {
        const veh = this.vehicles.vehicles.find((v) => v.instanceId === this.inVehicleId);
        if (veh) {
          veh.occupantIsPlayer = false;
          const exitLeftX = -Math.cos(veh.yawRad) * 2.25;
          const exitLeftZ = Math.sin(veh.yawRad) * 2.25;
          this.playerPos.x = veh.position.x + exitLeftX;
          this.playerPos.z = veh.position.z + exitLeftZ;
          this.playerPos.y = this.terrain.getHeight(this.playerPos.x, this.playerPos.z);
          this.yawRad = veh.yawRad;
          this.grounded = true;
          this.verticalVelMs = 0;
          this.sliding = false;
          this.stance = 'stand';
        }
        this.inVehicleId = null;
        events.push({ type: 'PLAYER_MOVEMENT', action: 'stand' });
      } else {
        let bestVeh = null;
        let bestDist = 5.2;
        for (const v of this.vehicles.vehicles) {
          const d = Math.hypot(v.position.x - this.playerPos.x, v.position.z - this.playerPos.z);
          if (d < bestDist) {
            bestDist = d;
            bestVeh = v;
          }
        }
        if (bestVeh) {
          this.inVehicleId = bestVeh.instanceId;
          bestVeh.occupantIsPlayer = true;
          this.sliding = false;
          this.grounded = true;
          this.ads = false;
          this.yawRad = bestVeh.yawRad;
          this.pitchRad = -0.05;
          events.push({ type: 'PLAYER_MOVEMENT', action: 'crouch' });
        }
      }
    }

    const { weapon, ammo, slotState } = this.getActiveWeaponAndAmmo();

    // 1. Slot switching
    if (input.switchSlot === 1 && this.activeSlot !== 'primary') {
      this.activeSlot = 'primary';
      this.reloadTimerS = 0;
      this.burstRemaining = 0;
    } else if (input.switchSlot === 2 && this.activeSlot !== 'secondary') {
      this.activeSlot = 'secondary';
      this.reloadTimerS = 0;
      this.burstRemaining = 0;
    }

    // 2. Stance, Tactical Combat Slide, Jump & Lean
    if (this.slideCooldownS > 0) this.slideCooldownS = Math.max(0, this.slideCooldownS - dt);

    // Web camera forward is (-sin(yaw), 0, -cos(yaw)), right is (cos(yaw), 0, -sin(yaw))
    const fwdX = -Math.sin(this.yawRad);
    const fwdZ = -Math.cos(this.yawRad);
    const rightX = Math.cos(this.yawRad);
    const rightZ = -Math.sin(this.yawRad);

    const inLen = Math.hypot(input.moveX, input.moveZ);
    const normX = inLen > 1 ? input.moveX / inLen : input.moveX;
    const normZ = inLen > 1 ? input.moveZ / inLen : input.moveZ;

    // Auto-stand into sprint when holding Sprint + pushing forward from Crouch/Prone (unless actively sliding or exhausted)
    if (
      input.sprint &&
      !input.ads &&
      normZ > 0.35 &&
      !this.sliding &&
      this.grounded &&
      this.stance !== 'stand' &&
      !this.phys.legFracture &&
      !this.sprintExhausted &&
      this.phys.stamina > 12
    ) {
      this.stance = 'stand';
      events.push({ type: 'PLAYER_MOVEMENT', action: 'stand' });
    }

    // Crouch / Tactical Slide trigger
    if (input.stanceCrouchPressed) {
      const sprintingForward =
        this.grounded &&
        !this.sliding &&
        this.slideCooldownS <= 0 &&
        this.stance === 'stand' &&
        (input.sprint || this.speedMs >= 4.1) &&
        normZ > 0.25 &&
        !this.phys.legFracture &&
        this.phys.stamina >= 10;

      if (sprintingForward) {
        // Initiate momentum-driven combat knee-slide
        const dirX = fwdX * normZ + rightX * normX;
        const dirZ = fwdZ * normZ + rightZ * normX;
        const dirLen = Math.max(1e-4, Math.hypot(dirX, dirZ));
        this.slideDirX = dirX / dirLen;
        this.slideDirZ = dirZ / dirLen;
        this.sliding = true;
        this.slideDurationS = 0.68;
        this.slideTimerS = this.slideDurationS;
        this.slideCooldownS = 0.85;
        this.slideSpeedMs = Math.max(6.8, this.speedMs * 1.36);
        this.stance = 'crouch';
        this.phys.stamina = Math.max(0, this.phys.stamina - 11);
        events.push({ type: 'PLAYER_MOVEMENT', action: 'slide', intensity: 1.0 });
      } else if (this.sliding) {
        // Cancel slide into crouch
        this.sliding = false;
        this.slideTimerS = 0;
        this.stance = 'crouch';
      } else if (this.stance === 'crouch') {
        this.stance = 'stand';
        events.push({ type: 'PLAYER_MOVEMENT', action: 'stand' });
      } else {
        this.stance = 'crouch';
        events.push({ type: 'PLAYER_MOVEMENT', action: 'crouch' });
      }
    }

    // Prone toggle (drops cleanly to prone, cancels any active slide)
    if (input.stancePronePressed) {
      if (this.sliding) {
        this.sliding = false;
        this.slideTimerS = 0;
      }
      if (this.stance === 'prone') {
        this.stance = 'stand';
        events.push({ type: 'PLAYER_MOVEMENT', action: 'stand' });
      } else {
        this.stance = 'prone';
        events.push({ type: 'PLAYER_MOVEMENT', action: 'prone' });
      }
    }

    // Jump / Stance-Up trigger (Space / Gamepad A / Touch JUMP)
    if (input.jumpPressed && this.grounded) {
      if (this.stance === 'prone') {
        // Rising from prone goes smoothly to stand rather than leaping straight off belly
        this.stance = 'stand';
        events.push({ type: 'PLAYER_MOVEMENT', action: 'stand' });
      } else if (!this.phys.legFracture && this.phys.stamina >= 6) {
        // Jump (also cleanly jump-cancels out of crouch or tactical slide!)
        if (this.sliding) {
          this.sliding = false;
          this.slideTimerS = 0;
        }
        this.stance = 'stand';
        const loadJumpMult = Math.max(0.76, 1 - Math.max(0, this.phys.loadKg - 16) * 0.011);
        this.verticalVelMs = 4.65 * loadJumpMult;
        this.grounded = false;
        this.phys.stamina = Math.max(0, this.phys.stamina - 8);
        events.push({ type: 'PLAYER_MOVEMENT', action: 'jump', intensity: loadJumpMult });
      } else if (this.stance === 'crouch') {
        this.stance = 'stand';
        events.push({ type: 'PLAYER_MOVEMENT', action: 'stand' });
      }
    }

    const targetEyeH = this.sliding
      ? 0.72
      : this.stance === 'prone'
        ? 0.36
        : this.stance === 'crouch'
          ? 1.06
          : 1.62;
    this.eyeHeightM += (targetEyeH - this.eyeHeightM) * Math.min(1, dt * (this.sliding ? 15 : 10));
    this.landingDipM *= Math.exp(-12 * dt);
    if (Math.abs(this.landingDipM) < 0.001) this.landingDipM = 0;
    this.lean += (input.lean - this.lean) * Math.min(1, dt * 10);

    // 3. Look & biomechanical spring-damper recoil + weapon inertia/bob
    this.yawRad += input.yawDeltaRad;
    this.pitchRad = Math.max(-1.42, Math.min(1.42, this.pitchRad + input.pitchDeltaRad));
    const armsRatio = this.phys.zones.arms / Math.max(1, this.phys.maxZones.arms);
    this.recoil.tick(
      dt,
      weapon,
      this.stance,
      this.ads,
      this.phys.stamina,
      armsRatio,
      input.yawDeltaRad,
      input.pitchDeltaRad,
      this.grounded && !this.sliding ? this.speedMs : 0,
      this.phys.loadKg,
    );
    const hSnap = this.recoil.getSnapshot();
    this.recoilPitchRad = hSnap.weaponPitchRad;
    this.recoilYawRad = hSnap.weaponYawRad;

    // 4. Optic, fire mode, zeroing adjustments
    if (input.cycleFireModePressed) {
      slotState.fireModeIdx = (slotState.fireModeIdx + 1) % weapon.modes.length;
    }
    if (input.cycleOpticPressed) {
      slotState.opticIdx = (slotState.opticIdx + 1) % weapon.optics.length;
    }
    if (input.zeroUpPressed) {
      slotState.zeroIdx = Math.min(ZERO_STEPS_M.length - 1, slotState.zeroIdx + 1);
    }
    if (input.zeroDownPressed) {
      slotState.zeroIdx = Math.max(0, slotState.zeroIdx - 1);
    }

    // 5. Kinematic movement (Ground, Tactical Slide & Airborne Gravity) + Pandolf terrain slope grade
    // Schmitt-trigger stamina hysteresis prevents stutter/glitching when holding Sprint continuously or in mud:
    // once exhausted (<= 4%), operator drops smoothly to a steady jog until recovering to 45% (if still holding Shift)
    // or 20% (after releasing Shift to catch breath).
    if (this.phys.stamina <= 4.0) {
      this.sprintExhausted = true;
    } else if (this.sprintExhausted && (this.phys.stamina >= 45.0 || (!input.sprint && this.phys.stamina >= 20.0))) {
      this.sprintExhausted = false;
    }

    const canSprint =
      input.sprint &&
      !input.ads &&
      this.stance === 'stand' &&
      !this.sliding &&
      this.grounded &&
      !this.phys.legFracture &&
      !this.sprintExhausted &&
      inLen > 0.1;

    const currentSurf = this.terrain.getSurface(this.playerPos.x, this.playerPos.z);
    const mudSpeedMult = currentSurf === 'mud' ? 0.82 : 1.0;
    const baseSpeed = this.stance === 'prone' ? 1.15 : this.stance === 'crouch' ? 2.15 : canSprint ? 5.5 : 3.4;
    const fractureMult = this.phys.legFracture ? 0.55 : 1.0;
    const adsMult = input.ads ? 0.62 : 1.0;
    const loadMult = Math.max(0.68, 1 - Math.max(0, this.phys.loadKg - 16) * 0.012);
    const maxSpeed = baseSpeed * mudSpeedMult * fractureMult * adsMult * loadMult;

    const wishMoveX = fwdX * normZ + rightX * normX;
    const wishMoveZ = fwdZ * normZ + rightZ * normX;

    let gradePct = 0;
    if (this.sliding) {
      this.slideTimerS -= dt;
      gradePct = this.terrain.getSlopeGradePct(this.playerPos.x, this.playerPos.z, this.slideDirX, this.slideDirZ);
      // Terrain-coupled slide friction: slows faster uphill, carries momentum downhill!
      const friction = Math.max(0.7, 2.35 + gradePct * 0.06);
      this.slideSpeedMs = Math.max(1.6, this.slideSpeedMs * Math.exp(-friction * dt));
      if (gradePct < -5) {
        // Gentle downhill slide gravity assist
        this.slideSpeedMs = Math.min(8.4, this.slideSpeedMs + Math.abs(gradePct) * 0.09 * dt);
      }

      // Slight lateral steering during combat slide
      const steerX = rightX * normX * 1.1;
      const steerZ = rightZ * normX * 1.1;
      this.velX = this.slideDirX * this.slideSpeedMs + steerX;
      this.velZ = this.slideDirZ * this.slideSpeedMs + steerZ;

      if (this.slideTimerS <= 0 || this.slideSpeedMs <= 1.75) {
        this.sliding = false;
        this.slideTimerS = 0;
        this.stance = 'crouch';
      }
    } else if (this.grounded) {
      // Smooth kinematic acceleration/deceleration so sprint <-> jog & mud transitions never snap or jitter
      const targetVx = wishMoveX * maxSpeed;
      const targetVz = wishMoveZ * maxSpeed;
      const accelRate = inLen > 0.05 ? 6.8 : 13.5;
      const blend = 1 - Math.exp(-accelRate * dt);
      this.velX += (targetVx - this.velX) * blend;
      this.velZ += (targetVz - this.velZ) * blend;
      if (Math.hypot(this.velX, this.velZ) < 0.02 && inLen <= 0.05) {
        this.velX = 0;
        this.velZ = 0;
      }
      if (Math.hypot(wishMoveX, wishMoveZ) > 0.01) {
        gradePct = this.terrain.getSlopeGradePct(this.playerPos.x, this.playerPos.z, wishMoveX, wishMoveZ);
      }
    } else {
      // Airborne momentum preservation with 35% directional air control
      const targetVx = wishMoveX * maxSpeed;
      const targetVz = wishMoveZ * maxSpeed;
      const airBlend = Math.min(1, dt * 2.2);
      this.velX += (targetVx - this.velX) * airBlend;
      this.velZ += (targetVz - this.velZ) * airBlend;
    }

    this.playerPos.x = Math.max(-140, Math.min(140, this.playerPos.x + this.velX * dt));
    this.playerPos.z = Math.max(-815, Math.min(35, this.playerPos.z + this.velZ * dt));

    const groundY = this.terrain.getHeight(this.playerPos.x, this.playerPos.z);
    if (!this.grounded) {
      this.verticalVelMs -= 9.81 * dt;
      this.playerPos.y += this.verticalVelMs * dt;
      if (this.playerPos.y <= groundY && this.verticalVelMs <= 0) {
        const impactSpeed = Math.abs(this.verticalVelMs);
        this.playerPos.y = groundY;
        this.verticalVelMs = 0;
        this.grounded = true;
        this.landingDipM = -Math.min(0.24, impactSpeed * 0.032);
        events.push({
          type: 'PLAYER_MOVEMENT',
          action: 'land',
          intensity: Math.min(1, impactSpeed / 6.5),
        });
      }
    } else {
      this.playerPos.y = groundY;
      this.verticalVelMs = 0;
    }

    this.speedMs = Math.hypot(this.velX, this.velZ);

    // 6. ADS, breath-hold & physiological sway
    this.ads = input.ads && this.reloadTimerS <= 0;
    if (this.ads && input.holdBreath && this.breathReserve > 0.05) {
      this.holdingBreath = true;
      this.breathReserve = Math.max(0, this.breathReserve - 0.16 * dt);
    } else {
      this.holdingBreath = false;
      this.breathReserve = Math.min(1, this.breathReserve + 0.12 * dt);
    }

    const shockSway = 1 + (this.phys.shockClass - 1) * 0.55;
    const painSway = this.phys.painSuppressTimerS > 0 ? 0.65 : 1.0;
    const stanceMult = this.stance === 'prone' ? 0.25 : this.stance === 'crouch' ? 0.6 : 1.0;
    const breathMult = this.holdingBreath ? 0.15 : 1.0;
    const fatigueMult = 1 + (1 - this.phys.stamina / 100) * 0.9;
    const swayAmp = 0.0028 * shockSway * painSway * stanceMult * breathMult * fatigueMult * weapon.swayMult;
    const hrFreq = (this.phys.hrBpm / 60) * Math.PI * 2;
    this.swayOffsetX = Math.sin(this.timeS * 1.15) * swayAmp + Math.sin(this.timeS * hrFreq) * swayAmp * 0.18;
    this.swayOffsetY = Math.cos(this.timeS * 0.85) * swayAmp * 1.35 + Math.cos(this.timeS * hrFreq) * swayAmp * 0.22;

    // 7. Two-node Barrel + Suppressor Thermodynamics (forced wind/rain convection + Stefan-Boltzmann T^4 radiation)
    UWeaponThermodynamicsSubsystem.stepThermalNode(
      slotState.thermal,
      weapon,
      this.atmo.tempC,
      this.atmo.baseWindMs,
      this.cachedWeatherSample.rainMmPerHr,
      dt,
    );
    slotState.barrelTempC = slotState.thermal.barrelTempC;

    // Closed-bolt chamber cook-off check when overheated (>265 C with round chambered)
    if (
      slotState.thermal.cookOffRisk01 > 0.25 &&
      slotState.magAmmo > 0 &&
      this.reloadTimerS <= 0 &&
      this.fireCooldownS <= 0 &&
      !this.inVehicleId &&
      rng() < slotState.thermal.cookOffRisk01 * 0.45 * dt
    ) {
      events.push({ type: 'COOK_OFF', weaponId: weapon.id, barrelTempC: slotState.thermal.barrelTempC });
      this.fireCurrentWeapon(weapon, ammo, slotState, events, rng);
    }

    // 8. Reload handling
    if (input.reloadPressed && this.reloadTimerS <= 0 && slotState.magAmmo < weapon.magSize && slotState.reserveAmmo > 0) {
      this.reloadTimerS = weapon.reloadSec;
      this.reloadTotalS = weapon.reloadSec;
      events.push({ type: 'RELOAD_START', weaponId: weapon.id });
    }
    if (this.reloadTimerS > 0) {
      this.reloadTimerS -= dt;
      if (this.reloadTimerS <= 0) {
        const needed = weapon.magSize - slotState.magAmmo;
        const load = Math.min(needed, slotState.reserveAmmo);
        slotState.magAmmo += load;
        slotState.reserveAmmo -= load;
        this.reloadTimerS = 0;
        events.push({ type: 'RELOAD_COMPLETE', weaponId: weapon.id });
      }
    }

    // 9. Firing logic (SEMI / BURST / AUTO / BOLT / PUMP / SINGLE) — disabled while driving
    if (this.fireCooldownS > 0) this.fireCooldownS = Math.max(0, this.fireCooldownS - dt);
    const fireMode: FireMode = weapon.modes[slotState.fireModeIdx] ?? weapon.modes[0];

    let shouldFire = false;
    if (!this.inVehicleId && this.reloadTimerS <= 0 && this.fireCooldownS <= 0 && !this.phys.activeMed) {
      if (fireMode === 'AUTO' && input.fireHeld) {
        shouldFire = true;
      } else if (fireMode === 'BURST') {
        if (input.fireJustPressed) this.burstRemaining = 3;
        if (this.burstRemaining > 0) {
          shouldFire = true;
          this.burstRemaining -= 1;
        }
      } else if (input.fireJustPressed) {
        shouldFire = true;
      }
    }

    if (shouldFire) {
      if (slotState.magAmmo > 0) {
        this.fireCurrentWeapon(weapon, ammo, slotState, events, rng);
      } else {
        this.fireCooldownS = 0.22;
        this.burstRemaining = 0;
        events.push({ type: 'DRY_FIRE' });
      }
    }

    // 10. Tick Physiology subsystem (incorporating local mud terrain factor smoothly)
    const effectiveEta = currentSurf === 'mud' ? Math.max(this.atmo.terrainEta, 1.8) : this.atmo.terrainEta;
    this.phys.tick(
      dt,
      this.speedMs,
      gradePct,
      effectiveEta,
      canSprint,
      events,
      () => {
        this.quals.recordArterialBleedTreated(events);
        this.progression.recordTcccSave(events);
      },
    );

    // 11. Tick Proving Ground target hemorrhage bleed-out & auto-reset timers
    for (const t of this.targets) {
      if (t.kind === 'anatomical' && t.alive && (t.arterialBleeds > 0 || t.venousBleeds > 0)) {
        const bleedMlS = t.arterialBleeds * 160 + t.venousBleeds * 45;
        t.bloodMl = Math.max(0, t.bloodMl - bleedMlS * dt);
        if (t.bloodMl <= 2200) {
          t.alive = false;
          t.knockdownTimerS = t.resetAfterS;
          events.push({
            type: 'IMPACT_TARGET',
            targetId: t.id,
            targetLabel: t.label,
            kind: t.kind,
            zone: t.lastHitZone ?? 'abdomen',
            rangeM: t.rangeM,
            impactVelMs: t.lastHitVelMs,
            energyJ: t.lastHitEnergyJ,
            tofS: 0,
            penetrated: true,
            killed: true,
            damageApplied: 0,
            pos: { x: t.position.x, y: t.position.y + 1.0, z: t.position.z },
            impactDir: { x: 0, y: -1, z: 0 },
          });
        }
      }
      if (t.knockdownTimerS > 0) {
        t.knockdownTimerS = Math.max(0, t.knockdownTimerS - dt);
        if (t.knockdownTimerS === 0 && t.kind === 'anatomical' && !t.alive) {
          t.alive = true;
          t.zones = { ...t.maxZones };
          t.armorIntegrity = t.maxArmorIntegrity;
          t.bloodMl = 5000;
          t.arterialBleeds = 0;
          t.venousBleeds = 0;
        }
      }

      // 11b. Second-order damped pendulum physics for hanging AR500 steel gongs & reactive IPSC plates
      const curAngle = t.gongAngleRad ?? 0;
      const curVel = t.gongAngVelRadS ?? 0;
      if ((t.kind === 'steel_gong' || t.kind === 'steel_ipsc') && (Math.abs(curAngle) > 1e-4 || Math.abs(curVel) > 1e-4)) {
        const effLenM = t.kind === 'steel_gong' ? 0.48 : 0.62;
        const omega0 = Math.sqrt(9.80665 / effLenM);
        const zeta = t.kind === 'steel_gong' ? 0.14 : 0.22;
        const alpha = -(9.80665 / effLenM) * Math.sin(curAngle) - 2 * zeta * omega0 * curVel;
        const nextVel = curVel + alpha * dt;
        const nextAngle = Math.max(-1.45, Math.min(1.45, curAngle + nextVel * dt));
        if (Math.abs(nextAngle) < 0.002 && Math.abs(nextVel) < 0.008) {
          t.gongAngleRad = 0;
          t.gongAngVelRadS = 0;
        } else {
          t.gongAngleRad = nextAngle;
          t.gongAngVelRadS = nextVel;
        }
      }
    }

    // 12. Tick Open-Grid Wheeled Vehicles (100-player adaptive LOD)
    const airRho = this.atmo.getDensityAtY(this.playerPos.y);
    for (const veh of this.vehicles.vehicles) {
      const isPlayerVeh = veh.instanceId === this.inVehicleId;
      const distToPlayer = Math.hypot(veh.position.x - this.playerPos.x, veh.position.z - this.playerPos.z);
      const ctrl = isPlayerVeh
        ? {
            throttle: Math.max(0, input.moveZ),
            brake: Math.max(0, -input.moveZ),
            steer: -input.moveX, // A (moveX=-1) => +1 left turn, D (moveX=+1) => -1 right turn
            handbrake: input.jumpPressed || input.sprint ? 1 : 0,
          }
        : { throttle: 0, brake: 0, steer: 0, handbrake: 1 };

      this.vehicles.stepVehicle(
        veh,
        ctrl,
        dt,
        this.terrain,
        this.cachedWeatherSample,
        airRho,
        isPlayerVeh || distToPlayer < 120,
      );

      if (isPlayerVeh) {
        // Seat player camera cleanly inside cab / driver position
        const sinY = Math.sin(veh.yawRad);
        const cosY = Math.cos(veh.yawRad);
        const seatLocalX = -0.46; // left-hand driver seat
        const seatLocalZ = -0.25;
        this.playerPos.x = veh.position.x + cosY * seatLocalX + sinY * seatLocalZ;
        this.playerPos.z = veh.position.z - sinY * seatLocalX + cosY * seatLocalZ;
        this.playerPos.y = veh.position.y;
        this.eyeHeightM = veh.spec.id === 'veh_recon_atv' ? 1.38 : 1.82;
        this.speedMs = veh.speedMs;
        this.grounded = true;
        this.stance = 'crouch';
        // Gently align look yaw with vehicle turning so driving feels natural
        this.yawRad += veh.yawRateRadS * dt;
      }
    }

    // 12b. Ballistic Tyre Punctures (shooting any vehicle wheel punctures it via Open-Grid Ideal Gas leak!)
    if (this.ballistics.projectiles.length > 0 && this.vehicles.vehicles.length > 0) {
      for (const proj of this.ballistics.projectiles) {
        for (const veh of this.vehicles.vehicles) {
          if (Math.hypot(proj.x - veh.position.x, proj.z - veh.position.z) > 4.2) continue;
          const sinY = Math.sin(veh.yawRad);
          const cosY = Math.cos(veh.yawRad);
          for (let wi = 0; wi < 4; wi++) {
            const w = veh.wheels[wi];
            if (w.punctured) continue;
            const wx = veh.position.x + cosY * w.localX + sinY * w.localZ;
            const wz = veh.position.z - sinY * w.localX + cosY * w.localZ;
            const wy = veh.position.y + veh.spec.tire.radiusM;
            const d = Math.hypot(proj.x - wx, proj.y - wy, proj.z - wz);
            if (d <= veh.spec.tire.radiusM + 0.14) {
              this.vehicles.punctureWheel(veh.instanceId, wi, 0.42);
              events.push({
                type: 'TYRE_PUNCTURE',
                vehicleId: veh.instanceId,
                wheelId: w.id,
                pos: { x: wx, y: wy, z: wz },
              });
            }
          }
        }
      }
    }

    // 13. Tick Ballistics World Subsystem
    this.ballistics.tick(
      dt,
      this.playerPos,
      this.targets,
      events,
      (hit) => {
        this.lastShotTelemetry = {
          targetLabel: hit.target.label,
          rangeM: hit.rangeM,
          zone: hit.zone,
          impactVelMs: hit.impactVelMs,
          impactMach: hit.impactMach,
          energyJ: hit.energyJ,
          tofS: hit.tofS,
          penetrated: hit.penetrated,
          dropCm: hit.dropCm,
          wallbangMaterial: hit.wallbangMaterial,
        };
        const prevQualCount = this.quals.unlockedQualificationIds.size;
        this.quals.recordTargetHit(hit.rangeM, events);
        if (this.quals.unlockedQualificationIds.size > prevQualCount) {
          const latestQual = events.findLast((ev) => ev.type === 'QUALIFICATION_UNLOCKED');
          if (latestQual && latestQual.type === 'QUALIFICATION_UNLOCKED') {
            this.progression.recordQualificationBonus(latestQual.qualName, events);
          }
        }
        const hitEv = events.findLast((ev) => ev.type === 'IMPACT_TARGET' && ev.targetId === hit.target.id);
        const killed = hitEv && hitEv.type === 'IMPACT_TARGET' ? hitEv.killed : false;
        this.progression.recordTargetImpact(weapon.id, hit.zone, hit.rangeM, killed, events);
      },
      rng,
      this.barriers,
    );

    // 14. Process newly emitted BARRIER_IMPACT & EXPLOSION events into Friedlander Blast Waves & Telemetry
    for (const ev of events) {
      if (ev.type === 'BARRIER_IMPACT') {
        this.lastBarrierTelemetry = {
          barrierLabel: ev.barrierLabel,
          materialName: ev.materialName,
          outcome: ev.outcome,
          entryVelMs: ev.entryVelMs,
          exitVelMs: ev.exitVelMs,
          thicknessMm: ev.thicknessMm,
        };
      } else if (ev.type === 'EXPLOSION') {
        const tntKg = ev.tntEquivalentKg ?? 0.25;
        this.blast.spawnBlastWave(ev.pos, tntKg, this.atmo.cAirMs);
        // Apply immediate lateral shock impulse to nearby Open-Grid wheeled vehicles
        for (const veh of this.vehicles.vehicles) {
          const dx = veh.position.x - ev.pos.x;
          const dz = veh.position.z - ev.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 28 && dist > 0.2) {
            const sample = UBlastOverpressureSubsystem.evaluateAtDistance(
              dist,
              tntKg,
              this.atmo.cAirMs,
              this.atmo.basePressureHpa * 0.1,
            );
            // Force = P_reflected * sideArea; impulse dV = I * A / m
            const deltaVMps = Math.min(8.5, ((sample.impulseKpaMs * 1.0) * 4.2) / Math.max(300, veh.spec.massKg));
            veh.velX += (dx / dist) * deltaVMps;
            veh.velZ += (dz / dist) * deltaVMps;
          }
        }
      }
    }

    // 15. Tick propagating Friedlander supersonic blast waves -> delayed shock arrival at operator
    this.blast.tick(
      dt,
      this.atmo.cAirMs,
      this.atmo.basePressureHpa * 0.1,
      this.playerPos,
      (sample, wave) => {
        if (sample.peakOverpressureKpa >= 4) {
          this.lastBlastTelemetry = {
            peakOverpressureKpa: sample.peakOverpressureKpa,
            shockMach: sample.shockMach,
            scaledDistanceZ: sample.scaledDistanceZ,
            barotraumaClass: sample.barotraumaClass,
          };
          this.phys.suppression = Math.min(1, this.phys.suppression + Math.min(0.95, sample.peakOverpressureKpa / 75));
          if (sample.peakOverpressureKpa >= 100) {
            // Primary lung barotrauma from severe blast overpressure (>100 kPa)
            this.phys.zones.thorax = Math.max(10, this.phys.zones.thorax - Math.min(45, (sample.peakOverpressureKpa - 80) * 0.22));
          }
          events.push({
            type: 'BLAST_WAVE_HIT',
            origin: wave.origin,
            peakOverpressureKpa: sample.peakOverpressureKpa,
            shockMach: sample.shockMach,
            scaledDistanceZ: sample.scaledDistanceZ,
            barotraumaClass: sample.barotraumaClass,
          });
        }
      },
    );

    return events;
  }

  private fireCurrentWeapon(
    weapon: ResolvedWeaponSpec,
    ammo: AmmoSpec,
    slotState: EquippedSlotState,
    events: SimEvent[],
    rng: () => number,
  ): void {
    slotState.magAmmo -= 1;
    this.fireCooldownS = 60 / Math.max(10, weapon.rpm);

    const zeroDistM = ZERO_STEPS_M[slotState.zeroIdx] ?? 100;
    const zeroPitchRad = this.ballistics.getZeroPitchRad(weapon, ammo, zeroDistM);

    const effYaw = this.yawRad + this.recoilYawRad + (this.ads ? this.swayOffsetX : 0);
    const effPitch = this.pitchRad + this.recoilPitchRad + zeroPitchRad + (this.ads ? this.swayOffsetY : 0);

    const cosP = Math.cos(effPitch);
    const dir: Vec3 = {
      x: -Math.sin(effYaw) * cosP,
      y: Math.sin(effPitch),
      z: -Math.cos(effYaw) * cosP,
    };

    const leanOffsetX = Math.cos(this.yawRad) * (this.lean * 0.28);
    const leanOffsetZ = -Math.sin(this.yawRad) * (this.lean * 0.28);
    const eyePos: Vec3 = {
      x: this.playerPos.x + leanOffsetX,
      y: this.playerPos.y + this.eyeHeightM,
      z: this.playerPos.z + leanOffsetZ,
    };

    // Muzzle starts below sight line by exact height-over-bore (HOB)
    const muzzleOrigin: Vec3 = {
      x: eyePos.x + dir.x * 0.55,
      y: eyePos.y + dir.y * 0.55 - weapon.hobM,
      z: eyePos.z + dir.z * 0.55,
    };

    // Barrel & suppressor two-node propellant thermal energy deposition
    const vMuzzle = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(weapon, ammo, this.atmo.tempC);
    const muzzleKE = 0.5 * ammo.massKg * (ammo.pellets ?? 1) * vMuzzle * vMuzzle;
    UWeaponThermodynamicsSubsystem.applyShotHeat(slotState.thermal, weapon, muzzleKE);
    slotState.barrelTempC = slotState.thermal.barrelTempC;
    const thermalMoa = slotState.thermal.thermalMoaPenalty;

    this.ballistics.spawnProjectile(muzzleOrigin, dir, weapon, ammo, true, thermalMoa, events, rng);

    // Arma-4-tier biomechanical spring-damper recoil impulse (bore torque + linear shoulder pushback)
    const armsRatio = this.phys.zones.arms / Math.max(1, this.phys.maxZones.arms);
    this.recoil.applyShotImpulse(weapon, ammo, this.stance, this.ads, this.phys.stamina, armsRatio, rng, weapon.recoilMult);
    const postRecoil = this.recoil.getSnapshot();
    this.recoilPitchRad = postRecoil.weaponPitchRad;
    this.recoilYawRad = postRecoil.weaponYawRad;

    this.quals.recordShotFired(events);
    this.progression.recordShotFired(weapon.id);

    events.push({
      type: 'GUNSHOT',
      weaponId: weapon.id,
      audioProfile: weapon.audioProfile,
      suppressed: weapon.suppressed,
      supersonic: vMuzzle > this.atmo.cAirMs,
      pos: muzzleOrigin,
    });
  }

  public getSnapshot(): SimSnapshot {
    const { weapon, ammo, slotState } = this.getActiveWeaponAndAmmo();
    const zeroDistM = ZERO_STEPS_M[slotState.zeroIdx] ?? 100;
    const zeroPitchRad = this.ballistics.getZeroPitchRad(weapon, ammo, zeroDistM);
    const effectiveMuzzleVelMs = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(weapon, ammo, this.atmo.tempC);
    const millerSg = UBallisticsWorldSubsystem.computeMillerSg(
      ammo,
      weapon.twistIn,
      this.atmo.tempC,
      this.atmo.basePressureHpa,
      effectiveMuzzleVelMs,
    );
    const recoil = UBallisticsWorldSubsystem.computeSAAMIRecoil(weapon, ammo, weapon.suppressed, false);

    let nearVehicleLabel: string | null = null;
    if (!this.inVehicleId) {
      let bestDist = 5.2;
      for (const v of this.vehicles.vehicles) {
        const d = Math.hypot(v.position.x - this.playerPos.x, v.position.z - this.playerPos.z);
        if (d < bestDist) {
          bestDist = d;
          nearVehicleLabel = v.spec.name;
        }
      }
    }

    return {
      timeS: this.timeS,
      tickCount: this.tickCount,
      sector: this.sector,
      atmosphere: this.atmo.getSnapshot(),
      weather: this.cachedWeatherSample,
      vehicles: this.vehicles.getSnapshots(),
      player: {
        position: { ...this.playerPos },
        ue58Transform: toUE58Transform(this.playerPos, this.yawRad, this.pitchRad, this.lean * 0.12),
        yawRad: this.yawRad,
        pitchRad: this.pitchRad,
        eyeHeightM: this.eyeHeightM,
        stance: this.stance,
        grounded: this.grounded,
        verticalVelMs: this.verticalVelMs,
        sliding: this.sliding,
        slideProgress: this.sliding ? 1 - Math.max(0, this.slideTimerS / Math.max(0.01, this.slideDurationS)) : 0,
        landingDipM: this.landingDipM,
        inVehicleId: this.inVehicleId,
        nearVehicleLabel,
        lean: this.lean,
        speedMs: this.speedMs,
        ads: this.ads,
        holdingBreath: this.holdingBreath,
        swayOffsetX: this.swayOffsetX,
        swayOffsetY: this.swayOffsetY,
        recoilPitchRad: this.recoilPitchRad,
        recoilYawRad: this.recoilYawRad,
        handling: this.recoil.getSnapshot(),
      },
      weapon: {
        weapon,
        ammo,
        slot: this.activeSlot,
        primaryWeaponId: this.slots.primary.weaponId,
        secondaryWeaponId: this.slots.secondary.weaponId,
        effectiveMuzzleVelMs,
        millerSg,
        recoilEnergyJ: recoil.energyJ * weapon.recoilMult,
        magAmmo: slotState.magAmmo,
        reserveAmmo: slotState.reserveAmmo,
        fireMode: weapon.modes[slotState.fireModeIdx] ?? weapon.modes[0],
        opticIndex: slotState.opticIdx,
        zeroDistM,
        zeroPitchMil: zeroPitchRad * 1000,
        barrelTempC: slotState.thermal.barrelTempC,
        suppressorTempC: slotState.thermal.suppressorTempC,
        thermalMoaPenalty: slotState.thermal.thermalMoaPenalty,
        mirage01: slotState.thermal.mirage01,
        glow01: slotState.thermal.glow01,
        cookOffRisk01: slotState.thermal.cookOffRisk01,
        coolingWatts: slotState.thermal.coolingWatts,
        fouling01: slotState.thermal.fouling01,
        reloading: this.reloadTimerS > 0,
        reloadProgress: this.reloadTotalS > 0 ? 1 - Math.max(0, this.reloadTimerS / this.reloadTotalS) : 0,
        boltCycling: this.fireCooldownS > 0 && (weapon.modes[slotState.fireModeIdx] === 'BOLT' || weapon.modes[slotState.fireModeIdx] === 'PUMP'),
      },
      physiology: this.phys.getSnapshot(),
      medicalInventory: { ...this.medicalInventory },
      targets: this.targets.map((t) => ({ ...t, position: { ...t.position }, zones: { ...t.zones } })),
      barriers: this.barriers.map((b) => ({ ...b, center: { ...b.center } })),
      blastWaves: this.blast.activeWaves.map((w) => ({ ...w, origin: { ...w.origin } })),
      projectiles: this.ballistics.projectiles.map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        z: p.z,
        prevX: p.prevX,
        prevY: p.prevY,
        prevZ: p.prevZ,
        tracerColorHex: p.ammo.tracerColorHex,
        speedMs: Math.hypot(p.vx, p.vy, p.vz),
        supersonic: Math.hypot(p.vx, p.vy, p.vz) > this.atmo.cAirMs,
      })),
      qualification: this.quals.getSnapshot(),
      progression: this.progression.getSnapshot(),
      weaponConfigs: this.customization.exportConfigs(),
      lastShotTelemetry: this.lastShotTelemetry ? { ...this.lastShotTelemetry } : null,
      lastBarrierTelemetry: this.lastBarrierTelemetry ? { ...this.lastBarrierTelemetry } : null,
      lastBlastTelemetry: this.lastBlastTelemetry ? { ...this.lastBlastTelemetry } : null,
    };
  }
}
