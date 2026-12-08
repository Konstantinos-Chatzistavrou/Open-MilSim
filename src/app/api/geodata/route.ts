import { NextRequest, NextResponse } from 'next/server';
import {
  UGeoProjectionSubsystem,
  type LocalXZ,
  type RealWorldBuildingFootprint,
  type RealWorldDemGrid,
  type RealWorldMapPayload,
  type RealWorldPolygonArea,
  type RealWorldRoadPolyline,
} from '@/core/UGeoProjectionSubsystem';

export const runtime = 'nodejs';

const CACHE = new Map<string, { expiresAt: number; payload: RealWorldMapPayload }>();
const CACHE_TTL_MS = 1000 * 60 * 30;

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
}

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches a 1:1 real-world Copernicus GLO-30/90 elevation grid via Open-Meteo Elevation API
 * (CC-BY 4.0 free open data, no API key). Grid is 10x10 (100 points) covering [-halfSpanM, +halfSpanM].
 */
async function fetchRealWorldDemGrid(
  originLat: number,
  originLon: number,
  halfSpanM: number,
): Promise<RealWorldDemGrid | null> {
  const size = 10; // 100 points — fits cleanly in a single Open-Meteo elevation batch request
  const lats: string[] = [];
  const lons: string[] = [];

  for (let row = 0; row < size; row++) {
    const z = -halfSpanM + (row / (size - 1)) * (halfSpanM * 2);
    for (let col = 0; col < size; col++) {
      const x = -halfSpanM + (col / (size - 1)) * (halfSpanM * 2);
      const ll = UGeoProjectionSubsystem.localMetersToLatLon(x, z, originLat, originLon);
      lats.push(ll.lat.toFixed(5));
      lons.push(ll.lon.toFixed(5));
    }
  }

  try {
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats.join(',')}&longitude=${lons.join(',')}`;
    const res = await fetchWithTimeout(url, { method: 'GET' }, 4500);
    if (!res.ok) return null;
    const data = (await res.json()) as { elevation?: number[] };
    if (!Array.isArray(data.elevation) || data.elevation.length !== size * size) return null;

    const centerIdx = Math.floor(size / 2) * size + Math.floor(size / 2);
    const baseElevationM = Number.isFinite(data.elevation[centerIdx]) ? data.elevation[centerIdx] : 0;

    return {
      originLat,
      originLon,
      width: size,
      height: size,
      halfSpanM,
      baseElevationM,
      heights: data.elevation.map((h) => (Number.isFinite(h) ? h : baseElevationM)),
      source: 'Copernicus GLO-30/90 DEM via Open-Meteo (CC-BY 4.0)',
    };
  } catch {
    return null;
  }
}

async function fetchLiveOsmFeatures(
  originLat: number,
  originLon: number,
  radiusM: number,
): Promise<{
  buildings: RealWorldBuildingFootprint[];
  roads: RealWorldRoadPolyline[];
  areas: RealWorldPolygonArea[];
} | null> {
  const bbox = UGeoProjectionSubsystem.computeBbox(originLat, originLon, Math.min(600, radiusM));
  const bStr = `${bbox.south.toFixed(5)},${bbox.west.toFixed(5)},${bbox.north.toFixed(5)},${bbox.east.toFixed(5)}`;

  const query = `[out:json][timeout:10];
(
  way["building"](${bStr});
  way["highway"~"^(primary|secondary|tertiary|unclassified|residential|service|track)$"](${bStr});
  way["natural"~"^(wood|water)$"](${bStr});
  way["landuse"~"^(forest|orchard)$"](${bStr});
);
(._;>;);
out body;`;

  let elements: OverpassElement[] | null = null;

  // 1. Primary: Official OpenStreetMap v0.6 Map JSON API (fast, reliable, keyless ODbL 1.0)
  // Bounding box for 480m radius is ~0.009 x 0.011 deg, well below the 0.25 deg API cap.
  try {
    const osmMapUrl = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${bbox.west.toFixed(5)},${bbox.south.toFixed(5)},${bbox.east.toFixed(5)},${bbox.north.toFixed(5)}`;
    const osmRes = await fetchWithTimeout(
      osmMapUrl,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Open-MilSim/1.0 (https://github.com/Konstantinos-Chatzistavrou/Open-MilSim)',
        },
      },
      7500,
    );
    if (osmRes.ok) {
      const json = (await osmRes.json()) as { elements?: OverpassElement[] };
      if (Array.isArray(json.elements) && json.elements.length > 0) {
        elements = json.elements;
      }
    }
  } catch {
    // Fall through to Overpass API mirrors
  }

  // 2. Fallback: Public Overpass API mirrors
  if (!elements) {
    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const res = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/x-www-form-urlencoded',
              'User-Agent': 'Open-MilSim/1.0 (https://github.com/Konstantinos-Chatzistavrou/Open-MilSim)',
            },
            body: `data=${encodeURIComponent(query)}`,
          },
          8000,
        );
        if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
          const json = (await res.json()) as { elements?: OverpassElement[] };
          if (Array.isArray(json.elements)) {
            elements = json.elements;
            break;
          }
        }
      } catch {
        // Try next Overpass mirror
      }
    }
  }

  if (!elements) return null;

  const nodes = new Map<number, LocalXZ>();
  for (const el of elements) {
    if (el.type === 'node' && el.lat !== undefined && el.lon !== undefined) {
      nodes.set(el.id, UGeoProjectionSubsystem.latLonToLocalMeters(el.lat, el.lon, originLat, originLon));
    }
  }

  const buildings: RealWorldBuildingFootprint[] = [];
  const roads: RealWorldRoadPolyline[] = [];
  const areas: RealWorldPolygonArea[] = [];

  for (const el of elements) {
    if (el.type !== 'way' || !el.nodes || !el.tags) continue;
    const pts: LocalXZ[] = [];
    for (const nid of el.nodes) {
      const p = nodes.get(nid);
      if (p) pts.push(p);
    }
    if (pts.length < 2) continue;

    if (el.tags.building && pts.length >= 4 && buildings.length < 220) {
      const parsedLevels = parseFloat(el.tags['building:levels'] ?? '');
      const parsedHeight = parseFloat((el.tags.height ?? '').replace(/[^\d.]/g, ''));
      const levels = Number.isFinite(parsedLevels) && parsedLevels > 0 ? Math.min(12, Math.round(parsedLevels)) : 1 + (el.id % 2);
      const heightM =
        Number.isFinite(parsedHeight) && parsedHeight >= 2.4
          ? Math.min(42, parsedHeight)
          : levels * 3.35;

      const matTag = (el.tags['building:material'] ?? '').toLowerCase();
      const material: RealWorldBuildingFootprint['material'] = matTag.includes('wood')
        ? 'wood'
        : matTag.includes('brick')
          ? 'brick'
          : matTag.includes('metal')
            ? 'metal'
            : matTag.includes('concrete')
              ? 'concrete'
              : originLat > 55
                ? 'wood'
                : 'stucco';

      const roofTag = (el.tags['roof:shape'] ?? '').toLowerCase();
      const roofStyle: RealWorldBuildingFootprint['roofStyle'] =
        roofTag === 'flat'
          ? 'flat'
          : originLat < 43
            ? 'terracotta'
            : 'gabled';

      // Exclude buildings sitting directly inside the immediate firing pad / downrange corridor so targets stay unobstructed
      const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
      const cz = pts.reduce((a, p) => a + p.z, 0) / pts.length;
      if (Math.abs(cx) < 22 && cz < 24 && cz > -320) continue;

      buildings.push({
        id: `osm_b_${el.id}`,
        polygon: pts.slice(0, -1),
        heightM,
        levels,
        material,
        roofStyle,
      });
    } else if (el.tags.highway && roads.length < 140) {
      const hw = el.tags.highway;
      const surfTag = (el.tags.surface ?? '').toLowerCase();
      const surface: RealWorldRoadPolyline['surface'] =
        surfTag.includes('gravel') || hw === 'track'
          ? 'gravel'
          : surfTag.includes('dirt') || surfTag.includes('unpaved')
            ? 'dirt'
            : 'asphalt';
      const widthM = hw === 'primary' ? 8.5 : hw === 'secondary' ? 7.0 : hw === 'track' ? 3.5 : 5.2;
      roads.push({
        id: `osm_r_${el.id}`,
        points: pts,
        widthM,
        surface,
      });
    } else if ((el.tags.natural === 'wood' || el.tags.landuse === 'forest' || el.tags.landuse === 'orchard') && pts.length >= 4 && areas.length < 60) {
      areas.push({ id: `osm_f_${el.id}`, kind: 'forest', polygon: pts.slice(0, -1) });
    } else if (el.tags.natural === 'water' && pts.length >= 4 && areas.length < 60) {
      areas.push({ id: `osm_w_${el.id}`, kind: 'water', polygon: pts.slice(0, -1) });
    }
  }

  return { buildings, roads, areas };
}

