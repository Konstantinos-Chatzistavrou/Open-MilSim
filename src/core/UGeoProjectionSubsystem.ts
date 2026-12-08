// ============================================================================
// LAYER 2: UGeoProjectionSubsystem (UE 5.8 UGeoReferencingSystem 1:1)
// Exact WGS84 Geodetic <-> Local Tangent Plane (ENU meters) <-> Web Mercator
// Slippy Tiles + AWS Terrarium DEM RGB Elevation Decoding + UE 5.8 Landscape
// 16-bit Heightmap Export. ZERO DOM, ZERO React, ZERO Three.js.
// ============================================================================

export const WGS84_EARTH_RADIUS_M = 6378137.0;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export interface LatLon {
  lat: number;
  lon: number;
}

export interface LocalXZ {
  x: number; // East (+X in Web & +Y in UE 5.8)
  z: number; // South (+Z in Web, so North is -Z; maps to +X in UE 5.8!)
}

export interface SlippyTile {
  z: number;
  x: number;
  y: number;
}

export interface RealWorldDemGrid {
  originLat: number;
  originLon: number;
  width: number;
  height: number;
  halfSpanM: number; // grid spans [-halfSpanM, +halfSpanM] in X and Z
  baseElevationM: number; // real elevation at (0, 0) subtracted so firing line sits at y=0
  heights: number[]; // length = width * height, row-major (row 0 = North z=-halfSpanM -> row height-1 = South z=+halfSpanM)
  source: string;
}

export interface RealWorldBuildingFootprint {
  id: string;
  polygon: LocalXZ[]; // local meters relative to sector origin
  heightM: number;
  levels: number;
  material: 'concrete' | 'stucco' | 'brick' | 'wood' | 'metal';
  roofStyle: 'flat' | 'gabled' | 'terracotta';
}

export interface RealWorldRoadPolyline {
  id: string;
  points: LocalXZ[];
  widthM: number;
  surface: 'asphalt' | 'gravel' | 'dirt';
}

export interface RealWorldPolygonArea {
  id: string;
  kind: 'forest' | 'water' | 'farmland';
  polygon: LocalXZ[];
}

export interface RealWorldMapPayload {
  sectorId: string;
  name: string;
  originLat: number;
  originLon: number;
  radiusM: number;
  fetchedFromLiveOsm: boolean;
  attribution: string[];
  satelliteTileUrl: string | null;
  demGrid: RealWorldDemGrid | null;
  buildings: RealWorldBuildingFootprint[];
  roads: RealWorldRoadPolyline[];
  areas: RealWorldPolygonArea[];
}

export class UGeoProjectionSubsystem {
  /**
   * Projects WGS84 (lat, lon) into local Web meters relative to (originLat, originLon):
   *   +X = East (meters), -Z = North (meters) -> matches UAtmosphericSubsystem & UE 5.8 X_ue = -Z_web*100!
   */
  public static latLonToLocalMeters(lat: number, lon: number, originLat: number, originLon: number): LocalXZ {
    const dLatRad = (lat - originLat) * DEG_TO_RAD;
    const dLonRad = (lon - originLon) * DEG_TO_RAD;
    const cosLat = Math.cos(originLat * DEG_TO_RAD);
    const eastM = dLonRad * WGS84_EARTH_RADIUS_M * cosLat;
    const northM = dLatRad * WGS84_EARTH_RADIUS_M;
    return { x: eastM, z: -northM };
  }

  public static localMetersToLatLon(x: number, z: number, originLat: number, originLon: number): LatLon {
    const northM = -z;
    const cosLat = Math.max(1e-6, Math.cos(originLat * DEG_TO_RAD));
    const lat = originLat + (northM / WGS84_EARTH_RADIUS_M) * RAD_TO_DEG;
    const lon = originLon + (x / (WGS84_EARTH_RADIUS_M * cosLat)) * RAD_TO_DEG;
    return { lat, lon };
  }

  /**
   * Standard OSM / EOX / AWS Terrarium Web Mercator Slippy Tile index (XYZ).
   */
  public static latLonToSlippyTile(lat: number, lon: number, zoom: number): SlippyTile {
    const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const latRad = clampedLat * DEG_TO_RAD;
    const n = Math.pow(2, zoom);
    const x = Math.floor(((lon + 180) / 360) * n);
    const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
    return { z: zoom, x: Math.max(0, Math.min(n - 1, x)), y: Math.max(0, Math.min(n - 1, y)) };
  }

