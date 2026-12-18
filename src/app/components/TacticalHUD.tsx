'use client';

import React, { useEffect, useState } from 'react';
import {
  Crosshair,
  Database,
  Maximize2,
  Menu,
  Minimize2,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Target,
  Wind,
  Wrench,
} from 'lucide-react';
import type { SimSnapshot, Stance } from '@/core/types';
import { DT_Medical } from '@/data';
import { DEFAULT_USER_SETTINGS, type UserSettings } from '@/engine/UserSettings';
import type { InputDeviceStatus } from './StartMenuOverlay';

export interface HitMarkerState {
  id: number;
  kind: 'steel' | 'armor' | 'flesh' | 'kill' | 'headshot';
}

export interface KillConfirmationBanner {
  id: number;
  targetLabel: string;
  zone: string;
  rangeM: number;
  impactVelMs: number;
  energyJ: number;
  tofS: number;
  headshot: boolean;
  totalKills: number;
}

export interface XpToastItem {
  id: number;
  label: string;
  sublabel?: string;
  xpText: string;
  tone: 'xp' | 'level' | 'unlock';
}

export interface TacticalHUDProps {
  snapshot: SimSnapshot;
  backendLabel: string;
  liveFps?: number;
  pointerLocked: boolean;
  feedMessages: Array<{ id: number; text: string; tone: 'info' | 'hit' | 'warn' | 'qual' }>;
  xpFeed?: XpToastItem[];
  hitMarker?: HitMarkerState | null;
  killBanner?: KillConfirmationBanner | null;
  confirmedKills?: number;
  settings?: UserSettings;
  isFullscreen?: boolean;
  deviceStatus?: InputDeviceStatus;
  onOpenMenu?: () => void;
  onOpenGunsmith?: () => void;
  onOpenArmory: () => void;
  onOpenDope: () => void;
  onOpenUE58: () => void;
  onOpenSettings?: () => void;
  onToggleFullscreen?: () => void;
  onResetTargets: () => void;
  onUseMed: (itemId: string) => void;
  onRequestLock: () => void;
}

const COMPASS_PX_PER_DEG = 2.4;
const COMPASS_TICKS: number[] = [];
for (let d = -180; d <= 540; d += 15) {
  COMPASS_TICKS.push(d);
}

const CARDINAL_LABELS: Record<number, string> = {
  0: 'N',
  45: 'NE',
  90: 'E',
  135: 'SE',
  180: 'S',
  225: 'SW',
  270: 'W',
  315: 'NW',
};

function getCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

function romanShock(shockClass: 1 | 2 | 3 | 4): string {
  return ['I', 'II', 'III', 'IV'][shockClass - 1] ?? 'I';
}

async function safeToggleDocumentFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
    } else {
      await document.exitFullscreen?.();
    }
  } catch {
    // Ignore browser gesture/unsupported errors
  }
}