/**
 * Deterministic regional architectural fallback when Overpass is offline/unreachable
 * so every real-world sector still renders authentic architecture without errors.
 */
function buildRegionalFallback(originLat: number, sectorId: string): {
  buildings: RealWorldBuildingFootprint[];
  roads: RealWorldRoadPolyline[];
  areas: RealWorldPolygonArea[];
} {
  const isNordic = originLat > 55 || sectorId === 'boreal_bog';
  const mat: RealWorldBuildingFootprint['material'] = isNordic ? 'wood' : 'stucco';
  const roof: RealWorldBuildingFootprint['roofStyle'] = isNordic ? 'gabled' : 'terracotta';

  const makeBox = (id: string, cx: number, cz: number, w: number, d: number, h: number): RealWorldBuildingFootprint => ({
    id,
    polygon: [
      { x: cx - w / 2, z: cz - d / 2 },
      { x: cx + w / 2, z: cz - d / 2 },
      { x: cx + w / 2, z: cz + d / 2 },
      { x: cx - w / 2, z: cz + d / 2 },
    ],
    heightM: h,
    levels: Math.max(1, Math.round(h / 3.3)),
    material: mat,
    roofStyle: roof,
  });

  const buildings: RealWorldBuildingFootprint[] = [
    makeBox('fb_1', -48, -68, 12, 9, 6.4),
    makeBox('fb_2', -64, -92, 16, 10, 3.8),
    makeBox('fb_3', 52, -110, 14, 11, 7.0),
    makeBox('fb_4', 72, -145, 11, 8, 4.2),
    makeBox('fb_5', -56, -220, 18, 12, 6.8),
    makeBox('fb_6', 60, -265, 15, 10, 5.2),
    makeBox('fb_7', -78, -360, 20, 12, 7.4),
    makeBox('fb_8', 68, -420, 14, 11, 6.2),
  ];

  const roads: RealWorldRoadPolyline[] = [
    {
      id: 'fb_road_east',
      widthM: 6.0,
      surface: isNordic ? 'gravel' : 'asphalt',
      points: [
        { x: 36, z: 30 },
        { x: 38, z: -120 },
        { x: 46, z: -280 },
        { x: 42, z: -480 },
      ],
    },
    {
      id: 'fb_road_west',
      widthM: 4.5,
      surface: 'gravel',
      points: [
        { x: -34, z: 20 },
        { x: -42, z: -150 },
        { x: -50, z: -380 },
      ],
    },
  ];

  const areas: RealWorldPolygonArea[] = [
    {
      id: 'fb_forest_w',
      kind: 'forest',
      polygon: [
        { x: -160, z: -40 },
        { x: -72, z: -40 },
        { x: -72, z: -420 },
        { x: -160, z: -420 },
      ],
    },
    {
      id: 'fb_forest_e',
      kind: 'forest',
      polygon: [
        { x: 76, z: -60 },
        { x: 165, z: -60 },
        { x: 165, z: -440 },
        { x: 76, z: -440 },
      ],
    },
  ];

  return { buildings, roads, areas };
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(req.url);
  const lat = parseFloat(searchParams.get('lat') ?? '39.8936');
  const lon = parseFloat(searchParams.get('lon') ?? '22.1872');
  const radiusM = Math.max(150, Math.min(600, parseFloat(searchParams.get('radius') ?? '480')));
  const sectorId = searchParams.get('sectorId') ?? 'custom_realworld';
  const name = searchParams.get('name') ?? `${lat.toFixed(4)}°, ${lon.toFixed(4)}°`;

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -85 || lat > 85 || lon < -180 || lon > 180) {
    return NextResponse.json({ error: 'Invalid WGS84 lat/lon coordinates' }, { status: 400 });
  }

  const cacheKey = `${lat.toFixed(4)}|${lon.toFixed(4)}|${Math.round(radiusM)}`;
  const cached = CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(cached.payload, {
      headers: { 'Cache-Control': 'public, max-age=1800' },
    });
  }

  const [demGrid, liveOsm] = await Promise.all([
    fetchRealWorldDemGrid(lat, lon, 500),
    fetchLiveOsmFeatures(lat, lon, radiusM),
  ]);

  const tile = UGeoProjectionSubsystem.latLonToSlippyTile(lat, lon, 14);
  const satelliteTileUrl = `/api/satellite?z=${tile.z}&x=${tile.x}&y=${tile.y}`;

  const features = liveOsm && (liveOsm.buildings.length > 0 || liveOsm.roads.length > 0)
    ? liveOsm
    : buildRegionalFallback(lat, sectorId);

  const payload: RealWorldMapPayload = {
    sectorId,
    name,
    originLat: lat,
    originLon: lon,
    radiusM,
    fetchedFromLiveOsm: Boolean(liveOsm),
    attribution: [
      '© OpenStreetMap contributors (ODbL 1.0)',
      'Elevation: Copernicus GLO-30/90 DEM via Open-Meteo (CC-BY 4.0)',
      'Satellite: Sentinel-2 cloudless by EOX IT Services GmbH (CC-BY 4.0)',
    ],
    satelliteTileUrl,
    demGrid,
    buildings: features.buildings,
    roads: features.roads,
    areas: features.areas,
  };

  CACHE.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'public, max-age=1800' },
  });
}