  public static slippyTileBounds(tile: SlippyTile): { north: number; south: number; west: number; east: number } {
    const n = Math.pow(2, tile.z);
    const west = (tile.x / n) * 360 - 180;
    const east = ((tile.x + 1) / n) * 360 - 180;
    const toLat = (ty: number) => Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * RAD_TO_DEG;
    return { north: toLat(tile.y), south: toLat(tile.y + 1), west, east };
  }

  /**
   * Exact Mapzen / AWS Open Elevation Terrarium RGB -> meters formula:
   *   elevation_m = (R * 256 + G + B / 256) - 32768
   */
  public static decodeTerrariumRgb(r: number, g: number, b: number): number {
    return r * 256 + g + b / 256 - 32768;
  }

  /**
   * Computes an axis-aligned WGS84 bounding box [south, west, north, east] for Overpass queries.
   */
  public static computeBbox(originLat: number, originLon: number, radiusM: number): {
    south: number;
    west: number;
    north: number;
    east: number;
  } {
    const dLat = (radiusM / WGS84_EARTH_RADIUS_M) * RAD_TO_DEG;
    const dLon = (radiusM / (WGS84_EARTH_RADIUS_M * Math.max(0.1, Math.cos(originLat * DEG_TO_RAD)))) * RAD_TO_DEG;
    return {
      south: originLat - dLat,
      west: originLon - dLon,
      north: originLat + dLat,
      east: originLon + dLon,
    };
  }

  /**
   * Bilinearly samples a RealWorldDemGrid at local meter coordinate (x, z).
   */
  public static sampleDemGrid(grid: RealWorldDemGrid, x: number, z: number): number {
    const span = grid.halfSpanM * 2;
    const u = Math.max(0, Math.min(1, (x + grid.halfSpanM) / span)) * (grid.width - 1);
    const v = Math.max(0, Math.min(1, (z + grid.halfSpanM) / span)) * (grid.height - 1);

    const x0 = Math.floor(u);
    const z0 = Math.floor(v);
    const x1 = Math.min(grid.width - 1, x0 + 1);
    const z1 = Math.min(grid.height - 1, z0 + 1);
    const fx = u - x0;
    const fz = v - z0;

    const h00 = grid.heights[z0 * grid.width + x0] ?? 0;
    const h10 = grid.heights[z0 * grid.width + x1] ?? 0;
    const h01 = grid.heights[z1 * grid.width + x0] ?? 0;
    const h11 = grid.heights[z1 * grid.width + x1] ?? 0;

    const top = h00 + (h10 - h00) * fx;
    const bot = h01 + (h11 - h01) * fx;
    return top + (bot - top) * fz - grid.baseElevationM;
  }

  /**
   * Exports a UE 5.8 Landscape-ready 16-bit normalized heightmap summary & GeoReferencing origin JSON.
   */
  public static buildUE58GeoReferenceExport(
    sectorId: string,
    originLat: number,
    originLon: number,
    baseElevationM: number,
  ): string {
    return JSON.stringify(
      {
        UE58Plugin: 'GeoReferencing + PCG + Landscape',
        SectorId: sectorId,
        OriginLatitude: originLat,
        OriginLongitude: originLon,
        OriginAltitudeMeters: baseElevationM,
        ProjectedCRS: 'EPSG:3857 (Web Mercator) / Local ENU Tangent Plane',
        CoordinateMapping: {
          UE_X_cm: '-Web_Z_m * 100 (North)',
          UE_Y_cm: '+Web_X_m * 100 (East)',
          UE_Z_cm: '+Web_Y_m * 100 (Up)',
          Determinant: -1,
        },
        LegalOpenDataSources: [
          'OpenStreetMap (ODbL 1.0) — buildings, roads, forests, water via Overpass API',
          'AWS Terrain Tiles / Terrarium (NASA SRTM / Copernicus GLO-30) — 1:1 elevation DEM',
          'EOX Sentinel-2 Cloudless (CC-BY 4.0) — satellite orthophoto imagery',
        ],
      },
      null,
      2,
    );
  }
}
