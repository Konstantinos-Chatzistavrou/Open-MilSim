'use client';

// ============================================================================
// LAYER 3B: QualificationRangeHUD (Phase 21 — Low-Glare Ballistic Range Card)
// Muted monochrome tactical range telemetry overlay (K key to start/reset drill).
// ============================================================================

import React from 'react';
import type { QualificationState } from '../../engine/BallisticQualificationSystem';

export interface QualificationRangeHUDProps {
  state: QualificationState;
  visible?: boolean;
}

export const QualificationRangeHUD: React.FC<QualificationRangeHUDProps> = ({
  state,
  visible = true,
}) => {
  if (!visible) return null;

  const accuracyPct =
    state.shotsFired > 0
      ? Math.min(100, Math.round((state.steelHits / state.shotsFired) * 100))
      : 0;
  const lastHitStr =
    state.lastHitDistanceM !== null ? `${Math.round(state.lastHitDistanceM)} m` : '---';
  const maxHitStr =
    state.longestHitM > 0 ? `${Math.round(state.longestHitM)} m` : '---';
  const moaStr =
    state.groupSizeMoa !== null ? `${state.groupSizeMoa.toFixed(1)} MOA` : '--.- MOA';

  return (
    <div className="pointer-events-none fixed left-4 top-4 z-20 select-none font-mono text-[11px] text-stone-200/85">
      <div className="rounded border border-white/15 bg-black/45 px-3 py-2 backdrop-blur-sm">
        <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-1">
          <span className="font-semibold tracking-wider text-stone-100">
            {state.drillActive ? 'QUAL DRILL // LIVE' : 'RANGE // FREE FIRE'}
          </span>
          <span className="text-stone-200/90">
            {state.drillActive ? `${state.drillRemainingS.toFixed(1)}s` : state.grade}
          </span>
        </div>

        <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-0.5 text-[10px] text-stone-300/85">
          <span>HITS / SHOTS</span>
          <span className="text-right text-stone-100">
            {state.steelHits} / {state.shotsFired} ({accuracyPct}%)
          </span>
          <span>LAST / MAX HIT</span>
          <span className="text-right text-stone-100">{lastHitStr} / {maxHitStr}</span>
          <span>5-SHOT GROUP</span>
          <span className="text-right text-stone-100">{moaStr}</span>
          <span>QUAL SCORE</span>
          <span className="text-right text-stone-100">{state.score}</span>
        </div>

        <div className="mt-1.5 border-t border-white/10 pt-1 text-[9px] text-stone-400">
          [K] {state.drillActive ? 'RESTART 60S QUAL' : 'START 60S QUAL DRILL'}
        </div>
      </div>
    </div>
  );
};
