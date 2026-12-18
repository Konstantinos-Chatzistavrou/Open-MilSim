// ============================================================================
// LAYER 3A: InstancedFoliageSystem (Photorealistic Branching Trees & Scrub)
// Replaces primitive spheres/cones with merged gnarled branching trunks mapped
// to Poly Haven CC0 bark_brown_01 PBR textures + volumetric multi-card
// alpha-cutout botanical foliage canopies (oak/olive & pine/spruce) with TSL
// wind sway and sunlit dappled shadows.
// ============================================================================
import type { SimSnapshot } from '../core/types';
import type { UWorldTerrainMath } from '../core/UWorldTerrainMath';
import type { GraphicsQuality } from './WebGPURendererAdapter';
import { getCachedPbrTexture } from './PbrAssetCache';
import { getGoldenLineNoiseTextures, makeCoverageTexture } from './GoldenLineNoise';
import { createThinFoliageMaterial } from './GoldenLineMaterials';

const DEG_TO_RAD = Math.PI / 180;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const botanicalTextureCache = new Map<string, any>();

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a crisp 512x512 alpha-cutout botanical leaf/needle cluster texture
 * with branching woody twigs, layered sunlit/shaded foliage, and organic edges.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createBotanicalFoliageTexture(THREE: any, style: 'broadleaf' | 'pine' | 'scrub'): any {
  if (typeof document === 'undefined') return null;
  const cached = botanicalTextureCache.get(style);
  if (cached) return cached;
  const size = 384;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const rand = mulberry32(style === 'pine' ? 91337 : style === 'scrub' ? 42117 : 77319);

  // 1. Woody central stems & fine sub-twigs
  ctx.lineCap = 'round';
  const branchCount = style === 'pine' ? 14 : 11;
  const branchTips: Array<{ x: number; y: number; ang: number }> = [];
  for (let i = 0; i < branchCount; i++) {
    const startX = size * (0.48 + (rand() - 0.5) * 0.08);
    const startY = size * (style === 'scrub' ? 0.92 : 0.88 - i * 0.045);
    const spread = style === 'pine' ? 1.05 : 1.35;
    const ang = -Math.PI * 0.5 + (rand() - 0.5) * spread * 2;
    const len = size * (0.24 + rand() * 0.24);
    const endX = startX + Math.cos(ang) * len;
    const endY = startY + Math.sin(ang) * len;

    ctx.strokeStyle = style === 'pine' ? '#3a2b1e' : '#433528';
    ctx.lineWidth = 4 + rand() * 3.5;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(
      (startX + endX) * 0.5 + (rand() - 0.5) * 26,
      (startY + endY) * 0.5 + (rand() - 0.5) * 20,
      endX,
      endY,
    );
    ctx.stroke();
    branchTips.push({ x: endX, y: endY, ang });
    branchTips.push({ x: (startX + endX) * 0.55, y: (startY + endY) * 0.55, ang: ang + (rand() - 0.5) * 0.5 });
  }

  // 2. Layered botanical leaves or pine needles (dark interior -> mid -> sunlit outer tips)
  if (style === 'pine') {
    for (let layer = 0; layer < 3; layer++) {
      const needleClusters = layer === 0 ? 180 : layer === 1 ? 210 : 150;
      for (let i = 0; i < needleClusters; i++) {
        const anchor = branchTips[Math.floor(rand() * branchTips.length)];
        const cx = Math.max(36, Math.min(size - 36, anchor.x + (rand() - 0.5) * 145));
        const cy = Math.max(36, Math.min(size - 36, anchor.y + (rand() - 0.5) * 125));
        const baseR = layer === 0 ? 22 : layer === 1 ? 36 : 56;
        const baseG = layer === 0 ? 38 : layer === 1 ? 58 : 82;
        const baseB = layer === 0 ? 25 : layer === 1 ? 36 : 44;
        const v = (rand() - 0.5) * 18;
        ctx.strokeStyle = `rgb(${Math.round(baseR + v)},${Math.round(baseG + v)},${Math.round(baseB + v * 0.7)})`;
        ctx.lineWidth = 2.0 + rand() * 1.4;

        // Fan of 7 needles per cluster
        const baseAng = rand() * Math.PI * 2;
        for (let n = 0; n < 7; n++) {
          const a = baseAng + (n - 3) * 0.32 + (rand() - 0.5) * 0.12;
          const nlen = 14 + rand() * 18;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(a) * nlen, cy + Math.sin(a) * nlen);
          ctx.stroke();
        }
      }
    }
  } else {
    // Broadleaf / Mediterranean Olive & Oak / Scrub leaf rosettes
    for (let layer = 0; layer < 3; layer++) {
      const leafCount = style === 'scrub' ? 210 : 250;
      for (let i = 0; i < leafCount; i++) {
        const anchor = branchTips[Math.floor(rand() * branchTips.length)];
        const spreadR = style === 'scrub' ? 140 : 165;
        const dx = (rand() - 0.5) * spreadR;
        const dy = (rand() - 0.5) * spreadR * 0.85;
        const lx = anchor.x + dx;
        const ly = anchor.y + dy;
        // Keep organic ragged silhouette inside canvas
        const distNorm = Math.hypot((lx - size * 0.5) / (size * 0.45), (ly - size * 0.48) / (size * 0.45));
        if (distNorm > 0.96) continue;

        const ang = rand() * Math.PI * 2;
        const rx = (style === 'scrub' ? 10 : 12) + rand() * 11;
        const ry = rx * (0.38 + rand() * 0.22);

        const dry = style === 'scrub' ? 0.35 : 0.14;
        const shade = layer === 0 ? 0.58 : layer === 1 ? 0.84 : 1.08;
        const r = Math.min(255, Math.max(12, Math.round((56 + dry * 52 + (rand() - 0.5) * 20) * shade)));
        const g = Math.min(255, Math.max(18, Math.round((78 + dry * 16 + (rand() - 0.5) * 24) * shade)));
        const b = Math.min(255, Math.max(10, Math.round((36 + dry * 12 + (rand() - 0.5) * 14) * shade)));

        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(ang);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.beginPath();
        ctx.moveTo(-rx, 0);
        ctx.quadraticCurveTo(0, -ry * 1.45, rx, 0);
        ctx.quadraticCurveTo(0, ry * 1.45, -rx, 0);
        ctx.closePath();
        ctx.fill();
        if (layer === 2 && rand() > 0.55) {
          ctx.strokeStyle = 'rgba(185, 205, 130, 0.28)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(-rx * 0.7, 0);
          ctx.lineTo(rx * 0.7, 0);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  const img = ctx.getImageData(0, 0, size, size);
  const rgba = new Uint8Array(img.data.buffer.slice(0));
  const tex = makeCoverageTexture(
    THREE,
    rgba,
    size,
    size,
    [{ x: 0, y: 0, w: size, h: size }],
    {
      levels: 7,
      cutoff: style === 'scrub' ? 0.40 : 0.42,
      anisotropy: 4,
      colorSpace: THREE.SRGBColorSpace,
      wrap: false,
    },
  );
  botanicalTextureCache.set(style, tex);
  return tex;
}

/**
 * Merges multiple transformed BufferGeometries into a single indexed BufferGeometry
 * (keeping position, normal, uv) so an entire branching tree renders in 1 draw call.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mergeSimpleGeometries(THREE: any, parts: Array<{ geo: any; matrix: any }>): any {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();
  let vertOffset = 0;

  for (const part of parts) {
    const g = part.geo;
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const uv = g.attributes.uv;
    normalMat.getNormalMatrix(part.matrix);

    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(part.matrix);
      positions.push(v.x, v.y, v.z);
      if (nor) {
        n.fromBufferAttribute(nor, i).applyMatrix3(normalMat).normalize();
        normals.push(n.x, n.y, n.z);
      } else {
        normals.push(0, 1, 0);
      }
      if (uv) {
        uvs.push(uv.getX(i), uv.getY(i));
      } else {
        uvs.push(0, 0);
      }
    }
    if (g.index) {
      const idx = g.index;
      for (let i = 0; i < idx.count; i++) {
        indices.push(idx.getX(i) + vertOffset);
      }
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices.push(i + vertOffset);
      }
    }
    vertOffset += pos.count;
    g.dispose?.();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  out.setIndex(indices);
  return out;
}

/**
 * Builds a realistic branching trunk + limbs BufferGeometry AND a matching
 * volumetric alpha-card foliage canopy BufferGeometry.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function buildRealisticTreeGeometries(THREE: any, isPine: boolean): { trunkGeo: any; canopyGeo: any } {
  const trunkParts: Array<{ geo: any; matrix: any }> = [];
  const canopyParts: Array<{ geo: any; matrix: any }> = [];
  const dummy = new THREE.Object3D();

  // Main tapered trunk with flared root buttress
  const trunkH = isPine ? 7.4 : 4.2;
  const mainTrunk = new THREE.CylinderGeometry(isPine ? 0.08 : 0.17, isPine ? 0.34 : 0.38, trunkH, 7, 3);
  mainTrunk.translate(0, trunkH * 0.5, 0);
  dummy.position.set(0, 0, 0);
  dummy.rotation.set(0.03, 0, -0.02);
  dummy.scale.set(1, 1, 1);
  dummy.updateMatrix();
  trunkParts.push({ geo: mainTrunk, matrix: dummy.matrix.clone() });

  const addFoliageCrossCard = (
    cx: number,
    cy: number,
    cz: number,
    cardW: number,
    cardH: number,
    yaw: number,
    tilt: number,
  ) => {
    for (let k = 0; k < 2; k++) {
      const plane = new THREE.PlaneGeometry(cardW, cardH, 1, 1);
      dummy.position.set(cx, cy, cz);
      dummy.rotation.set(tilt * (k === 0 ? 1 : -0.7), yaw + k * (Math.PI * 0.52), k === 0 ? 0.14 : -0.14);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      canopyParts.push({ geo: plane, matrix: dummy.matrix.clone() });
    }
  };

  if (isPine) {
    // Tiered conifer bough whorls from y=2.2m to y=8.4m
    const tiers = [
      { y: 2.3, r: 2.1, count: 6, cardW: 2.8, cardH: 1.75 },
      { y: 3.6, r: 1.85, count: 6, cardW: 2.55, cardH: 1.65 },
      { y: 4.9, r: 1.45, count: 5, cardW: 2.25, cardH: 1.55 },
      { y: 6.1, r: 1.05, count: 5, cardW: 1.85, cardH: 1.4 },
      { y: 7.2, r: 0.55, count: 4, cardW: 1.45, cardH: 1.3 },
    ];
    tiers.forEach((tier, tIdx) => {
      for (let i = 0; i < tier.count; i++) {
        const ang = (i / tier.count) * Math.PI * 2 + tIdx * 0.65;
        const bx = Math.cos(ang) * tier.r * 0.62;
        const bz = Math.sin(ang) * tier.r * 0.62;
        if (tIdx < 3) {
          const limb = new THREE.CylinderGeometry(0.03, 0.08, tier.r * 1.05, 5);
          limb.translate(0, tier.r * 0.5, 0);
          dummy.position.set(0, tier.y, 0);
          dummy.rotation.set(0, -ang, -1.28);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          trunkParts.push({ geo: limb, matrix: dummy.matrix.clone() });
        }
        addFoliageCrossCard(bx, tier.y + 0.18, bz, tier.cardW, tier.cardH, ang, 0.38);
      }
    });
    // Crown apex leader tuft
    addFoliageCrossCard(0, 8.2, 0, 1.35, 1.8, 0.4, 0.1);
  } else {
    // Mediterranean Oak / Olive: 6 gnarled primary limbs + asymmetric sunlit crown cards
    const rand = mulberry32(48271);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + (rand() - 0.5) * 0.4;
      const limbLen = 2.1 + rand() * 1.1;
      const startY = 2.25 + rand() * 1.2;
      const tilt = 0.62 + rand() * 0.35;
      const limb = new THREE.CylinderGeometry(0.055, 0.14, limbLen, 6);
      limb.translate(0, limbLen * 0.5, 0);
      dummy.position.set(0, startY, 0);
      dummy.rotation.set(0, -ang, -tilt);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunkParts.push({ geo: limb, matrix: dummy.matrix.clone() });

      const tipX = Math.cos(ang) * Math.sin(tilt) * limbLen;
      const tipY = startY + Math.cos(tilt) * limbLen;
      const tipZ = Math.sin(ang) * Math.sin(tilt) * limbLen;

      // 2 foliage card clusters per limb tip
      addFoliageCrossCard(tipX, tipY + 0.35, tipZ, 2.75 + rand() * 0.6, 2.35 + rand() * 0.5, ang, 0.28);
      addFoliageCrossCard(
        tipX * 0.62,
        tipY + 0.72,
        tipZ * 0.62,
        2.45 + rand() * 0.5,
        2.1 + rand() * 0.4,
        ang + 0.9,
        0.22,
      );
    }
    // Upper central crown dome
    addFoliageCrossCard(0.15, 5.45, -0.1, 3.1, 2.55, 0.25, 0.18);
    addFoliageCrossCard(-0.2, 4.95, 0.25, 2.9, 2.4, 1.35, 0.24);
  }

  return {
    trunkGeo: mergeSimpleGeometries(THREE, trunkParts),
    canopyGeo: mergeSimpleGeometries(THREE, canopyParts),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildRealisticBushGeometry(THREE: any): any {
  const parts: Array<{ geo: any; matrix: any }> = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI + (i % 2) * 0.2;
    const plane = new THREE.PlaneGeometry(1.75, 1.25, 1, 1);
    dummy.position.set(Math.cos(ang) * 0.12, 0.58, Math.sin(ang) * 0.12);
    dummy.rotation.set(0.18 * (i % 2 === 0 ? 1 : -1), ang, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    parts.push({ geo: plane, matrix: dummy.matrix.clone() });
  }
  return mergeSimpleGeometries(THREE, parts);
}

export class InstancedFoliageSystem {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly scene: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private trunkMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private canopyMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private bushMesh: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private ownedTextures: any[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uTime: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uWindX: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private uWindZ: any = null;
  private elapsedS = 0;
  private buildGen = 0;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, scene: any) {
    this.THREE = THREE;
    this.scene = scene;
  }

  public async rebuild(
    terrain: UWorldTerrainMath,
    snapshot: SimSnapshot,
    quality: GraphicsQuality,
  ): Promise<void> {
    const gen = ++this.buildGen;
    this.disposeMeshes();

    const THREE = this.THREE;
    const isNordic =
      snapshot.sector.latDeg > 52 ||
      snapshot.sector.id === 'boreal_bog' ||
      snapshot.sector.id === 'alpine_ridge';
    const treeCount = quality === 'HIGH' ? 210 : quality === 'MEDIUM' ? 115 : 55;
    const bushCount = quality === 'HIGH' ? 200 : quality === 'MEDIUM' ? 110 : 45;

    const { trunkGeo, canopyGeo } = buildRealisticTreeGeometries(THREE, isNordic);
    const bushGeo = buildRealisticBushGeometry(THREE);

    // Load cached Poly Haven CC0 photogrammetry bark PBR textures
    const barkMap = getCachedPbrTexture(THREE, '/textures/pbr/bark_brown_01_diff.jpg', {
      isColor: true,
      repeatX: 2,
      repeatY: 4,
      anisotropy: 2,
    });
    const barkNor = getCachedPbrTexture(THREE, '/textures/pbr/bark_brown_01_nor.jpg', {
      isColor: false,
      repeatX: 2,
      repeatY: 4,
      anisotropy: 2,
    });
    const barkRough = getCachedPbrTexture(THREE, '/textures/pbr/bark_brown_01_rough.jpg', {
      isColor: false,
      repeatX: 2,
      repeatY: 4,
      anisotropy: 2,
    });

    const leafTex = createBotanicalFoliageTexture(THREE, isNordic ? 'pine' : 'broadleaf');
    const scrubTex = createBotanicalFoliageTexture(THREE, 'scrub');

    const trunkMat = new THREE.MeshStandardMaterial({
      color: barkMap ? 0xc8beb0 : isNordic ? 0x3b2d22 : 0x4a3d31,
      map: barkMap ?? undefined,
      normalMap: barkNor ?? undefined,
      roughnessMap: barkRough ?? undefined,
      roughness: 0.94,
      metalness: 0.0,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let canopyMat: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let bushMat: any = null;
    this.uTime = null;
    this.uWindX = null;
    this.uWindZ = null;

    if (THREE.MeshStandardNodeMaterial && quality !== 'LOW') {
      try {
        const TSL = await import('three/tsl');
        if (gen !== this.buildGen) {
          trunkGeo.dispose();
          canopyGeo.dispose();
          bushGeo.dispose();
          trunkMat.dispose();
          return;
        }

        const { positionLocal, positionWorld, uniform, sin, vec2, vec3, max, texture, clamp, dot } = TSL;
        const uTime = uniform(0);
        const uWindX = uniform(0.6);
        const uWindZ = uniform(0.2);
        this.uTime = uTime;
        this.uWindX = uWindX;
        this.uWindZ = uWindZ;

        // Golden Line multi-scale gust wind field
        const glNoise = getGoldenLineNoiseTextures(THREE);
        const noiseTex = texture(glNoise.noise);
        const windVec = vec2(uWindX, uWindZ);
        const drift = windVec.mul(uTime);
        const gustA = noiseTex.sample(positionWorld.xz.sub(drift.mul(3.8)).div(128.0)).g;
        const gustB = noiseTex.sample(positionWorld.xz.sub(drift.mul(6.0)).div(32.0).add(vec2(0.29, 0.53))).g;
        const gust = clamp(gustA.mul(0.72).add(gustB.mul(0.28)).sub(0.32).mul(2.3), 0.0, 1.0);
        const swell = sin(dot(positionWorld.xz, windVec).mul(0.25).sub(uTime.mul(1.85))).mul(0.35).add(0.65);
        const swayWave = gust.mul(0.75).add(0.25).mul(swell);

        // Golden Line ThinMaterial: backlit sunlit leaf transmission + suppressed grazing sheen
        canopyMat = createThinFoliageMaterial(
          THREE,
          TSL,
          {
            transmit: isNordic ? vec3(0.20, 0.28, 0.14) : vec3(0.34, 0.38, 0.14),
            wrap: 0.20,
            specular: 0.12,
            skySheen: 0.16,
          },
          {
            map: leafTex ?? undefined,
            alphaTest: 0.42,
            side: THREE.DoubleSide,
            roughness: 0.86,
            metalness: 0.0,
          },
        );
        const crownWeight = max(positionLocal.y.sub(2.0), 0).mul(0.062);
        canopyMat.positionNode = positionLocal.add(
          vec3(uWindX.mul(swayWave).mul(crownWeight), 0, uWindZ.mul(swayWave).mul(crownWeight)),
        );

        bushMat = createThinFoliageMaterial(
          THREE,
          TSL,
          {
            transmit: vec3(0.36, 0.34, 0.15),
            wrap: 0.22,
            specular: 0.10,
            skySheen: 0.15,
          },
          {
            map: scrubTex ?? undefined,
            alphaTest: 0.40,
            side: THREE.DoubleSide,
            roughness: 0.90,
            metalness: 0.0,
          },
        );
        const bushWeight = max(positionLocal.y, 0).mul(0.082);
        bushMat.positionNode = positionLocal.add(
          vec3(uWindX.mul(swayWave).mul(bushWeight), 0, uWindZ.mul(swayWave).mul(bushWeight)),
        );
      } catch {
        canopyMat?.dispose?.();
        bushMat?.dispose?.();
        canopyMat = null;
        bushMat = null;
        this.uTime = null;
        this.uWindX = null;
        this.uWindZ = null;
      }
    }

    if (gen !== this.buildGen) {
      trunkGeo.dispose();
      canopyGeo.dispose();
      bushGeo.dispose();
      trunkMat.dispose();
      canopyMat?.dispose?.();
      bushMat?.dispose?.();
      return;
    }

    if (!canopyMat) {
      canopyMat = new THREE.MeshStandardMaterial({
        map: leafTex ?? undefined,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        roughness: 0.88,
        metalness: 0,
      });
    }
    if (!bushMat) {
      bushMat = new THREE.MeshStandardMaterial({
        map: scrubTex ?? undefined,
        alphaTest: 0.40,
        side: THREE.DoubleSide,
        roughness: 0.9,
        metalness: 0,
      });
    }

    const castShadows = quality !== 'LOW';
    const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const canopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);
    const bushMesh = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
    for (const mesh of [trunkMesh, canopyMesh, bushMesh]) {
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
    }
    trunkMesh.castShadow = castShadows;
    // Alpha-tested canopy shadows are only paid on HIGH; trunks still ground trees cleanly on MEDIUM
    canopyMesh.castShadow = quality === 'HIGH';
    bushMesh.castShadow = false;

    let rngState = (snapshot.sector.seed * 2246822519 + 3266489917) >>> 0 || 9001;
    const rand = () => {
      rngState ^= rngState << 13;
      rngState ^= rngState >>> 17;
      rngState ^= rngState << 5;
      return (rngState >>> 8) / 0x01000000;
    };
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    let placedTrees = 0;
    let attempts = 0;
    while (placedTrees < treeCount && attempts < treeCount * 8) {
      attempts++;
      const side = rand() < 0.5 ? -1 : 1;
      const x = side * (32 + Math.pow(rand(), 0.78) * 165);
      const z = 55 - rand() * 820;
      const surface = terrain.getSurface(x, z);
      if (surface === 'range_pad' || surface === 'road') continue;

      const y = terrain.getHeight(x, z);
      const scaleXZ = 0.72 + rand() * 0.78;
      const scaleY = 0.78 + rand() * 0.82;
      dummy.position.set(x, y - 0.18, z);
      dummy.rotation.set((rand() - 0.5) * 0.06, rand() * Math.PI * 2, (rand() - 0.5) * 0.06);
      dummy.scale.set(scaleXZ, scaleY, scaleXZ);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(placedTrees, dummy.matrix);
      canopyMesh.setMatrixAt(placedTrees, dummy.matrix);
      const shade = 0.78 + rand() * 0.36;
      tint.setRGB(shade, shade * (0.94 + rand() * 0.1), shade * 0.86);
      canopyMesh.setColorAt(placedTrees, tint);
      placedTrees++;
    }
    trunkMesh.count = placedTrees;
    canopyMesh.count = placedTrees;
    trunkMesh.instanceMatrix.needsUpdate = true;
    canopyMesh.instanceMatrix.needsUpdate = true;
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;

    let placedBushes = 0;
    attempts = 0;
    while (placedBushes < bushCount && attempts < bushCount * 8) {
      attempts++;
      const side = rand() < 0.5 ? -1 : 1;
      const x = side * (22 + Math.pow(rand(), 0.72) * 130);
      const z = 36 - rand() * 640;
      const surface = terrain.getSurface(x, z);
      if (surface === 'range_pad' || surface === 'road') continue;

      const y = terrain.getHeight(x, z);
      const scale = 0.65 + rand() * 1.05;
      dummy.position.set(x, y - 0.06, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(scale, scale * (0.75 + rand() * 0.45), scale);
      dummy.updateMatrix();
      bushMesh.setMatrixAt(placedBushes, dummy.matrix);
      const shade = 0.76 + rand() * 0.38;
      tint.setRGB(shade, shade * 0.94, shade * 0.82);
      bushMesh.setColorAt(placedBushes, tint);
      placedBushes++;
    }
    bushMesh.count = placedBushes;
    bushMesh.instanceMatrix.needsUpdate = true;
    if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true;

    this.scene.add(trunkMesh, canopyMesh, bushMesh);
    this.trunkMesh = trunkMesh;
    this.canopyMesh = canopyMesh;
    this.bushMesh = bushMesh;
  }

  public update(snapshot: SimSnapshot, dt: number): void {
    this.elapsedS += Math.max(0, dt);
    if (this.uTime) this.uTime.value = this.elapsedS;
    if (this.uWindX && this.uWindZ) {
      const windRad = (snapshot.weather.windDirectionDeg + 180) * DEG_TO_RAD;
      const force = Math.min(2.2, Math.max(0, snapshot.weather.windSpeedMps) * 0.12);
      this.uWindX.value = Math.sin(windRad) * force;
      this.uWindZ.value = -Math.cos(windRad) * force;
    }
  }

  private disposeMeshes(): void {
    for (const mesh of [this.trunkMesh, this.canopyMesh, this.bushMesh]) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      mesh.geometry?.dispose?.();
      mesh.material?.dispose?.();
    }
    for (const tex of this.ownedTextures) {
      tex?.dispose?.();
    }
    this.ownedTextures = [];
    this.trunkMesh = null;
    this.canopyMesh = null;
    this.bushMesh = null;
    this.uTime = null;
    this.uWindX = null;
    this.uWindZ = null;
  }

  public dispose(): void {
    this.buildGen++;
    this.disposeMeshes();
  }
}
