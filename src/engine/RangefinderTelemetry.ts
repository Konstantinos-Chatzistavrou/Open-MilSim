// ============================================================================
// LAYER 3A: RangefinderTelemetry (Phase 17 — LRF & Ballistic Holdover Math)
// Pure TypeScript telemetry helper. No DOM, React, or Three.js dependencies.
// ============================================================================

import type { SimSnapshot } from '../core/types';
import type { UWorldTerrainMath } from '../core/UWorldTerrainMath';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const GRAVITY_MPS2 = 9.81;
const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export interface RangefinderReadout {
  headingDeg: number;
  cardinal: string;
  rangeM: number | null;
  crosswindMps: number;
  dropMil: number;
  windMil: number;
}

export function normalizeDeg(deg: number): number {
  const normalized = deg % 360;
  return normalized < 0 ? normalized + 360 : normalized;
}

export function headingToCardinal(deg: number): string {
  return CARDINALS[Math.round(normalizeDeg(deg) / 45) % 8];
}

/** Terrain-intersected range and approximate, explicitly non-ballistic MIL holds. */
export function computeRangefinderReadout(
  snapshot: SimSnapshot,
  terrain: UWorldTerrainMath | null,
  muzzleVelocityMps = 860,
): RangefinderReadout {
  const { player, weather } = snapshot;
  const headingDeg = normalizeDeg(-player.yawRad * RAD_TO_DEG);
  const cardinal = headingToCardinal(headingDeg);
  const pitch = player.pitchRad ?? 0;
  const cosPitch = Math.cos(pitch);
  const dirX = -Math.sin(player.yawRad) * cosPitch;
  const dirY = Math.sin(pitch);
  const dirZ = -Math.cos(player.yawRad) * cosPitch;
  const ox = player.position.x;
  const oy = player.position.y + (player.eyeHeightM ?? 1.65);
  const oz = player.position.z;

  let rangeM: number | null = null;
  if (terrain) {
    for (let distance = 5; distance <= 900; distance += 3) {
      const px = ox + dirX * distance;
      const py = oy + dirY * distance;
      const pz = oz + dirZ * distance;
      if (py <= terrain.getHeight(px, pz) + 0.08) {
        rangeM = distance;
        break;
      }
    }
  }

  // Weather direction is the direction the wind comes FROM.
  const windRad = (weather.windDirectionDeg + 180) * DEG_TO_RAD;
  const windX = Math.sin(windRad) * weather.windSpeedMps;
  const windZ = -Math.cos(windRad) * weather.windSpeedMps;
  const rightX = Math.cos(player.yawRad);
  const rightZ = -Math.sin(player.yawRad);
  const crosswindMps = windX * rightX + windZ * rightZ;

  let dropMil = 0;
  let windMil = 0;
  if (rangeM !== null && rangeM > 25) {
    const tof = rangeM / Math.max(200, muzzleVelocityMps);
    const dropM = 0.5 * GRAVITY_MPS2 * tof * tof;
    dropMil = (dropM / rangeM) * 1000;
    const driftM = 0.32 * crosswindMps * tof * tof;
    windMil = (-driftM / rangeM) * 1000;
  }

  return { headingDeg, cardinal, rangeM, crosswindMps, dropMil, windMil };
}
