// ============================================================================
// LAYER 3A: ProvingGroundScene (Three.js r187 WebGPU/WebGL2 View Adapter)
// Strictly READ-ONLY consumer of SimSnapshot & SimEvent[].
// Builds terrain, 25m-800m firing range markers, wind flag, 5-zone anatomical
// dummies, reactive steel plates/gongs, procedural weapon viewmodels, tracers,
// and impact/explosion effects.
// ============================================================================

import type { SimEvent, SimSnapshot } from '../core/types';
import { UWorldTerrainMath } from '../core/UWorldTerrainMath';
import type { GraphicsQuality } from './WebGPURendererAdapter';

interface TransientEffect {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mesh: any;
  ageS: number;
  maxAgeS: number;
  expandRate: number;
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private boltMesh: any = null;
  private boltRestZ = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private muzzleFlashMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private muzzleLight: any;
  private shellParticles: Array<{
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mesh: any;
    vx: number;
    vy: number;
    vz: number;
    ageS: number;
  }> = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private windFlagPivot: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private windFlagCloth: any;

  private targetVisuals = new Map<string, TargetVisual>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private tracerPool: any[] = [];
  private effects: TransientEffect[] = [];
  private currentWeaponMeshKey = '';
  private muzzleFlashTimerS = 0;
  private currentSectorId = '';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, snapshot: SimSnapshot, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.06, 1100);
    this.scene.add(this.camera);

    this.weaponRoot = new THREE.Group();
    this.camera.add(this.weaponRoot);

    this.muzzleLight = new THREE.PointLight(0xffb74d, 0, 10);
    this.muzzleLight.position.set(0.18, -0.1, -0.85);
    this.camera.add(this.muzzleLight);

    this.rebuildWorld(snapshot, quality);
  }

  public rebuildWorld(snapshot: SimSnapshot, quality: GraphicsQuality): void {
    const THREE = this.THREE;
    this.currentSectorId = snapshot.sector.id;

    // Clear previous world objects except camera
    for (let i = this.scene.children.length - 1; i >= 0; i--) {
      const child = this.scene.children[i];
      if (child !== this.camera) {
        this.scene.remove(child);
      }
    }
    this.targetVisuals.clear();
    this.tracerPool = [];
    this.effects = [];

    this.scene.background = new THREE.Color(snapshot.sector.skyHex);
    this.scene.fog = new THREE.FogExp2(snapshot.sector.fogHex, snapshot.sector.fogDensity);

    // Lighting
    const hemi = new THREE.HemisphereLight(0xdce8f8, 0x323b2c, 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff2d6, 1.75);
    sun.position.set(140, 210, 120);
    if (quality === 'HIGH') {
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -120;
      sun.shadow.camera.right = 120;
      sun.shadow.camera.top = 120;
      sun.shadow.camera.bottom = -120;
    }
    this.scene.add(sun);

    const terrainMath = new UWorldTerrainMath(snapshot.sector.seed);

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
      else if (surf === 'road') tmpCol.setHex(0x5a5244);
      else if (surf === 'rock') tmpCol.setHex(0x5c6368);
      else if (surf === 'mud') tmpCol.setHex(0x3a372b);
      else tmpCol.setHex(0x3a4d32);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.02 });
    const terrainMesh = new THREE.Mesh(geo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.scene.add(terrainMesh);

    // 2. Firing Line Shelter & Shooting Benches (z = +4)
    this.buildFiringLineShelter(terrainMath);

    // 3. Distance Marker Boards (25m to 800m) along lane edges
    const rangeMarks = [25, 50, 100, 200, 300, 400, 500, 600, 800];
    for (const distM of rangeMarks) {
      this.addDistanceSign(distM, -19, 4 - distM, terrainMath);
      this.addDistanceSign(distM, 19, 4 - distM, terrainMath);
    }

    // 4. Live Wind Flag on the right edge of the 50m line
    this.buildWindFlag(15, -46, terrainMath);

    // 5. Instanced Valley Trees (kept outside firing lane x in [-26, 26])
    this.buildValleyTrees(terrainMath, quality);

    // 6. Proving Ground Targets (5-zone anatomical dummies & reactive steel)
    for (const t of snapshot.targets) {
      this.createTargetVisual(t);
    }

    // 7. Tracer Pool (up to 48 simultaneous projectiles)
    const tracerGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.0, 5);
    tracerGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffaa44 });
      const mesh = new THREE.Mesh(tracerGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.tracerPool.push(mesh);
    }

    // 8. Weapon Viewmodel
    this.currentWeaponMeshKey = '';
    this.syncWeaponModel(snapshot);
  }

  private buildFiringLineShelter(terrainMath: UWorldTerrainMath): void {
    const THREE = this.THREE;
    const baseY = terrainMath.getHeight(0, 4);
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c4a38, roughness: 0.9 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4148, roughness: 0.6, metalness: 0.5 });

    // Overhead canopy roof
    const roof = new THREE.Mesh(new THREE.BoxGeometry(28, 0.22, 6.5), steelMat);
    roof.position.set(0, baseY + 3.45, 5.5);
    this.scene.add(roof);

    // Support pillars
    for (const px of [-13, -4.5, 4.5, 13]) {
      for (const pz of [2.6, 8.2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.5, 0.22), steelMat);
        post.position.set(px, baseY + 1.75, pz);
        this.scene.add(post);
      }
    }

    // Shooting benches along firing line
    for (const bx of [-8, -2.5, 2.5, 8]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.9), woodMat);
      bench.position.set(bx, baseY + 0.86, 2.2);
      this.scene.add(bench);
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
      new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.4, roughness: 0.5 }),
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

  private buildValleyTrees(terrainMath: UWorldTerrainMath, quality: GraphicsQuality): void {
    const THREE = this.THREE;
    const treeCount = quality === 'LOW' ? 140 : 280;
    const trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.24, 0.42, 4.6, 6),
      new THREE.MeshStandardMaterial({ color: 0x453224, roughness: 0.96 }),
      treeCount,
    );
    const crowns = new THREE.InstancedMesh(
      new THREE.ConeGeometry(2.3, 7.2, 6),
      new THREE.MeshStandardMaterial({ color: 0x243b29, roughness: 0.92 }),
      treeCount,
    );

    const dummy = new THREE.Object3D();
    let placed = 0;
    for (let i = 0; i < treeCount * 3 && placed < treeCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const x = side * (32 + ((i * 29.3) % 155));
      const z = 40 - ((i * 37.7) % 880);
      const y = terrainMath.getHeight(x, z);
      const s = 0.8 + (i % 6) * 0.16;

      dummy.position.set(x, y + 2.3 * s, z);
      dummy.scale.set(s, s, s);
      dummy.rotation.set(0, (i * 1.7) % (Math.PI * 2), 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, y + 5.8 * s, z);
      dummy.updateMatrix();
      crowns.setMatrixAt(placed, dummy.matrix);
      placed += 1;
    }
    this.scene.add(trunks, crowns);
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
      // A-Frame stand + hanging circular AR500 steel gong
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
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

      baseColorHex = 0xf59e0b;
      hitMat = new THREE.MeshStandardMaterial({ color: baseColorHex, roughness: 0.35, metalness: 0.75 });
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 16), hitMat);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(0, 1.25, 0);
      pivot.add(disc);
    } else if (t.kind === 'steel_ipsc') {
      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.75, 0.14),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 }),
      );
      stand.position.set(0, 0.37, 0);
      group.add(stand);

      baseColorHex = 0xf1f5f9;
      hitMat = new THREE.MeshStandardMaterial({ color: baseColorHex, roughness: 0.4, metalness: 0.6 });
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.78, 0.04), hitMat);
      plate.position.set(0, 1.12, 0);
      const headTab = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.20, 0.04), hitMat);
      headTab.position.set(0, 1.56, 0);
      // Center A-zone painted target box
      const aZone = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.28, 0.05),
        new THREE.MeshBasicMaterial({ color: 0xef4444 }),
      );
      aZone.position.set(0, 1.18, 0.01);
      pivot.add(plate, headTab, aZone);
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
    this.targetVisuals.set(t.id, { group, pivot, kind: t.kind, flashTimerS: 0, hitMat, baseColorHex });
  }

  private syncWeaponModel(snapshot: SimSnapshot): void {
    const wpn = snapshot.weapon.weapon;
    const key = `${wpn.id}|${wpn.suppressed}`;
    if (key === this.currentWeaponMeshKey) return;
    this.currentWeaponMeshKey = key;

    const THREE = this.THREE;
    while (this.weaponRoot.children.length > 0) {
      this.weaponRoot.remove(this.weaponRoot.children[0]);
    }
    this.boltMesh = null;
    this.muzzleFlashMesh = null;

    const bodyCol = wpn.meshStyle.includes('tan')
      ? 0x8d795d
      : wpn.meshStyle.includes('olive') || wpn.meshStyle.includes('od')
        ? 0x415239
        : wpn.meshStyle.includes('wood')
          ? 0x623d22
          : 0x202730;
    const furnitureCol = wpn.meshStyle.includes('wood')
      ? 0x6d4224
      : wpn.meshStyle.includes('tan')
        ? 0x76644c
        : 0x181d23;

    const steelMat = new THREE.MeshStandardMaterial({ color: 0x15191e, roughness: 0.32, metalness: 0.82 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.42, metalness: 0.65 });
    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyCol, roughness: 0.56, metalness: 0.34 });
    const gripMat = new THREE.MeshStandardMaterial({ color: furnitureCol, roughness: 0.82, metalness: 0.1 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a942, roughness: 0.3, metalness: 0.85 });

    const isPistol = wpn.weaponClass === 'PISTOL';
    const isLauncher = wpn.weaponClass === 'LAUNCHER';
    const isSniper = wpn.weaponClass === 'SNIPER' || wpn.weaponClass === 'DMR';
    const isLmg = wpn.weaponClass === 'LMG';
    const isBullpup = wpn.meshStyle.includes('bullpup');

    const recLen = isPistol ? 0.21 : isLauncher ? 0.84 : isSniper ? 0.50 : 0.38;
    const recW = isLauncher ? 0.105 : isLmg ? 0.086 : isPistol ? 0.032 : 0.056;
    const recH = isLauncher ? 0.105 : isPistol ? 0.048 : 0.078;

    // Upper & lower receiver
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(recW, recH, recLen), bodyMat);
    this.weaponRoot.add(receiver);

    // Top Picatinny Rail
    if (!isPistol && !isLauncher) {
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.55, 0.012, recLen * 1.15), railMat);
      topRail.position.set(0, recH * 0.5 + 0.006, -0.04);
      this.weaponRoot.add(topRail);
    }

    // Handguard / Forend
    const barrelLen = Math.min(0.68, Math.max(0.13, wpn.barrelMm / 1000));
    if (!isPistol && !isLauncher) {
      const hgLen = Math.min(barrelLen * 0.68, 0.32);
      const handguard = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.92, recH * 0.78, hgLen), gripMat);
      handguard.position.set(0, 0.004, -(recLen * 0.5 + hgLen * 0.45));
      this.weaponRoot.add(handguard);
    }

    // Buttstock & Cheek Weld (non-pistol)
    if (!isPistol) {
      const stockLen = isBullpup ? 0.14 : 0.24;
      const stock = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.78, recH * 0.95, stockLen), gripMat);
      stock.position.set(0, -0.012, recLen * 0.5 + stockLen * 0.45);
      this.weaponRoot.add(stock);
    }

    // Pistol Grip
    const grip = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.68, 0.11, 0.042), gripMat);
    grip.position.set(0, -recH * 0.85, isPistol ? 0.05 : isBullpup ? -0.02 : 0.11);
    grip.rotation.x = 0.24;
    this.weaponRoot.add(grip);

    // Reciprocating Bolt Carrier / Pistol Slide (animates rearward on every shot!)
    const boltW = isPistol ? recW * 1.04 : 0.016;
    const boltH = isPistol ? recH * 0.62 : 0.024;
    const boltL = isPistol ? recLen * 0.96 : 0.09;
    this.boltMesh = new THREE.Mesh(new THREE.BoxGeometry(boltW, boltH, boltL), isPistol ? steelMat : brassMat);
    this.boltRestZ = isPistol ? 0.0 : -0.02;
    this.boltMesh.position.set(isPistol ? 0 : recW * 0.45, isPistol ? 0.012 : 0.012, this.boltRestZ);
    this.weaponRoot.add(this.boltMesh);

    // Barrel + Muzzle Device / Suppressor
    const barrelRad = isLauncher ? 0.044 : isSniper ? 0.016 : 0.012;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(barrelRad, barrelRad * 1.12, barrelLen, 10), steelMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.018, -(recLen * 0.5 + barrelLen * 0.5 - 0.03));
    this.weaponRoot.add(barrel);

    const muzzleZ = -(recLen * 0.5 + barrelLen - 0.02);
    if (wpn.suppressed) {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.19, 12), railMat);
      can.rotation.x = Math.PI / 2;
      can.position.set(0, 0.018, muzzleZ - 0.09);
      this.weaponRoot.add(can);
    } else if (!isPistol && !isLauncher) {
      const brake = new THREE.Mesh(new THREE.CylinderGeometry(barrelRad * 1.45, barrelRad * 1.35, 0.055, 8), railMat);
      brake.rotation.x = Math.PI / 2;
      brake.position.set(0, 0.018, muzzleZ - 0.02);
      this.weaponRoot.add(brake);
    }

    // Muzzle Flash Star Mesh
    const flashGeo = new THREE.OctahedronGeometry(wpn.suppressed ? 0.028 : 0.075, 0);
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9 });
    this.muzzleFlashMesh = new THREE.Mesh(flashGeo, flashMat);
    this.muzzleFlashMesh.position.set(0, 0.018, muzzleZ - (wpn.suppressed ? 0.2 : 0.07));
    this.muzzleFlashMesh.visible = false;
    this.weaponRoot.add(this.muzzleFlashMesh);

    // Magazine / Belt Box
    if (!isPistol && !isLauncher) {
      const mag = new THREE.Mesh(
        new THREE.BoxGeometry(isLmg ? 0.13 : 0.032, isLmg ? 0.14 : 0.17, isLmg ? 0.12 : 0.072),
        railMat,
      );
      mag.position.set(0, -0.105, isBullpup ? 0.11 : -0.055);
      if (wpn.meshStyle.includes('east')) mag.rotation.x = -0.18;
      this.weaponRoot.add(mag);
    }

    // Optic Assembly (Magnified Scope w/ Rings & Objective Bell OR Holographic/Reflex Sight)
    if (wpn.optics.some((o) => o.isScope)) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.019, 0.26, 12), steelMat);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, recH * 0.5 + 0.044, -0.02);
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.021, 0.07, 12), steelMat);
      bell.rotation.x = Math.PI / 2;
      bell.position.set(0, recH * 0.5 + 0.044, -0.17);
      const ringF = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.036, 0.022), railMat);
      ringF.position.set(0, recH * 0.5 + 0.024, -0.09);
      const ringR = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.036, 0.022), railMat);
      ringR.position.set(0, recH * 0.5 + 0.024, 0.05);
      this.weaponRoot.add(tube, bell, ringF, ringR);
    } else if (!isLauncher) {
      const holoHood = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.032, 0.055), railMat);
      holoHood.position.set(0, recH * 0.5 + 0.026, -0.02);
      this.weaponRoot.add(holoHood);
    }
  }

  public sync(snapshot: SimSnapshot, events: readonly SimEvent[], dt: number, quality: GraphicsQuality): void {
    const THREE = this.THREE;

    if (snapshot.sector.id !== this.currentSectorId) {
      this.rebuildWorld(snapshot, quality);
    }
    this.syncWeaponModel(snapshot);

    // 1. Sync Camera transform using Arma-4-tier decoupled camera recoil vs weapon sight alignment
    const p = snapshot.player;
    const h = p.handling;
    const leanX = Math.cos(p.yawRad) * (p.lean * 0.28);
    const leanZ = -Math.sin(p.yawRad) * (p.lean * 0.28);
    this.camera.position.set(
      p.position.x + leanX,
      p.position.y + p.eyeHeightM + h.bobOffsetY * 0.45,
      p.position.z + leanZ,
    );

    const effYaw = p.yawRad + h.cameraYawRad + (p.ads ? p.swayOffsetX : 0);
    const effPitch = p.pitchRad + h.cameraPitchRad + (p.ads ? p.swayOffsetY : 0);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = effYaw;
    this.camera.rotation.x = effPitch;
    this.camera.rotation.z = -p.lean * 0.12 + h.weaponRollRad * 0.18;

    const optic = snapshot.weapon.weapon.optics[snapshot.weapon.opticIndex] ?? snapshot.weapon.weapon.optics[0];
    const targetFov = p.ads ? optic.fovDeg : 68;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 14);
    this.camera.updateProjectionMatrix();

    // Hide 3D viewmodel when looking through full magnified scope overlay
    const scopedOverlay = p.ads && optic.isScope;
    this.weaponRoot.visible = !scopedOverlay;

    // Weapon receives full linear Z shoulder pushback, decoupled muzzle climb, turn inertia, and stride bob
    const targetVmX = (p.ads ? 0.0 : 0.20) + h.bobOffsetX + h.inertiaYawRad * 0.32;
    const targetVmY = (snapshot.weapon.reloading ? -0.34 : p.ads ? -0.105 : -0.185) - h.bobOffsetY + h.inertiaPitchRad * 0.22;
    const targetVmZ = (p.ads ? -0.33 : -0.43) + h.weaponKickBackM;
    this.weaponRoot.position.x += (targetVmX - this.weaponRoot.position.x) * Math.min(1, dt * 18);
    this.weaponRoot.position.y += (targetVmY - this.weaponRoot.position.y) * Math.min(1, dt * 18);
    this.weaponRoot.position.z += (targetVmZ - this.weaponRoot.position.z) * Math.min(1, dt * 24);

    // Decoupled weapon pitch/yaw/roll (barrel visibly snaps ahead of head/camera pitch!)
    const sightLagPitch = h.weaponPitchRad - h.cameraPitchRad;
    const sightLagYaw = h.weaponYawRad - h.cameraYawRad;
    this.weaponRoot.rotation.x = sightLagPitch * 1.85 + h.inertiaPitchRad * 0.9 - (snapshot.weapon.reloading ? 0.38 : 0);
    this.weaponRoot.rotation.y = sightLagYaw * 1.45 + h.inertiaYawRad * 1.1;
    this.weaponRoot.rotation.z = h.weaponRollRad * 0.85 - h.inertiaYawRad * 0.6;

    // Reciprocating bolt / pistol slide animation
    if (this.boltMesh) {
      this.boltMesh.position.z = this.boltRestZ + h.boltCyclePos * 0.065;
    }

    // 2. Wind Flag Orientation & Flutter
    if (this.windFlagPivot) {
      const windRad = (snapshot.atmosphere.windAzDeg * Math.PI) / 180;
      this.windFlagPivot.rotation.y = -windRad;
      const flutter = Math.sin(snapshot.timeS * (4 + snapshot.atmosphere.windMs * 1.4)) * 0.12;
      this.windFlagCloth.rotation.y = flutter;
      this.windFlagCloth.rotation.x = Math.max(-0.8, -0.75 + snapshot.atmosphere.windMs * 0.065);
    }

    // 3. Process Simulation Events (muzzle flash, brass ejection, impact puffs, sparks, explosions)
    for (const ev of events) {
      if (ev.type === 'GUNSHOT') {
        this.muzzleFlashTimerS = ev.suppressed ? 0.022 : 0.048;
      } else if (ev.type === 'SHELL_EJECT' && ev.weaponClass !== 'LAUNCHER') {
        this.spawnEjectedBrass();
      } else if (ev.type === 'IMPACT_GROUND' || ev.type === 'RICOCHET') {
        this.spawnEffect(ev.pos, ev.type === 'RICOCHET' ? 0xfbbf24 : 0x9ca3af, 0.22, 0.45, 2.5);
      } else if (ev.type === 'IMPACT_TARGET') {
        const tv = this.targetVisuals.get(ev.targetId);
        if (tv) tv.flashTimerS = 0.22;
        this.spawnEffect(ev.pos, ev.zone === 'steel' ? 0xfde047 : ev.penetrated ? 0xef4444 : 0x38bdf8, 0.14, 0.3, 1.8);
      } else if (ev.type === 'EXPLOSION') {
        this.spawnEffect(ev.pos, 0xf97316, 0.8, 0.85, 9.0);
      }
    }

    if (this.muzzleFlashTimerS > 0) {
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
        const targetRotX = t.alive ? 0 : -Math.PI * 0.48;
        tv.pivot.rotation.x += (targetRotX - tv.pivot.rotation.x) * Math.min(1, dt * 10);
      } else if (t.knockdownTimerS > 0) {
        const swing = Math.sin(t.knockdownTimerS * 14) * 0.28 * (t.knockdownTimerS / 2.2);
        tv.pivot.rotation.x = swing;
      } else {
        tv.pivot.rotation.x *= Math.exp(-8 * dt);
      }

      if (tv.flashTimerS > 0) {
        tv.flashTimerS = Math.max(0, tv.flashTimerS - dt);
        tv.hitMat.color.setHex(0xfef08a);
      } else {
        tv.hitMat.color.setHex(tv.baseColorHex);
      }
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

    // 6. Update transient effects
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
        ef.mesh.material.opacity = (1 - k) * 0.85;
      }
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

  private spawnEffect(pos: { x: number; y: number; z: number }, colorHex: number, radius: number, maxAgeS: number, expandRate: number): void {
    const THREE = this.THREE;
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 8, 8),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.85 }),
    );
    mesh.position.set(pos.x, pos.y + 0.05, pos.z);
    this.scene.add(mesh);
    this.effects.push({ mesh, ageS: 0, maxAgeS, expandRate });
  }

  public setAspect(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