export const TacticalHUD: React.FC<TacticalHUDProps> = ({
  snapshot,
  backendLabel,
  liveFps,
  pointerLocked,
  feedMessages,
  xpFeed = [],
  hitMarker,
  killBanner,
  confirmedKills = 0,
  settings,
  isFullscreen: isFullscreenProp,
  deviceStatus,
  onOpenMenu,
  onOpenGunsmith,
  onOpenArmory,
  onOpenDope,
  onOpenUE58,
  onOpenSettings,
  onToggleFullscreen,
  onResetTargets,
  onUseMed,
  onRequestLock,
}) => {
  const [internalFs, setInternalFs] = useState(false);

  useEffect(() => {
    const syncFs = () => setInternalFs(Boolean(document.fullscreenElement));
    syncFs();
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  const effectiveSettings = settings ?? DEFAULT_USER_SETTINGS;
  const minimalHud = effectiveSettings.graphics.minimalHud;
  const hudScale = Math.max(0.8, Math.min(1.2, effectiveSettings.graphics.hudScale));
  const effectiveFs = isFullscreenProp ?? internalFs;

  const handleFullscreen = () => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
    } else {
      void safeToggleDocumentFullscreen();
    }
  };

  const { player, weapon, physiology, atmosphere, lastShotTelemetry } = snapshot;
  const optic = weapon.weapon.optics[weapon.opticIndex] ?? weapon.weapon.optics[0];
  const isScoped = player.ads && optic.isScope;

  // Web yaw = 0 faces North (-Z); positive yaw turns left (West), so compass heading = (-yaw deg) mod 360
  const headingDeg = (((-player.yawRad * 180) / Math.PI) % 360 + 360) % 360;

  const shockColor =
    physiology.shockClass === 1
      ? 'text-[#73885c]'
      : physiology.shockClass === 2
        ? 'text-[#d99b26]'
        : physiology.shockClass === 3
          ? 'text-orange-400'
          : 'text-red-500';

  const hasTrauma =
    physiology.arterialBleeds > 0 ||
    physiology.venousBleeds > 0 ||
    physiology.legFracture ||
    physiology.bloodMl < 4600;

  const anyZoneDamaged = (['head', 'thorax', 'abdomen', 'arms', 'legs'] as const).some(
    (z) => physiology.zones[z] < physiology.maxZones[z],
  );

  const magRatio = weapon.weapon.magSize > 0 ? Math.max(0, Math.min(1, weapon.magAmmo / weapon.weapon.magSize)) : 0;
  const lowAmmo = weapon.magAmmo <= Math.max(2, Math.floor(weapon.weapon.magSize * 0.25));
  const emptyAmmo = weapon.magAmmo === 0;

  // Barrel thermal bar: ambient (~20C) to hot (~320C)
  const barrelHeatPct = Math.max(0, Math.min(100, ((weapon.barrelTempC - 20) / 300) * 100));

  const showClickToAim =
    !pointerLocked && deviceStatus?.activeDevice !== 'touch' && deviceStatus?.activeDevice !== 'gamepad';

  const visibleFeed = minimalHud
    ? feedMessages.filter((m) => m.tone === 'warn' || m.tone === 'qual').slice(-2)
    : feedMessages.slice(-3);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 select-none overflow-hidden text-xs text-[#e6e8e3]">
      {/* =================================================================== */}
      {/* FFP Mil-Dot + Christmas-Tree Scope Overlay with Physical Eye-Box    */}
      {/* =================================================================== */}
      {isScoped && (
        <div
          className="scope-vignette fixed -inset-12 flex items-center justify-center transition-transform duration-75"
          style={{
            transform: `translate(${Math.max(-28, Math.min(28, player.handling.eyeBoxShiftX))}px, ${Math.max(
              -28,
              Math.min(28, player.handling.eyeBoxShiftY),
            )}px)`,
          }}
        >
          <svg viewBox="0 0 600 600" className="h-[80vmin] w-[80vmin] opacity-95">
            <circle cx="300" cy="300" r="286" fill="none" stroke="#06080a" strokeWidth="14" />
            <circle cx="300" cy="300" r="278" fill="none" stroke="rgba(148,163,184,0.18)" strokeWidth="1.2" />
            <line x1="22" y1="300" x2="275" y2="300" stroke="#0b0e11" strokeWidth="1.6" />
            <line x1="325" y1="300" x2="578" y2="300" stroke="#0b0e11" strokeWidth="1.6" />
            <line x1="300" y1="22" x2="300" y2="275" stroke="#0b0e11" strokeWidth="1.6" />
            <line x1="300" y1="325" x2="300" y2="578" stroke="#0b0e11" strokeWidth="1.6" />
            <line x1="275" y1="300" x2="325" y2="300" stroke="#ef4444" strokeWidth="1.15" />
            <line x1="300" y1="275" x2="300" y2="325" stroke="#ef4444" strokeWidth="1.15" />
            <circle cx="300" cy="300" r="2" fill="#ef4444" />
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
          <div className="fixed bottom-[16%] border border-[#d99b26]/40 bg-[#0b0e11]/88 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#d99b26] tabular-nums">
            {optic.name} · ZERO {weapon.zeroDistM}M ({weapon.zeroPitchMil.toFixed(2)} MIL)
            {player.holdingBreath && ' · APNEA HOLD'}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* Non-Scoped Minimal Center Reticle (EOTech Holo Ring when 1x ADS)    */}
      {/* =================================================================== */}
      {!isScoped && (
        <div className="fixed inset-0 flex items-center justify-center">
          {player.ads ? (
            <svg viewBox="0 0 64 64" className="h-10 w-10">
              <circle cx="32" cy="32" r="14" fill="none" stroke="#ef4444" strokeWidth="1.25" opacity="0.82" />
              <line x1="32" y1="14" x2="32" y2="19" stroke="#ef4444" strokeWidth="1.25" opacity="0.85" />
              <line x1="32" y1="45" x2="32" y2="50" stroke="#ef4444" strokeWidth="1.25" opacity="0.85" />
              <line x1="14" y1="32" x2="19" y2="32" stroke="#ef4444" strokeWidth="1.25" opacity="0.85" />
              <line x1="45" y1="32" x2="50" y2="32" stroke="#ef4444" strokeWidth="1.25" opacity="0.85" />
              <circle cx="32" cy="32" r="1.5" fill="#ef4444" />
            </svg>
          ) : (
            <div className="relative h-5 w-5 opacity-55">
              <span className="absolute left-1/2 top-0 h-1.5 w-[1px] -translate-x-1/2 bg-[#e6e8e3]" />
              <span className="absolute bottom-0 left-1/2 h-1.5 w-[1px] -translate-x-1/2 bg-[#e6e8e3]" />
              <span className="absolute left-0 top-1/2 h-[1px] w-1.5 -translate-y-1/2 bg-[#e6e8e3]" />
              <span className="absolute right-0 top-1/2 h-[1px] w-1.5 -translate-y-1/2 bg-[#e6e8e3]" />
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* Visceral Reticle Hitmarker Flash (Armor/Steel vs Flesh vs Kill)     */}
      {/* =================================================================== */}
      {hitMarker && (
        <div key={hitMarker.id} className="fixed inset-0 z-20 flex items-center justify-center">
          <svg
            viewBox="0 0 64 64"
            className={
              hitMarker.kind === 'headshot' || hitMarker.kind === 'kill'
                ? 'h-14 w-14 animate-ping'
                : 'h-10 w-10'
            }
            style={{ animationDuration: '240ms', animationIterationCount: 1 }}
          >
            {(() => {
              const col =
                hitMarker.kind === 'headshot'
                  ? '#ef4444'
                  : hitMarker.kind === 'kill'
                    ? '#dc2626'
                    : hitMarker.kind === 'flesh'
                      ? '#f87171'
                      : hitMarker.kind === 'steel'
                        ? '#f59e0b'
                        : '#7dd3fc';
              const w = hitMarker.kind === 'headshot' || hitMarker.kind === 'kill' ? 2.6 : 1.8;
              return (
                <>
                  <line x1="16" y1="16" x2="25" y2="25" stroke={col} strokeWidth={w} strokeLinecap="square" />
                  <line x1="48" y1="16" x2="39" y2="25" stroke={col} strokeWidth={w} strokeLinecap="square" />
                  <line x1="16" y1="48" x2="25" y2="39" stroke={col} strokeWidth={w} strokeLinecap="square" />
                  <line x1="48" y1="48" x2="39" y2="39" stroke={col} strokeWidth={w} strokeLinecap="square" />
                  {(hitMarker.kind === 'headshot' || hitMarker.kind === 'kill') && (
                    <circle cx="32" cy="32" r="20" fill="none" stroke={col} strokeWidth="1.2" opacity="0.65" />
                  )}
                </>
              );
            })()}
          </svg>
        </div>
      )}

      {/* =================================================================== */}
      {/* WARDOGS Floating XP, Level-Up & Attachment Unlock Feed              */}
      {/* =================================================================== */}
      {xpFeed.length > 0 && (
        <div className="fixed right-4 top-[42%] z-20 flex w-[260px] -translate-y-1/2 flex-col gap-1.5 sm:right-8">
          {xpFeed.slice(-4).map((item) => (
            <div
              key={item.id}
              className={`mil-panel border-r-2 px-3 py-1.5 text-right shadow-lg ${
                item.tone === 'level'
                  ? 'border-r-[#d99b26] bg-[#1c1608]/92'
                  : item.tone === 'unlock'
                    ? 'border-r-[#8ec07c] bg-[#101c12]/92'
                    : 'border-r-[#d99b26]/75 bg-[#0b0e11]/85'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-[0.12em]">
                <span className="truncate text-[#e6e8e3]">{item.label}</span>
                <span
                  className={`shrink-0 tabular-nums ${
                    item.tone === 'unlock' ? 'text-[#8ec07c]' : 'text-[#d99b26]'
                  }`}
                >
                  {item.xpText}
                </span>
              </div>
              {item.sublabel && (
                <div className="mt-0.5 truncate text-[9px] uppercase tracking-[0.1em] text-[#9aa396]">
                  {item.sublabel}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* =================================================================== */}
      {/* Rewarding WARDOGS / Hell-Let-Loose Tactical Kill Confirmation       */}
      {/* =================================================================== */}
      {killBanner && (
        <div
          key={killBanner.id}
          className="fixed left-1/2 top-[76px] z-20 w-[min(90vw,360px)] -translate-x-1/2 sm:top-[84px]"
        >
          <div
            className={`mil-panel px-3.5 py-2 text-center shadow-2xl ${
              killBanner.headshot
                ? 'border-l-2 border-r-2 border-[#ef4444] bg-[#1a0a0c]/92'
                : 'border-l-2 border-r-2 border-[#d99b26] bg-[#121417]/90'
            }`}
          >
            <div className="flex items-center justify-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em]">
              <span className={killBanner.headshot ? 'text-red-400' : 'text-[#d99b26]'}>
                {killBanner.headshot ? 'HEADSHOT // NEUTRALIZED' : 'TARGET NEUTRALIZED'}
              </span>
              <span className="border border-white/15 bg-black/40 px-1.5 py-0.5 text-[9px] text-[#e6e8e3] tabular-nums">
                #{killBanner.totalKills}
              </span>
            </div>
            <div className="mt-0.5 truncate text-[10px] font-semibold text-[#e6e8e3]">
              {killBanner.targetLabel}
            </div>
            <div className="mt-1 flex items-center justify-center gap-2.5 text-[9px] uppercase tracking-[0.12em] text-[#9aa396] tabular-nums">
              <span className="text-[#d99b26] font-bold">{killBanner.rangeM}M</span>
              <span>·</span>
              <span className="text-red-300 font-bold">{killBanner.zone}</span>
              <span>·</span>
              <span>{Math.round(killBanner.impactVelMs)} m/s</span>
              <span>·</span>
              <span>{Math.round(killBanner.energyJ)} J</span>
              <span>·</span>
              <span>{killBanner.tofS.toFixed(2)}s</span>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* Blood-Loss Shock Vignette                                           */}
      {/* =================================================================== */}
      {physiology.shockClass >= 2 && (
        <div
          className="fixed inset-0 transition-opacity duration-300"
          style={{
            background: `radial-gradient(circle, transparent 48%, rgba(153, 27, 27, ${
              physiology.shockClass === 2 ? 0.25 : physiology.shockClass === 3 ? 0.52 : 0.75
            }) 100%)`,
          }}
        />
      )}

      {/* =================================================================== */}
      {/* TOP-LEFT: Ultra-Clean Minimal Tactical Toolbar                      */}
      {/* =================================================================== */}
      <div
        className="pointer-events-auto fixed safe-top safe-left flex items-center gap-1"
        style={{ transform: `scale(${hudScale})`, transformOrigin: 'top left' }}
      >
        <ToolbarBtn
          icon={<Menu className="h-3.5 w-3.5" />}
          label="MENU"
          title="Menu (ESC)"
          onClick={onOpenMenu ?? onOpenSettings ?? onOpenArmory}
          accent="olive"
        />
        <ToolbarBtn
          icon={<Shield className="h-3.5 w-3.5" />}
          label="ARMORY"
          title="Armory & Roles (TAB)"
          onClick={onOpenArmory}
        />
        <ToolbarBtn
          icon={<Target className="h-3.5 w-3.5" />}
          label="DOPE"
          title="DOPE Ballistics Card (K)"
          onClick={onOpenDope}
        />
        <ToolbarBtn
          icon={<Database className="h-3.5 w-3.5" />}
          label="UE5.8"
          title="UE 5.8 Export & Verification Lab (U)"
          onClick={onOpenUE58}
          className="hidden sm:inline-flex"
        />
        {onOpenSettings && (
          <ToolbarBtn
            icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
            label="CFG"
            title="Settings & Controls"
            onClick={onOpenSettings}
            className="hidden md:inline-flex"
          />
        )}
        {onOpenGunsmith && (
          <ToolbarBtn
            icon={<Wrench className="h-3.5 w-3.5" />}
            label={`MOD · LV.${snapshot.progression.weapons[weapon.weapon.id]?.level ?? 1}`}
            title="Open 3D Gunsmith Workbench"
            onClick={onOpenGunsmith}
            className="hidden sm:inline-flex"
            accent="amber"
          />
        )}
        <div className="hidden lg:flex items-center gap-1.5 border border-[#e6e8e3]/15 bg-[#0b0e11]/82 px-2 py-1 text-[9.5px] font-bold uppercase tracking-[0.1em] tabular-nums">
          <span className="text-[#d99b26]">{snapshot.progression.rankCode}</span>
          <span className="text-[#e6e8e3]">LV.{snapshot.progression.operatorLevel}</span>
        </div>
        <ToolbarBtn
          icon={<RotateCcw className="h-3.5 w-3.5" />}
          label="RST"
          title="Reset Targets (T)"
          onClick={onResetTargets}
          className="hidden lg:inline-flex"
        />
        <ToolbarBtn
          icon={effectiveFs ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          label={effectiveFs ? 'EXIT FS' : 'FULL'}
          title="Toggle Fullscreen"
          onClick={handleFullscreen}
          className="hidden sm:inline-flex"
          accent={effectiveFs ? 'olive' : 'amber'}
        />
      </div>

      {/* Smartphone (< sm) Compact Top-Right Utility Icons (UE5.8 + Fullscreen) */}
      <div
        className="pointer-events-auto fixed safe-top safe-right flex items-center gap-1 sm:hidden"
        style={{ transform: `scale(${hudScale})`, transformOrigin: 'top right' }}
      >
        <ToolbarBtn
          icon={<Database className="h-3.5 w-3.5" />}
          label="UE5.8"
          title="UE 5.8 Lab"
          onClick={onOpenUE58}
        />
        <ToolbarBtn
          icon={effectiveFs ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          label="FS"
          title="Toggle Fullscreen"
          onClick={handleFullscreen}
          accent={effectiveFs ? 'olive' : 'amber'}
        />
      </div>

      {/* =================================================================== */}
      {/* TOP-CENTER: Enfusion-Style Sliding Azimuth Compass Ribbon           */}
      {/* =================================================================== */}
      <div
        className="fixed safe-top left-1/2 -translate-x-1/2 flex flex-col items-center"
        style={{ transform: `translateX(-50%) scale(${hudScale})`, transformOrigin: 'top center' }}
      >
        {/* Sliding Compass Strip */}
        <div className="relative h-7 w-[148px] sm:w-[270px] md:w-[330px] overflow-hidden border-b border-[#e6e8e3]/20 bg-[#0b0e11]/72 backdrop-blur-sm">
          {/* Center Fixed Tactical Amber Caret */}
          <div className="pointer-events-none absolute left-1/2 top-0 z-10 -translate-x-1/2 flex flex-col items-center">
            <div className="h-0 w-0 border-l-[4px] border-r-[4px] border-t-[5px] border-l-transparent border-r-transparent border-t-[#d99b26]" />
            <div className="h-2.5 w-px bg-[#d99b26]/70" />
          </div>

          {/* Scrolling Degree & Cardinal Tape */}
          <div className="compass-mask relative h-full w-full overflow-hidden">
            <div
              className="absolute top-0 h-full will-change-transform"
              style={{
                left: '50%',
                transform: `translate3d(${-headingDeg * COMPASS_PX_PER_DEG}px, 0, 0)`,
              }}
            >
              {COMPASS_TICKS.map((deg) => {
                const norm = ((deg % 360) + 360) % 360;
                const cardinal = CARDINAL_LABELS[norm];
                const isMajor = norm % 45 === 0;
                const isNorth = norm === 0;
                return (
                  <div
                    key={deg}
                    className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
                    style={{ left: `${deg * COMPASS_PX_PER_DEG}px` }}
                  >
                    <div
                      className={
                        isNorth
                          ? 'h-2.5 w-[1.5px] bg-[#d99b26]'
                          : isMajor
                            ? 'h-2 w-px bg-[#e6e8e3]/80'
                            : 'h-1.5 w-px bg-[#9aa396]/50'
                      }
                    />
                    <span
                      className={`mt-0.5 tabular-nums leading-none ${
                        isNorth
                          ? 'text-[10px] font-bold text-[#d99b26]'
                          : cardinal
                            ? 'text-[9px] font-bold text-[#e6e8e3]'
                            : 'text-[8px] text-[#9aa396]'
                      }`}
                    >
                      {cardinal ?? norm.toString().padStart(3, '0')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Compact Bearing + Wind Micro-Tag */}
        <div className="mt-0.5 flex items-center gap-2 bg-[#0b0e11]/75 px-2 py-0.5 text-[9px] sm:text-[10px] uppercase tracking-[0.12em] border border-[#e6e8e3]/12 tabular-nums">
          <span className="font-bold text-[#d99b26]">
            {Math.round(headingDeg).toString().padStart(3, '0')}° {getCardinal(headingDeg)}
          </span>
          <span className="text-[#e6e8e3]/20">|</span>
          <span className="flex items-center gap-1 text-[#e6e8e3]/90">
            <Wind className="h-2.5 w-2.5 text-[#9aa396]" />
            <span>
              {atmosphere.windMs.toFixed(1)}m/s {Math.round(atmosphere.windAzDeg).toString().padStart(3, '0')}°
            </span>
          </span>
          {!minimalHud && (
            <span className="hidden md:inline text-[#9aa396]">
              · {atmosphere.tempC.toFixed(0)}°C · {atmosphere.pressureHpa.toFixed(0)}hPa
            </span>
          )}
          {confirmedKills > 0 && (
            <span className="border-l border-[#e6e8e3]/20 pl-2 font-bold text-red-400">
              KILLS {confirmedKills}
            </span>
          )}
        </div>

        {/* Subtle Pointer-Lock Prompt (desktop mouse only) */}
        {showClickToAim && (
          <button
            type="button"
            onClick={onRequestLock}
            className="pointer-events-auto mt-1 border border-[#d99b26]/60 bg-[#0b0e11]/88 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-[#d99b26] hover:bg-[#d99b26]/20 cursor-pointer"
          >
            CLICK VIEWPORT TO AIM
          </button>
        )}
      </div>

      {/* =================================================================== */}
      {/* TOP-RIGHT: Impact Telemetry Banner, UE 5.8 Line & Event Feed        */}
      {/* =================================================================== */}
      <div
        className="fixed top-11 sm:top-2 right-2 flex w-[188px] sm:w-[248px] flex-col gap-1.5"
        style={{ transform: `scale(${hudScale})`, transformOrigin: 'top right' }}
      >
        {/* Subtle UE 5.8 Transform Line (hidden on < sm or when minimalHud is enabled) */}
        {!minimalHud && (
          <div className="hidden sm:block mil-panel px-2.5 py-1.5 text-[10px] tabular-nums">
            <div className="flex items-center justify-between gap-2 text-[9px] uppercase tracking-[0.14em] text-[#9aa396]">
              <span className="truncate">{backendLabel}</span>
              {typeof liveFps === 'number' && (
                <span
                  className={
                    liveFps >= 55
                      ? 'text-[#84cc16] font-bold shrink-0'
                      : liveFps >= 35
                        ? 'text-[#d99b26] font-bold shrink-0'
                        : 'text-[#ef4444] font-bold shrink-0'
                  }
                >
                  {liveFps} FPS
                </span>
              )}
              <span className="text-[#73885c] shrink-0">UE5.8 Z-UP</span>
            </div>
            <div className="mt-0.5 flex items-center justify-between text-[10px] text-[#e6e8e3]/85">
              <span>X:{player.ue58Transform.Location_cm.X.toFixed(0)}</span>
              <span>Y:{player.ue58Transform.Location_cm.Y.toFixed(0)}</span>
              <span>Z:{player.ue58Transform.Location_cm.Z.toFixed(0)}cm</span>
            </div>
          </div>
        )}

        {/* Compact Impact Telemetry Banner */}
        {lastShotTelemetry && (
          <div className="mil-panel mil-bracket-amber border-[#d99b26]/40 px-2.5 py-1.5 tabular-nums">
            <div className="flex items-center justify-between gap-1 text-[9px] font-bold uppercase tracking-[0.14em]">
              <span className="text-[#d99b26] truncate">{lastShotTelemetry.targetLabel}</span>
              <span className="text-[#e6e8e3] shrink-0">{lastShotTelemetry.rangeM}M</span>
            </div>
            <div className="mt-1 flex items-center justify-between gap-1 text-[10px]">
              <span className="uppercase text-[#9aa396]">
                <strong className="text-[#e6e8e3]">{lastShotTelemetry.zone}</strong>
              </span>
              <span
                className={`px-1 py-px text-[9px] font-bold uppercase tracking-[0.1em] ${
                  lastShotTelemetry.zone === 'steel'
                    ? 'bg-[#d99b26]/25 text-[#d99b26]'
                    : lastShotTelemetry.penetrated
                      ? 'bg-red-900/60 text-red-300'
                      : 'bg-[#5a6b48]/40 text-[#e6e8e3]'
                }`}
              >
                {lastShotTelemetry.zone === 'steel'
                  ? 'AR500'
                  : lastShotTelemetry.penetrated
                    ? 'PEN'
                    : 'STOP'}
              </span>
            </div>
            <div className="mt-1 grid grid-cols-3 gap-1 border-t border-[#e6e8e3]/10 pt-1 text-[9px] text-[#9aa396]">
              <div>
                <span className="block text-[8px]">VEL</span>
                <strong className="text-[#e6e8e3]">{lastShotTelemetry.impactVelMs.toFixed(0)}m/s</strong>
              </div>
              <div>
                <span className="block text-[8px]">MACH</span>
                <strong className="text-[#e6e8e3]">{lastShotTelemetry.impactMach.toFixed(2)}M</strong>
              </div>
              <div>
                <span className="block text-[8px]">KE</span>
                <strong className="text-[#e6e8e3]">{lastShotTelemetry.energyJ.toFixed(0)}J</strong>
              </div>
            </div>
          </div>
        )}

        {/* Compact Event Feed */}
        {visibleFeed.length > 0 && (
          <div className="hidden sm:flex flex-col gap-1">
            {visibleFeed.map((m) => (
              <div
                key={m.id}
                className={`mil-panel border-l-2 px-2 py-1 text-[10px] leading-tight ${
                  m.tone === 'hit'
                    ? 'border-l-[#d99b26] text-[#e6e8e3]'
                    : m.tone === 'warn'
                      ? 'border-l-red-500 text-red-200'
                      : m.tone === 'qual'
                        ? 'border-l-[#73885c] text-[#e6e8e3]'
                        : 'border-l-[#9aa396]/50 text-[#9aa396]'
                }`}
              >
                {m.text}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* VEHICLE INTERACT PROMPT & OPEN-GRID 4-WHEEL TELEMETRY DASH          */}
      {/* =================================================================== */}
      {player.nearVehicleLabel && !player.inVehicleId && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-20 -translate-x-1/2 border border-[#d99b26]/70 bg-[#0b0e11]/88 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#e6e8e3] shadow-lg backdrop-blur-sm">
          <span className="mr-1.5 border border-[#d99b26] bg-[#d99b26]/20 px-1.5 py-0.5 text-[#d99b26]">F</span>
          ENTER {player.nearVehicleLabel}
        </div>
      )}

      {player.inVehicleId && (() => {
        const activeVeh = snapshot.vehicles.find((v) => v.instanceId === player.inVehicleId);
        if (!activeVeh) return null;
        const gearLabel = activeVeh.gear === 0 ? 'R' : activeVeh.gear === 1 ? 'N' : `${activeVeh.gear - 1}`;
        return (
          <div className="pointer-events-none fixed bottom-20 left-1/2 z-20 -translate-x-1/2 mil-panel mil-bracket px-3.5 py-2 backdrop-blur-md">
            <div className="flex items-center justify-between gap-4 border-b border-[#e6e8e3]/12 pb-1 text-[10px] font-bold uppercase tracking-[0.14em]">
              <span className="text-[#d99b26]">{activeVeh.name}</span>
              <span className="text-[#9aa396]">OPEN-GRID MF 6.2 TYRES · [F] EXIT · [SPACE] HANDBRAKE</span>
            </div>
            <div className="mt-1.5 flex items-center gap-4 tabular-nums">
              <div>
                <div className="text-2xl font-black leading-none text-[#e6e8e3]">
                  {Math.round(activeVeh.speedKmh)}
                </div>
                <div className="text-[8px] uppercase tracking-[0.16em] text-[#9aa396]">KM/H</div>
              </div>
              <div className="border-l border-[#e6e8e3]/15 pl-3">
                <div className="text-sm font-bold text-[#d99b26]">
                  G{gearLabel} · {Math.round(activeVeh.engineRpm)} RPM
                </div>
                <div className="text-[9px] text-[#9aa396]">
                  WATER {snapshot.weather.surfaceWaterMm.toFixed(1)}mm · VIS {Math.round(snapshot.weather.visibilityM)}m
                </div>
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 border-l border-[#e6e8e3]/15 pl-3 text-[9px]">
                {activeVeh.wheels.map((w) => (
                  <div
                    key={w.id}
                    className={
                      w.punctured
                        ? 'font-bold text-red-400'
                        : w.hydroplaningLift > 0.15
                          ? 'text-sky-300'
                          : 'text-[#b9cfa2]'
                    }
                  >
                    {w.id}: {Math.round(w.pressureKpa)}kPa {Math.round(w.surfaceTempC)}°C
                    {w.punctured ? ' FLAT' : ''}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* =================================================================== */}
      {/* BOTTOM-LEFT: Arma Reforger Stance Silhouette, Stamina & ATLS Trauma */}
      {/* =================================================================== */}
      <div
        className="fixed safe-bottom safe-left flex flex-col gap-1"
        style={{ transform: `scale(${hudScale})`, transformOrigin: 'bottom left' }}
      >
        {/* Active TCCC Med Application Progress */}
        {physiology.activeMed && (
          <div className="mil-panel-olive w-[196px] sm:w-[238px] px-2.5 py-1.5">
            <div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-[0.12em] text-[#e6e8e3] tabular-nums">
              <span className="truncate">TCCC: {physiology.activeMed.itemName}</span>
              <span className="text-[#d99b26]">{physiology.activeMed.remainingS.toFixed(1)}S</span>
            </div>
            <div className="mt-1 h-1 w-full bg-[#0b0e11]">
              <div
                className="h-full bg-[#73885c]"
                style={{
                  width: `${Math.round(
                    (1 - physiology.activeMed.remainingS / Math.max(0.1, physiology.activeMed.totalS)) * 100,
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Quick TCCC Medical Apply Buttons (shown when injured) */}
        {hasTrauma && (
          <div className="pointer-events-auto flex flex-wrap gap-1 max-w-[240px]">
            {Object.entries(snapshot.medicalInventory)
              .filter(([, qty]) => qty > 0)
              .slice(0, 4)
              .map(([id, qty]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onUseMed(id)}
                  className="border border-[#73885c] bg-[#182015]/90 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.1em] text-[#e6e8e3] hover:bg-[#5a6b48] cursor-pointer"
                >
                  {DT_Medical[id]?.name.split(' ')[0]} ({qty})
                </button>
              ))}
          </div>
        )}

        {/* Main Stance + Vitals Tactical Module */}
        <div className="mil-panel mil-bracket flex items-center gap-2 sm:gap-2.5 px-2 py-1.5 sm:px-2.5 sm:py-2">
          {/* Arma Reforger Dynamic Stance Silhouette SVG */}
          <div className="relative flex h-13 w-11 sm:h-14 sm:w-12 shrink-0 flex-col items-center justify-center border border-[#e6e8e3]/12 bg-[#0b0e11]/80">
            <StanceSilhouetteSvg stance={player.stance} lean={player.lean} />
            <span
              className={`mt-0.5 text-[7px] font-bold uppercase tracking-[0.12em] ${
                player.sliding
                  ? 'text-[#d99b26]'
                  : !player.grounded
                    ? 'text-sky-300'
                    : player.stance === 'prone'
                      ? 'text-[#a3be8c]'
                      : 'text-[#9aa396]'
              }`}
            >
              {player.sliding ? 'SLIDE' : !player.grounded ? 'AIR' : player.stance.toUpperCase()}
            </span>
            {/* Subtle lean direction chevrons */}
            {player.lean < -0.15 && (
              <span className="absolute left-0.5 top-0.5 text-[8px] font-bold text-[#d99b26]">◀</span>
            )}
            {player.lean > 0.15 && (
              <span className="absolute right-0.5 top-0.5 text-[8px] font-bold text-[#d99b26]">▶</span>
            )}
          </div>

          {/* Stamina, Shock Class, Bleed Alerts & 5-Zone Micro-Bars */}
          <div className="min-w-[104px] sm:min-w-[152px] space-y-1">
            {/* Top Status Line: Shock Class + Blood mL */}
            <div className="flex items-center justify-between gap-2 text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.1em] tabular-nums">
              <span className={shockColor}>CLS {romanShock(physiology.shockClass)}</span>
              <span className="text-[#e6e8e3]">{Math.round(physiology.bloodMl)}ML</span>
            </div>

            {/* Thin Stamina Bar */}
            <div className="flex items-center gap-1.5">
              <span className="text-[8px] font-bold uppercase tracking-[0.14em] text-[#9aa396]">STM</span>
              <div className="h-1 flex-1 bg-[#181d23]">
                <div
                  className={`h-full transition-all duration-150 ${
                    physiology.stamina < 18
                      ? 'bg-red-500'
                      : physiology.stamina < 38
                        ? 'bg-[#d99b26]'
                        : 'bg-[#73885c]'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, physiology.stamina))}%` }}
                />
              </div>
              <span className="hidden sm:inline text-[9px] tabular-nums text-[#9aa396]">
                {Math.round(physiology.stamina)}%
              </span>
            </div>

            {/* Active Bleed / Fracture Critical Badges */}
            {(physiology.arterialBleeds > 0 || physiology.venousBleeds > 0 || physiology.legFracture) && (
              <div className="flex flex-wrap items-center gap-1 text-[8px] font-bold uppercase tracking-[0.1em]">
                {physiology.arterialBleeds > 0 && (
                  <span className="bg-red-700/90 px-1 py-px text-[#e6e8e3] animate-pulse">
                    ART x{physiology.arterialBleeds}
                  </span>
                )}
                {physiology.venousBleeds > 0 && (
                  <span className="bg-orange-700/85 px-1 py-px text-[#e6e8e3]">
                    VEN x{physiology.venousBleeds}
                  </span>
                )}
                {physiology.legFracture && (
                  <span className="bg-[#d99b26]/90 px-1 py-px text-[#0b0e11]">FRACTURE</span>
                )}
              </div>
            )}

            {/* 5-Zone Micro-Bars (hidden on narrow mobile when healthy, or in minimalHud when healthy) */}
            {(!minimalHud || anyZoneDamaged) && (
              <div className={`${anyZoneDamaged ? 'grid' : 'hidden sm:grid'} grid-cols-5 gap-1 pt-0.5`}>
                {(
                  [
                    ['head', 'HD'],
                    ['thorax', 'TH'],
                    ['abdomen', 'AB'],
                    ['arms', 'AR'],
                    ['legs', 'LG'],
                  ] as const
                ).map(([zone, short]) => {
                  const pct = Math.max(0, Math.min(100, Math.round((physiology.zones[zone] / physiology.maxZones[zone]) * 100)));
                  const barColor =
                    pct < 45 ? 'bg-red-500' : pct < 80 ? 'bg-[#d99b26]' : 'bg-[#73885c]';
                  return (
                    <div key={zone} className="flex flex-col gap-0.5">
                      <div className="h-1 w-full bg-[#181d23]">
                        <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-center text-[7px] uppercase tracking-[0.08em] text-[#9aa396]">
                        {short}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Armor Micro-Line (desktop non-minimal only) */}
            {!minimalHud && (
              <div className="hidden md:flex items-center justify-between border-t border-[#e6e8e3]/10 pt-1 text-[9px] text-[#9aa396] tabular-nums">
                <span className="truncate max-w-[96px]">
                  {physiology.armor.level > 0 ? physiology.armor.name.split(' ')[0] : 'NO ARMOR'}
                </span>
                <span>
                  {physiology.armor.level > 0
                    ? `${Math.round(physiology.armorIntegrity)}/${physiology.armor.maxIntegrity}`
                    : `${physiology.loadKg.toFixed(1)}KG`}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* BOTTOM-RIGHT: WARDOGS / Arma Reforger Weapon & Fire-Mode Block      */}
      {/* =================================================================== */}
      <div
        className="fixed safe-bottom safe-right"
        style={{ transform: `scale(${hudScale})`, transformOrigin: 'bottom right' }}
      >
        <div className="mil-panel mil-bracket w-[158px] sm:w-[232px] px-2.5 py-1.5 sm:px-3 sm:py-2">
          {/* Weapon Name + Round Counter */}
          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] sm:text-xs font-bold uppercase tracking-[0.12em] text-[#e6e8e3] truncate">
                {weapon.weapon.name}
              </div>
              {!minimalHud && (
                <div className="hidden sm:block text-[9px] uppercase tracking-[0.1em] text-[#9aa396] truncate">
                  {weapon.ammo.name}
                </div>
              )}
            </div>

            <div className="text-right tabular-nums shrink-0 leading-none">
              <span
                className={`text-lg sm:text-2xl font-bold ${
                  emptyAmmo ? 'text-red-500' : lowAmmo ? 'text-[#d99b26]' : 'text-[#e6e8e3]'
                }`}
              >
                {weapon.magAmmo.toString().padStart(2, '0')}
              </span>
              <span className="ml-1 text-[10px] sm:text-xs text-[#9aa396]">/{weapon.reserveAmmo}</span>
            </div>
          </div>

          {/* Magazine Bar or Reload Progress Bar */}
          <div className="mt-1.5 h-1.5 w-full bg-[#181d23] overflow-hidden">
            {weapon.reloading ? (
              <div
                className="h-full bg-[#d99b26]"
                style={{ width: `${Math.round(weapon.reloadProgress * 100)}%` }}
              />
            ) : (
              <div
                className={`h-full transition-all duration-100 ${
                  emptyAmmo ? 'bg-red-500' : lowAmmo ? 'bg-[#d99b26]' : 'bg-[#e6e8e3]/85'
                }`}
                style={{ width: `${Math.round(magRatio * 100)}%` }}
              />
            )}
          </div>

          {/* Fire-Mode Selector Pips + Zeroing Distance */}
          <div className="mt-1.5 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              {weapon.weapon.modes.map((mode) => {
                const active = mode === weapon.fireMode;
                return (
                  <span
                    key={mode}
                    className={`inline-flex items-center gap-0.5 border px-1 py-px text-[8px] font-bold uppercase tracking-[0.1em] ${
                      active
                        ? 'border-[#d99b26] bg-[#d99b26]/20 text-[#d99b26]'
                        : 'border-[#e6e8e3]/12 bg-[#0b0e11]/70 text-[#9aa396]/65'
                    }`}
                  >
                    {active && <span className="h-1 w-1 bg-[#d99b26]" />}
                    {mode}
                  </span>
                );
              })}
            </div>

            <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.12em] text-[#d99b26] tabular-nums shrink-0">
              {weapon.zeroDistM}M
            </span>
          </div>

          {/* Optic Label + Slim Barrel Heat Bar */}
          <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-[#e6e8e3]/10 pt-1 text-[9px] text-[#9aa396]">
            <span className="flex items-center gap-1 truncate uppercase tracking-[0.08em]">
              <Crosshair className="h-2.5 w-2.5 text-[#73885c] shrink-0" />
              <span className="truncate">{optic.name}</span>
            </span>

            <div className="flex items-center gap-1 shrink-0" title={`Barrel ${weapon.barrelTempC.toFixed(0)}°C`}>
              <span className="text-[8px] uppercase tracking-[0.1em]">BBL</span>
              <div className="h-1 w-9 sm:w-12 bg-[#181d23]">
                <div
                  className={`h-full transition-all ${
                    barrelHeatPct > 70
                      ? 'bg-red-500'
                      : barrelHeatPct > 35
                        ? 'bg-[#d99b26]'
                        : 'bg-[#5a6b48]'
                  }`}
                  style={{ width: `${Math.max(4, barrelHeatPct)}%` }}
                />
              </div>
            </div>
          </div>

          {weapon.reloading && (
            <div className="mt-1 text-right text-[9px] font-bold uppercase tracking-[0.14em] text-[#d99b26] tabular-nums">
              RELOADING {Math.round(weapon.reloadProgress * 100)}%
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   Minimal Top Toolbar Button Primitive
   ============================================================================ */

const ToolbarBtn: React.FC<{
  icon: React.ReactNode;
  label: string;
  title: string;
  onClick: () => void;
  className?: string;
  accent?: 'default' | 'olive' | 'amber';
}> = ({ icon, label, title, onClick, className = '', accent = 'default' }) => {
  const accentStyle =
    accent === 'olive'
      ? 'border-[#5a6b48]/70 bg-[#5a6b48]/25 text-[#e6e8e3] hover:bg-[#5a6b48]/45'
      : accent === 'amber'
        ? 'border-[#d99b26]/60 bg-[#0b0e11]/82 text-[#d99b26] hover:bg-[#d99b26]/20'
        : 'border-[#e6e8e3]/15 bg-[#0b0e11]/80 text-[#e6e8e3]/90 hover:border-[#d99b26]/60 hover:text-[#e6e8e3]';

  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`inline-flex h-7 sm:h-7 items-center justify-center gap-1 border px-1.5 sm:px-2 text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.12em] backdrop-blur-sm transition-colors cursor-pointer ${accentStyle} ${className}`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="hidden md:inline">{label}</span>
    </button>
  );
};

/* ============================================================================
   Arma Reforger-Style Dynamic Stance Silhouette SVG (Tilts with Q/E Lean)
   ============================================================================ */

const StanceSilhouetteSvg: React.FC<{ stance: Stance; lean: number }> = ({ stance, lean }) => {
  const leanDeg = Math.max(-1, Math.min(1, lean)) * 14;
  const fill = '#e6e8e3';
  const rifleFill = '#d99b26';

  return (
    <svg viewBox="0 0 64 64" className="h-9 w-9 sm:h-11 sm:w-11 overflow-visible">
      {/* Ground reference tick */}
      <line x1="8" y1="58" x2="56" y2="58" stroke="rgba(230,232,227,0.22)" strokeWidth="1" />

      <g
        style={{
          transform: `rotate(${leanDeg}deg)`,
          transformOrigin: stance === 'prone' ? '32px 52px' : '32px 56px',
          transition: 'transform 100ms ease-out',
        }}
      >
        {stance === 'stand' && (
          <>
            {/* Helmeted Head */}
            <circle cx="30" cy="11" r="4.5" fill={fill} />
            <path d="M25 10 Q30 5 35.5 10 L35 12 H25 Z" fill="#73885c" />
            {/* Torso / Plate Carrier */}
            <path d="M24 17 H36 L37 33 H23 Z" fill={fill} />
            {/* Rifle held at tactical ready */}
            <path d="M28 23 L48 19 L49 21.5 L34 25 L31 28 L27 26 Z" fill={rifleFill} />
            {/* Legs */}
            <path d="M24 33 L21 57 H26 L29 41 L32 41 L35 57 H40 L36 33 Z" fill={fill} />
          </>
        )}

        {stance === 'crouch' && (
          <>
            {/* Helmeted Head */}
            <circle cx="29" cy="21" r="4.5" fill={fill} />
            <path d="M24 20 Q29 15 34.5 20 L34 22 H24 Z" fill="#73885c" />
            {/* Forward-leaning Torso */}
            <path d="M23 27 H35 L34 42 H22 Z" fill={fill} />
            {/* Shouldered Rifle */}
            <path d="M31 29 L52 27 L52 29.5 L34 32 L30 34 Z" fill={rifleFill} />
            {/* Kneeling Legs */}
            <path d="M22 42 L17 57 H26 L28 48 L35 48 L38 57 H44 L39 42 Z" fill={fill} />
          </>
        )}

        {stance === 'prone' && (
          <>
            {/* Flat Prone Body */}
            <path d="M10 52 L24 48 L41 47 L42 54 L11 56 Z" fill={fill} />
            {/* Helmeted Head Raised Slightly */}
            <circle cx="44" cy="44" r="4" fill={fill} />
            <path d="M40 43 Q44 39 48.5 43 L48 45 H40 Z" fill="#73885c" />
            {/* Extended Rifle & Bipod */}
            <path d="M43 47 L59 45.5 L59 48 L44 50 Z" fill={rifleFill} />
            <line x1="53" y1="48" x2="55" y2="57" stroke={rifleFill} strokeWidth="1.4" />
            <line x1="53" y1="48" x2="50" y2="57" stroke={rifleFill} strokeWidth="1.4" />
          </>
        )}
      </g>
    </svg>
  );
};
