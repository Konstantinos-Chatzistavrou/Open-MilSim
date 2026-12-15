// ============================================================================
// LAYER 3A: ProvingGroundScene (Three.js r187 WebGPU/WebGL2 View Adapter)
// Strictly READ-ONLY consumer of SimSnapshot & SimEvent[].
// Integrates PBRTextureFactory, ModelAssetLoader (GLTFLoader + Sketchfab
// registry), and WeaponAnimationController (5-stage reloads, bolt/pump cycling,
// inspect, sprint low-ready, equip & stance transitions), plus atmospheric sky
// dome, live weather particles, menu orbit camera, pooled bullet scorch decals,
// and muzzle smoke puffs.
// ============================================================================

import type { SimEvent, SimSnapshot } from '../core/types';
import type { RealWorldDemGrid, RealWorldMapPayload } from '../core/UGeoProjectionSubsystem';
import { UWorldTerrainMath } from '../core/UWorldTerrainMath';
import { ModelAssetLoader } from './ModelAssetLoader';
import { PBRTextureFactory, type PBRSurfacePreset } from './PBRTextureFactory';
import { RealWorldMapBuilder } from './RealWorldMapBuilder';
import { PhotorealEnvironmentSystem } from './PhotorealEnvironmentSystem';
import { BallisticVFXSystem } from './BallisticVFXSystem';
import { createTriplanarTerrainMaterial, type TriplanarTerrainHandle } from './TriplanarTerrainShader';
import { createPhysicalSkyDome, type PhysicalSkyHandle } from './PhysicalSkySystem';
import { WeaponSurfaceFXSystem } from './WeaponSurfaceFXSystem';
import { VolumetricAtmosphereSystem } from './VolumetricAtmosphereSystem';
import { InstancedFoliageSystem } from './InstancedFoliageSystem';
import { VehicleSurfaceFXSystem } from './VehicleSurfaceFXSystem';
import { BallisticDecalAndBrassSystem } from './BallisticDecalAndBrassSystem';
import { DynamicCombatLightingSystem } from './DynamicCombatLightingSystem';
import { FirstPersonBodyPresenceSystem } from './FirstPersonBodyPresenceSystem';
import { createWeatheredCoverMaterials, type WeatheredMaterialHandle } from './ProceduralCoverWeatheringShader';
import { TacticalOpticsAndLaserSystem, type TacticalLaserMode } from './TacticalOpticsAndLaserSystem';
import type { TacticalVisionMode } from './TacticalVisionNodes';
import { WeaponAnimationController, type WeaponFoleyCue } from './WeaponAnimationController';
import { ProceduralWeaponMotionSystem } from './ProceduralWeaponMotionSystem';
import type { GraphicsQuality } from './WebGPURendererAdapter';

export { ModelAssetLoader } from './ModelAssetLoader';
export { PBRTextureFactory } from './PBRTextureFactory';
export { WeaponAnimationController, type WeaponFoleyCue } from './WeaponAnimationController';

export interface ProvingGroundSyncOptions {
  baseFovDeg?: number;
  weatherParticles?: boolean;
}

interface TransientEffect {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mesh: any;
  ageS: number;
  maxAgeS: number;
  expandRate: number;
  vx?: number;
  vy?: number;
  vz?: number;
  baseOpacity?: number;
}

interface BloodParticle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mesh: any;
  vx: number;
  vy: number;
  vz: number;
  ageS: number;
  maxAgeS: number;
  isSpark?: boolean;
  hasSplattered?: boolean;
}

interface BloodPoolEntry {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mesh: any;
  targetScale: number;
  currentScale: number;
}

interface TargetVisual {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  group: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pivot: any;
  kind: 'anatomical' | 'steel_ipsc' | 'steel_gong';
  flashTimerS: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  hitMat: any;
  baseColorHex: number;
  knockbackVel: number;
}

interface ImpactDecalEntry {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mesh: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parent: any;
}

interface RestTransform {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export class ProvingGroundScene {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public scene: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public camera: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private weaponRoot: any;

  // Subsystems
  public readonly pbrFactory: PBRTextureFactory;
  public readonly modelLoader: ModelAssetLoader;
  public readonly weaponAnim: WeaponAnimationController;
  private readonly realWorldBuilder: RealWorldMapBuilder;
  private readonly envSystem: PhotorealEnvironmentSystem;
  private readonly volumetricAtmo: VolumetricAtmosphereSystem;
  private readonly foliageSystem: InstancedFoliageSystem;
  private readonly vehicleFx: VehicleSurfaceFXSystem;
  private readonly decalBrassSystem: BallisticDecalAndBrassSystem;
  private readonly combatLighting: DynamicCombatLightingSystem;
  private readonly bodyPresence: FirstPersonBodyPresenceSystem;
  private weatheredCover: WeatheredMaterialHandle | null = null;
  private weatheredCoverGen = 0;
  private weatheredCoverQuality: GraphicsQuality = 'LOW';
  private weatherableCoverMeshes: Array<{ mesh: any; kind: 'concrete' | 'steel'; originalMaterial: any }> = [];
  private readonly vfxSystem: BallisticVFXSystem;
  private readonly weaponFx: WeaponSurfaceFXSystem;
  private readonly weaponMotion = new ProceduralWeaponMotionSystem();
  private readonly laserSystem: TacticalOpticsAndLaserSystem;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private realWorldGroup: any = null;
  private activeDemGrid: RealWorldDemGrid | null = null;

  // Animated weapon sub-parts & rest transforms
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private boltMesh: any = null;
  private boltRest: RestTransform = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private magazineMesh: any = null;
  private magRest: RestTransform = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private pumpMesh: any = null;
  private pumpRest: RestTransform = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private topCoverMesh: any = null;
  private topCoverRest: RestTransform = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private muzzleFlashMesh: any = null;
  private muzzleLocalZ = -0.65;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private muzzleLight: any;

  // World & atmospheric visuals
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private skyDomeMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private sunLight: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private hemiLight: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private vehicleVisuals = new Map<string, { root: any; body: any; wheelPivots: any[]; wheelMeshes: any[] }>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private windFlagPivot: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private windFlagCloth: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private weatherPoints: any = null;
  private weatherPositions: Float32Array | null = null;
  private weatherSeeds: Float32Array | null = null;
  private weatherCount = 0;
  public weatherParticlesEnabled = true;

  // Cinematic Menu Orbit Camera
  private menuCameraActive = false;
  private menuOrbitAngle = 0.35;
  private firingLineBaseY = 0;

  // Ejected brass casings
  private shellParticles: Array<{
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mesh: any;
    vx: number;
    vy: number;
    vz: number;
    ageS: number;
  }> = [];

  // Targets, tracers, effects, and pooled impact scorch decals (max 32)
  private targetVisuals = new Map<string, TargetVisual>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private tracerPool: any[] = [];
  private effects: TransientEffect[] = [];
  private bloodParticles: BloodParticle[] = [];
  private groundBloodPools: BloodPoolEntry[] = [];
  private readonly maxGroundBloodPools = 36;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private bloodDropGeo: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private bloodDropMat: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private bloodDarkMat: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private sparkMat: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private bloodPoolGeo: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private bloodPoolMat: any;
  private terrainMathRef: UWorldTerrainMath | null = null;
  private terrainShader: TriplanarTerrainHandle | null = null;
  private terrainShaderGen = 0;
  private physicalSky: PhysicalSkyHandle | null = null;
  private physicalSkyGen = 0;
  private impactDecals: ImpactDecalEntry[] = [];
  private readonly maxImpactDecals = 32;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private decalGeo: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private decalMatSteel: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private decalMatBody: any;

  private currentWeaponMeshKey = '';
  private weaponLoadGeneration = 0;
  private muzzleFlashTimerS = 0;
  private currentSectorId = '';
  private adsSightAlignY = -0.081;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, snapshot: SimSnapshot, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 1300);
    this.scene.add(this.camera);

    this.pbrFactory = new PBRTextureFactory(THREE);
    this.modelLoader = new ModelAssetLoader(THREE);
    this.weaponAnim = new WeaponAnimationController();
    this.realWorldBuilder = new RealWorldMapBuilder(THREE, this.pbrFactory);
    this.envSystem = new PhotorealEnvironmentSystem(THREE, this.scene, quality);
    this.volumetricAtmo = new VolumetricAtmosphereSystem(THREE, this.scene, quality);
    this.foliageSystem = new InstancedFoliageSystem(THREE, this.scene);
    this.vehicleFx = new VehicleSurfaceFXSystem(THREE, this.scene, quality);
    this.decalBrassSystem = new BallisticDecalAndBrassSystem(THREE, this.scene, quality);
    this.combatLighting = new DynamicCombatLightingSystem(THREE, this.scene, quality);
    this.bodyPresence = new FirstPersonBodyPresenceSystem(THREE, this.scene, quality);
    this.vfxSystem = new BallisticVFXSystem(THREE, this.scene, quality);

    this.weaponRoot = new THREE.Group();
    this.camera.add(this.weaponRoot);
    this.weaponFx = new WeaponSurfaceFXSystem(THREE, this.weaponRoot, quality);
    this.laserSystem = new TacticalOpticsAndLaserSystem(THREE, this.scene, this.weaponRoot, quality);

    this.muzzleLight = new THREE.PointLight(0xffb74d, 0, 10);
    this.muzzleLight.position.set(0.18, -0.1, -0.85);
    this.camera.add(this.muzzleLight);

    this.decalGeo = new THREE.SphereGeometry(0.024, 8, 6);
    this.decalMatSteel = new THREE.MeshStandardMaterial({
      color: 0x16191f,
      roughness: 0.72,
      metalness: 0.55,
    });
    this.decalMatBody = new THREE.MeshStandardMaterial({
      color: 0x5c0a0d,
      roughness: 0.45,
      metalness: 0.08,
    });

