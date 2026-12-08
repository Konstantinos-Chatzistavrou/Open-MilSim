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
      // Base wall color & realistic weathered plaster/brick/concrete/timber texture
      const baseColors: Record<RealWorldBuildingFootprint['material'], string> = {
        stucco: '#cdc5b4',
        concrete: '#8a8e91',
        brick: '#8c5342',
        wood: '#6b4c35',
        metal: '#5c6670',
      };
      ctx.fillStyle = baseColors[materialKind];
      ctx.fillRect(0, 0, 256, 256);

      // Subtle weathering / masonry streaks
      for (let i = 0; i < 420; i++) {
        const x = (i * 53) % 256;
        const y = (i * 97) % 256;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
        ctx.fillRect(x, y, 10, 4);
      }

      // Ground floor plinth / foundation band
      ctx.fillStyle = 'rgba(30,32,35,0.28)';
      ctx.fillRect(0, 226, 256, 30);

      // Realistic recessed tactical windows (2 rows x 4 columns)
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) {
          const wx = 18 + col * 60;
          const wy = 24 + row * 102;
          // Recessed frame shadow
          ctx.fillStyle = '#25292e';
          ctx.fillRect(wx - 3, wy - 3, 32, 46);
          // Dark reflective glass
          ctx.fillStyle = '#18222c';
          ctx.fillRect(wx, wy, 26, 40);
          // Sky reflection diagonal glint
          ctx.fillStyle = 'rgba(180,210,235,0.18)';
          ctx.fillRect(wx + 2, wy + 2, 10, 16);
          // Window sill
          ctx.fillStyle = '#d4cec2';
          ctx.fillRect(wx - 4, wy + 40, 34, 4);
        }
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(0.14, 0.16);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;

    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: materialKind === 'metal' ? 0.55 : 0.88,
      metalness: materialKind === 'metal' ? 0.45 : 0.04,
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

    // 1. Extruded 1:1 OSM Buildings
    const roofTerracottaMat = new THREE.MeshStandardMaterial({ color: 0x8b4632, roughness: 0.86, metalness: 0.04 });
    const roofSlateMat = new THREE.MeshStandardMaterial({ color: 0x3b424a, roughness: 0.8, metalness: 0.12 });
    const roofFlatMat = this.pbrFactory.createMaterial('concrete_pad', { color: 0x6b7075, repeatX: 2, repeatY: 2 });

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
    const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x303438, roughness: 0.9, metalness: 0.04 });
    const gravelMat = new THREE.MeshStandardMaterial({ color: 0x6b6254, roughness: 0.96, metalness: 0.02 });
    const dirtMat = new THREE.MeshStandardMaterial({ color: 0x5c4d3b, roughness: 0.98, metalness: 0.01 });

    for (const r of roads) {
      if (r.points.length < 2) continue;
      const mat = r.surface === 'asphalt' ? asphaltMat : r.surface === 'gravel' ? gravelMat : dirtMat;
      const halfW = r.widthM * 0.5;
      const positions: number[] = [];
      const indices: number[] = [];

      for (let i = 0; i < r.points.length; i++) {
        const cur = r.points[i];
        const prev = r.points[Math.max(0, i - 1)];
        const next = r.points[Math.min(r.points.length - 1, i + 1)];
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

        if (i < r.points.length - 1) {
          const base = i * 2;
          indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }
      }

      if (indices.length > 0) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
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
      const trunks = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.22, 0.36, 4.4, 6),
        new THREE.MeshStandardMaterial({ color: 0x453224, roughness: 0.96 }),
        treePositions.length,
      );
      const crowns = new THREE.InstancedMesh(
        new THREE.ConeGeometry(isNordic ? 1.85 : 2.25, isNordic ? 7.6 : 6.4, 7),
        new THREE.MeshStandardMaterial({ color: isNordic ? 0x223832 : 0x2c4728, roughness: 0.92 }),
        treePositions.length,
      );
      const dummy = new THREE.Object3D();
      treePositions.forEach((tp, idx) => {
        dummy.position.set(tp.x, tp.y + 2.2 * tp.scale, tp.z);
        dummy.scale.set(tp.scale, tp.scale, tp.scale);
        dummy.rotation.set(0, idx * 1.1, 0);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(tp.x, tp.y + 5.6 * tp.scale, tp.z);
        dummy.updateMatrix();
        crowns.setMatrixAt(idx, dummy.matrix);
      });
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
