// ============================================================================
// LAYER 2: UWorldTerrainMath (UE 5.8 Landscape / Heightfield Math 1:1)
// Deterministic analytical heightfield with a flat-graded 850m Proving Ground
// range corridor along -Z (x in [-26, 26], z in [24, -840]) and realistic
// rolling hills/berms outside the firing lanes for Pandolf slope-grade testing.
// ============================================================================

import { UGeoProjectionSubsystem, type RealWorldDemGrid } from './UGeoProjectionSubsystem';
import type { Vec3 } from './types';

export type TerrainSurface = 'range_pad' | 'road' | 'grass' | 'rock' | 'mud';

export class UWorldTerrainMath {
  public readonly seed: number;
  private demGrid: RealWorldDemGrid | null = null;

  constructor(seed = 101, demGrid: RealWorldDemGrid | null = null) {
    this.seed = seed;
    this.demGrid = demGrid;
  }

  public setDemGrid(demGrid: RealWorldDemGrid | null): void {
    this.demGrid = demGrid;
  }

  public hasRealWorldDem(): boolean {
    return this.demGrid !== null;
  }

  public getHeight(x: number, z: number): number {
    // Smoothly flattened Proving Ground firing line pad around (0, 4) so targets & benches stay playable even on mountain slopes
    const inCorridorZ = z <= 28 && z >= -850;
    let corridorBlend = 1.0;
    if (inCorridorZ) {
      const distFromLane = Math.max(0, Math.abs(x) - 24);
      const zEdge = z > 18 ? (z - 18) / 10 : z < -820 ? (-820 - z) / 30 : 0;
      const radial = Math.min(1, Math.max(distFromLane / 24, zEdge));
      corridorBlend = radial * radial * (3 - 2 * radial); // smoothstep
    }

    // If a 1:1 real-world DEM grid (AWS Terrarium SRTM / Copernicus) is loaded, sample true terrain elevation!
    if (this.demGrid) {
      const realH = UGeoProjectionSubsystem.sampleDemGrid(this.demGrid, x, z);
      // Keep the immediate firing bench pad gently leveled, preserve 100% real topography everywhere else!
      const padDist = Math.hypot(x, z - 4);
      const padBlend = Math.min(1, Math.max(0, (padDist - 16) / 28));
      const smoothPad = padBlend * padBlend * (3 - 2 * padBlend);
      return realH * smoothPad;
    }

    // Backstop berm behind 800m range line
    let backstop = 0;
    if (z < -812 && z > -865 && Math.abs(x) < 55) {
      const bz = Math.max(0, 1 - Math.abs(z + 835) / 24);
      const bx = Math.max(0, 1 - Math.max(0, Math.abs(x) - 26) / 29);
      backstop = 14.0 * bz * bx;
    }

    const s = this.seed * 0.017;
    const rolling =
      (Math.sin(x * 0.018 + s) * Math.cos(z * 0.016 - s) * 7.5 +
        Math.sin(x * 0.047 + z * 0.041) * 2.2) *
      corridorBlend;

    // Gentle side hills framing the proving ground
    const sideRidge = Math.max(0, Math.abs(x) - 42) * 0.14 * corridorBlend;

    return rolling + sideRidge + backstop;
  }

  public getNormal(x: number, z: number): Vec3 {
    const e = 0.5;
    const hL = this.getHeight(x - e, z);
    const hR = this.getHeight(x + e, z);
    const hD = this.getHeight(x, z - e);
    const hU = this.getHeight(x, z + e);
    const nx = hL - hR;
    const ny = 2 * e;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    return { x: nx / len, y: ny / len, z: nz / len };
  }

  public getSlopeGradePct(x: number, z: number, dirX: number, dirZ: number): number {
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-4) return 0;
    const nx = dirX / len;
    const nz = dirZ / len;
    const h0 = this.getHeight(x, z);
    const h1 = this.getHeight(x + nx, z + nz);
    return (h1 - h0) * 100;
  }

  public getSurface(x: number, z: number): TerrainSurface {
    if (z <= 18 && z >= -14 && Math.abs(x) <= 22) return 'range_pad';
    if (z <= -14 && z >= -820 && Math.abs(x) <= 24) return 'road';
    const h = this.getHeight(x, z);
    const n = this.getNormal(x, z);
    if (n.y < 0.86 || h > 9.5) return 'rock';
    if (h < -1.5) return 'mud';
    return 'grass';
  }
}