    // Shared geometries/materials for ballistic blood droplets, sparks, and glossy ground blood pools
    this.bloodDropGeo = new THREE.SphereGeometry(0.022, 6, 6);
    this.bloodDropMat = new THREE.MeshBasicMaterial({ color: 0x991111 });
    this.bloodDarkMat = new THREE.MeshBasicMaterial({ color: 0x5c0707 });
    this.sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd166 });
    this.bloodPoolGeo = new THREE.CircleGeometry(0.32, 14);
    this.bloodPoolGeo.rotateX(-Math.PI / 2);
    this.bloodPoolMat = new THREE.MeshStandardMaterial({
      color: 0x4a0505,
      roughness: 0.14,
      metalness: 0.08,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });

    this.rebuildWorld(snapshot, quality);
  }

  public setLaserMode(mode: TacticalLaserMode): void {
    this.laserSystem.setLaserMode(mode);
  }

  public setVisionMode(mode: TacticalVisionMode): void {
    this.laserSystem.setVisionMode(mode);
  }

  public setMenuCameraMode(active: boolean): void {
    this.menuCameraActive = active;
    if (this.weaponRoot) {
      this.weaponRoot.visible = !active;
    }
  }

  public isMenuCameraMode(): boolean {
    return this.menuCameraActive;
  }

  public setWeatherParticlesEnabled(enabled: boolean): void {
    this.weatherParticlesEnabled = enabled;
    if (this.weatherPoints) {
      this.weatherPoints.visible = enabled;
    }
    this.vfxSystem.setRainEnabled(enabled);
  }

  public triggerWeaponInspect(): void {
    if (!this.menuCameraActive) {
      this.weaponAnim.triggerInspect();
    }
  }

  public clearImpactDecals(): void {
    for (const d of this.impactDecals) {
      d.parent?.remove(d.mesh);
    }
    this.impactDecals = [];
    for (const pool of this.groundBloodPools) {
      this.scene.remove(pool.mesh);
    }
    this.groundBloodPools = [];
  }

  public getAssetRegistryStats() {
    return this.modelLoader.getRegistryStats();
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public async configureAssetDecoders(renderer: any): Promise<void> {
    await this.modelLoader.configureRenderer(renderer);
  }

  /**
   * Applies live 1:1 OpenStreetMap + Copernicus DEM + Sentinel-2 satellite imagery
   * onto the active proving ground, conforming terrain elevation, targets, and 3D structures.
   */
  public applyRealWorldMap(
    payload: RealWorldMapPayload,
    snapshot: SimSnapshot,
    quality: GraphicsQuality,
  ): void {
    this.activeDemGrid = payload.demGrid;
    this.rebuildWorld(snapshot, quality);
    if (this.realWorldGroup) {
      this.scene.remove(this.realWorldGroup);
      this.realWorldGroup = null;
    }
    if (this.terrainMathRef) {
      this.realWorldGroup = this.realWorldBuilder.buildGroup(payload, this.terrainMathRef);
      this.scene.add(this.realWorldGroup);
    }
  }

  public rebuildWorld(snapshot: SimSnapshot, quality: GraphicsQuality): void {
    this.weaponMotion.reset();
    const THREE = this.THREE;
    this.terrainShader?.dispose();
    this.terrainShader = null;
    this.physicalSkyGen++;
    if (this.physicalSky) {
      this.scene.remove(this.physicalSky.mesh);
      this.physicalSky.dispose();
      this.physicalSky = null;
    }
    const skyGen = ++this.physicalSkyGen;
    const terrainShaderGen = ++this.terrainShaderGen;
    this.currentSectorId = `${snapshot.sector.id}:${snapshot.sector.latDeg}:${snapshot.sector.lonDeg}`;
    this.realWorldGroup = null;

    // Invalidate any pending weathering shader build before replacing the world.
    for (const entry of this.weatherableCoverMeshes) entry.mesh.material = entry.originalMaterial;
    this.weatheredCover?.dispose();
    this.weatheredCover = null;
    const coverGen = ++this.weatheredCoverGen;
    this.weatheredCoverQuality = quality;
    this.weatherableCoverMeshes = [];

    // Clear previous world objects except camera
    this.envSystem.clearWettableMaterials();
    this.envSystem.disposeGrass();
    this.clearImpactDecals();
    for (let i = this.scene.children.length - 1; i >= 0; i--) {
      const child = this.scene.children[i];
      if (child !== this.camera) {
        this.scene.remove(child);
      }
    }
    // Sector rebuild clears ordinary children; reattach the persistent VFX pools.
    this.vfxSystem.attachToScene();
    this.vehicleFx.setQuality(quality);
    this.vehicleFx.reattachToScene();
    this.decalBrassSystem.setQuality(quality);
    this.decalBrassSystem.clearAll();
    this.decalBrassSystem.reattachToScene();
    this.combatLighting.setQuality(quality);
    this.combatLighting.reattachToScene();
    this.bodyPresence.setQuality(quality);
    this.bodyPresence.reattachToScene();
    this.laserSystem.reattachToScene();
    this.vfxSystem.rebuildRainPool(quality);
    this.vfxSystem.setRainEnabled(this.weatherParticlesEnabled);
    this.targetVisuals.clear();
    this.vehicleVisuals.clear();
    this.tracerPool = [];
    this.effects = [];
    this.bloodParticles = [];
    this.groundBloodPools = [];
    this.skyDomeMesh = null;
    this.weatherPoints = null;
    this.weatherPositions = null;
    this.weatherSeeds = null;

    this.scene.background = new THREE.Color(snapshot.sector.skyHex);
    this.scene.fog = new THREE.FogExp2(snapshot.sector.fogHex, snapshot.sector.fogDensity);

    // 0. Procedural Atmospheric Sky Dome
    this.buildSkyDome(snapshot);
    if (quality !== 'LOW') {
      void createPhysicalSkyDome(THREE, 1100).then((handle) => {
        if (!handle) return;
        if (skyGen !== this.physicalSkyGen || !this.scene) {
          handle.dispose();
          return;
        }
        if (this.skyDomeMesh) this.skyDomeMesh.visible = false;
        this.scene.add(handle.mesh);
        this.physicalSky = handle;
      }).catch(() => undefined);
    }

    // Lighting
    const isBoreal = snapshot.sector.id === 'boreal_bog';
    const hemi = new THREE.HemisphereLight(
      isBoreal ? 0xc4d8e6 : 0xe2eefc,
      isBoreal ? 0x263136 : 0x35402e,
      isBoreal ? 0.9 : 1.02,
    );
    this.hemiLight = hemi;
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(isBoreal ? 0xdbeafe : 0xfff2d6, isBoreal ? 1.45 : 1.85);
    sun.position.set(140, 210, 120);
    if (quality === 'HIGH') {
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -120;
      sun.shadow.camera.right = 120;
      sun.shadow.camera.top = 120;
      sun.shadow.camera.bottom = -120;
    }
    this.sunLight = sun;
    this.scene.add(sun);
    this.envSystem.configureSunShadows(sun, quality);

    // Subtle cool rim fill from opposite horizon for crisp weapon/steel PBR highlights
    const fillLight = new THREE.DirectionalLight(0x9cb8d9, 0.35);
    fillLight.position.set(-110, 75, -90);
    this.scene.add(fillLight);

    const terrainMath = new UWorldTerrainMath(snapshot.sector.seed, this.activeDemGrid);
    this.terrainMathRef = terrainMath;
    this.firingLineBaseY = terrainMath.getHeight(0, 4);

    // 1. Procedural Terrain covering proving ground (420m wide x 960m deep)
    const segX = quality === 'LOW' ? 56 : 84;
    const segZ = quality === 'LOW' ? 90 : 140;
    const geo = new THREE.PlaneGeometry(420, 960, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -400);

    const posAttr = geo.attributes.position;
    const colors = new Float32Array(posAttr.count * 3);
    const tmpCol = new THREE.Color();
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const y = terrainMath.getHeight(x, z);
      posAttr.setY(i, y);
      const surf = terrainMath.getSurface(x, z);
      if (surf === 'range_pad') tmpCol.setHex(0x6d7072);
      else if (surf === 'road') tmpCol.setHex(isBoreal ? 0x4c5358 : 0x5a5244);
      else if (surf === 'rock') tmpCol.setHex(0x5c6368);
      else if (surf === 'mud') tmpCol.setHex(isBoreal ? 0x454d52 : 0x3a372b);
      else tmpCol.setHex(isBoreal ? 0x5a6b6c : 0x3a4d32);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
    });
    const terrainMesh = new THREE.Mesh(geo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.scene.add(terrainMesh);
    this.envSystem.registerWettableMaterial(terrainMat);
    if (quality !== 'LOW') {
      const sectorPalette = isBoreal
        ? { grassHex: 0x536568, soilHex: 0x454d52, rockHex: 0x626b70, roadHex: 0x3e454a }
        : { grassHex: 0x4b5c37, soilHex: 0x524535, rockHex: 0x615f59, roadHex: 0x3b3d3e };
      void createTriplanarTerrainMaterial(THREE, sectorPalette).then((handle) => {
        if (!handle) return;
        if (terrainShaderGen !== this.terrainShaderGen || terrainMesh.parent !== this.scene) {
          handle.dispose();
          return;
        }
        handle.update(snapshot, 0);
        terrainMesh.material = handle.material;
        terrainMat.dispose();
        this.terrainShader = handle;
      }).catch(() => undefined);
    }
    void this.envSystem.rebuildGrass(terrainMath, quality, snapshot.sector.seed).catch(() => undefined);
    void this.foliageSystem.rebuild(terrainMath, snapshot, quality).catch(() => undefined);
    if (this.terrainMathRef) {
      void this.volumetricAtmo.rebuild(this.terrainMathRef, quality, snapshot.sector.seed).catch(() => undefined);
    }

    // 2. Concrete Firing Line Pad, Gravel Range Apron, Shelter & Shooting Benches (z = +4)
    this.buildFiringLineShelter(terrainMath);

    // 3. Distance Marker Boards (25m to 800m) along lane edges
    const rangeMarks = [25, 50, 100, 200, 300, 400, 500, 600, 800];
    for (const distM of rangeMarks) {
      this.addDistanceSign(distM, -19, 4 - distM, terrainMath);
      this.addDistanceSign(distM, 19, 4 - distM, terrainMath);
    }

    // 4. Live Wind Flag on the right edge of the 50m line
    this.buildWindFlag(15, -46, terrainMath);

    // 6. Proving Ground Targets (5-zone anatomical dummies & PBR AR500 reactive steel)
    for (const t of snapshot.targets) {
      this.createTargetVisual(t);
    }

    // Build node materials asynchronously; generation guards prevent stale sector swaps.
    if (quality !== 'LOW') {
      void createWeatheredCoverMaterials(THREE).then((handle) => {
        if (!handle) return;
        if (coverGen !== this.weatheredCoverGen || !this.scene) {
          handle.dispose();
          return;
        }
        handle.update(snapshot);
        this.weatheredCover = handle;
        for (const entry of this.weatherableCoverMeshes) {
          entry.mesh.material = entry.kind === 'concrete' ? handle.concreteMat : handle.steelMat;
        }
      }).catch(() => undefined);
    }

    // 6b. Drivable Open-Grid Tactical Wheeled Vehicles
    for (const v of snapshot.vehicles) {
      this.createVehicleVisual(v);
    }

    // 7. Live Weather Particle System (snow / alpine mist / valley pollen)
    this.buildWeatherParticles(snapshot.sector.id, quality);

    // 8. Tracer Pool (up to 48 simultaneous projectiles)
    const tracerGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.0, 5);
    tracerGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffaa44 });
      const mesh = new THREE.Mesh(tracerGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.tracerPool.push(mesh);
    }

    // 9. Weapon Viewmodel
    this.currentWeaponMeshKey = '';
    this.syncWeaponModel(snapshot);
  }

  private buildSkyDome(snapshot: SimSnapshot): void {
    const THREE = this.THREE;
    const skyTex = this.pbrFactory.createSkyDomeTexture(
      snapshot.sector.skyHex,
      snapshot.sector.fogHex,
      snapshot.sector.id,
    );
    const skyGeo = new THREE.SphereGeometry(980, 32, 18);
    const skyMat = skyTex
      ? new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false })
      : new THREE.MeshBasicMaterial({ color: snapshot.sector.skyHex, side: THREE.BackSide, fog: false, depthWrite: false });
    this.skyDomeMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyDomeMesh.renderOrder = -10;
    this.scene.add(this.skyDomeMesh);
  }

  private buildWeatherParticles(sectorId: string, quality: GraphicsQuality): void {
    const THREE = this.THREE;
    const count = quality === 'LOW' ? 240 : quality === 'MEDIUM' ? 520 : 880;
    this.weatherCount = count;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 56;
      positions[i * 3 + 1] = Math.random() * 18;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 56;
      seeds[i * 3] = Math.random() * Math.PI * 2;
      seeds[i * 3 + 1] = 0.65 + Math.random() * 0.7;
      seeds[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
    }

    this.weatherPositions = positions;
    this.weatherSeeds = seeds;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const isSnow = sectorId === 'boreal_bog';
    const isAlpine = sectorId === 'alpine_ridge';

    const mat = new THREE.PointsMaterial({
      color: isSnow ? 0xf1f5f9 : isAlpine ? 0xcbd5e1 : 0xefe3c2,
      size: isSnow ? 0.14 : isAlpine ? 0.095 : 0.065,
      transparent: true,
      opacity: isSnow ? 0.82 : isAlpine ? 0.52 : 0.42,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.weatherPoints = new THREE.Points(geo, mat);
    this.weatherPoints.frustumCulled = false;
    this.weatherPoints.visible = this.weatherParticlesEnabled;
    this.scene.add(this.weatherPoints);
  }

  private updateWeatherParticles(snapshot: SimSnapshot, dt: number): void {
    if (!this.weatherPoints || !this.weatherPositions || !this.weatherSeeds) return;
    this.weatherPoints.visible = this.weatherParticlesEnabled;
    if (!this.weatherParticlesEnabled) return;

    const w = snapshot.weather;
    const isRain = w.rainMmPerHr > 0.35;
    const isSnow = w.snowMmPerHr > 0.2 || snapshot.sector.id === 'boreal_bog';
    const isAlpine = snapshot.sector.id === 'alpine_ridge';
    const windRad = (snapshot.atmosphere.windAzDeg * Math.PI) / 180;
    const windSpeed = snapshot.atmosphere.windMs;
    const windScale = isRain ? 0.52 : isSnow ? 0.78 : isAlpine ? 0.65 : 0.35;
    const windVx = Math.sin(windRad) * windSpeed * windScale;
    const windVz = -Math.cos(windRad) * windSpeed * windScale;
    const fallSpeed = isRain
      ? 11.5 + Math.min(10, w.rainMmPerHr * 0.45)
      : isSnow
        ? 2.4 + Math.min(3, w.snowMmPerHr * 0.3)
        : isAlpine
          ? 0.65
          : 0.28;

    if (this.weatherPoints.material) {
      this.weatherPoints.material.color.setHex(isRain ? 0xcbd5e1 : isSnow ? 0xf1f5f9 : isAlpine ? 0xcbd5e1 : 0xefe3c2);
      this.weatherPoints.material.size = isRain ? 0.12 : isSnow ? 0.14 : isAlpine ? 0.095 : 0.065;
      this.weatherPoints.material.opacity = isRain
        ? Math.min(0.88, 0.35 + w.rainMmPerHr * 0.03)
        : isSnow
          ? 0.82
          : isAlpine
            ? 0.52
            : 0.38;
    }

    const cx = this.camera.position.x;
    const cy = this.camera.position.y;
    const cz = this.camera.position.z;
    const halfSpan = 28;
    const span = halfSpan * 2;
    const minY = cy - 4;
    const maxY = cy + 15;
    const spanY = maxY - minY;
    const t = snapshot.timeS;

    const pos = this.weatherPositions;
    const seeds = this.weatherSeeds;
    for (let i = 0; i < this.weatherCount; i++) {
      const i3 = i * 3;
      const phase = seeds[i3];
      const rate = seeds[i3 + 1];
      const drift = seeds[i3 + 2];

      let x = pos[i3] + (windVx * rate + Math.sin(t * 1.4 + phase) * 0.45) * dt;
      let y = pos[i3 + 1] - (fallSpeed * rate + Math.cos(t * 0.9 + phase) * 0.12) * dt;
      let z = pos[i3 + 2] + (windVz * rate + Math.cos(t * 1.1 + phase) * 0.35 + drift * 0.2) * dt;

      // Seamless torus wrap around active camera
      if (x < cx - halfSpan) x += span;
      else if (x > cx + halfSpan) x -= span;
      if (z < cz - halfSpan) z += span;
      else if (z > cz + halfSpan) z -= span;
      if (y < minY) y += spanY;
      else if (y > maxY) y -= spanY;

      pos[i3] = x;
      pos[i3 + 1] = y;
      pos[i3 + 2] = z;
    }

    const posAttr = this.weatherPoints.geometry.attributes.position;
    if (posAttr) posAttr.needsUpdate = true;
  }

  private registerWeatherableCover(mesh: any, kind: 'concrete' | 'steel'): void {
    if (!mesh) return;
    const entry = { mesh, kind, originalMaterial: mesh.material };
    this.weatherableCoverMeshes.push(entry);
    if (this.weatheredCover) {
      mesh.material = kind === 'concrete' ? this.weatheredCover.concreteMat : this.weatheredCover.steelMat;
    }
  }

  private buildFiringLineShelter(terrainMath: UWorldTerrainMath): void {
    const THREE = this.THREE;
    const baseY = terrainMath.getHeight(0, 4);
    const woodMat = this.pbrFactory.createMaterial('walnut_wood', { repeatX: 2, repeatY: 1 });
    const steelMat = this.pbrFactory.createMaterial('gunmetal_anodized', { repeatX: 2, repeatY: 2 });
    const concreteMat = this.pbrFactory.createMaterial('concrete_pad', { repeatX: 6, repeatY: 2 });
    const gravelMat = this.pbrFactory.createMaterial('gravel_corridor', { repeatX: 5, repeatY: 16 });
    this.envSystem.registerWettableMaterial(concreteMat);
    this.envSystem.registerWettableMaterial(gravelMat);

    // Poured concrete firing-line pad
    const concretePad = new THREE.Mesh(new THREE.BoxGeometry(30, 0.18, 9.5), concreteMat);
    concretePad.position.set(0, baseY + 0.04, 4.8);
    concretePad.receiveShadow = true;
    this.scene.add(concretePad);
    this.registerWeatherableCover(concretePad, 'concrete');

    // Compacted gravel range corridor apron (0m..120m foreground detail)
    const gravelStrip = new THREE.Mesh(new THREE.PlaneGeometry(34, 115), gravelMat);
    gravelStrip.rotation.x = -Math.PI / 2;
    gravelStrip.position.set(0, baseY + 0.06, -58);
    gravelStrip.receiveShadow = true;
    this.scene.add(gravelStrip);

    // Overhead canopy roof
    const roof = new THREE.Mesh(new THREE.BoxGeometry(28, 0.22, 6.5), steelMat);
    roof.position.set(0, baseY + 3.45, 5.5);
    roof.castShadow = true;
    roof.receiveShadow = true;
    this.scene.add(roof);
    this.registerWeatherableCover(roof, 'steel');

    // Support pillars
    for (const px of [-13, -4.5, 4.5, 13]) {
      for (const pz of [2.6, 8.2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.5, 0.22), steelMat);
        post.position.set(px, baseY + 1.75, pz);
        post.castShadow = true;
        this.scene.add(post);
        this.registerWeatherableCover(post, 'steel');
      }
    }

    // Shooting benches along firing line with steel legs
    for (const bx of [-8, -2.5, 2.5, 8]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.9), woodMat);
      bench.position.set(bx, baseY + 0.86, 2.2);
      bench.castShadow = true;
      bench.receiveShadow = true;
      this.scene.add(bench);

      for (const lx of [-0.68, 0.68]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.82, 0.72), steelMat);
        leg.position.set(bx + lx, baseY + 0.42, 2.2);
        this.scene.add(leg);
        this.registerWeatherableCover(leg, 'steel');
      }
    }
  }

  private addDistanceSign(distM: number, x: number, z: number, terrainMath: UWorldTerrainMath): void {
    const THREE = this.THREE;
    const y = terrainMath.getHeight(x, z);

    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 2.6, 6),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.8 }),
    );
    post.position.set(x, y + 1.3, z);
    this.scene.add(post);
    this.registerWeatherableCover(post, 'steel');

    // Canvas texture for legible distance number
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, 256, 128);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 8;
      ctx.strokeRect(6, 6, 244, 116);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 62px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${distM}M`, 128, 66);
    }
    const tex = new THREE.CanvasTexture(canvas);
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 1.05, 0.12),
      new THREE.MeshBasicMaterial({ map: tex }),
    );
    board.position.set(x, y + 2.4, z);
    this.scene.add(board);
  }

  private buildWindFlag(x: number, z: number, terrainMath: UWorldTerrainMath): void {
    const THREE = this.THREE;
    const y = terrainMath.getHeight(x, z);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.07, 4.8, 6),
      this.pbrFactory.createMaterial('blued_steel', { color: 0xd1d5db }),
    );
    pole.position.set(x, y + 2.4, z);
    this.scene.add(pole);

    this.windFlagPivot = new THREE.Group();
    this.windFlagPivot.position.set(x, y + 4.5, z);
    this.windFlagCloth = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.65, 1.7),
      new THREE.MeshBasicMaterial({ color: 0xf97316 }),
    );
    this.windFlagCloth.position.set(0, 0, -0.85);
    this.windFlagPivot.add(this.windFlagCloth);
    this.scene.add(this.windFlagPivot);
  }

  private createTargetVisual(t: SimSnapshot['targets'][number]): void {
    const THREE = this.THREE;
    const group = new THREE.Group();
    group.position.set(t.position.x, t.position.y, t.position.z);

    const pivot = new THREE.Group();
    group.add(pivot);

    let baseColorHex = 0xe2e8f0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let hitMat: any;

    if (t.kind === 'steel_gong') {
      // A-Frame stand + hanging weathered AR500 circular steel gong
      const frameMat = this.pbrFactory.createMaterial('gunmetal_anodized', { color: 0x475569 });
      const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.9, 6), frameMat);
      legL.position.set(-0.55, 0.9, 0);
      legL.rotation.z = -0.22;
      const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.9, 6), frameMat);
      legR.position.set(0.55, 0.9, 0);
      legR.rotation.z = 0.22;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.25, 6), frameMat);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(0, 1.78, 0);
      group.add(legL, legR, bar);
      this.registerWeatherableCover(legL, 'steel');
      this.registerWeatherableCover(legR, 'steel');
      this.registerWeatherableCover(bar, 'steel');

      // Unique material instance per target so hit flash stays isolated
      baseColorHex = 0xffffff;
      const gongTex = this.pbrFactory.getTextureSet('ar500_steel_gong');
      hitMat = new THREE.MeshStandardMaterial({
        color: baseColorHex,
        map: gongTex?.map ?? null,
        bumpMap: gongTex?.bumpMap ?? null,
        bumpScale: gongTex?.bumpScale ?? 0.02,
        roughnessMap: gongTex?.roughnessMap ?? null,
        roughness: 0.42,
        metalness: 0.76,
      });
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 20), hitMat);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(0, 1.25, 0);
      disc.castShadow = true;
      pivot.add(disc);
    } else if (t.kind === 'steel_ipsc') {
      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.75, 0.14),
        this.pbrFactory.createMaterial('gunmetal_anodized', { color: 0x475569 }),
      );
      stand.position.set(0, 0.37, 0);
      group.add(stand);
      this.registerWeatherableCover(stand, 'steel');

      baseColorHex = 0xffffff;
      const ipscTex = this.pbrFactory.getTextureSet('ar500_steel_ipsc');
      hitMat = new THREE.MeshStandardMaterial({
        color: baseColorHex,
        map: ipscTex?.map ?? null,
        bumpMap: ipscTex?.bumpMap ?? null,
        bumpScale: ipscTex?.bumpScale ?? 0.02,
        roughnessMap: ipscTex?.roughnessMap ?? null,
        roughness: 0.45,
        metalness: 0.68,
      });
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.78, 0.04), hitMat);
      plate.position.set(0, 1.12, 0);
      plate.castShadow = true;
      const headTab = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.20, 0.04), hitMat);
      headTab.position.set(0, 1.56, 0);
      pivot.add(plate, headTab);
    } else {
      // Full 5-Zone Anatomical Ballistic Dummy (Head, Thorax+Plate, Abdomen, Left/Right Arms, Left/Right Legs)
      baseColorHex = 0xcbd5e1;
      hitMat = new THREE.MeshStandardMaterial({ color: baseColorHex, roughness: 0.78 });
      const armorCol = t.armorId === 'unarmored' ? 0x94a3b8 : t.armorId.includes('rf3') ? 0x1e293b : 0x365314;
      const thoraxMat = new THREE.MeshStandardMaterial({ color: armorCol, roughness: 0.72 });
      const limbMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.82 });

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), hitMat);
      head.position.set(0, 1.66, 0);

      const thorax = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.24), thoraxMat);
      thorax.position.set(0, 1.30, 0);
      thorax.castShadow = true;

      const abdomen = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.28, 0.20), hitMat);
      abdomen.position.set(0, 0.98, 0);

      const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.065, 0.62, 8), limbMat);
      armL.position.set(-0.29, 1.14, 0);
      const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.065, 0.62, 8), limbMat);
      armR.position.set(0.29, 1.14, 0);

      const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.076, 0.82, 8), limbMat);
      legL.position.set(-0.11, 0.44, 0);
      const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.076, 0.82, 8), limbMat);
      legR.position.set(0.11, 0.44, 0);

      pivot.add(head, thorax, abdomen, armL, armR, legL, legR);
    }

    this.scene.add(group);
    this.targetVisuals.set(t.id, { group, pivot, kind: t.kind, flashTimerS: 0, hitMat, baseColorHex, knockbackVel: 0 });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private captureRestTransform(obj: any): RestTransform {
    return {
      x: obj.position.x,
      y: obj.position.y,
      z: obj.position.z,
      rx: obj.rotation.x,
      ry: obj.rotation.y,
      rz: obj.rotation.z,
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private createOpticLensMaterial(tintHex: number, opacity = 0.14): any {
    const THREE = this.THREE;
    if (THREE.MeshPhysicalMaterial) {
      return new THREE.MeshPhysicalMaterial({
        color: tintHex,
        roughness: 0.04,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        reflectivity: 0.85,
        transparent: true,
        opacity,
        depthWrite: false,
      });
    }
    return new THREE.MeshStandardMaterial({
      color: tintHex,
      roughness: 0.06,
      metalness: 0.25,
      transparent: true,
      opacity,
      depthWrite: false,
    });
  }

  private syncWeaponModel(snapshot: SimSnapshot): void {
    const wpn = snapshot.weapon.weapon;
    const activeOptic = wpn.optics[snapshot.weapon.opticIndex] ?? wpn.optics[0];
    const key = `${wpn.id}|${wpn.suppressed}|${activeOptic?.isScope ? 'scope' : 'holo'}`;
    if (key === this.currentWeaponMeshKey) return;
    this.currentWeaponMeshKey = key;
    const loadGen = ++this.weaponLoadGeneration;

    // 1. Immediately mount ultra-detailed PBR procedural weapon so there is zero pop-in
    this.buildProceduralWeaponRig(snapshot);

    // 2. Asynchronously check for local Sketchfab photorealistic /models/<weaponId>.glb
    this.modelLoader
      .tryLoadWeaponModel(wpn)
      .then((loadedRig) => {
        if (!loadedRig || loadGen !== this.weaponLoadGeneration) return;
        const THREE = this.THREE;
        // Preserve muzzle flash star when swapping to GLB rig
        const flashMesh = this.muzzleFlashMesh;
        while (this.weaponRoot.children.length > 0) {
          this.weaponRoot.remove(this.weaponRoot.children[0]);
        }
        this.weaponRoot.add(loadedRig.root);
        if (flashMesh) {
          this.weaponRoot.add(flashMesh);
        }

        this.magazineMesh = loadedRig.magazineMesh;
        this.boltMesh = loadedRig.boltMesh;
        this.pumpMesh = loadedRig.pumpMesh;
        this.topCoverMesh = loadedRig.topCoverMesh;

        if (this.magazineMesh) this.magRest = this.captureRestTransform(this.magazineMesh);
        if (this.boltMesh) this.boltRest = this.captureRestTransform(this.boltMesh);
        if (this.pumpMesh) this.pumpRest = this.captureRestTransform(this.pumpMesh);
        if (this.topCoverMesh) this.topCoverRest = this.captureRestTransform(this.topCoverMesh);
        // Ensure matrices update smoothly on WebGPU/WebGL2
        if (THREE && loadedRig.root.updateMatrixWorld) {
          loadedRig.root.updateMatrixWorld(true);
        }
        this.weaponFx.bindWeaponRoot(this.weaponRoot, this.muzzleLocalZ);
        this.laserSystem.bindWeaponRoot(this.weaponRoot, this.muzzleLocalZ);
      })
      .catch(() => {
        // Fallback already active
      });
  }

  private buildProceduralWeaponRig(snapshot: SimSnapshot): void {
    const wpn = snapshot.weapon.weapon;
    const THREE = this.THREE;

    while (this.weaponRoot.children.length > 0) {
      this.weaponRoot.remove(this.weaponRoot.children[0]);
    }
    this.boltMesh = null;
    this.magazineMesh = null;
    this.pumpMesh = null;
    this.topCoverMesh = null;
    this.muzzleFlashMesh = null;

    // Select PBR surface presets from weapon meshStyle
    const bodyPreset: PBRSurfacePreset = wpn.meshStyle.includes('tan')
      ? 'cerakote_fde'
      : wpn.meshStyle.includes('olive') || wpn.meshStyle.includes('od')
        ? 'cerakote_od'
        : 'gunmetal_anodized';
    const furniturePreset: PBRSurfacePreset = wpn.meshStyle.includes('wood')
      ? 'walnut_wood'
      : wpn.meshStyle.includes('tan')
        ? 'cerakote_fde'
        : wpn.meshStyle.includes('olive') || wpn.meshStyle.includes('od')
          ? 'cerakote_od'
          : 'stippled_polymer';

    const steelMat = this.pbrFactory.createMaterial('blued_steel', { repeatX: 1, repeatY: 2 });
    const railMat = this.pbrFactory.createMaterial('rail_grooves', { repeatX: 1, repeatY: 4 });
    const bodyMat = this.pbrFactory.createMaterial(bodyPreset, { repeatX: 1, repeatY: 1 });
    const gripMat = this.pbrFactory.createMaterial(furniturePreset, { repeatX: 2, repeatY: 2 });
    const polyMat = this.pbrFactory.createMaterial('stippled_polymer', { repeatX: 2, repeatY: 2 });
    const brassMat = this.pbrFactory.createMaterial('brass_casing');

    const isPistol = wpn.weaponClass === 'PISTOL';
    const isLauncher = wpn.weaponClass === 'LAUNCHER';
    const isSniper = wpn.weaponClass === 'SNIPER' || wpn.weaponClass === 'DMR';
    const isBoltAction = wpn.modes.includes('BOLT') || (wpn.weaponClass === 'SNIPER' && wpn.rpm < 55);
    const isLmg = wpn.weaponClass === 'LMG';
    const isShotgun = wpn.weaponClass === 'SHOTGUN';
    const isPumpShotgun = isShotgun && wpn.modes.includes('PUMP');
    const isBullpup = wpn.meshStyle.includes('bullpup');
    const isBreakLauncher = isLauncher && wpn.meshStyle.includes('break');

    const recLen = isPistol ? 0.21 : isLauncher ? (isBreakLauncher ? 0.34 : 0.84) : isSniper ? 0.50 : 0.39;
    const recW = isLauncher ? 0.092 : isLmg ? 0.088 : isPistol ? 0.032 : 0.056;
    const recH = isLauncher ? 0.092 : isPistol ? 0.044 : 0.078;

    // 1. Upper & Lower Receiver
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(recW, recH, recLen), bodyMat);
    receiver.castShadow = true;
    this.weaponRoot.add(receiver);

    // 2. Top Picatinny Rail / LMG Hinged Feed-Cover
    if (isLmg) {
      // Hinged feed cover pivoted at rear of receiver so it lifts cleanly during LMG reload
      const coverPivot = new THREE.Group();
      coverPivot.position.set(0, recH * 0.5, recLen * 0.42);
      const coverPlate = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.94, 0.022, recLen * 0.88), bodyMat);
      coverPlate.position.set(0, 0.011, -recLen * 0.44);
      const coverRail = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.52, 0.011, recLen * 0.72), railMat);
      coverRail.position.set(0, 0.026, -recLen * 0.42);
      coverPivot.add(coverPlate, coverRail);
      this.weaponRoot.add(coverPivot);
      this.topCoverMesh = coverPivot;
      this.topCoverRest = this.captureRestTransform(coverPivot);
    } else if (!isPistol && !isLauncher) {
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.54, 0.012, recLen * 1.18), railMat);
      topRail.position.set(0, recH * 0.5 + 0.006, -0.04);
      this.weaponRoot.add(topRail);
    }

    // 3. Handguard / Forend (or sliding Pump Forend on pump shotguns)
    const barrelLen = Math.min(0.68, Math.max(0.13, wpn.barrelMm / 1000));
    if (isPumpShotgun) {
      const pumpGroup = new THREE.Group();
      const pumpBody = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.21, 10), gripMat);
      pumpBody.rotation.x = Math.PI / 2;
      pumpGroup.add(pumpBody);
      // Grip ribs on forend
      for (let r = -3; r <= 3; r++) {
        const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.0275, 0.0275, 0.011, 10), polyMat);
        rib.rotation.x = Math.PI / 2;
        rib.position.z = r * 0.026;
        pumpGroup.add(rib);
      }
      pumpGroup.position.set(0, -0.014, -(recLen * 0.5 + 0.19));
      this.weaponRoot.add(pumpGroup);
      this.pumpMesh = pumpGroup;
      this.pumpRest = this.captureRestTransform(pumpGroup);
    } else if (!isPistol && !isLauncher) {
      const hgLen = Math.min(barrelLen * 0.68, 0.34);
      const handguard = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.90, recH * 0.76, hgLen), gripMat);
      handguard.position.set(0, 0.004, -(recLen * 0.5 + hgLen * 0.46));
      this.weaponRoot.add(handguard);

      // Side M-LOK / tactical rail strips
      const sideRailL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.016, hgLen * 0.72), railMat);
      sideRailL.position.set(-recW * 0.48, 0.004, -(recLen * 0.5 + hgLen * 0.46));
      const sideRailR = sideRailL.clone();
      sideRailR.position.x = recW * 0.48;
      this.weaponRoot.add(sideRailL, sideRailR);
    }

    // 4. Buttstock & Cheek Weld (non-pistol)
    if (!isPistol) {
      const stockLen = isBullpup ? 0.14 : 0.25;
      const stock = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.78, recH * 0.96, stockLen), gripMat);
      stock.position.set(0, -0.014, recLen * 0.5 + stockLen * 0.44);
      const buttpad = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.80, recH * 1.05, 0.022), polyMat);
      buttpad.position.set(0, -0.016, recLen * 0.5 + stockLen * 0.92);
      this.weaponRoot.add(stock, buttpad);
    }

    // 5. Pistol Grip & Trigger Guard
    const grip = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.68, 0.115, 0.044), isPistol ? polyMat : gripMat);
    grip.position.set(0, -recH * 0.88, isPistol ? 0.052 : isBullpup ? -0.02 : 0.11);
    grip.rotation.x = 0.24;
    this.weaponRoot.add(grip);

    // 6. Reciprocating Bolt Carrier / Sniper Lift-Bolt Handle / Pistol Slide
    const boltGroup = new THREE.Group();
    if (isPistol) {
      const slide = new THREE.Mesh(new THREE.BoxGeometry(recW * 1.06, recH * 0.64, recLen * 0.98), steelMat);
      boltGroup.add(slide);
      // Front & rear tritium iron sights on slide
      const rearSight = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.75, 0.009, 0.012), polyMat);
      rearSight.position.set(0, recH * 0.36, recLen * 0.42);
      const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.009, 0.012), new THREE.MeshBasicMaterial({ color: 0x22c55e }));
      frontSight.position.set(0, recH * 0.36, -recLen * 0.44);
      boltGroup.add(rearSight, frontSight);
      boltGroup.position.set(0, 0.013, 0.0);
    } else if (isBoltAction) {
      const boltCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.12, 10), steelMat);
      boltCyl.rotation.x = Math.PI / 2;
      const handleStem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.048, 8), steelMat);
      handleStem.rotation.z = -Math.PI * 0.42;
      handleStem.position.set(0.026, -0.008, 0.028);
      const handleKnob = new THREE.Mesh(new THREE.SphereGeometry(0.010, 10, 8), polyMat);
      handleKnob.position.set(0.048, -0.016, 0.028);
      boltGroup.add(boltCyl, handleStem, handleKnob);
      boltGroup.position.set(recW * 0.34, 0.014, 0.02);
    } else if (!isLauncher) {
      const carrier = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.023, 0.092), brassMat);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.009, 0.016), steelMat);
      handle.position.set(0.014, 0.003, -0.022);
      boltGroup.add(carrier, handle);
      boltGroup.position.set(recW * 0.46, 0.013, -0.02);
    }
    if (boltGroup.children.length > 0) {
      this.weaponRoot.add(boltGroup);
      this.boltMesh = boltGroup;
      this.boltRest = this.captureRestTransform(boltGroup);
    }

    // 7. Barrel + Underbarrel Tube / Muzzle Device / Suppressor
    const barrelRad = isLauncher ? 0.040 : isShotgun ? 0.016 : isSniper ? 0.015 : 0.012;
    const muzzleZ = -(recLen * 0.5 + barrelLen - 0.02);
    this.muzzleLocalZ = muzzleZ - (wpn.suppressed ? 0.2 : 0.06);

    if (isBreakLauncher) {
      // Hinged break-action 40mm barrel assembly (pivots down during reload!)
      const barrelPivot = new THREE.Group();
      barrelPivot.position.set(0, 0.016, -recLen * 0.45);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(barrelRad, barrelRad * 1.06, barrelLen, 14), steelMat);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, 0, -barrelLen * 0.5);
      const forend = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.048, barrelLen * 0.58), gripMat);
      forend.position.set(0, -0.032, -barrelLen * 0.38);
      barrelPivot.add(tube, forend);
      this.weaponRoot.add(barrelPivot);
      this.topCoverMesh = barrelPivot;
      this.topCoverRest = this.captureRestTransform(barrelPivot);
    } else {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(barrelRad, barrelRad * 1.12, barrelLen, 12), steelMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.018, -(recLen * 0.5 + barrelLen * 0.5 - 0.03));
      this.weaponRoot.add(barrel);

      // Underbarrel tubular magazine for shotguns
      if (isShotgun && !wpn.meshStyle.includes('box')) {
        const magTube = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, barrelLen * 0.85, 10), steelMat);
        magTube.rotation.x = Math.PI / 2;
        magTube.position.set(0, -0.014, -(recLen * 0.5 + barrelLen * 0.42 - 0.02));
        this.weaponRoot.add(magTube);
      }

      if (wpn.suppressed) {
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.195, 14), steelMat);
        can.rotation.x = Math.PI / 2;
        can.position.set(0, 0.018, muzzleZ - 0.095);
        this.weaponRoot.add(can);
      } else if (!isPistol && !isLauncher) {
        const brake = new THREE.Mesh(new THREE.CylinderGeometry(barrelRad * 1.48, barrelRad * 1.32, 0.058, 10), railMat);
        brake.rotation.x = Math.PI / 2;
        brake.position.set(0, 0.018, muzzleZ - 0.022);
        this.weaponRoot.add(brake);
      }
    }

    // 8. Muzzle Flash Star Mesh
    const flashGeo = new THREE.OctahedronGeometry(wpn.suppressed ? 0.026 : 0.078, 0);
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.92 });
    this.muzzleFlashMesh = new THREE.Mesh(flashGeo, flashMat);
    this.muzzleFlashMesh.position.set(0, 0.018, this.muzzleLocalZ);
    this.muzzleFlashMesh.visible = false;
    this.weaponRoot.add(this.muzzleFlashMesh);

    // 9. Detachable Animated Magazine / Belt Box / Pistol Mag / Launcher Shell
    const magGroup = new THREE.Group();
    if (isPistol) {
      const pMag = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.56, 0.11, 0.032), steelMat);
      const basePlate = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.72, 0.014, 0.042), polyMat);
      basePlate.position.set(0, -0.056, 0.004);
      magGroup.add(pMag, basePlate);
      magGroup.position.set(0, -recH * 0.92, 0.054);
      magGroup.rotation.x = 0.24;
    } else if (isLauncher) {
      if (isBreakLauncher) {
        const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.095, 10), brassMat);
        shell.rotation.x = Math.PI / 2;
        magGroup.add(shell);
        magGroup.position.set(0, 0.016, -recLen * 0.52);
      } else {
        const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.24, 12), this.pbrFactory.createMaterial('cerakote_od'));
        warhead.rotation.x = -Math.PI / 2;
        magGroup.add(warhead);
        magGroup.position.set(0, 0.018, -(recLen * 0.5 + barrelLen * 0.55));
      }
    } else if (!isShotgun || wpn.meshStyle.includes('box')) {
      const magW = isLmg ? 0.13 : 0.032;
      const magH = isLmg ? 0.145 : wpn.weaponClass === 'SNIPER' ? 0.11 : 0.175;
      const magD = isLmg ? 0.125 : 0.072;
      const magBody = new THREE.Mesh(new THREE.BoxGeometry(magW, magH, magD), isLmg ? gripMat : polyMat);
      magGroup.add(magBody);
      if (isLmg) {
        // Visible brass cartridge belt links draped toward feed tray
        const belt = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.095, 0.055), brassMat);
        belt.position.set(0.028, 0.085, 0);
        belt.rotation.z = -0.35;
        magGroup.add(belt);
      }
      magGroup.position.set(0, -0.105, isBullpup ? 0.11 : -0.055);
      if (wpn.meshStyle.includes('east')) magGroup.rotation.x = -0.18;
    }
    if (magGroup.children.length > 0) {
      this.weaponRoot.add(magGroup);
      this.magazineMesh = magGroup;
      this.magRest = this.captureRestTransform(magGroup);
    }

    // 10. Optic Assembly Matched to CURRENTLY Active Optic (Open 1x Holo Window vs Magnified Scope)
    const activeOptic = wpn.optics[snapshot.weapon.opticIndex] ?? wpn.optics[0];
    const scopeLensMat = this.createOpticLensMaterial(0x1e6091, 0.22);
    const holoLensMat = this.createOpticLensMaterial(0x34d399, 0.10);

    if (activeOptic?.isScope) {
      const opticY = recH * 0.5 + 0.046;
      this.adsSightAlignY = -opticY;
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.019, 0.26, 14), steelMat);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, opticY, -0.02);

      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.020, 0.072, 14), steelMat);
      bell.rotation.x = Math.PI / 2;
      bell.position.set(0, opticY, -0.175);

      // Physical coated front objective & rear ocular lenses
      const objLens = new THREE.Mesh(new THREE.CircleGeometry(0.025, 16), scopeLensMat);
      objLens.position.set(0, opticY, -0.212);
      objLens.rotation.y = Math.PI;
      const ocLens = new THREE.Mesh(new THREE.CircleGeometry(0.0175, 16), scopeLensMat);
      ocLens.position.set(0, opticY, 0.112);

      // Elevation & windage turrets
      const elevTurret = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.020, 10), railMat);
      elevTurret.position.set(0, opticY + 0.024, -0.02);
      const windTurret = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.018, 10), railMat);
      windTurret.rotation.z = Math.PI / 2;
      windTurret.position.set(0.024, opticY, -0.02);

      const ringF = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.036, 0.022), railMat);
      ringF.position.set(0, recH * 0.5 + 0.025, -0.09);
      const ringR = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.036, 0.022), railMat);
      ringR.position.set(0, recH * 0.5 + 0.025, 0.05);
      this.weaponRoot.add(tube, bell, objLens, ocLens, elevTurret, windTurret, ringF, ringR);
    } else if (!isLauncher && !isPistol) {
      // Open-window holographic/reflex optic: camera looks cleanly through the hollow window!
      const windowCenterY = recH * 0.5 + 0.042;
      this.adsSightAlignY = -windowCenterY;
      const holoBase = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.012, 0.068), railMat);
      holoBase.position.set(0, recH * 0.5 + 0.012, -0.02);
      const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.042, 0.044), bodyMat);
      sideL.position.set(-0.022, windowCenterY, -0.02);
      const sideR = sideL.clone();
      sideR.position.x = 0.022;
      const hoodTop = new THREE.Mesh(new THREE.BoxGeometry(0.049, 0.0045, 0.044), bodyMat);
      hoodTop.position.set(0, windowCenterY + 0.021, -0.02);
      const holoGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.039, 0.036), holoLensMat);
      holoGlass.position.set(0, windowCenterY, -0.024);
      this.weaponRoot.add(holoBase, sideL, sideR, hoodTop, holoGlass);
    } else if (isPistol) {
      // Open-top pistol iron sights + micro reflex frame
      const sightY = recH * 0.5 + 0.018;
      this.adsSightAlignY = -sightY;
      const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.0035, 0.008, 0.008), railMat);
      frontPost.position.set(0, recH * 0.5 + 0.010, -recLen * 0.44);
      const rearL = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.008, 0.008), railMat);
      rearL.position.set(-0.007, recH * 0.5 + 0.010, recLen * 0.42);
      const rearR = rearL.clone();
      rearR.position.x = 0.007;
      this.weaponRoot.add(frontPost, rearL, rearR);
    } else {
      this.adsSightAlignY = -(recH * 0.5 + 0.035);
    }
    this.weaponFx.bindWeaponRoot(this.weaponRoot, this.muzzleLocalZ);
    this.laserSystem.bindWeaponRoot(this.weaponRoot, this.muzzleLocalZ);
  }

  public sync(
    snapshot: SimSnapshot,
    events: readonly SimEvent[],
    dt: number,
    quality: GraphicsQuality,
    options?: ProvingGroundSyncOptions,
  ): WeaponFoleyCue[] {
    const sectorSig = `${snapshot.sector.id}:${snapshot.sector.latDeg}:${snapshot.sector.lonDeg}`;
    if (sectorSig !== this.currentSectorId) {
      this.activeDemGrid = null;
      this.rebuildWorld(snapshot, quality);
    }
    if (quality !== this.weatheredCoverQuality) {
      this.weatheredCoverQuality = quality;
      const coverGen = ++this.weatheredCoverGen;
      for (const entry of this.weatherableCoverMeshes) entry.mesh.material = entry.originalMaterial;
      this.weatheredCover?.dispose();
      this.weatheredCover = null;
      if (quality !== 'LOW') {
        void createWeatheredCoverMaterials(this.THREE).then((handle) => {
          if (!handle) return;
          if (coverGen !== this.weatheredCoverGen || this.weatheredCoverQuality === 'LOW') {
            handle.dispose();
            return;
          }
          handle.update(snapshot);
          this.weatheredCover = handle;
          for (const entry of this.weatherableCoverMeshes) {
            entry.mesh.material = entry.kind === 'concrete' ? handle.concreteMat : handle.steelMat;
          }
        }).catch(() => undefined);
      }
    }
    this.terrainShader?.update(snapshot, dt);
    this.weatheredCover?.update(snapshot);
    this.physicalSky?.update(snapshot, dt, this.scene);
    this.syncWeaponModel(snapshot);
    this.weaponFx.setQuality(quality);
    this.weaponFx.update(snapshot, dt);
    this.vehicleFx.setQuality(quality);
    this.vehicleFx.update(snapshot, dt);
    this.decalBrassSystem.setQuality(quality);
    this.bodyPresence.setQuality(quality);
    this.bodyPresence.update(snapshot, dt);
    this.combatLighting.setQuality(quality);
    this.combatLighting.processEvents(events);
    this.combatLighting.update(dt);
    this.decalBrassSystem.processEvents(events, snapshot);
    this.decalBrassSystem.update(this.terrainMathRef, dt);
    this.laserSystem.setQuality(quality);
    this.laserSystem.update(snapshot, this.terrainMathRef);

    if (options?.weatherParticles !== undefined) {
      this.setWeatherParticlesEnabled(options.weatherParticles);
    }

    const baseFov = options?.baseFovDeg ?? 68;
    const emittedCues: WeaponFoleyCue[] = [];

    // 1. Camera Transform (Cinematic Menu Orbit vs Active First-Person Operator)
    if (this.menuCameraActive) {
      this.menuOrbitAngle += dt * 0.11;
      const r = 18.5 + Math.sin(this.menuOrbitAngle * 0.6) * 3.5;
      const camX = Math.sin(this.menuOrbitAngle) * r;
      const camZ = 6.0 + Math.cos(this.menuOrbitAngle) * (r * 0.58);
      const camY = this.firingLineBaseY + 4.4 + Math.sin(this.menuOrbitAngle * 1.1) * 1.15;

      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(0, this.firingLineBaseY + 1.8, -58);
      this.camera.fov += (54 - this.camera.fov) * Math.min(1, dt * 4);
      this.camera.updateProjectionMatrix();
      this.weaponRoot.visible = false;
    } else {
      const p = snapshot.player;
      const h = p.handling;
      const ads01 = p.ads ? 1 : 0;
      this.weaponMotion.processEvents(events, snapshot, ads01);
      const motion = this.weaponMotion.update(snapshot, dt, {
        ads01,
        moveSpeedMs: p.speedMs,
        stamina01: snapshot.physiology.stamina,
        breathHold: p.holdingBreath,
      });
      const leanX = Math.cos(p.yawRad) * (p.lean * 0.28);
      const leanZ = -Math.sin(p.yawRad) * (p.lean * 0.28);
      const slideRoll = p.sliding ? 0.13 * Math.sin(Math.min(1, p.slideProgress * 1.4) * Math.PI * 0.85) : 0;
      const slideFovBoost = p.sliding ? 5.5 : 0;
      this.camera.position.set(
        p.position.x + leanX,
        p.position.y + p.eyeHeightM + (p.landingDipM ?? 0) + (p.grounded && !p.sliding ? h.bobOffsetY * 0.45 : 0),
        p.position.z + leanZ,
      );

      const effYaw = p.yawRad + h.cameraYawRad + (p.ads ? p.swayOffsetX : 0);
      const effPitch = p.pitchRad + h.cameraPitchRad + (p.ads ? p.swayOffsetY : 0);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = effYaw + motion.camShakeYaw;
      this.camera.rotation.x = effPitch + motion.camShakePitch;
      this.camera.rotation.z = -p.lean * 0.12 + slideRoll + h.weaponRollRad * 0.18 + motion.camShakeRoll;

      const optic = snapshot.weapon.weapon.optics[snapshot.weapon.opticIndex] ?? snapshot.weapon.weapon.optics[0];
      const targetFov = p.ads ? optic.fovDeg : baseFov + slideFovBoost;
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 14);
      this.camera.updateProjectionMatrix();

      // Hide 3D viewmodel when looking through magnified scope overlay OR driving a tactical vehicle
      const scopedOverlay = p.ads && optic.isScope;
      this.weaponRoot.visible = !scopedOverlay && !p.inVehicleId;

      // Multi-stage weapon animation controller
      const animRes = this.weaponAnim.update(snapshot, events, dt);
      if (animRes.cues.length > 0) {
        emittedCues.push(...animRes.cues);
      }
      const pose = animRes.pose;

      // Weapon receives full linear Z shoulder pushback, decoupled muzzle climb, turn inertia, stride bob, AND exact optic window ADS alignment
      const targetVmX = (p.ads ? 0.0 : 0.20) + h.bobOffsetX + h.inertiaYawRad * 0.32 + pose.posOffset.x;
      const targetVmY = (p.ads ? this.adsSightAlignY : -0.185) - h.bobOffsetY + h.inertiaPitchRad * 0.22 + pose.posOffset.y;
      const targetVmZ = (p.ads ? -0.26 : -0.43) + h.weaponKickBackM + pose.posOffset.z;

      // Blend procedural offsets into the base pose before smoothing (never accumulate offsets).
      this.weaponRoot.position.x += (targetVmX + motion.posX - this.weaponRoot.position.x) * Math.min(1, dt * 20);
      this.weaponRoot.position.y += (targetVmY + motion.posY - this.weaponRoot.position.y) * Math.min(1, dt * 20);
      this.weaponRoot.position.z += (targetVmZ + motion.posZ - this.weaponRoot.position.z) * Math.min(1, dt * 26);

      // Decoupled weapon pitch/yaw/roll + multi-stage animation rotation
      const sightLagPitch = h.weaponPitchRad - h.cameraPitchRad;
      const sightLagYaw = h.weaponYawRad - h.cameraYawRad;
      this.weaponRoot.rotation.x = sightLagPitch * 1.85 + h.inertiaPitchRad * 0.9 + pose.rotOffset.x;
      this.weaponRoot.rotation.y = sightLagYaw * 1.45 + h.inertiaYawRad * 1.1 + pose.rotOffset.y;
      this.weaponRoot.rotation.z = h.weaponRollRad * 0.85 - h.inertiaYawRad * 0.6 + pose.rotOffset.z;
      this.weaponRoot.rotation.x += motion.rotX;
      this.weaponRoot.rotation.y += motion.rotY;
      this.weaponRoot.rotation.z += motion.rotZ;

      // Apply sub-part keyframed animations (bolt/slide, magazine, shotgun pump, LMG cover/break barrel)
      if (this.boltMesh) {
        this.boltMesh.position.set(
          this.boltRest.x + pose.boltOffset.x,
          this.boltRest.y + pose.boltOffset.y,
          this.boltRest.z + h.boltCyclePos * 0.065 + pose.boltOffset.z,
        );
        this.boltMesh.rotation.set(
          this.boltRest.rx + pose.boltRot.x,
          this.boltRest.ry + pose.boltRot.y,
          this.boltRest.rz + pose.boltRot.z,
        );
      }

      if (this.magazineMesh) {
        this.magazineMesh.position.set(
          this.magRest.x + pose.magOffset.x,
          this.magRest.y + pose.magOffset.y,
          this.magRest.z + pose.magOffset.z,
        );
        this.magazineMesh.rotation.set(
          this.magRest.rx + pose.magRot.x,
          this.magRest.ry + pose.magRot.y,
          this.magRest.rz + pose.magRot.z,
        );
      }

      if (this.pumpMesh) {
        this.pumpMesh.position.set(
          this.pumpRest.x + pose.pumpOffset.x,
          this.pumpRest.y + pose.pumpOffset.y,
          this.pumpRest.z + pose.pumpOffset.z,
        );
      }

      if (this.topCoverMesh) {
        this.topCoverMesh.rotation.set(
          this.topCoverRest.rx + pose.topCoverRot.x,
          this.topCoverRest.ry + pose.topCoverRot.y,
          this.topCoverRest.rz + pose.topCoverRot.z,
        );
      }
    }

    // Keep atmospheric sky dome centered on camera
    if (this.skyDomeMesh) {
      this.skyDomeMesh.position.set(this.camera.position.x, this.camera.position.y * 0.25, this.camera.position.z);
    }

    // Update live weather particles and pooled ballistic / rain VFX.
    this.updateWeatherParticles(snapshot, dt);
    this.vfxSystem.processEvents(events, snapshot);
    this.vfxSystem.update(snapshot, dt);

    // 2. Wind Flag Orientation & Flutter
    if (this.windFlagPivot) {
      const windRad = (snapshot.atmosphere.windAzDeg * Math.PI) / 180;
      this.windFlagPivot.rotation.y = -windRad;
      const flutter = Math.sin(snapshot.timeS * (4 + snapshot.atmosphere.windMs * 1.4)) * 0.12;
      this.windFlagCloth.rotation.y = flutter;
      this.windFlagCloth.rotation.x = Math.max(-0.8, -0.75 + snapshot.atmosphere.windMs * 0.065);
    }

    // 3. Process Simulation Events (muzzle flash, muzzle smoke, brass ejection, impact puffs/decals, explosions)
    for (const ev of events) {
      if (ev.type === 'GUNSHOT') {
        this.muzzleFlashTimerS = ev.suppressed ? 0.022 : 0.048;
        if (!this.menuCameraActive) {
          this.spawnMuzzleSmoke(snapshot, ev.suppressed);
        }
      } else if (ev.type === 'SHELL_EJECT' && ev.weaponClass !== 'LAUNCHER' && !this.menuCameraActive) {
        this.spawnEjectedBrass();
      } else if (ev.type === 'IMPACT_GROUND' || ev.type === 'RICOCHET') {
        this.spawnEffect(ev.pos, ev.type === 'RICOCHET' ? 0xfbbf24 : 0x9ca3af, 0.22, 0.45, 2.5);
      } else if (ev.type === 'IMPACT_TARGET') {
        const tv = this.targetVisuals.get(ev.targetId);
        if (tv) {
          tv.flashTimerS = ev.killed ? 0.32 : 0.18;
          this.spawnTargetImpactDecal(tv, ev.pos, ev.zone === 'steel' || !ev.penetrated);
          if (ev.kind === 'anatomical') {
            tv.knockbackVel = ev.killed ? -9.5 : -2.6;
          }
        }
        if (ev.zone === 'steel' || !ev.penetrated) {
          // AR500 steel spall or NIJ plate stop sparks
          this.spawnSparkBurst(ev.pos, ev.impactDir, ev.zone === 'steel' ? 12 : 7);
          this.spawnEffect(ev.pos, ev.zone === 'steel' ? 0xfde047 : 0x7dd3fc, 0.14, 0.28, 1.8);
        } else {
          // Realistic 3D ballistic blood mist, directional arterial exit spray & ground pools
          this.spawnBloodImpact(ev.pos, ev.impactDir, ev.zone === 'head', ev.killed);
        }
      } else if (ev.type === 'EXPLOSION') {
        this.spawnEffect(ev.pos, 0xf97316, 0.8, 0.85, 9.0);
      }
    }

    if (this.muzzleFlashTimerS > 0 && !this.menuCameraActive) {
      this.muzzleFlashTimerS = Math.max(0, this.muzzleFlashTimerS - dt);
      this.muzzleLight.intensity = 4.6 * (this.muzzleFlashTimerS / 0.048);
      if (this.muzzleFlashMesh) {
        this.muzzleFlashMesh.visible = true;
        this.muzzleFlashMesh.rotation.z += 1.7;
      }
    } else {
      this.muzzleLight.intensity = 0;
      if (this.muzzleFlashMesh) this.muzzleFlashMesh.visible = false;
    }

    // Update ejected brass casings (camera-local ejection arc)
    for (let i = this.shellParticles.length - 1; i >= 0; i--) {
      const sh = this.shellParticles[i];
      sh.ageS += dt;
      if (sh.ageS > 0.55) {
        this.camera.remove(sh.mesh);
        sh.mesh.geometry.dispose();
        sh.mesh.material.dispose();
        this.shellParticles.splice(i, 1);
      } else {
        sh.vy -= 9.8 * dt;
        sh.mesh.position.x += sh.vx * dt;
        sh.mesh.position.y += sh.vy * dt;
        sh.mesh.position.z += sh.vz * dt;
        sh.mesh.rotation.x += 18 * dt;
        sh.mesh.rotation.z += 14 * dt;
      }
    }

    // 4. Sync Range Targets (knockdown animation & hit highlight)
    for (const t of snapshot.targets) {
      const tv = this.targetVisuals.get(t.id);
      if (!tv) continue;

      if (t.kind === 'anatomical') {
        if (tv.knockbackVel !== 0) {
          tv.pivot.rotation.x += tv.knockbackVel * dt;
          tv.knockbackVel *= Math.exp(-9 * dt);
          if (Math.abs(tv.knockbackVel) < 0.05) tv.knockbackVel = 0;
        }
        const targetRotX = t.alive ? 0 : -Math.PI * 0.49;
        tv.pivot.rotation.x += (targetRotX - tv.pivot.rotation.x) * Math.min(1, dt * (t.alive ? 8 : 13));
        tv.pivot.rotation.x = Math.max(-Math.PI * 0.52, Math.min(0.25, tv.pivot.rotation.x));
      } else if (t.knockdownTimerS > 0) {
        const swing = Math.sin(t.knockdownTimerS * 14) * 0.28 * (t.knockdownTimerS / 2.2);
        tv.pivot.rotation.x = swing;
      } else {
        tv.pivot.rotation.x *= Math.exp(-8 * dt);
      }

      if (tv.flashTimerS > 0) {
        tv.flashTimerS = Math.max(0, tv.flashTimerS - dt);
        tv.hitMat.color.setHex(t.kind === 'anatomical' ? 0xdc2626 : 0xfef08a);
      } else {
        tv.hitMat.color.setHex(tv.baseColorHex);
      }
    }

    // 4b. Sync Drivable Open-Grid Wheeled Vehicles (chassis pitch/roll + 4 independent steering/spinning wheels)
    for (const v of snapshot.vehicles) {
      let vis = this.vehicleVisuals.get(v.instanceId);
      if (!vis) {
        this.createVehicleVisual(v);
        vis = this.vehicleVisuals.get(v.instanceId);
      }
      if (!vis) continue;
      vis.root.position.set(v.position.x, v.position.y, v.position.z);
      vis.root.rotation.order = 'YXZ';
      vis.root.rotation.y = v.yawRad;
      vis.body.rotation.x = v.pitchRad;
      vis.body.rotation.z = v.rollRad;
      for (let wi = 0; wi < 4 && wi < v.wheels.length; wi++) {
        const wd = v.wheels[wi];
        const pivot = vis.wheelPivots[wi];
        const mesh = vis.wheelMeshes[wi];
        if (!pivot || !mesh) continue;
        const deflatedDrop = wd.punctured ? Math.max(0, (200 - wd.pressureKpa) / 200) * 0.14 : 0;
        pivot.position.set(wd.localX, wd.radiusM + 0.12 - wd.compressionM * 0.35 - deflatedDrop, wd.localZ);
        pivot.rotation.y = wd.steerAngleRad;
        mesh.rotation.x = -wd.spinAngleRad;
        mesh.scale.set(1, wd.punctured && wd.pressureKpa < 90 ? 0.84 : 1, 1);
      }
    }

    // 4c. Weather-driven solar lighting, stable shadow frustum, grass wind and wet surfaces
    this.envSystem.update(snapshot, dt, this.sunLight, this.hemiLight);
    this.volumetricAtmo.update(snapshot, dt);
    this.foliageSystem.update(snapshot, dt);
    if (this.scene.fog) {
      this.scene.fog.density = Math.max(snapshot.sector.fogDensity, snapshot.weather.fogDensity);
    }

    // 5. Sync Active Ballistic Tracers
    const projs = snapshot.projectiles;
    for (let i = 0; i < this.tracerPool.length; i++) {
      const mesh = this.tracerPool[i];
      if (i < projs.length) {
        const pr = projs[i];
        mesh.visible = true;
        const dx = pr.x - pr.prevX;
        const dy = pr.y - pr.prevY;
        const dz = pr.z - pr.prevZ;
        const segLen = Math.max(0.8, Math.min(6.0, Math.hypot(dx, dy, dz)));
        mesh.position.set((pr.x + pr.prevX) * 0.5, (pr.y + pr.prevY) * 0.5, (pr.z + pr.prevZ) * 0.5);
        mesh.scale.set(1, 1, segLen);
        mesh.lookAt(pr.x, pr.y, pr.z);
        const colHex = pr.tracerColorHex === '#000000' ? '#e2e8f0' : pr.tracerColorHex;
        mesh.material.color.set(colHex);
      } else {
        mesh.visible = false;
      }
    }

    // 6. Update transient effects (impacts, explosions, and drifting muzzle smoke puffs)
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const ef = this.effects[i];
      ef.ageS += dt;
      if (ef.ageS >= ef.maxAgeS) {
        this.scene.remove(ef.mesh);
        ef.mesh.geometry.dispose();
        ef.mesh.material.dispose();
        this.effects.splice(i, 1);
      } else {
        const k = ef.ageS / ef.maxAgeS;
        const s = 1 + k * ef.expandRate;
        ef.mesh.scale.set(s, s, s);
        if (ef.vx !== undefined) ef.mesh.position.x += ef.vx * dt;
        if (ef.vy !== undefined) ef.mesh.position.y += ef.vy * dt;
        if (ef.vz !== undefined) ef.mesh.position.z += ef.vz * dt;
        ef.mesh.material.opacity = (1 - k) * (ef.baseOpacity ?? 0.85);
      }
    }

    // 7. Update 3D ballistic blood droplets & steel sparks + expand ground blood pools
    for (let i = this.bloodParticles.length - 1; i >= 0; i--) {
      const bp = this.bloodParticles[i];
      bp.ageS += dt;
      if (bp.ageS >= bp.maxAgeS) {
        this.scene.remove(bp.mesh);
        this.bloodParticles.splice(i, 1);
        continue;
      }
      bp.vy -= (bp.isSpark ? 7.5 : 9.81) * dt;
      bp.mesh.position.x += bp.vx * dt;
      bp.mesh.position.y += bp.vy * dt;
      bp.mesh.position.z += bp.vz * dt;
      if (!bp.isSpark) {
        bp.vx *= Math.exp(-1.6 * dt);
        bp.vz *= Math.exp(-1.6 * dt);
        const groundY = this.terrainMathRef ? this.terrainMathRef.getHeight(bp.mesh.position.x, bp.mesh.position.z) : 0;
        if (!bp.hasSplattered && bp.mesh.position.y <= groundY + 0.04) {
          bp.hasSplattered = true;
          this.spawnGroundBloodPool(bp.mesh.position.x, groundY, bp.mesh.position.z, 0.35 + Math.random() * 0.45);
          this.scene.remove(bp.mesh);
          this.bloodParticles.splice(i, 1);
        }
      }
    }

    for (const pool of this.groundBloodPools) {
      if (pool.currentScale < pool.targetScale) {
        pool.currentScale += (pool.targetScale - pool.currentScale) * Math.min(1, dt * 3.2);
        pool.mesh.scale.set(pool.currentScale, 1, pool.currentScale);
      }
    }

    return emittedCues;
  }

  private spawnBloodImpact(
    pos: { x: number; y: number; z: number },
    dir: { x: number; y: number; z: number },
    isHeadshot: boolean,
    isKill: boolean,
  ): void {
    const THREE = this.THREE;
    // 1. Crimson aerosol mist cloud (entry + exit mist)
    const mistRadius = isHeadshot ? 0.24 : isKill ? 0.20 : 0.13;
    this.spawnEffect(pos, 0x8b0a0a, mistRadius, isHeadshot ? 0.52 : 0.36, 3.2, {
      vx: dir.x * 1.4,
      vy: 0.35,
      vz: dir.z * 1.4,
      baseOpacity: isHeadshot ? 0.78 : 0.62,
    });
    // Exit cloud slightly behind impact
    this.spawnEffect(
      { x: pos.x + dir.x * 0.22, y: pos.y + dir.y * 0.22, z: pos.z + dir.z * 0.22 },
      0x6b0606,
      mistRadius * 1.15,
      isKill ? 0.6 : 0.4,
      3.8,
      { vx: dir.x * 2.1, vy: 0.2, vz: dir.z * 2.1, baseOpacity: 0.55 },
    );

    // 2. Directional ballistic blood droplets (spray forward along exit vector + arterial scatter)
    const count = isHeadshot ? 20 : isKill ? 15 : 8;
    for (let i = 0; i < count; i++) {
      const mat = i % 2 === 0 ? this.bloodDropMat : this.bloodDarkMat;
      const mesh = new THREE.Mesh(this.bloodDropGeo, mat);
      const scale = (isHeadshot ? 1.15 : 0.85) * (0.65 + Math.random() * 0.9);
      mesh.scale.set(scale, scale, scale * 1.6);
      mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.08,
        pos.y + (Math.random() - 0.5) * 0.08,
        pos.z + (Math.random() - 0.5) * 0.08,
      );
      const speed = (isHeadshot ? 4.8 : 3.2) * (0.45 + Math.random() * 0.9);
      const backSpray = i < count * 0.22 ? -0.4 : 1.0;
      const vx = dir.x * speed * backSpray + (Math.random() - 0.5) * 2.6;
      const vy = dir.y * speed * 0.5 + 0.8 + Math.random() * 2.1;
      const vz = dir.z * speed * backSpray + (Math.random() - 0.5) * 2.6;
      this.scene.add(mesh);
      this.bloodParticles.push({
        mesh,
        vx,
        vy,
        vz,
        ageS: 0,
        maxAgeS: 0.75 + Math.random() * 0.45,
      });
    }

    // 3. Expanding dark crimson pool directly under lethal kills
    if (isKill) {
      const gy = this.terrainMathRef ? this.terrainMathRef.getHeight(pos.x, pos.z) : 0;
      this.spawnGroundBloodPool(
        pos.x + dir.x * 0.45,
        gy,
        pos.z + dir.z * 0.45,
        isHeadshot ? 1.65 : 1.35,
      );
    }
  }

  private spawnSparkBurst(
    pos: { x: number; y: number; z: number },
    dir: { x: number; y: number; z: number },
    count: number,
  ): void {
    const THREE = this.THREE;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.bloodDropGeo, this.sparkMat);
      mesh.scale.set(0.45, 0.45, 1.4);
      mesh.position.set(pos.x, pos.y, pos.z);
      const spd = 2.8 + Math.random() * 4.5;
      this.scene.add(mesh);
      this.bloodParticles.push({
        mesh,
        vx: -dir.x * spd * 0.5 + (Math.random() - 0.5) * 4.5,
        vy: 1.0 + Math.random() * 3.5,
        vz: -dir.z * spd * 0.5 + (Math.random() - 0.5) * 4.5,
        ageS: 0,
        maxAgeS: 0.22 + Math.random() * 0.18,
        isSpark: true,
      });
    }
  }

  private spawnGroundBloodPool(x: number, y: number, z: number, targetScale: number): void {
    const THREE = this.THREE;
    if (this.groundBloodPools.length >= this.maxGroundBloodPools) {
      const oldest = this.groundBloodPools.shift();
      if (oldest) this.scene.remove(oldest.mesh);
    }
    const mesh = new THREE.Mesh(this.bloodPoolGeo, this.bloodPoolMat);
    mesh.position.set(x, y + 0.035, z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    mesh.scale.set(0.15, 1, 0.15);
    this.scene.add(mesh);
    this.groundBloodPools.push({ mesh, targetScale, currentScale: 0.15 });
  }

  private spawnTargetImpactDecal(
    tv: TargetVisual,
    worldPos: { x: number; y: number; z: number },
    isSteel: boolean,
  ): void {
    const THREE = this.THREE;
    // Recycle oldest decal if pool reaches 32
    if (this.impactDecals.length >= this.maxImpactDecals) {
      const oldest = this.impactDecals.shift();
      if (oldest) {
        oldest.parent?.remove(oldest.mesh);
      }
    }

    const mesh = new THREE.Mesh(this.decalGeo, isSteel ? this.decalMatSteel : this.decalMatBody);
    // Flatten slightly into a crisp bullet-impact scorch mark
    mesh.scale.set(1.1, 1.1, 0.35);

    tv.pivot.updateMatrixWorld(true);
    const localPos = new THREE.Vector3(worldPos.x, worldPos.y, worldPos.z);
    tv.pivot.worldToLocal(localPos);
    // Nudge slightly forward toward shooter so it never z-fights with plate surface
    localPos.z += 0.018;
    mesh.position.copy(localPos);

    tv.pivot.add(mesh);
    this.impactDecals.push({ mesh, parent: tv.pivot });
  }

  private spawnMuzzleSmoke(snapshot: SimSnapshot, suppressed: boolean): void {
    const THREE = this.THREE;
    const muzzleWorld = new THREE.Vector3(0, 0.018, this.muzzleLocalZ);
    this.weaponRoot.updateMatrixWorld(true);
    this.weaponRoot.localToWorld(muzzleWorld);

    const windRad = (snapshot.atmosphere.windAzDeg * Math.PI) / 180;
    const windSpeed = snapshot.atmosphere.windMs * 0.28;
    const puffCount = suppressed ? 1 : 2;

    for (let i = 0; i < puffCount; i++) {
      const radius = (suppressed ? 0.032 : 0.052) + i * 0.018;
      const baseOpacity = suppressed ? 0.24 : 0.34;
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 7, 6),
        new THREE.MeshBasicMaterial({
          color: 0xdbe3ec,
          transparent: true,
          opacity: baseOpacity,
          depthWrite: false,
        }),
      );
      mesh.position.set(
        muzzleWorld.x + (Math.random() - 0.5) * 0.04,
        muzzleWorld.y + (Math.random() - 0.5) * 0.03,
        muzzleWorld.z + (Math.random() - 0.5) * 0.04,
      );
      this.scene.add(mesh);
      this.effects.push({
        mesh,
        ageS: 0,
        maxAgeS: suppressed ? 0.55 : 0.85,
        expandRate: suppressed ? 3.2 : 5.4,
        vx: Math.sin(windRad) * windSpeed + (Math.random() - 0.5) * 0.18,
        vy: 0.42 + Math.random() * 0.25,
        vz: -Math.cos(windRad) * windSpeed + (Math.random() - 0.5) * 0.18,
        baseOpacity,
      });
    }
  }

  private spawnEjectedBrass(): void {
    const THREE = this.THREE;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0045, 0.0045, 0.028, 6),
      new THREE.MeshStandardMaterial({ color: 0xe0b64c, metalness: 0.85, roughness: 0.25 }),
    );
    mesh.position.set(this.weaponRoot.position.x + 0.04, this.weaponRoot.position.y + 0.02, this.weaponRoot.position.z);
    this.camera.add(mesh);
    this.shellParticles.push({
      mesh,
      vx: 1.35 + Math.random() * 0.45,
      vy: 0.95 + Math.random() * 0.35,
      vz: 0.25 + Math.random() * 0.2,
      ageS: 0,
    });
  }

  private spawnEffect(
    pos: { x: number; y: number; z: number },
    colorHex: number,
    radius: number,
    maxAgeS: number,
    expandRate: number,
    opts?: { vx?: number; vy?: number; vz?: number; baseOpacity?: number },
  ): void {
    const THREE = this.THREE;
    const baseOpacity = opts?.baseOpacity ?? 0.85;
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 8, 8),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: baseOpacity, depthWrite: false }),
    );
    mesh.position.set(pos.x, pos.y + 0.05, pos.z);
    this.scene.add(mesh);
    this.effects.push({
      mesh,
      ageS: 0,
      maxAgeS,
      expandRate,
      vx: opts?.vx,
      vy: opts?.vy,
      vz: opts?.vz,
      baseOpacity,
    });
  }

  public setAspect(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private createVehicleVisual(v: SimSnapshot['vehicles'][number]): void {
    const THREE = this.THREE;
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const isAtv = v.specId === 'veh_recon_atv';
    const hullMat = new THREE.MeshStandardMaterial({
      color: isAtv ? 0x6f684e : 0x454f3b, // matte NATO olive drab / desert tan
      roughness: 0.78,
      metalness: 0.22,
    });
    const armorTrimMat = new THREE.MeshStandardMaterial({
      color: 0x22262b,
      roughness: 0.65,
      metalness: 0.45,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x16222c,
      roughness: 0.18,
      metalness: 0.35,
      transparent: true,
      opacity: 0.52,
    });
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x1a1c1e,
      roughness: 0.92,
      metalness: 0.05,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x474d44,
      roughness: 0.55,
      metalness: 0.6,
    });

    if (isAtv) {
      // LT-4 Recon Side-by-Side tubular tactical frame
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.55, 2.9), hullMat);
      chassis.position.set(0, 0.72, 0);
      body.add(chassis);
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.32, 0.95), hullMat);
      hood.position.set(0, 1.05, -0.95);
      body.add(hood);
      // Roll-cage bars
      for (const sx of [-0.66, 0.66]) {
        const postF = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.92, 6), armorTrimMat);
        postF.position.set(sx, 1.42, -0.35);
        postF.rotation.x = -0.22;
        body.add(postF);
        const postR = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.9, 6), armorTrimMat);
        postR.position.set(sx, 1.42, 0.72);
        body.add(postR);
        const roofRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.15), armorTrimMat);
        roofRail.position.set(sx, 1.84, 0.22);
        body.add(roofRail);
      }
    } else {
      // M4x4 Armored Tactical Utility (JLTV / HMMWV silhouette)
      const lowerHull = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.68, 4.65), hullMat);
      lowerHull.position.set(0, 0.94, 0);
      body.add(lowerHull);
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.36, 1.55), hullMat);
      hood.position.set(0, 1.40, -1.45);
      body.add(hood);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.84, 2.05), hullMat);
      cab.position.set(0, 1.66, 0.15);
      body.add(cab);
      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.44, 1.25), armorTrimMat);
      bed.position.set(0, 1.46, 1.68);
      body.add(bed);
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.56, 0.08), glassMat);
      windshield.position.set(0, 1.70, -0.84);
      windshield.rotation.x = -0.24;
      body.add(windshield);
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.26, 0.28), armorTrimMat);
      bumper.position.set(0, 0.78, -2.42);
      body.add(bumper);
    }

    // 4 independent steering/spinning off-road tyres
    const wheelPivots: any[] = [];
    const wheelMeshes: any[] = [];
    for (const wd of v.wheels) {
      const pivot = new THREE.Group();
      pivot.position.set(wd.localX, wd.radiusM, wd.localZ);
      const wheelGroup = new THREE.Group();
      const tireGeo = new THREE.CylinderGeometry(wd.radiusM, wd.radiusM, isAtv ? 0.28 : 0.34, 18);
      tireGeo.rotateZ(Math.PI / 2);
      const tireMesh = new THREE.Mesh(tireGeo, tireMat);
      wheelGroup.add(tireMesh);

      const rimGeo = new THREE.CylinderGeometry(wd.radiusM * 0.56, wd.radiusM * 0.56, isAtv ? 0.30 : 0.36, 10);
      rimGeo.rotateZ(Math.PI / 2);
      const rimMesh = new THREE.Mesh(rimGeo, rimMat);
      wheelGroup.add(rimMesh);

      // Spoke bar so wheel spin is clearly visible!
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(isAtv ? 0.31 : 0.37, wd.radiusM * 0.95, 0.08), armorTrimMat);
      wheelGroup.add(spoke);

      pivot.add(wheelGroup);
      root.add(pivot);
      wheelPivots.push(pivot);
      wheelMeshes.push(wheelGroup);
    }

    root.position.set(v.position.x, v.position.y, v.position.z);
    root.rotation.y = v.yawRad;
    this.scene.add(root);
    this.vehicleVisuals.set(v.instanceId, { root, body, wheelPivots, wheelMeshes });
  }

  public getTerrainMath(): UWorldTerrainMath | null {
    return this.terrainMathRef;
  }

  public dispose(): void {
    this.weaponFx.dispose();
    this.laserSystem.dispose();
    this.volumetricAtmo.dispose();
    this.foliageSystem.dispose();
    this.vehicleFx.dispose();
    this.decalBrassSystem.dispose();
    this.combatLighting.dispose();
    this.bodyPresence.dispose();
    this.weatheredCoverGen++;
    for (const entry of this.weatherableCoverMeshes) entry.mesh.material = entry.originalMaterial;
    this.weatheredCover?.dispose();
    this.weatheredCover = null;
    this.weatherableCoverMeshes = [];
    this.terrainShaderGen++;
    this.physicalSkyGen++;
    if (this.physicalSky) {
      this.scene.remove(this.physicalSky.mesh);
      this.physicalSky.dispose();
      this.physicalSky = null;
    }
    this.terrainShader?.dispose();
    this.terrainShader = null;
    this.vfxSystem.dispose();
    this.envSystem.dispose();
    this.clearImpactDecals();
    this.decalGeo?.dispose?.();
    this.decalMatSteel?.dispose?.();
    this.decalMatBody?.dispose?.();
    this.pbrFactory.dispose();
    this.modelLoader.dispose();
  }
}
