// ============================================================================
// LAYER 3A: RealWorldMapBuilder (Photorealistic 1:1 OSM + DEM + Sentinel-2 3D)
// Renders real-world OpenStreetMap buildings (extruded with architectural PBR
// window facades & pitched roofs), terrain-conforming roads, forest polygons,
// water bodies, and EOX Sentinel-2 Cloudless satellite orthophoto drapes.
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
      // Base wall color & realistic weathered Mediterranean masonry/concrete/brick palette
      const baseColors: Record<RealWorldBuildingFootprint['material'], string> = {
        stucco: '#9a8e7a',
        concrete: '#6c7072',
        brick: '#724436',
        wood: '#563e2c',
        metal: '#485058',
      };
      ctx.fillStyle = baseColors[materialKind];
      ctx.fillRect(0, 0, 256, 256);

      // Subtle weathering / masonry streaks & grime
      for (let i = 0; i < 640; i++) {
        const x = (i * 53) % 256;
        const y = (i * 97) % 256;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(18,16,14,0.11)' : 'rgba(220,210,195,0.06)';
        ctx.fillRect(x, y, 12, 4);
      }

      // Roofline eave shadow AO band + ground plinth damp AO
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

      // Realistic deeply recessed tactical windows with lintels & shutters (2 rows x 4 columns)
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) {
          const wx = 18 + col * 60;
          const wy = 28 + row * 98;
          // Recessed lintel & deep shadow
          ctx.fillStyle = '#191c20';
          ctx.fillRect(wx - 4, wy - 4, 34, 48);
          // Dark reflective glass interior
          ctx.fillStyle = '#0e151c';
          ctx.fillRect(wx, wy, 26, 40);
          // Subtle sky reflection glint + mullion bar
          ctx.fillStyle = 'rgba(155,180,200,0.14)';
          ctx.fillRect(wx + 2, wy + 2, 10, 14);
          ctx.fillStyle = '#25292e';
          ctx.fillRect(wx + 12, wy, 2, 40);
          ctx.fillRect(wx, wy + 18, 26, 2);
          // Weathered stone sill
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

    let normalMap = undefined;
    if (typeof window !== 'undefined' && THREE.TextureLoader) {
      const loader = new THREE.TextureLoader();
      normalMap = loader.load('/textures/pbr/plastered_wall_02_nor.jpg');
      normalMap.wrapS = THREE.RepeatWrapping;
      normalMap.wrapT = THREE.RepeatWrapping;
      normalMap.repeat.set(0.28, 0.32);
    }

    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      normalMap,
      normalScale: normalMap ? new THREE.Vector2(0.85, 0.85) : undefined,
      color: materialKind === 'stucco' ? 0xb5aa98 : 0xc8c2b8,
      roughness: materialKind === 'metal' ? 0.50 : 0.92,
      metalness: materialKind === 'metal' ? 0.48 : 0.02,
    });
    this.facadeMaterials.set(materialKind, mat);
    return mat;
  }

  /**
   * Builds a single Three.js Group containing all 1:1 OSM buildings, roads,
   * forest trees, water surfaces, and Sentinel-2 satellite terrain overlay.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public buildGroup(payload: RealWorldMapPayload, terrainMath: UWorldTerrainMath): any {
    const THREE = this.THREE;
    const root = new THREE.Group();
    root.name = `osm_realworld_${payload.sectorId}`;

    // 1. Extruded 1:1 OSM Buildings (aged terracotta, slate & weathered concrete roofs)
    const roofTerracottaMat = new THREE.MeshStandardMaterial({ color: 0x6b3526, roughness: 0.90, metalness: 0.03 });
    const roofSlateMat = new THREE.MeshStandardMaterial({ color: 0x2d333a, roughness: 0.84, metalness: 0.12 });
    const roofFlatMat = this.pbrFactory.createMaterial('concrete_pad', { color: 0x55595d, repeatX: 2, repeatY: 2 });

    for (const b of payload.buildings) {
      if (b.polygon.length < 3) continue;
      // Compute ground elevation under building footprint (lowest vertex so foundations never float on hillsides!)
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

      // Build local shape centered at (cx, cz) — note Shape uses (x, -z) before rotateX(-PI/2)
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
        // Extrude goes along +Z; rotate -PI/2 around X so extrusion rises along +Y
        geo.rotateX(-Math.PI / 2);

        const wallMat = this.getFacadeMaterial(b.material);
        const roofMat =
          b.roofStyle === 'terracotta' ? roofTerracottaMat : b.roofStyle === 'gabled' ? roofSlateMat : roofFlatMat;

        const mesh = new THREE.Mesh(geo, [roofMat, wallMat]);
        mesh.position.set(cx, minGroundY - foundationExtra, cz);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        root.add(mesh);
      } catch {
        // Skip malformed self-intersecting OSM polygon
      }
    }

    // 2. Terrain-Conforming 1:1 OSM Roads
    this.buildRoads(root, payload.roads, terrainMath);

    // 3. 1:1 OSM Forest Polygons & Water Bodies
    this.buildAreas(root, payload.areas, terrainMath, payload.originLat);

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
      if (typeof window === 'undefined' || !THREE.TextureLoader) {
        return new THREE.MeshStandardMaterial({ color: fallbackHex, roughness: rough, metalness: 0.02 });
      }
      const loader = new THREE.TextureLoader();
      const map = loader.load(`/textures/pbr/${prefix}_diff.jpg`);
      const nor = loader.load(`/textures/pbr/${prefix}_nor.jpg`);
      const rgh = loader.load(`/textures/pbr/${prefix}_rough.jpg`);
      for (const t of [map, nor, rgh]) {
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 4;
      }
      if (THREE.SRGBColorSpace !== undefined) map.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({
        map,
        normalMap: nor,
        roughnessMap: rgh,
        roughness: rough,
        metalness: 0.02,
      });
    };
    const asphaltMat = makeRoadMat('aerial_asphalt_01', 0x303438, 0.88);
    const gravelMat = makeRoadMat('gravel', 0x6b6254, 0.94);
    const dirtMat = makeRoadMat('brown_mud_02', 0x5c4d3b, 0.96);

    for (const r of roads) {
      if (r.points.length < 2) continue;
      const mat = r.surface === 'asphalt' ? asphaltMat : r.surface === 'gravel' ? gravelMat : dirtMat;
      const halfW = r.widthM * 0.5;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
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

        positions.push(lx, terrainMath.getHeight(lx, lz) + 0.09, lz);
        positions.push(rx, terrainMath.getHeight(rx, rz) + 0.09, rz);
        const vCoord = distAcc * 0.16;
        uvs.push(0, vCoord, r.widthM * 0.18, vCoord);

        if (i < r.points.length - 1) {
          const base = i * 2;
          indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }
      }

      if (indices.length > 0) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, mat);
        mesh.receiveShadow = true;
        root.add(mesh);
      }
    }
  }

  private buildAreas(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    root: any,
    areas: readonly RealWorldPolygonArea[],
    terrainMath: UWorldTerrainMath,
    originLat: number,
  ): void {
    const THREE = this.THREE;
    const isNordic = originLat > 55;
    const treePositions: Array<{ x: number; y: number; z: number; scale: number }> = [];

    const waterMat = new THREE.MeshStandardMaterial({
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
        root.add(mesh);
      } else if (area.kind === 'forest' && treePositions.length < 360) {
        const step = 14;
        for (let x = minX; x <= maxX && treePositions.length < 360; x += step) {
          for (let z = minZ; z <= maxZ && treePositions.length < 360; z += step) {
            // Keep firing range corridor clear of trees
            if (Math.abs(x) < 25 && z < 26 && z > -830) continue;
            const jx = x + (Math.sin(x * 12.9898 + z * 78.233) * 0.5) * 6;
            const jz = z + (Math.cos(x * 39.346 + z * 11.135) * 0.5) * 6;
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
      let barkMap = undefined;
      let barkNor = undefined;
      if (typeof window !== 'undefined' && THREE.TextureLoader) {
        const loader = new THREE.TextureLoader();
        barkMap = loader.load('/textures/pbr/bark_brown_01_diff.jpg');
        barkNor = loader.load('/textures/pbr/bark_brown_01_nor.jpg');
        for (const t of [barkMap, barkNor]) {
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(2, 4);
        }
        if (THREE.SRGBColorSpace !== undefined) barkMap.colorSpace = THREE.SRGBColorSpace;
      }
      const leafTex = createBotanicalFoliageTexture(THREE, isNordic ? 'pine' : 'broadleaf');
      const trunks = new THREE.InstancedMesh(
        trunkGeo,
        new THREE.MeshStandardMaterial({
          color: barkMap ? 0xc8beb0 : 0x453224,
          map: barkMap,
          normalMap: barkNor,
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
        const geo = new THREE.PlaneGeometry(920, 920, 64, 64);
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
          opacity: 0.42, // Blends real Sentinel-2 orthophoto colors cleanly over PBR terrain & firing lane!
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
