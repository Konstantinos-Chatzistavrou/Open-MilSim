'use client';

import React from 'react';
import type { SimSnapshot } from '@/core/types';
import { DT_Medical } from '@/data';

interface TacticalHUDProps {
  snapshot: SimSnapshot;
  backendLabel: string;
  pointerLocked: boolean;
  feedMessages: Array<{ id: number; text: string; tone: 'info' | 'hit' | 'warn' | 'qual' }>;
  onOpenArmory: () => void;
  onOpenDope: () => void;
  onOpenUE58: () => void;
  onResetTargets: () => void;
  onUseMed: (itemId: string) => void;
  onRequestLock: () => void;
}

function getCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

export const TacticalHUD: React.FC<TacticalHUDProps> = ({
  snapshot,
  backendLabel,
  pointerLocked,
  feedMessages,
  onOpenArmory,
  onOpenDope,
  onOpenUE58,
  onResetTargets,
  onUseMed,
  onRequestLock,
}) => {
  const { player, weapon, physiology, atmosphere, lastShotTelemetry } = snapshot;
  const optic = weapon.weapon.optics[weapon.opticIndex] ?? weapon.weapon.optics[0];
  const isScoped = player.ads && optic.isScope;

  // Web yaw = 0 faces North (-Z); positive yaw turns left (West), so compass heading = (-yaw deg) mod 360
  const headingDeg = (((-player.yawRad * 180) / Math.PI) % 360 + 360) % 360;
  const shockColors = ['text-emerald-400', 'text-amber-400', 'text-orange-500', 'text-red-500'];
  const shockColor = shockColors[physiology.shockClass - 1] ?? 'text-emerald-400';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 select-none overflow-hidden text-xs">
      {/* FFP Mil-Dot Scope Overlay with Physical Eye-Box Shadow Shift */}
      {isScoped && (
        <div
          className="scope-vignette fixed inset-0 flex items-center justify-center transition-transform duration-75"
          style={{
            transform: `translate(${Math.max(-28, Math.min(28, player.handling.eyeBoxShiftX))}px, ${Math.max(
              -28,
              Math.min(28, player.handling.eyeBoxShiftY),
            )}px)`,
          }}
        >
          <svg viewBox="0 0 600 600" className="h-[78vmin] w-[78vmin] opacity-90">
            <circle cx="300" cy="300" r="268" fill="none" stroke="rgba(15,23,42,0.92)" strokeWidth="7" />
            <line x1="35" y1="300" x2="275" y2="300" stroke="#111827" strokeWidth="1.4" />
            <line x1="325" y1="300" x2="565" y2="300" stroke="#111827" strokeWidth="1.4" />
            <line x1="300" y1="35" x2="300" y2="275" stroke="#111827" strokeWidth="1.4" />
            <line x1="300" y1="325" x2="300" y2="565" stroke="#111827" strokeWidth="1.4" />
            <line x1="275" y1="300" x2="325" y2="300" stroke="#ef4444" strokeWidth="1.1" />
            <line x1="300" y1="275" x2="300" y2="325" stroke="#ef4444" strokeWidth="1.1" />
            {/* FFP Christmas-Tree Windage & Elevation Holdover Dots */}
            {[1, 2, 3, 4, 5].map((m) => (
              <g key={`tree-${m}`}>
                {Array.from({ length: m }, (_, idx) => idx + 1).map((w) => (
                  <g key={`w-${m}-${w}`}>
                    <circle cx={300 + w * 24} cy={300 + m * 24} r="1.4" fill="#fca5a5" opacity="0.72" />
                    <circle cx={300 - w * 24} cy={300 + m * 24} r="1.4" fill="#fca5a5" opacity="0.72" />
                  </g>
                ))}
              </g>
            ))}
            {/* MIL stadia ticks */}
            {[-5, -4, -3, -2, -1, 1, 2, 3, 4, 5].map((m) => (
              <g key={m}>
                <line x1={300 + m * 24} y1="295" x2={300 + m * 24} y2="305" stroke="#ef4444" strokeWidth="1.2" />
                <line x1="295" y1={300 + m * 24} x2="305" y2={300 + m * 24} stroke="#ef4444" strokeWidth="1.2" />
                {m > 0 && (
                  <text x="310" y={304 + m * 24} fill="#fca5a5" fontSize="9" fontFamily="monospace">
                    {m} MIL
                  </text>
                )}
              </g>
            ))}
          </svg>
          <div className="fixed bottom-[16%] rounded bg-slate-950/80 px-3 py-1 text-[11px] text-amber-300 border border-amber-500/30">
            {optic.name} · ZERO {weapon.zeroDistM}M ({weapon.zeroPitchMil.toFixed(2)} MIL)
            {player.holdingBreath && ' · APNEA HOLD'}
          </div>
        </div>
      )}

      {/* Non-scoped Minimal Center Reticle */}
      {!isScoped && (
        <div className="fixed inset-0 flex items-center justify-center">
          {player.ads ? (
            <div className="h-1.5 w-1.5 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.9)]" />
          ) : (
            <div className="relative h-6 w-6 opacity-60">
              <span className="absolute left-1/2 top-0 h-1.5 w-[1px] -translate-x-1/2 bg-slate-200" />
              <span className="absolute bottom-0 left-1/2 h-1.5 w-[1px] -translate-x-1/2 bg-slate-200" />
              <span className="absolute left-0 top-1/2 h-[1px] w-1.5 -translate-y-1/2 bg-slate-200" />
              <span className="absolute right-0 top-1/2 h-[1px] w-1.5 -translate-y-1/2 bg-slate-200" />
            </div>
          )}
        </div>
      )}

      {/* Blood-Loss Shock Vignette */}
      {physiology.shockClass >= 2 && (
        <div
          className="fixed inset-0 transition-opacity duration-300"
          style={{
            background: `radial-gradient(circle, transparent 48%, rgba(153, 27, 27, ${
              physiology.shockClass === 2 ? 0.25 : physiology.shockClass === 3 ? 0.5 : 0.72
            }) 100%)`,
          }}
        />
      )}

      {/* Top Left: Quick Navigation & Mode Actions */}
      <div className="pointer-events-auto fixed left-3 top-3 flex flex-wrap items-center gap-1.5">
        <button
          onClick={onOpenArmory}
          className="hud-panel rounded px-2.5 py-1.5 text-[11px] font-semibold tracking-wider text-slate-100 hover:border-amber-400/60 hover:text-amber-300 cursor-pointer"
        >
          [TAB] ARMORY &amp; ROLES
        </button>
        <button
          onClick={onOpenDope}
          className="hud-panel rounded px-2.5 py-1.5 text-[11px] font-semibold tracking-wider text-slate-100 hover:border-amber-400/60 hover:text-amber-300 cursor-pointer"
        >
          [K] DOPE CARD
        </button>
        <button
          onClick={onOpenUE58}
          className="hud-panel rounded px-2.5 py-1.5 text-[11px] font-semibold tracking-wider text-emerald-300 hover:border-emerald-400/70 cursor-pointer"
        >
          [U] UE 5.8 EXPORT
        </button>
        <button
          onClick={onResetTargets}
          className="hud-panel rounded px-2.5 py-1.5 text-[11px] font-semibold tracking-wider text-slate-300 hover:border-slate-400 cursor-pointer"
        >
          [T] RESET TARGETS
        </button>
      </div>

      {/* Top Center: Azimuth Compass & Atmosphere Bar */}
      <div className="fixed left-1/2 top-3 -translate-x-1/2 flex flex-col items-center gap-1">
        <div className="hud-panel flex items-center gap-4 rounded px-4 py-1.5">
          <span className="font-bold text-amber-400">
            {Math.round(headingDeg).toString().padStart(3, '0')}° {getCardinal(headingDeg)}
          </span>
          <span className="text-slate-400">|</span>
          <span className="text-slate-200">
            WIND {atmosphere.windMs.toFixed(1)} m/s @ {Math.round(atmosphere.windAzDeg)}°
          </span>
          <span className="text-slate-400">|</span>
          <span className="text-slate-300">
            {atmosphere.tempC.toFixed(0)}°C · {atmosphere.pressureHpa.toFixed(0)} hPa · c={atmosphere.cAirMs.toFixed(1)} m/s
          </span>
        </div>
        <div className="flex items-center gap-2 text-[10px] text-slate-400">
          <span className="rounded bg-emerald-950/80 px-2 py-0.5 text-emerald-300 border border-emerald-500/30">
            {backendLabel}
          </span>
          <span className="rounded bg-slate-900/80 px-2 py-0.5 text-slate-300 border border-slate-700/60">
            {snapshot.sector.name}
          </span>
          {!pointerLocked && (
            <button
              onClick={onRequestLock}
              className="pointer-events-auto rounded bg-amber-500/20 px-2 py-0.5 text-amber-300 border border-amber-400/50 hover:bg-amber-500/30 cursor-pointer"
            >
              CLICK VIEWPORT TO AIM
            </button>
          )}
        </div>
      </div>

      {/* Top Right: UE 5.8 Live Transform & Ballistics Impact Telemetry */}
      <div className="fixed right-3 top-3 flex w-72 flex-col gap-2">
        <div className="hud-panel rounded p-2.5">
          <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
            <span>UE 5.8 LH Z-Up Transform</span>
            <span className="text-emerald-400">det = -1</span>
          </div>
          <div className="grid grid-cols-3 gap-1 text-[11px] text-slate-200">
            <div>X {player.ue58Transform.Location_cm.X.toFixed(0)}cm</div>
            <div>Y {player.ue58Transform.Location_cm.Y.toFixed(0)}cm</div>
            <div>Z {player.ue58Transform.Location_cm.Z.toFixed(0)}cm</div>
          </div>
          <div className="mt-1 text-[10px] text-slate-400">
            P:{player.ue58Transform.Rotation_deg.Pitch.toFixed(1)}° Y:{player.ue58Transform.Rotation_deg.Yaw.toFixed(1)}° R:
            {player.ue58Transform.Rotation_deg.Roll.toFixed(1)}°
          </div>
        </div>

        {lastShotTelemetry && (
          <div className="hud-panel rounded p-2.5 border-amber-500/30">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-amber-400">
              <span>Last Impact Telemetry</span>
              <span>{lastShotTelemetry.rangeM}m</span>
            </div>
            <div className="mt-1 font-semibold text-slate-100">{lastShotTelemetry.targetLabel}</div>
            <div className="mt-1 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px]">
              <span className="text-slate-400">
                ZONE: <strong className="text-amber-300 uppercase">{lastShotTelemetry.zone}</strong>
              </span>
              <span className="text-slate-400">
                VEL: <strong className="text-slate-100">{lastShotTelemetry.impactVelMs.toFixed(0)} m/s</strong>
              </span>
              <span className="text-slate-400">
                MACH: <strong className="text-slate-100">{lastShotTelemetry.impactMach.toFixed(2)} M</strong>
              </span>
              <span className="text-slate-400">
                KE: <strong className="text-slate-100">{lastShotTelemetry.energyJ.toFixed(0)} J</strong>
              </span>
              <span className="text-slate-400">
                TOF: <strong className="text-slate-100">{lastShotTelemetry.tofS.toFixed(3)} s</strong>
              </span>
              <span className={lastShotTelemetry.penetrated ? 'text-red-400 font-semibold' : 'text-sky-400 font-semibold'}>
                {lastShotTelemetry.zone === 'steel'
                  ? 'AR500 RING'
                  : lastShotTelemetry.penetrated
                    ? 'PENETRATED'
                    : 'PLATE STOP (BABT)'}
              </span>
            </div>
          </div>
        )}

        {/* Event Feed */}
        <div className="flex flex-col gap-1">
          {feedMessages.slice(-4).map((m) => (
            <div
              key={m.id}
              className={`hud-panel rounded px-2.5 py-1 text-[11px] ${
                m.tone === 'hit'
                  ? 'text-amber-300 border-amber-500/30'
                  : m.tone === 'warn'
                    ? 'text-red-300 border-red-500/40'
                    : m.tone === 'qual'
                      ? 'text-emerald-300 border-emerald-500/50'
                      : 'text-slate-300'
              }`}
            >
              {m.text}
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Left: ATLS Physiology & 5-Zone Anatomical Status */}
      <div className="fixed bottom-3 left-3 flex w-76 flex-col gap-2">
        <div className="hud-panel rounded p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">
              ATLS Physiology · {player.stance.toUpperCase()}
            </span>
            <span className={`font-bold ${shockColor}`}>SHOCK CLASS {physiology.shockClass}</span>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
            <div>
              BLOOD: <strong className="text-slate-100">{Math.round(physiology.bloodMl)} mL</strong>
            </div>
            <div>
              HR / BP:{' '}
              <strong className="text-slate-100">
                {Math.round(physiology.hrBpm)} · {physiology.sysBp}/{physiology.diaBp}
              </strong>
            </div>
            <div>
              PANDOLF: <strong className="text-slate-100">{Math.round(physiology.metabolicWatts)} W</strong>
            </div>
            <div>
              LOAD: <strong className="text-slate-100">{physiology.loadKg.toFixed(1)} kg</strong>
            </div>
          </div>

          {/* Stamina Bar */}
          <div className="mt-2">
            <div className="flex justify-between text-[10px] text-slate-400">
              <span>STAMINA</span>
              <span>
                {Math.round(physiology.stamina)}% · H2O {Math.round(physiology.hydrationPct)}%
              </span>
            </div>
            <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded bg-slate-800">
              <div
                className="h-full bg-emerald-400 transition-all"
                style={{ width: `${Math.max(0, Math.min(100, physiology.stamina))}%` }}
              />
            </div>
          </div>

          {/* 5-Zone Anatomical Readout (Including Arms) */}
          <div className="mt-2 grid grid-cols-5 gap-1 text-center text-[10px]">
            {(['head', 'thorax', 'abdomen', 'arms', 'legs'] as const).map((z) => {
              const pct = Math.round((physiology.zones[z] / physiology.maxZones[z]) * 100);
              return (
                <div key={z} className="rounded bg-slate-900/90 px-1 py-1 border border-slate-800">
                  <div className="uppercase text-slate-400">{z.slice(0, 3)}</div>
                  <div className={pct < 50 ? 'font-bold text-red-400' : pct < 85 ? 'text-amber-300' : 'text-emerald-300'}>
                    {pct}%
                  </div>
                </div>
              );
            })}
          </div>

          {/* Armor & Active Trauma Alerts */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
              {physiology.armor.name.split(' ')[0]} {physiology.armor.level > 0 ? `${Math.round(physiology.armorIntegrity)}/${physiology.armor.maxIntegrity}` : 'NONE'}
            </span>
            {physiology.arterialBleeds > 0 && (
              <span className="rounded bg-red-900/80 px-1.5 py-0.5 font-bold text-red-200 animate-pulse">
                ARTERIAL x{physiology.arterialBleeds}
              </span>
            )}
            {physiology.venousBleeds > 0 && (
              <span className="rounded bg-orange-900/80 px-1.5 py-0.5 font-bold text-orange-200">
                VENOUS x{physiology.venousBleeds}
              </span>
            )}
            {physiology.legFracture && (
              <span className="rounded bg-amber-900/80 px-1.5 py-0.5 font-bold text-amber-200">LEG FRACTURE</span>
            )}
          </div>

          {/* Active TCCC Med Progress */}
          {physiology.activeMed && (
            <div className="mt-2 rounded bg-emerald-950/70 p-1.5 border border-emerald-500/40">
              <div className="flex justify-between text-[10px] text-emerald-300">
                <span>APPLYING: {physiology.activeMed.itemName}</span>
                <span>{physiology.activeMed.remainingS.toFixed(1)}s</span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-slate-900">
                <div
                  className="h-full bg-emerald-400"
                  style={{
                    width: `${Math.round(
                      (1 - physiology.activeMed.remainingS / Math.max(0.1, physiology.activeMed.totalS)) * 100,
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Quick TCCC Medical Hotbar (clickable when cursor unlocked) */}
          {(physiology.arterialBleeds > 0 ||
            physiology.venousBleeds > 0 ||
            physiology.legFracture ||
            physiology.bloodMl < 4600) && (
            <div className="pointer-events-auto mt-2 flex flex-wrap gap-1">
              {Object.entries(snapshot.medicalInventory)
                .filter(([, qty]) => qty > 0)
                .slice(0, 4)
                .map(([id, qty]) => (
                  <button
                    key={id}
                    onClick={() => onUseMed(id)}
                    className="rounded bg-emerald-900/60 px-2 py-0.5 text-[10px] text-emerald-200 border border-emerald-500/40 hover:bg-emerald-800/80 cursor-pointer"
                  >
                    {DT_Medical[id]?.name.split(' ')[0]} ({qty})
                  </button>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Right: Weapon, Ballistics & Zeroing Panel */}
      <div className="fixed bottom-3 right-3 w-76">
        <div className="hud-panel rounded p-3">
          <div className="flex items-start justify-between">
            <div>
              <div className="font-bold text-slate-100">{weapon.weapon.name}</div>
              <div className="text-[10px] text-slate-400">
                {weapon.ammo.name} · {weapon.weapon.barrelMm}mm
              </div>
            </div>
            <div className="text-right">
              <div className="text-xl font-bold leading-none text-amber-400">
                {weapon.magAmmo}
                <span className="text-xs text-slate-400"> / {weapon.reserveAmmo}</span>
              </div>
              <div className="mt-0.5 text-[10px] text-slate-300">
                {weapon.fireMode} {weapon.weapon.suppressed ? '· SUPP' : ''}
              </div>
            </div>
          </div>

          {weapon.reloading && (
            <div className="mt-2">
              <div className="flex justify-between text-[10px] text-amber-300">
                <span>RELOADING</span>
                <span>{Math.round(weapon.reloadProgress * 100)}%</span>
              </div>
              <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded bg-slate-800">
                <div className="h-full bg-amber-400" style={{ width: `${Math.round(weapon.reloadProgress * 100)}%` }} />
              </div>
            </div>
          )}

          <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-0.5 border-t border-slate-800 pt-2 text-[10px] text-slate-300">
            <div>
              MV: <strong className="text-slate-100">{weapon.effectiveMuzzleVelMs.toFixed(0)} m/s</strong>
            </div>
            <div>
              MILLER Sg: <strong className={weapon.millerSg < 1.3 ? 'text-red-400' : 'text-emerald-300'}>{weapon.millerSg.toFixed(2)}</strong>
            </div>
            <div>
              ZERO: <strong className="text-amber-300">{weapon.zeroDistM}m</strong> ({weapon.zeroPitchMil.toFixed(1)} MIL)
            </div>
            <div>
              OPTIC: <strong className="text-slate-100">{optic.name}</strong>
            </div>
            <div>
              BARREL: <strong className={weapon.thermalMoaPenalty > 0.3 ? 'text-orange-400' : 'text-slate-200'}>{weapon.barrelTempC.toFixed(0)}°C</strong>
              {weapon.thermalMoaPenalty > 0.05 && ` (+${weapon.thermalMoaPenalty.toFixed(2)} MOA)`}
            </div>
            <div>
              SAAMI: <strong className="text-slate-100">{weapon.recoilEnergyJ.toFixed(1)} J</strong>
            </div>
          </div>

          <div className="mt-2 border-t border-slate-800 pt-1.5 text-[9px] text-slate-400">
            LMB Fire · RMB ADS · Shift Breath/Sprint · Scroll/[/] Zero · V Optic · B Mode · R Reload · C/Z Stance · Q/E Lean
          </div>
        </div>
      </div>
    </div>
  );
};
