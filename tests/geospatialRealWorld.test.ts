import { describe, expect, it } from 'vitest';
import {
  buildAllUE58Artifacts,
  SimulationWorld,
  UGeoProjectionSubsystem,
  UWorldTerrainMath,
  type RealWorldDemGrid,
} from '../src/core';
import { DT_Sectors } from '../src/data';

describe('Layer 2: 1:1 Real-World Geospatial Projection, DEM & UE 5.8 GeoReferencing', () => {
  it('round-trips WGS84 <-> local ENU meters with <1mm error and maps North to -Z', () => {
    const originLat = 39.9171;
    const originLon = 25.2363; // Limnos Island, Greece

    // Moving +500m East and +800m North (z = -800)
    const ll = UGeoProjectionSubsystem.localMetersToLatLon(500, -800, originLat, originLon);
    expect(ll.lat).toBeGreaterThan(originLat);
    expect(ll.lon).toBeGreaterThan(originLon);

    const back = UGeoProjectionSubsystem.latLonToLocalMeters(ll.lat, ll.lon, originLat, originLon);
    expect(back.x).toBeCloseTo(500, 3);
    expect(back.z).toBeCloseTo(-800, 3);
  });

  it('decodes AWS/Mapzen Terrarium RGB elevation accurately', () => {
    // Sea level: R=128, G=0, B=0 -> 128*256 - 32768 = 0m
    expect(UGeoProjectionSubsystem.decodeTerrariumRgb(128, 0, 0)).toBe(0);
    // 1000.5m ASL: 32768 + 1000.5 = 33768.5 -> R=131 (33536), G=232 (+232=33768), B=128 (+0.5)
    expect(UGeoProjectionSubsystem.decodeTerrariumRgb(131, 232, 128)).toBeCloseTo(1000.5, 4);
    // Below sea level (Dead Sea -400m): 32768 - 400 = 32368 -> R=126 (32256), G=112, B=0
    expect(UGeoProjectionSubsystem.decodeTerrariumRgb(126, 112, 0)).toBe(-400);
  });

  it('computes valid Web Mercator slippy tile indices and bounding boxes', () => {
    const tile = UGeoProjectionSubsystem.latLonToSlippyTile(39.8936, 22.1872, 14);
    const bounds = UGeoProjectionSubsystem.slippyTileBounds(tile);
    expect(bounds.north).toBeGreaterThan(39.8936);
    expect(bounds.south).toBeLessThan(39.8936);
    expect(bounds.east).toBeGreaterThan(22.1872);
    expect(bounds.west).toBeLessThan(22.1872);

    const bbox = UGeoProjectionSubsystem.computeBbox(39.8936, 22.1872, 480);
    expect(bbox.north - bbox.south).toBeGreaterThan(0.008);
    expect(bbox.east - bbox.west).toBeGreaterThan(0.01);
  });

  it('bilinearly samples RealWorldDemGrid and conforms UWorldTerrainMath while keeping firing pad level', () => {
    // 3x3 sloped DEM rising linearly toward North (-Z) from 100m to 140m
    const demGrid: RealWorldDemGrid = {
      originLat: 39.9171,
      originLon: 25.2363,
      width: 3,
      height: 3,
      halfSpanM: 200,
      baseElevationM: 120,
      heights: [
        140, 140, 140, // row 0: z = -200 (North)
        120, 120, 120, // row 1: z = 0
        100, 100, 100, // row 2: z = +200 (South)
      ],
      source: 'Copernicus DEM GLO-30 (CC-BY 4.0)',
    };

    expect(UGeoProjectionSubsystem.sampleDemGrid(demGrid, 0, 0)).toBeCloseTo(0, 4);
    expect(UGeoProjectionSubsystem.sampleDemGrid(demGrid, 0, -100)).toBeCloseTo(10, 4);
    expect(UGeoProjectionSubsystem.sampleDemGrid(demGrid, 0, -200)).toBeCloseTo(20, 4);

    const terrain = new UWorldTerrainMath(101, demGrid);
    expect(terrain.hasRealWorldDem()).toBe(true);
    // Firing pad at (0, 4) should be gently leveled near 0
    expect(Math.abs(terrain.getHeight(0, 4))).toBeLessThan(0.5);
    // Far downrange at (0, -200) should reflect the real +20m DEM rise
    expect(terrain.getHeight(0, -200)).toBeCloseTo(20, 1);
  });

  it('supports custom 1:1 real-world coordinates in SimulationWorld and exports UE 5.8 GeoReferencing JSON', () => {
    expect(DT_Sectors.some((s) => s.id === 'lemnos_airfield')).toBe(true);

    const sim = new SimulationWorld('lemnos_airfield', 'role_rifleman');
    expect(sim.sector.lonDeg).toBeCloseTo(25.2363, 3);

    sim.setCustomRealWorldLocation(46.5197, 6.6323, 'Lausanne Alpine AO', 495);
    expect(sim.sector.latDeg).toBeCloseTo(46.5197, 4);
    expect(sim.sector.lonDeg).toBeCloseTo(6.6323, 4);
    expect(sim.atmo.latDeg).toBeCloseTo(46.5197, 4);
    expect(sim.sector.pressureHpa).toBeLessThan(980); // 495m ASL ICAO pressure
    expect(sim.getSnapshot().atmosphere.pressureHpa).toBeLessThan(980);

    const artifacts = buildAllUE58Artifacts();
    const geoArtifact = artifacts.find((a) => a.filename === 'UE58_GeoReferencing_Origins.json');
    expect(geoArtifact).toBeDefined();
    const parsed = JSON.parse(geoArtifact!.content) as Array<{ SectorId: string; OriginLongitude: number }>;
    expect(parsed.length).toBe(4);
    expect(parsed.some((p) => p.SectorId === 'lemnos_airfield')).toBe(true);
  });
});
