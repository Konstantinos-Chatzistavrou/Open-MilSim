'use client';

// ============================================================================
// LAYER 3B: TacticalRangefinderHUD (Phase 17 — Compass, LRF & Minimap Overlay)
// Lightweight React/SVG only; no external assets or renderer coupling.
// ============================================================================
import React from 'react';
import type { SimSnapshot } from '../../core/types';
import type { RangefinderReadout } from '../../engine/RangefinderTelemetry';
import { normalizeDeg } from '../../engine/RangefinderTelemetry';

export interface TacticalRangefinderHUDProps {
  snapshot: SimSnapshot;
  readout: RangefinderReadout;
  visible?: boolean;
}

const COMPASS_TICKS = Array.from({ length: 25 }, (_, i) => i - 12);
const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export const TacticalRangefinderHUD: React.FC<TacticalRangefinderHUDProps> = ({
  snapshot,
  readout,
  visible = true,
}) => {
  if (!visible) return null;
  const { player, weather, vehicles } = snapshot;
  const radius = 56;
  const mapScale = 0.22;
  const heading = readout.headingDeg;
  const headingStr = String(Math.round(heading) % 360).padStart(3, '0');
  const rangeStr = readout.rangeM !== null ? `${Math.round(readout.rangeM)} m` : '--- m';
  const dropStr = readout.rangeM !== null ? `U ${readout.dropMil.toFixed(1)} MIL` : 'U --';
  const windStr = readout.rangeM !== null
    ? `${readout.windMil >= 0 ? 'R' : 'L'} ${Math.abs(readout.windMil).toFixed(1)} MIL`
    : 'W --';
  const windRelativeDeg = normalizeDeg(weather.windDirectionDeg - heading);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 select-none font-mono text-xs text-emerald-100/90">
      <div className="absolute left-1/2 top-3 w-[min(94vw,560px)] -translate-x-1/2 rounded border border-emerald-400/25 bg-black/55 px-4 py-2 backdrop-blur-sm">
        <div className="flex items-center justify-between gap-3">
          <span className="font-semibold tracking-wider text-emerald-300">HDG {headingStr}° {readout.cardinal}</span>
          <span className="text-amber-200/90">LRF {rangeStr}</span>
          <span className="text-sky-200/90">WIND {weather.windSpeedMps.toFixed(1)} m/s</span>
        </div>
        <div className="relative mt-2 h-5 overflow-hidden border-t border-emerald-300/15 pt-1">
          <div className="absolute left-1/2 top-0 h-5 border-l border-emerald-300/80" />
          <div className="flex h-full items-start justify-center gap-0">
            {COMPASS_TICKS.map((offset) => {
              const tickHeading = normalizeDeg(heading + offset * 5);
              const major = offset % 3 === 0;
              const cardinalIndex = Math.round(tickHeading / 45) % 8;
              const isCardinal = Math.abs(tickHeading - cardinalIndex * 45) < 0.01
                || Math.abs(tickHeading - 360) < 0.01;
              return (
                <div key={offset} className="relative flex w-5 shrink-0 justify-center">
                  <span className={major ? 'h-2.5 border-l border-emerald-200/70' : 'h-1.5 border-l border-emerald-200/35'} />
                  {major && isCardinal && (
                    <span className="absolute top-2 text-[8px] text-emerald-100/70">
                      {CARDINALS[cardinalIndex]}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <div
            className="absolute left-1/2 top-0 -translate-x-1/2 text-[10px] text-sky-300"
            style={{ transform: `translateX(calc(-50% + ${Math.max(-110, Math.min(110, windRelativeDeg > 180 ? windRelativeDeg - 360 : windRelativeDeg)) * 0.55}px))` }}
            aria-label={`Wind direction ${Math.round(weather.windDirectionDeg)} degrees`}
          >▼</div>
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[10px] text-emerald-200/75">
          <span>HOLD: {dropStr}</span>
          <span>WINDAGE: {windStr}</span>
          <span>XWIND: {readout.crosswindMps >= 0 ? '+' : ''}{readout.crosswindMps.toFixed(1)} m/s</span>
        </div>
      </div>

      <div className="absolute bottom-4 left-4 rounded-full border border-emerald-400/30 bg-black/55 p-1.5 backdrop-blur-sm">
        <svg width={radius * 2} height={radius * 2} viewBox={`-${radius} -${radius} ${radius * 2} ${radius * 2}`} role="img" aria-label="Tactical minimap">
          <circle cx={0} cy={0} r={radius - 2} fill="none" stroke="rgba(52,211,153,0.28)" strokeWidth={1} />
          <circle cx={0} cy={0} r={(radius - 2) * 0.5} fill="none" stroke="rgba(52,211,153,0.18)" strokeWidth={1} />
          <line x1={-radius} y1={0} x2={radius} y2={0} stroke="rgba(52,211,153,0.12)" />
          <line x1={0} y1={-radius} x2={0} y2={radius} stroke="rgba(52,211,153,0.12)" />
          <text x={0} y={-radius + 10} textAnchor="middle" fill="rgba(167,243,208,0.85)" fontSize="8">N</text>
          {vehicles.map((vehicle) => {
            const dx = (vehicle.position.x - player.position.x) * mapScale;
            const dz = (vehicle.position.z - player.position.z) * mapScale;
            const distance = Math.hypot(dx, dz);
            const scale = distance > radius - 7 ? (radius - 7) / distance : 1;
            const mx = dx * scale;
            const mz = dz * scale;
            return (
              <g key={vehicle.instanceId} transform={`translate(${mx} ${mz}) rotate(${-vehicle.yawRad * 180 / Math.PI})`}>
                <path d="M 0 -5 L 3.5 4 L 0 2 L -3.5 4 Z" fill="#fbbf24" stroke="#111827" strokeWidth="0.8" />
              </g>
            );
          })}
          <g transform={`rotate(${heading})`}>
            <polygon points="0,-17 -7,-2 7,-2" fill="rgba(52,211,153,0.32)" stroke="#34d399" strokeWidth="0.7" />
            <circle cx={0} cy={0} r={3} fill="#34d399" />
          </g>
        </svg>
      </div>
    </div>
  );
};
