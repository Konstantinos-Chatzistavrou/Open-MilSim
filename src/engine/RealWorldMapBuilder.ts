// ============================================================================
// LAYER 3A: RealWorldMapBuilder (Batched High-FPS 1:1 OSM + DEM + Sentinel-2)
// Merges 160+ extruded OSM buildings into <= 6 batched static meshes and 140+
// roads into <= 3 batched meshes for 60 FPS draw-call efficiency while keeping
// weathered PBR facades, branching alpha-cutout trees, and satellite drapes.
// ============================================================================

import type {
  LocalXZ,
  RealWorldBuildingFootprint,
  RealWorldMapPayload,
  RealWorldPolygonArea,
  RealWorldRoadPolyline,
} from '../core/UGeoProjectionSubsystem';
import type { UWorldTerrainMath } from '../core/UWorldTerrainMath';
import type { PBRTextureFactory } from './PBRTextureFactory';
import { buildRealisticTreeGeometries, createBotanicalFoliageTexture } from './InstancedFoliageSystem';
import { getCachedPbrTexture } from './PbrAssetCache';

function pointInPolygon(x: number, z: number, poly: readonly LocalXZ[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

interface RawGeoBatch {
  positions: number[];
  normals: number[];
  uvs: number[];
}

function appendGeometryToBatch(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  geo: any,
  offsetX: number,
  offsetY: number,
  offsetZ: number,
  batch: RawGeoBatch,
  startIdx = 0,
  count?: number,
): void {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos) return;
  const idx = geo.index;
  const total = count ?? (idx ? idx.count : pos.count);
  const end = startIdx + total;

  for (let k = startIdx; k < end; k++) {
    const vi = idx ? idx.getX(k) : k;
    batch.positions.push(pos.getX(vi) + offsetX, pos.getY(vi) + offsetY, pos.getZ(vi) + offsetZ);
    if (nor) {
      batch.normals.push(nor.getX(vi), nor.getY(vi), nor.getZ(vi));
    } else {
      batch.normals.push(0, 1, 0);
    }
    if (uv) {
      batch.uvs.push(uv.getX(vi), uv.getY(vi));
    } else {
      batch.uvs.push(0, 0);
    }
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function finalizeBatchGeometry(THREE: any, batch: RawGeoBatch): any | null {
  if (batch.positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(batch.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(batch.normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(batch.uvs, 2));
  return geo;
}

export class RealWorldMapBuilder {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  private pbrFactory: PBRTextureFactory;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private facadeMaterials = new Map<string, any>();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, pbrFactory: PBRTextureFactory) {
    this.THREE = THREE;
    this.pbrFactory = pbrFactory;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private getFacadeMaterial(materialKind: RealWorldBuildingFootprint['material']): any {
    if (this.facadeMaterials.has(materialKind)) return this.facadeMaterials.get(materialKind);
    const THREE = this.THREE;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const baseColors: Record<RealWorldBuildingFootprint['material'], string> = {
        stucco: '#9a8e7a',
        concrete: '#6c7072',
        brick: '#724436',
        wood: '#563e2c',
        metal: '#485058',
      };
      ctx.fillStyle = baseColors[materialKind];
      ctx.fillRect(0, 0, 256, 256);

      for (let i = 0; i < 640; i++) {
        const x = (i * 53) % 256;
        const y = (i * 97) % 256;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(18,16,14,0.11)' : 'rgba(220,210,195,0.06)';
        ctx.fillRect(x, y, 12, 4);
      }

      const topAo = ctx.createLinearGradient(0, 0, 0, 26);
      topAo.addColorStop(0, 'rgba(12,14,16,0.48)');
      topAo.addColorStop(1, 'rgba(12,14,16,0)');
      ctx.fillStyle = topAo;
      ctx.fillRect(0, 0, 256, 26);

      const botAo = ctx.createLinearGradient(0, 212, 0, 256);
      botAo.addColorStop(0, 'rgba(16,15,13,0)');
      botAo.addColorStop(1, 'rgba(16,15,13,0.46)');
      ctx.fillStyle = botAo;
      ctx.fillRect(0, 212, 256, 44);

      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) {
          const wx = 18 + col * 60;
          const wy = 28 + row * 98;
          ctx.fillStyle = '#191c20';
          ctx.fillRect(wx - 4, wy - 4, 34, 48);
          ctx.fillStyle = '#0e151c';
          ctx.fillRect(wx, wy, 26, 40);
          ctx.fillStyle = 'rgba(155,180,200,0.14)';
          ctx.fillRect(wx + 2, wy + 2, 10, 14);
          ctx.fillStyle = '#25292e';
          ctx.fillRect(wx + 12, wy, 2, 40);
          ctx.fillRect(wx, wy + 18, 26, 2);
          ctx.fillStyle = '#8b8375';
          ctx.fillRect(wx - 5, wy + 40, 36, 4);
        }
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(0.14, 0.16);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;

    const normalMap = getCachedPbrTexture(THREE, '/textures/pbr/plastered_wall_02_nor.jpg', {
      isColor: false,
      repeatX: 0.28,
      repeatY: 0.32,
      anisotropy: 2,
    });

    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      normalMap: normalMap ?? undefined,
      normalScale: normalMap ? new THREE.Vector2(0.85, 0.85) : undefined,
      color: materialKind === 'stucco' ? 0xb5aa98 : 0xc8c2b8,
      roughness: materialKind === 'metal' ? 0.50 : 0.92,
      metalness: materialKind === 'metal' ? 0.48 : 0.02,
    });
    this.facadeMaterials.set(materialKind, mat);
    return mat;
  }

  /**
   * Builds a single Three.js Group with batched static OSM buildings (<= 8 draw calls),
   * batched terrain-conforming roads (<= 3 draw calls), instanced forest trees,
   * water surfaces, and Sentinel-2 satellite drape.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public buildGroup(payload: RealWorldMapPayload, terrainMath: UWorldTerrainMath, waterMaterialOverride?: any): any {
    const THREE = this.THREE;
    const root = new THREE.Group();
    root.name = `osm_realworld_${payload.sectorId}`;

    // 1. Batched Extruded 1:1 OSM Buildings (merges 160+ buildings into <= 8 draw calls!)
    const roofMaterials: Record<string, any> = {
      terracotta: new THREE.MeshStandardMaterial({ color: 0x6b3526, roughness: 0.90, metalness: 0.03 }),
      gabled: new THREE.MeshStandardMaterial({ color: 0x2d333a, roughness: 0.84, metalness: 0.12 }),
      flat: this.pbrFactory.createMaterial('concrete_pad', { color: 0x55595d, repeatX: 2, repeatY: 2 }),
    };

    const wallBatches = new Map<RealWorldBuildingFootprint['material'], RawGeoBatch>();
    const roofBatches = new Map<string, RawGeoBatch>();
    const getBatch = <K,>(map: Map<K, RawGeoBatch>, key: K): RawGeoBatch => {
      let b = map.get(key);
      if (!b) {
        b = { positions: [], normals: [], uvs: [] };
        map.set(key, b);
      }
      return b;
    };

    for (const b of payload.buildings) {
      if (b.polygon.length < 3) continue;
      let minGroundY = Infinity;
      let cx = 0;
      let cz = 0;
      for (const p of b.polygon) {
        const y = terrainMath.getHeight(p.x, p.z);
        if (y < minGroundY) minGroundY = y;
        cx += p.x;
        cz += p.z;
      }
      cx /= b.polygon.length;
      cz /= b.polygon.length;

      const shape = new THREE.Shape();
      b.polygon.forEach((pt, idx) => {
        const lx = pt.x - cx;
        const ly = -(pt.z - cz);
        if (idx === 0) shape.moveTo(lx, ly);
        else shape.lineTo(lx, ly);
      });
      shape.closePath();

      const foundationExtra = 1.6;
      const totalDepth = b.heightM + foundationExtra;
      try {
        const geo = new THREE.ExtrudeGeometry(shape, {
          depth: totalDepth,
          bevelEnabled: false,
        });
        geo.rotateX(-Math.PI / 2);
        const yOff = minGroundY - foundationExtra;

        const roofKey = b.roofStyle === 'terracotta' ? 'terracotta' : b.roofStyle === 'gabled' ? 'gabled' : 'flat';
        const groups = geo.groups ?? [];
        if (groups.length >= 2) {
          for (const g of groups) {
            const target = g.materialIndex === 0 ? getBatch(roofBatches, roofKey) : getBatch(wallBatches, b.material);
            appendGeometryToBatch(geo, cx, yOff, cz, target, g.start, g.count);
          }
        } else {
          appendGeometryToBatch(geo, cx, yOff, cz, getBatch(wallBatches, b.material));
        }
        geo.dispose();
      } catch {
        // Skip malformed self-intersecting OSM polygon
      }
    }

    for (const [matKind, batch] of wallBatches.entries()) {
      const merged = finalizeBatchGeometry(THREE, batch);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, this.getFacadeMaterial(matKind));
      // Distant city blocks don't need dynamic sun shadow casting; they receive shadows cheaply
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      root.add(mesh);
    }
    for (const [roofKey, batch] of roofBatches.entries()) {
      const merged = finalizeBatchGeometry(THREE, batch);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, roofMaterials[roofKey] ?? roofMaterials.flat);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      root.add(mesh);
    }

    // 2. Batched Terrain-Conforming 1:1 OSM Roads (merges 140+ roads into <= 3 draw calls!)
    this.buildRoads(root, payload.roads, terrainMath);

    // 3. 1:1 OSM Forest Polygons & Water Bodies
    this.buildAreas(root, payload.areas, terrainMath, payload.originLat, waterMaterialOverride);

    // 4. Optional EOX Sentinel-2 Cloudless Satellite Drape Plane over the 500m sector
    if (payload.satelliteTileUrl && typeof window !== 'undefined') {
      this.drapeSatelliteOverlay(root, payload.satelliteTileUrl, terrainMath);
    }

    return root;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private buildRoads(root: any, roads: readonly RealWorldRoadPolyline[], terrainMath: UWorldTerrainMath): void {
    const THREE = this.THREE;
    const makeRoadMat = (prefix: string, fallbackHex: number, rough: number) => {
      const map = getCachedPbrTexture(THREE, `/textures/pbr/${prefix}_diff.jpg`, { isColor: true, anisotropy: 4 });
      if (!map) {
        return new THREE.MeshStandardMaterial({ color: fallbackHex, roughness: rough, metalness: 0.02 });
      }
      const nor = getCachedPbrTexture(THREE, `/textures/pbr/${prefix}_nor.jpg`, { isColor: false, anisotropy: 4 });
      const rgh = getCachedPbrTexture(THREE, `/textures/pbr/${prefix}_rough.jpg`, { isColor: false, anisotropy: 4 });
      return new THREE.MeshStandardMaterial({
        map,
        normalMap: nor ?? undefined,
        roughnessMap: rgh ?? undefined,
        roughness: rough,
        metalness: 0.02,
      });
    };

    const mats = {
      asphalt: makeRoadMat('aerial_asphalt_01', 0x303438, 0.88),
      gravel: makeRoadMat('gravel', 0x6b6254, 0.94),
      dirt: makeRoadMat('brown_mud_02', 0x5c4d3b, 0.96),
    };

    const buckets: Record<'asphalt' | 'gravel' | 'dirt', { pos: number[]; uvs: number[]; idx: number[] }> = {
      asphalt: { pos: [], uvs: [], idx: [] },
      gravel: { pos: [], uvs: [], idx: [] },
      dirt: { pos: [], uvs: [], idx: [] },
    };

    for (const r of roads) {
      if (r.points.length < 2) continue;
      const key: 'asphalt' | 'gravel' | 'dirt' =
        r.surface === 'asphalt' ? 'asphalt' : r.surface === 'gravel' ? 'gravel' : 'dirt';
      const bucket = buckets[key];
      const halfW = r.widthM * 0.5;
      const baseVertex = bucket.pos.length / 3;
      let distAcc = 0;

      for (let i = 0; i < r.points.length; i++) {
        const cur = r.points[i];
        const prev = r.points[Math.max(0, i - 1)];
        const next = r.points[Math.min(r.points.length - 1, i + 1)];
        if (i > 0) {
          distAcc += Math.hypot(cur.x - prev.x, cur.z - prev.z);
        }
        const dx = next.x - prev.x;
        const dz = next.z - prev.z;
        const len = Math.hypot(dx, dz) || 1;
        const perpX = -dz / len;
        const perpZ = dx / len;

        const lx = cur.x + perpX * halfW;
        const lz = cur.z + perpZ * halfW;
        const rx = cur.x - perpX * halfW;
        const rz = cur.z - perpZ * halfW;

        bucket.pos.push(lx, terrainMath.getHeight(lx, lz) + 0.09, lz);
        bucket.pos.push(rx, terrainMath.getHeight(rx, rz) + 0.09, rz);
        const vCoord = distAcc * 0.16;
        bucket.uvs.push(0, vCoord, r.widthM * 0.18, vCoord);

        if (i < r.points.length - 1) {
          const base = baseVertex + i * 2;
          bucket.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }
      }
    }

    for (const key of ['asphalt', 'gravel', 'dirt'] as const) {
      const b = buckets[key];
      if (b.idx.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
      geo.setIndex(b.idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mats[key]);
      mesh.receiveShadow = true;
      root.add(mesh);
    }
  }

  private buildAreas(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    root: any,
    areas: readonly RealWorldPolygonArea[],
    terrainMath: UWorldTerrainMath,
    originLat: number,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    waterMaterialOverride?: any,
  ): void {
    const THREE = this.THREE;
    const isNordic = originLat > 55;
    const treePositions: Array<{ x: number; y: number; z: number; scale: number }> = [];

    const waterMat = waterMaterialOverride ?? new THREE.MeshStandardMaterial({
      color: 0x1d4e6b,
      roughness: 0.14,
      metalness: 0.35,
      transparent: true,
      opacity: 0.88,
    });

    for (const area of areas) {
      if (area.polygon.length < 3) continue;
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
      for (const p of area.polygon) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }

      if (area.kind === 'water') {
        const shape = new THREE.Shape();
        const cx = (minX + maxX) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        area.polygon.forEach((pt, idx) => {
          if (idx === 0) shape.moveTo(pt.x - cx, -(pt.z - cz));
          else shape.lineTo(pt.x - cx, -(pt.z - cz));
        });
        shape.closePath();
        const geo = new THREE.ShapeGeometry(shape);
        geo.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geo, waterMat);
        mesh.position.set(cx, terrainMath.getHeight(cx, cz) + 0.06, cz);
        mesh.userData = { ...(mesh.userData ?? {}), isWater: true };
        root.add(mesh);
      } else if (area.kind === 'forest' && treePositions.length < 220) {
        const step = 18;
        for (let x = minX; x <= maxX && treePositions.length < 220; x += step) {
          for (let z = minZ; z <= maxZ && treePositions.length < 220; z += step) {
            if (Math.abs(x) < 25 && z < 26 && z > -830) continue;
            const jx = x + Math.sin(x * 12.9898 + z * 78.233) * 3.0;
            const jz = z + Math.cos(x * 39.346 + z * 11.135) * 3.0;
            if (pointInPolygon(jx, jz, area.polygon)) {
              treePositions.push({
                x: jx,
                y: terrainMath.getHeight(jx, jz),
                z: jz,
                scale: 0.8 + Math.abs(Math.sin(jx + jz)) * 0.65,
              });
            }
          }
        }
      }
    }

    if (treePositions.length > 0) {
      const { trunkGeo, canopyGeo } = buildRealisticTreeGeometries(THREE, isNordic);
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
      const leafTex = createBotanicalFoliageTexture(THREE, isNordic ? 'pine' : 'broadleaf');
      const trunks = new THREE.InstancedMesh(
        trunkGeo,
        new THREE.MeshStandardMaterial({
          color: barkMap ? 0xc8beb0 : 0x453224,
          map: barkMap ?? undefined,
          normalMap: barkNor ?? undefined,
          roughness: 0.94,
        }),
        treePositions.length,
      );
      const crowns = new THREE.InstancedMesh(
        canopyGeo,
        new THREE.MeshStandardMaterial({
          map: leafTex ?? undefined,
          alphaTest: 0.42,
          side: THREE.DoubleSide,
          roughness: 0.88,
        }),
        treePositions.length,
      );
      const dummy = new THREE.Object3D();
      const tint = new THREE.Color();
      treePositions.forEach((tp, idx) => {
        dummy.position.set(tp.x, tp.y - 0.16, tp.z);
        dummy.scale.set(tp.scale, tp.scale * (0.9 + (idx % 5) * 0.06), tp.scale);
        dummy.rotation.set(0, idx * 1.1, 0);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);
        crowns.setMatrixAt(idx, dummy.matrix);
        const shade = 0.78 + ((idx * 37) % 100) * 0.0032;
        tint.setRGB(shade, shade * 0.96, shade * 0.88);
        crowns.setColorAt(idx, tint);
      });
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
      root.add(trunks, crowns);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private drapeSatelliteOverlay(root: any, tileUrl: string, terrainMath: UWorldTerrainMath): void {
    const THREE = this.THREE;
    const loader = new THREE.TextureLoader();
    loader.load(
      tileUrl,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (tex: any) => {
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        const geo = new THREE.PlaneGeometry(920, 920, 48, 48);
        geo.rotateX(-Math.PI / 2);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const z = pos.getZ(i);
          pos.setY(i, terrainMath.getHeight(x, z) + 0.04);
        }
        geo.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.94,
          metalness: 0.02,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.receiveShadow = true;
        root.add(mesh);
      },
      undefined,
      () => {
        // Gracefully ignore if offline
      },
    );
  }
}
