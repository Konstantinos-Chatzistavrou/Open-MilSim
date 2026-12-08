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
  DT_Medical,
  DT_Roles,
  DT_Sectors,
  DT_Weapons,
} from '../data';
import type { AmmoSpec, FireMode, SectorSpec, WeaponSpec } from '../data/schemas';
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
import { UBallisticsWorldSubsystem } from './UBallisticsWorldSubsystem';
import { UPhysiologySubsystem } from './UPhysiologySubsystem';
import { URoleQualificationSubsystem } from './URoleQualificationSubsystem';
import { UTerminalBallistics } from './UTerminalBallistics';
import { UWeaponRecoilSubsystem } from './UWeaponRecoilSubsystem';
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
}

export class SimulationWorld {
  public sector: SectorSpec;
  public atmo: UAtmosphericSubsystem;
  public terrain: UWorldTerrainMath;
  public ballistics: UBallisticsWorldSubsystem;
  public phys: UPhysiologySubsystem;
  public quals: URoleQualificationSubsystem;
  public recoil: UWeaponRecoilSubsystem;

  public timeS = 0;
  public tickCount = 0;

  // Player kinematic state
  public playerPos: Vec3 = { x: 0, y: 0, z: 4 };
  public yawRad = 0; // 0 = facing North (-Z downrange)
  public pitchRad = 0;
  public stance: Stance = 'stand';
  public eyeHeightM = 1.62;
  public lean = 0;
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
  public lastShotTelemetry: SimSnapshot['lastShotTelemetry'] = null;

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
    this.ballistics = new UBallisticsWorldSubsystem(this.atmo, this.terrain);
    this.quals = new URoleQualificationSubsystem();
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
  }

  private makeSlotState(weaponId: string, mags: number): EquippedSlotState {
    const wpn = DT_Weapons[weaponId] ?? DT_Weapons.wpn_ar_c4a;
    return {
      weaponId: wpn.id,
      magAmmo: wpn.magSize,
      reserveAmmo: wpn.magSize * Math.max(2, mags),
      fireModeIdx: 0,
      opticIdx: wpn.weaponClass === 'SNIPER' || wpn.weaponClass === 'DMR' ? 0 : 0,
      zeroIdx: 1, // 100m default zero
      barrelTempC: this.atmo.tempC,
    };
  }

  private computeTotalLoadKg(armorId: string): number {
    const armor = DT_Armor_NIJ010107[armorId] ?? DT_Armor_NIJ010107.unarmored;
    const pWpn = DT_Weapons[this.slots.primary.weaponId];
    const sWpn = DT_Weapons[this.slots.secondary.weaponId];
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
      };
    });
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
    }
  }

  public applyRealWorldDem(demGrid: RealWorldDemGrid | null): void {
    this.terrain.setDemGrid(demGrid);
    this.playerPos.y = this.terrain.getHeight(this.playerPos.x, this.playerPos.z);
    for (const t of this.targets) {
      t.position.y = this.terrain.getHeight(t.position.x, t.position.z);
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
    this.ballistics = new UBallisticsWorldSubsystem(this.atmo, this.terrain);
    this.playerPos = { x: 0, y: this.terrain.getHeight(0, 4), z: 4 };
    this.buildProvingGroundTargets();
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
    this.ballistics = new UBallisticsWorldSubsystem(this.atmo, this.terrain);
    this.playerPos = { x: 0, y: this.terrain.getHeight(0, 4), z: 4 };
    this.buildProvingGroundTargets();
  }

  public updateAtmosphere(patch: Partial<AtmosphereConfig>): void {
    this.atmo.updateConditions(patch);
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
    this.slots.primary.magAmmo = DT_Weapons[this.slots.primary.weaponId].magSize;
    this.slots.primary.reserveAmmo = DT_Weapons[this.slots.primary.weaponId].magSize * 6;
    this.slots.secondary.magAmmo = DT_Weapons[this.slots.secondary.weaponId].magSize;
    this.slots.secondary.reserveAmmo = DT_Weapons[this.slots.secondary.weaponId].magSize * 4;
    this.phys.setLoadKg(this.computeTotalLoadKg(this.phys.armor.id));
  }

  public getActiveSlotState(): EquippedSlotState {
    return this.slots[this.activeSlot];
  }

  public getActiveWeaponAndAmmo(): { weapon: WeaponSpec; ammo: AmmoSpec; slotState: EquippedSlotState } {
    const slotState = this.slots[this.activeSlot];
    const weapon = DT_Weapons[slotState.weaponId] ?? DT_Weapons.wpn_ar_c4a;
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

    // 2. Stance & lean
    if (input.stanceCrouchPressed) {
      this.stance = this.stance === 'crouch' ? 'stand' : 'crouch';
    }
    if (input.stancePronePressed) {
      this.stance = this.stance === 'prone' ? 'stand' : 'prone';
    }
    const targetEyeH = this.stance === 'prone' ? 0.36 : this.stance === 'crouch' ? 1.08 : 1.62;
    this.eyeHeightM += (targetEyeH - this.eyeHeightM) * Math.min(1, dt * 10);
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
      this.speedMs,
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

    // 5. Kinematic movement + Pandolf terrain slope grade
    const canSprint = input.sprint && !input.ads && this.stance === 'stand' && !this.phys.legFracture && this.phys.stamina > 8;
    const baseSpeed = this.stance === 'prone' ? 1.15 : this.stance === 'crouch' ? 2.1 : canSprint ? 5.4 : 3.35;
    const fractureMult = this.phys.legFracture ? 0.55 : 1.0;
    const adsMult = input.ads ? 0.62 : 1.0;
    const loadMult = Math.max(0.68, 1 - Math.max(0, this.phys.loadKg - 16) * 0.012);
    const maxSpeed = baseSpeed * fractureMult * adsMult * loadMult;

    const inLen = Math.hypot(input.moveX, input.moveZ);
    const normX = inLen > 1 ? input.moveX / inLen : input.moveX;
    const normZ = inLen > 1 ? input.moveZ / inLen : input.moveZ;

    // Web camera forward is (-sin(yaw), 0, -cos(yaw)), right is (cos(yaw), 0, -sin(yaw))
    const fwdX = -Math.sin(this.yawRad);
    const fwdZ = -Math.cos(this.yawRad);
    const rightX = Math.cos(this.yawRad);
    const rightZ = -Math.sin(this.yawRad);

    const worldMoveX = fwdX * normZ + rightX * normX;
    const worldMoveZ = fwdZ * normZ + rightZ * normX;

    let gradePct = 0;
    if (Math.hypot(worldMoveX, worldMoveZ) > 0.01) {
      gradePct = this.terrain.getSlopeGradePct(this.playerPos.x, this.playerPos.z, worldMoveX, worldMoveZ);
    }

    this.playerPos.x = Math.max(-140, Math.min(140, this.playerPos.x + worldMoveX * maxSpeed * dt));
    this.playerPos.z = Math.max(-815, Math.min(35, this.playerPos.z + worldMoveZ * maxSpeed * dt));
    this.playerPos.y = this.terrain.getHeight(this.playerPos.x, this.playerPos.z);
    this.speedMs = Math.hypot(worldMoveX, worldMoveZ) * maxSpeed;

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
    const swayAmp = 0.0028 * shockSway * painSway * stanceMult * breathMult * fatigueMult;
    const hrFreq = (this.phys.hrBpm / 60) * Math.PI * 2;
    this.swayOffsetX = Math.sin(this.timeS * 1.15) * swayAmp + Math.sin(this.timeS * hrFreq) * swayAmp * 0.18;
    this.swayOffsetY = Math.cos(this.timeS * 0.85) * swayAmp * 1.35 + Math.cos(this.timeS * hrFreq) * swayAmp * 0.22;

    // 7. Barrel thermal cooling toward ambient temperature
    slotState.barrelTempC += (this.atmo.tempC - slotState.barrelTempC) * Math.min(1, 0.032 * dt);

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

    // 9. Firing logic (SEMI / BURST / AUTO / BOLT / PUMP / SINGLE)
    if (this.fireCooldownS > 0) this.fireCooldownS = Math.max(0, this.fireCooldownS - dt);
    const fireMode: FireMode = weapon.modes[slotState.fireModeIdx] ?? weapon.modes[0];

    let shouldFire = false;
    if (this.reloadTimerS <= 0 && this.fireCooldownS <= 0 && !this.phys.activeMed) {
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

    // 10. Tick Physiology subsystem
    this.phys.tick(
      dt,
      this.speedMs,
      gradePct,
      this.atmo.terrainEta,
      canSprint,
      events,
      () => this.quals.recordArterialBleedTreated(events),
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
    }

    // 12. Tick Ballistics World Subsystem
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
        };
        this.quals.recordTargetHit(hit.rangeM, events);
      },
      rng,
    );

    return events;
  }

  private fireCurrentWeapon(
    weapon: WeaponSpec,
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

    // Barrel thermal heat gain from propellant energy (~30% of cartridge chemical energy heats barrel)
    const vMuzzle = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(weapon, ammo, this.atmo.tempC);
    const muzzleKE = 0.5 * ammo.massKg * (ammo.pellets ?? 1) * vMuzzle * vMuzzle;
    slotState.barrelTempC += (muzzleKE * 0.85) / Math.max(150, weapon.thermalMassJK);
    const thermalDeltaC = Math.max(0, slotState.barrelTempC - (this.atmo.tempC + 45));
    const thermalMoa = thermalDeltaC * 0.015;

    this.ballistics.spawnProjectile(muzzleOrigin, dir, weapon, ammo, true, thermalMoa, events, rng);

    // Arma-4-tier biomechanical spring-damper recoil impulse (bore torque + linear shoulder pushback)
    const armsRatio = this.phys.zones.arms / Math.max(1, this.phys.maxZones.arms);
    this.recoil.applyShotImpulse(weapon, ammo, this.stance, this.ads, this.phys.stamina, armsRatio, rng);
    const postRecoil = this.recoil.getSnapshot();
    this.recoilPitchRad = postRecoil.weaponPitchRad;
    this.recoilYawRad = postRecoil.weaponYawRad;

    this.quals.recordShotFired(events);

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
    const thermalDeltaC = Math.max(0, slotState.barrelTempC - (this.atmo.tempC + 45));

    return {
      timeS: this.timeS,
      tickCount: this.tickCount,
      sector: this.sector,
      atmosphere: this.atmo.getSnapshot(),
      player: {
        position: { ...this.playerPos },
        ue58Transform: toUE58Transform(this.playerPos, this.yawRad, this.pitchRad, this.lean * 0.12),
        yawRad: this.yawRad,
        pitchRad: this.pitchRad,
        eyeHeightM: this.eyeHeightM,
        stance: this.stance,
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
        effectiveMuzzleVelMs,
        millerSg,
        recoilEnergyJ: recoil.energyJ,
        magAmmo: slotState.magAmmo,
        reserveAmmo: slotState.reserveAmmo,
        fireMode: weapon.modes[slotState.fireModeIdx] ?? weapon.modes[0],
        opticIndex: slotState.opticIdx,
        zeroDistM,
        zeroPitchMil: zeroPitchRad * 1000,
        barrelTempC: slotState.barrelTempC,
        thermalMoaPenalty: thermalDeltaC * 0.015,
        reloading: this.reloadTimerS > 0,
        reloadProgress: this.reloadTotalS > 0 ? 1 - Math.max(0, this.reloadTimerS / this.reloadTotalS) : 0,
        boltCycling: this.fireCooldownS > 0 && (weapon.modes[slotState.fireModeIdx] === 'BOLT' || weapon.modes[slotState.fireModeIdx] === 'PUMP'),
      },
      physiology: this.phys.getSnapshot(),
      medicalInventory: { ...this.medicalInventory },
      targets: this.targets.map((t) => ({ ...t, position: { ...t.position }, zones: { ...t.zones } })),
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
      lastShotTelemetry: this.lastShotTelemetry ? { ...this.lastShotTelemetry } : null,
    };
  }
}
