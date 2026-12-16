'use client';

import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronRight,
  Clock,
  Crosshair,
  Database,
  FileText,
  Gamepad2,
  Keyboard,
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Play,
  Save,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Target,
  Thermometer,
  Users,
  Wind,
  Wrench,
} from 'lucide-react';
import type { OpenGridWeatherPreset } from '@/core';
import type { SimSnapshot } from '@/core/types';
import {
  DT_Armor_NIJ010107,
  DT_Attachments,
  DT_Medical,
  DT_Operations,
  DT_Roles,
  DT_Sectors,
  DT_Squads,
  DT_Weapons,
} from '@/data';
import type { AttachmentSlot } from '@/data/schemas';
import { WardogsCareerPanel } from './WardogsCareerPanel';
import { WardogsGunsmithPanel } from './WardogsGunsmithPanel';

export interface InputDeviceStatus {
  activeDevice: 'kbm' | 'gamepad' | 'touch';
  gamepadConnected: boolean;
  gamepadName: string | null;
}

export type WardogsMenuTab = 'deploy' | 'gunsmith' | 'loadouts' | 'career' | 'debrief';

export interface StartMenuOverlayProps {
  snapshot: SimSnapshot;
  backendLabel: string;
  hasDeployed: boolean;
  isFullscreen?: boolean;
  deviceStatus?: InputDeviceStatus;
  initialTab?: WardogsMenuTab;
  onTabChange?: (tab: WardogsMenuTab) => void;
  onDeploy: () => void;
  onFinishSortie?: () => void;
  onOpenArmory: () => void;
  onOpenSettings: () => void;
  onOpenDope: () => void;
  onOpenUE58: () => void;
  onSelectSector: (sectorId: string) => void;
  onLoadCustomCoords?: (latDeg: number, lonDeg: number, label: string) => void;
  osmStatus?: string;
  onToggleFullscreen?: () => void;
  // WARDOGS Pre-Match, Gunsmith & Progression handlers
  onSelectOperation?: (operationId: string) => void;
  onSelectSquad?: (squadId: string) => void;
  onSelectRole?: (roleId: string) => void;
  onSelectWeapon?: (weaponId: string) => void;
  onSelectArmor?: (armorId: string) => void;
  onSelectWeatherPreset?: (preset: OpenGridWeatherPreset) => void;
  onSetLocalHour?: (hour: number) => void;
  onEquipAttachment?: (weaponId: string, slot: AttachmentSlot, attachmentId: string) => void;
  onResetWeapon?: (weaponId: string) => void;
  onToggleSandboxUnlock?: (enabled: boolean) => void;
  onApplyPreset?: (index: number) => void;
  onSavePreset?: (index: number) => void;
  onChangeCallsign?: (callsign: string) => void;
  onOrbitWeapon?: (deltaYaw: number, deltaPitch: number) => void;
  onZoomWeapon?: (delta: number) => void;
  onResetOrbit?: () => void;
}

function shortSectorName(id: string, fallback: string): string {
  if (id === 'thessalia_range') return 'THESSALIA';
  if (id === 'lemnos_airfield') return 'LIMNOS 1:1';
  if (id === 'alpine_ridge') return 'KAIMAKTSALAN';
  if (id === 'boreal_bog') return 'ROVANIEMI';
  return fallback.split(' ')[0].toUpperCase();
}

function formatGamepadLabel(name: string | null): string {
  if (!name) return 'CONTROLLER';
  const lower = name.toLowerCase();
  if (lower.includes('dualsense')) return 'DUALSENSE';
  if (lower.includes('dualshock') || lower.includes('sony') || lower.includes('playstation')) return 'PLAYSTATION';
  if (lower.includes('xbox')) return 'XBOX PAD';
  if (lower.includes('nintendo') || lower.includes('pro controller')) return 'PRO PAD';
  return name.replace(/\(.*?\)/g, '').trim().slice(0, 18).toUpperCase() || 'CONTROLLER';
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
    // Ignore browser gesture or unsupported fullscreen errors
  }
}

export const StartMenuOverlay: React.FC<StartMenuOverlayProps> = ({
  snapshot,
  backendLabel,
  hasDeployed,
  isFullscreen: isFullscreenProp,
  deviceStatus,
  initialTab = 'deploy',
  onTabChange,
  onDeploy,
  onFinishSortie,
  onOpenArmory,
  onOpenSettings,
  onOpenDope,
  onOpenUE58,
  onSelectSector,
  onLoadCustomCoords,
  osmStatus,
  onToggleFullscreen,
  onSelectOperation,
  onSelectSquad,
  onSelectRole,
  onSelectWeapon,
  onSelectArmor,
  onSelectWeatherPreset,
  onSetLocalHour,
  onEquipAttachment,
  onResetWeapon,
  onToggleSandboxUnlock,
  onApplyPreset,
  onSavePreset,
  onChangeCallsign,
  onOrbitWeapon,
  onZoomWeapon,
  onResetOrbit,
}) => {
  const [uncontrolledTab, setUncontrolledTab] = useState<WardogsMenuTab>(initialTab);
  const activeTab: WardogsMenuTab = onTabChange ? initialTab : uncontrolledTab;
  const [internalFullscreen, setInternalFullscreen] = useState(false);
  const [customLat, setCustomLat] = useState('39.9171');
  const [customLon, setCustomLon] = useState('25.2363');
  const [customOpen, setCustomOpen] = useState(false);
  const [detectedDevice, setDetectedDevice] = useState<InputDeviceStatus>({
    activeDevice: 'kbm',
    gamepadConnected: false,
    gamepadName: null,
  });

  useEffect(() => {
    const syncFs = () => setInternalFullscreen(Boolean(document.fullscreenElement));
    syncFs();
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  useEffect(() => {
    if (deviceStatus) return;
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    const poll = () => {
      const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
      const activePad = Array.from(pads).find((p) => p && p.connected) ?? null;
      setDetectedDevice({
        activeDevice: activePad ? 'gamepad' : isTouch ? 'touch' : 'kbm',
        gamepadConnected: Boolean(activePad),
        gamepadName: activePad?.id ?? null,
      });
    };
    poll();
    window.addEventListener('gamepadconnected', poll);
    window.addEventListener('gamepaddisconnected', poll);
    return () => {
      window.removeEventListener('gamepadconnected', poll);
      window.removeEventListener('gamepaddisconnected', poll);
    };
  }, [deviceStatus]);

  const switchTab = (tab: WardogsMenuTab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      setUncontrolledTab(tab);
    }
  };

  const effectiveFullscreen = isFullscreenProp ?? internalFullscreen;
  const effectiveDevice = deviceStatus ?? detectedDevice;

  const handleFullscreenClick = () => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
    } else {
      void safeToggleDocumentFullscreen();
    }
  };

  const { atmosphere, sector, weapon, physiology, progression, weather } = snapshot;
  const activeRole = DT_Roles[snapshot.qualification.activeRoleId];
  const activeOp = DT_Operations.find((o) => o.id === progression.selectedOperationId) ?? DT_Operations[0];
  const activeSquad = DT_Squads.find((s) => s.id === progression.selectedSquadId) ?? DT_Squads[0];
  const activeWeaponMastery = progression.weapons[weapon.weapon.id] ?? { level: 1, xp: 0 };

  const deviceBadge = (() => {
    if (effectiveDevice.gamepadConnected || effectiveDevice.activeDevice === 'gamepad') {
      return {
        label: formatGamepadLabel(effectiveDevice.gamepadName),
        icon: <Gamepad2 className="h-3.5 w-3.5 text-[#d99b26]" />,
      };
    }
    if (effectiveDevice.activeDevice === 'touch') {
      return {
        label: 'TOUCH',
        icon: <Smartphone className="h-3.5 w-3.5 text-[#d99b26]" />,
      };
    }
    return {
      label: 'KB+M',
      icon: <Keyboard className="h-3.5 w-3.5 text-[#9aa396]" />,
    };
  })();

  const mountedModNames = [
    weapon.weapon.attachments.opticId,
    weapon.weapon.attachments.muzzleId,
    weapon.weapon.attachments.barrelId,
    weapon.weapon.attachments.underbarrelId,
    weapon.weapon.attachments.magazineId,
    weapon.weapon.attachments.stockId,
    weapon.weapon.attachments.finishId,
  ]
    .filter((id) => !id.endsWith('_factory') && id !== 'ub_none')
    .map((id) => DT_Attachments[id]?.shortName)
    .filter(Boolean);

  return (
    <div className="fixed inset-0 z-30 flex flex-col select-none overflow-hidden safe-inset">
      {/* Translucent tactical backdrop (lighter in Gunsmith so live 3D weapon is crystal clear) */}
      <div
        className="pointer-events-none fixed inset-0 transition-opacity duration-300"
        style={{
          background:
            activeTab === 'gunsmith'
              ? 'radial-gradient(circle at 50% 48%, rgba(11,14,17,0.12) 0%, rgba(11,14,17,0.64) 68%, rgba(11,14,17,0.92) 100%)'
              : activeTab === 'deploy'
                ? 'linear-gradient(100deg, rgba(11,14,17,0.92) 0%, rgba(11,14,17,0.45) 45%, rgba(11,14,17,0.38) 58%, rgba(11,14,17,0.9) 100%)'
                : 'rgba(11,14,17,0.88)',
        }}
      />
      <div className="pointer-events-none fixed inset-0 mil-grid-bg opacity-45" />

      {/* ====================================================================
          TOP WARDOGS PRE-MATCH COMMAND NAVIGATION BAR
         ==================================================================== */}
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-b border-[#e6e8e3]/15 bg-[#0b0e11]/96 px-3 py-2 sm:px-5">
        {/* Left Brand & Engine Tag */}
        <div className="flex items-center gap-3">
          <div className="border-l-2 border-[#d99b26] pl-2.5 leading-tight">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold uppercase tracking-[0.18em] text-[#e6e8e3] sm:text-base">
                OPEN-MILSIM
              </span>
              <span className="hidden sm:inline-block border border-[#5a6b48]/70 bg-[#5a6b48]/25 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-[#b9cfa2]">
                WARDOGS LOBBY
              </span>
            </div>
            <div className="text-[9px] uppercase tracking-[0.16em] text-[#9aa396]">
              {backendLabel} · 60HZ BALLISTICS
            </div>
          </div>
        </div>

        {/* Center Primary Navigation Tabs */}
        <nav className="flex items-center gap-1 overflow-x-auto" aria-label="Deployment Terminal">
          <NavTabButton
            active={activeTab === 'deploy'}
            icon={<Play className="h-3.5 w-3.5" />}
            label="DEPLOY"
            onClick={() => switchTab('deploy')}
          />
          <NavTabButton
            active={activeTab === 'gunsmith'}
            icon={<Wrench className="h-3.5 w-3.5" />}
            label="GUNSMITH"
            badge={weapon.weapon.customizedCount > 0 ? String(weapon.weapon.customizedCount) : undefined}
            onClick={() => switchTab('gunsmith')}
          />
          <NavTabButton
            active={activeTab === 'loadouts'}
            icon={<Layers className="h-3.5 w-3.5" />}
            label="LOADOUTS"
            onClick={() => switchTab('loadouts')}
          />
          <NavTabButton
            active={activeTab === 'career'}
            icon={<Award className="h-3.5 w-3.5" />}
            label="CAREER & XP"
            onClick={() => switchTab('career')}
          />
          {progression.lastSortieDebrief && (
            <NavTabButton
              active={activeTab === 'debrief'}
              icon={<FileText className="h-3.5 w-3.5" />}
              label="DEBRIEF"
              highlight
              onClick={() => switchTab('debrief')}
            />
          )}
        </nav>

        {/* Right Operator Rank Pill & System Utility Icons */}
        <div className="flex items-center gap-1.5">
          {/* Operator Rank & XP Pill */}
          <button
            type="button"
            onClick={() => switchTab('career')}
            className="hidden md:flex items-center gap-2 border border-[#d99b26]/50 bg-[#12161b] px-2.5 py-1 text-left hover:border-[#d99b26] cursor-pointer"
          >
            <div className="text-right leading-tight tabular-nums">
              <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#e6e8e3]">
                {progression.callsign}
              </div>
              <div className="text-[8.5px] font-semibold uppercase tracking-[0.12em] text-[#d99b26]">
                {progression.rankCode} · LV.{progression.operatorLevel} · {progression.operatorXp.toLocaleString()} XP
              </div>
            </div>
            <div className="h-6 w-1 bg-[#1f262e] overflow-hidden flex flex-col justify-end">
              <div
                className="w-full bg-[#d99b26]"
                style={{ height: `${Math.max(8, Math.round(progression.levelProgress01 * 100))}%` }}
              />
            </div>
          </button>

          <UtilityIconButton title="DOPE Ballistics Card (K)" onClick={onOpenDope}>
            <Target className="h-3.5 w-3.5" />
          </UtilityIconButton>
          <UtilityIconButton title="UE 5.8 Export & Lab (U)" onClick={onOpenUE58}>
            <Database className="h-3.5 w-3.5" />
          </UtilityIconButton>
          <UtilityIconButton title="Settings & Controls" onClick={onOpenSettings}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </UtilityIconButton>
          <UtilityIconButton
            title={effectiveFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            active={effectiveFullscreen}
            onClick={handleFullscreenClick}
          >
            {effectiveFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </UtilityIconButton>
        </div>
      </header>

      {/* ====================================================================
          MAIN TAB CONTENT BODY
         ==================================================================== */}
      <main className="relative z-10 mx-auto flex min-h-0 w-full max-w-[1520px] flex-1 flex-col p-3 sm:p-4 lg:p-5 overflow-hidden">
        {/* TAB 1: PRE-MATCH DEPLOYMENT LOBBY */}
        {activeTab === 'deploy' && (
          <div className="flex min-h-0 flex-1 flex-col justify-between gap-3 overflow-y-auto mil-scroll lg:overflow-hidden">
            <div className="flex min-h-0 flex-1 flex-col justify-between gap-4 lg:flex-row">
              {/* LEFT COLUMN: Operation Mode + Sector & Live Weather */}
              <div className="flex w-full flex-col gap-3 lg:w-[395px] shrink-0 lg:overflow-y-auto mil-scroll pr-0.5">
                {/* Operation Mode Selection */}
                <section className="mil-panel mil-bracket p-3.5">
                  <div className="mb-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aa396]">
                    <span>SELECT OPERATION</span>
                    <span className="text-[#d99b26]">{activeOp.code}</span>
                  </div>
                  <div className="space-y-1.5">
                    {DT_Operations.map((op) => {
                      const selected = op.id === activeOp.id;
                      return (
                        <button
                          key={op.id}
                          type="button"
                          onClick={() => onSelectOperation?.(op.id)}
                          className={`w-full border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                            selected
                              ? 'border-[#d99b26] bg-[#5a6b48]/30'
                              : 'border-[#e6e8e3]/12 bg-[#0b0e11]/80 hover:border-[#e6e8e3]/35'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#e6e8e3]">
                              {op.name}
                            </span>
                            <span
                              className={`shrink-0 border px-1.5 py-0.5 text-[8.5px] font-bold uppercase tabular-nums ${
                                op.xpMultiplier > 1
                                  ? 'border-[#d99b26]/60 bg-[#d99b26]/15 text-[#d99b26]'
                                  : 'border-[#e6e8e3]/15 text-[#9aa396]'
                              }`}
                            >
                              {op.xpMultiplier.toFixed(2)}X XP
                            </span>
                          </div>
                          <div className="mt-0.5 text-[9px] uppercase tracking-[0.1em] text-[#9aa396]">
                            {op.subtitle}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Theater Sector, 1:1 GPS & Live Conditions */}
                <section className="mil-panel p-3.5">
                  <div className="mb-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.16em] text-[#9aa396]">
                    <span className="flex items-center gap-1.5">
                      <MapPin className="h-3 w-3 text-[#d99b26]" />
                      THEATER &amp; 1:1 OSM SECTOR
                    </span>
                    <span className="text-[#e6e8e3] tabular-nums">{atmosphere.altM}M ASL</span>
                  </div>

                  <div className="grid grid-cols-2 gap-1">
                    {DT_Sectors.map((sec) => {
                      const active = sec.id === sector.id;
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => onSelectSector(sec.id)}
                          className={`border px-1.5 py-1.5 text-center text-[10px] font-bold uppercase tracking-[0.1em] transition-colors cursor-pointer ${
                            active
                              ? 'border-[#d99b26] bg-[#5a6b48]/35 text-[#e6e8e3]'
                              : 'border-[#e6e8e3]/12 bg-[#12161b]/80 text-[#9aa396] hover:border-[#e6e8e3]/35 hover:text-[#e6e8e3]'
                          }`}
                        >
                          {shortSectorName(sec.id, sec.name)}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[#e6e8e3] truncate">{sector.name}</div>
                      <div className="text-[9.5px] text-[#9aa396] truncate tabular-nums">
                        {sector.latDeg.toFixed(4)}°N, {sector.lonDeg.toFixed(4)}°E
                      </div>
                    </div>
                    {onLoadCustomCoords && (
                      <button
                        type="button"
                        onClick={() => setCustomOpen((p) => !p)}
                        className="shrink-0 flex items-center gap-1 border border-[#e6e8e3]/20 bg-[#12161b] px-1.5 py-1 text-[9px] font-bold uppercase tracking-[0.1em] text-[#d99b26] hover:border-[#d99b26]/60 cursor-pointer"
                      >
                        <Navigation className="h-2.5 w-2.5" />
                        <span>1:1 GPS</span>
                      </button>
                    )}
                  </div>

                  {osmStatus && (
                    <div className="mt-1.5 border border-[#5a6b48]/40 bg-[#5a6b48]/15 px-2 py-1 text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[#b9cfa2] truncate">
                      {osmStatus}
                    </div>
                  )}

                  {customOpen && onLoadCustomCoords && (
                    <div className="mt-2 border border-[#e6e8e3]/15 bg-[#0b0e11]/90 p-2 space-y-1.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={customLat}
                          onChange={(e) => setCustomLat(e.target.value)}
                          placeholder="Lat"
                          className="border border-[#e6e8e3]/20 bg-[#12161b] px-2 py-1 text-[10px] text-[#e6e8e3] tabular-nums"
                        />
                        <input
                          type="text"
                          value={customLon}
                          onChange={(e) => setCustomLon(e.target.value)}
                          placeholder="Lon"
                          className="border border-[#e6e8e3]/20 bg-[#12161b] px-2 py-1 text-[10px] text-[#e6e8e3] tabular-nums"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const lat = Number.parseFloat(customLat);
                          const lon = Number.parseFloat(customLon);
                          if (Number.isFinite(lat) && Number.isFinite(lon)) {
                            onLoadCustomCoords(lat, lon, `Real-World AO (${lat.toFixed(3)}°, ${lon.toFixed(3)}°)`);
                            setCustomOpen(false);
                          }
                        }}
                        className="w-full border border-[#73885c] bg-[#5a6b48]/80 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.12em] text-[#e6e8e3] hover:bg-[#6a7e55] cursor-pointer"
                      >
                        STREAM 1:1 OSM + DEM
                      </button>
                    </div>
                  )}

                  {/* Quick Weather & Solar Hour Strip */}
                  {onSelectWeatherPreset && (
                    <div className="mt-2.5 border-t border-[#e6e8e3]/10 pt-2">
                      <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.14em] text-[#9aa396]">
                        <span>WEATHER &amp; TIME</span>
                        <span className="flex items-center gap-1 text-[#d99b26] tabular-nums">
                          <Clock className="h-2.5 w-2.5" />
                          {Math.floor(weather.localHour).toString().padStart(2, '0')}:
                          {Math.floor((weather.localHour % 1) * 60).toString().padStart(2, '0')}
                        </span>
                      </div>
                      <div className="mt-1.5 grid grid-cols-3 gap-1">
                        {(
                          [
                            ['clear', 'CLEAR'],
                            ['partly_cloudy', 'CLOUDY'],
                            ['light_rain', 'RAIN'],
                            ['heavy_storm', 'STORM'],
                            ['dynamic_front', 'FRONT'],
                            ['drying_ground', 'DRYING'],
                          ] as const
                        ).map(([preset, lbl]) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => onSelectWeatherPreset(preset)}
                            className={`border py-1 text-[8.5px] font-bold uppercase tracking-[0.1em] cursor-pointer ${
                              weather.preset === preset
                                ? 'border-[#d99b26] bg-[#d99b26]/20 text-[#d99b26]'
                                : 'border-[#e6e8e3]/10 bg-[#0b0e11]/80 text-[#9aa396] hover:text-[#e6e8e3]'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                      {onSetLocalHour && (
                        <input
                          type="range"
                          min={5}
                          max={21}
                          step={0.5}
                          value={weather.localHour}
                          onChange={(e) => onSetLocalHour(Number(e.target.value))}
                          className="mil-range mt-2"
                        />
                      )}
                    </div>
                  )}

                  {/* Live Atmosphere Summary */}
                  <div className="mt-2.5 grid grid-cols-3 gap-1.5 border border-[#e6e8e3]/10 bg-[#0b0e11]/75 p-2 text-[10px] tabular-nums">
                    <div>
                      <div className="flex items-center gap-1 text-[8.5px] uppercase text-[#9aa396]">
                        <Thermometer className="h-2.5 w-2.5" />
                        TEMP
                      </div>
                      <div className="font-bold text-[#e6e8e3]">{atmosphere.tempC.toFixed(1)}°C</div>
                    </div>
                    <div>
                      <div className="flex items-center gap-1 text-[8.5px] uppercase text-[#9aa396]">
                        <Wind className="h-2.5 w-2.5" />
                        WIND
                      </div>
                      <div className="font-bold text-[#d99b26]">
                        {atmosphere.windMs.toFixed(1)}m/s {Math.round(atmosphere.windAzDeg)}°
                      </div>
                    </div>
                    <div>
                      <div className="text-[8.5px] uppercase text-[#9aa396]">PRESSURE</div>
                      <div className="font-bold text-[#e6e8e3]">{atmosphere.pressureHpa.toFixed(0)} hPa</div>
                    </div>
                  </div>
                </section>
              </div>

              {/* RIGHT COLUMN: Task Force Squad Manifest + Equipped Weapon Card + Active Contracts */}
              <div className="flex w-full flex-col gap-3 lg:w-[395px] shrink-0 lg:overflow-y-auto mil-scroll pl-0.5">
                {/* Squad & Task Force Manifest */}
                <section className="mil-panel mil-bracket p-3.5">
                  <div className="mb-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aa396]">
                    <span className="flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-[#73885c]" />
                      TASK FORCE SQUAD
                    </span>
                    <span className="text-[#e6e8e3]">{activeSquad.callsign}</span>
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    {DT_Squads.map((sq) => {
                      const active = sq.id === activeSquad.id;
                      return (
                        <button
                          key={sq.id}
                          type="button"
                          onClick={() => onSelectSquad?.(sq.id)}
                          className={`border px-1.5 py-1.5 text-center text-[9px] font-bold uppercase tracking-[0.08em] cursor-pointer ${
                            active
                              ? 'border-[#d99b26] bg-[#5a6b48]/35 text-[#e6e8e3]'
                              : 'border-[#e6e8e3]/12 bg-[#0b0e11]/80 text-[#9aa396] hover:text-[#e6e8e3]'
                          }`}
                        >
                          {sq.name.split(' ')[0]}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-2 text-[9.5px] uppercase tracking-[0.1em] text-[#d99b26]">
                    {activeSquad.faction}
                  </div>
                  <div className="mt-1.5 space-y-1 border border-[#e6e8e3]/10 bg-[#0b0e11]/75 p-2">
                    {activeSquad.members.map((m, idx) => (
                      <div key={m.callsign} className="flex items-center justify-between text-[10px]">
                        <div className="flex items-center gap-1.5 truncate">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 ${
                              idx === 0 ? 'bg-[#d99b26]' : m.status === 'READY' ? 'bg-[#73885c]' : 'bg-[#9aa396]'
                            }`}
                          />
                          <span className={`font-bold truncate ${idx === 0 ? 'text-[#e6e8e3]' : 'text-[#e6e8e3]/80'}`}>
                            {idx === 0 ? `${progression.callsign} (YOU)` : m.callsign}
                          </span>
                        </div>
                        <span className="shrink-0 text-[9px] uppercase tracking-[0.08em] text-[#9aa396]">
                          {m.role}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Active Weapon & Mounted Gunsmith Kit Card */}
                <section className="mil-panel p-3.5">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.16em] text-[#9aa396]">
                    <span className="flex items-center gap-1.5">
                      <Crosshair className="h-3 w-3 text-[#d99b26]" />
                      PRIMARY PLATFORM
                    </span>
                    <span className="border border-[#5a6b48]/60 bg-[#5a6b48]/20 px-1.5 py-0.5 text-[9px] text-[#e6e8e3] tabular-nums">
                      WPN LV.{activeWeaponMastery.level}
                    </span>
                  </div>

                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="text-sm font-bold uppercase tracking-[0.08em] text-[#e6e8e3] truncate">
                      {weapon.weapon.name}
                    </span>
                    <span className="text-[10px] font-bold text-[#d99b26] tabular-nums">
                      {weapon.effectiveMuzzleVelMs.toFixed(0)} m/s
                    </span>
                  </div>
                  <div className="text-[10px] text-[#9aa396]">
                    {weapon.ammo.name} · {activeRole?.name} · {physiology.armor.name} ({physiology.loadKg.toFixed(1)}kg)
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1">
                    {mountedModNames.length > 0 ? (
                      mountedModNames.map((name) => (
                        <span
                          key={name}
                          className="border border-[#5a6b48]/60 bg-[#5a6b48]/20 px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-[0.08em] text-[#b9cfa2]"
                        >
                          {name}
                        </span>
                      ))
                    ) : (
                      <span className="text-[9.5px] uppercase tracking-[0.1em] text-[#9aa396]">
                        FACTORY ISSUE CONFIGURATION (0 ATTACHMENTS)
                      </span>
                    )}
                  </div>

                  <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => switchTab('gunsmith')}
                      className="flex items-center justify-center gap-1.5 border border-[#d99b26]/70 bg-[#d99b26]/15 py-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#d99b26] hover:bg-[#d99b26]/25 cursor-pointer"
                    >
                      <Wrench className="h-3 w-3" />
                      <span>GUNSMITH</span>
                    </button>
                    <button
                      type="button"
                      onClick={onOpenArmory}
                      className="flex items-center justify-center gap-1.5 border border-[#e6e8e3]/20 bg-[#12161b] py-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#e6e8e3] hover:border-[#e6e8e3]/45 cursor-pointer"
                    >
                      <Shield className="h-3 w-3" />
                      <span>TCCC &amp; BENCH</span>
                    </button>
                  </div>
                </section>

                {/* Active Contracts Mini-Widget */}
                <section className="mil-panel p-3.5">
                  <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.16em] text-[#9aa396]">
                    <span>ACTIVE CONTRACTS</span>
                    <button
                      type="button"
                      onClick={() => switchTab('career')}
                      className="text-[9px] text-[#d99b26] hover:underline cursor-pointer"
                    >
                      VIEW ALL
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {progression.contracts.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="flex items-center gap-1.5 truncate text-[#e6e8e3]/90">
                          {c.completed ? (
                            <CheckCircle2 className="h-3 w-3 shrink-0 text-[#8ec07c]" />
                          ) : (
                            <span className="h-1.5 w-1.5 shrink-0 bg-[#d99b26]" />
                          )}
                          <span className="truncate">{c.title}</span>
                        </span>
                        <span className="shrink-0 font-bold text-[#d99b26] tabular-nums">
                          {c.progress}/{c.target}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>

            {/* BOTTOM WARDOGS DEPLOYMENT COMMAND BAR */}
            <footer className="mil-panel mil-bracket flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex flex-wrap items-center gap-4 text-[10px] uppercase tracking-[0.14em] text-[#9aa396]">
                <div className="flex items-center gap-1.5">
                  {deviceBadge.icon}
                  <span className="font-bold text-[#e6e8e3]">{deviceBadge.label}</span>
                </div>
                <span className="hidden sm:inline text-[#e6e8e3]/20">|</span>
                <span className="hidden sm:inline">
                  OPERATION: <strong className="text-[#e6e8e3]">{activeOp.name}</strong>
                </span>
                <span className="hidden md:inline text-[#e6e8e3]/20">|</span>
                <span className="hidden md:inline tabular-nums">
                  TARGETS: <strong className="text-[#e6e8e3]">{snapshot.targets.length}</strong> · VEHICLES:{' '}
                  <strong className="text-[#e6e8e3]">{snapshot.vehicles.length}</strong>
                </span>
              </div>

              <div className="flex w-full items-center gap-2 sm:w-auto">
                {hasDeployed && onFinishSortie && (
                  <button
                    type="button"
                    onClick={() => {
                      onFinishSortie();
                      switchTab('debrief');
                    }}
                    className="border border-[#d99b26]/70 bg-[#d99b26]/15 px-3.5 py-2.5 text-xs font-bold uppercase tracking-[0.14em] text-[#d99b26] hover:bg-[#d99b26]/25 cursor-pointer"
                  >
                    END SORTIE
                  </button>
                )}

                <button
                  type="button"
                  onClick={onDeploy}
                  className="group flex flex-1 items-center justify-center gap-3 border border-[#73885c] bg-[#5a6b48] px-6 py-2.5 text-sm font-bold uppercase tracking-[0.2em] text-[#e6e8e3] transition-colors hover:bg-[#6a7e55] active:bg-[#4e5d3e] sm:flex-initial cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>{hasDeployed ? 'RESUME OPERATION' : 'DEPLOY TO OPERATION'}</span>
                  <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </button>
              </div>
            </footer>
          </div>
        )}

        {/* TAB 2: INTERACTIVE 3D GUNSMITH WORKBENCH */}
        {activeTab === 'gunsmith' && (
          <WardogsGunsmithPanel
            snapshot={snapshot}
            onSelectWeapon={(weaponId) => onSelectWeapon?.(weaponId)}
            onEquipAttachment={(wId, slot, attId) => onEquipAttachment?.(wId, slot, attId)}
            onResetWeapon={(wId) => onResetWeapon?.(wId)}
            onToggleSandboxUnlock={(en) => onToggleSandboxUnlock?.(en)}
            onOrbitWeapon={(dy, dp) => onOrbitWeapon?.(dy, dp)}
            onZoomWeapon={(dz) => onZoomWeapon?.(dz)}
            onResetOrbit={() => onResetOrbit?.()}
          />
        )}

        {/* TAB 3: LOADOUT PRESETS, ROLES & BALLISTIC ARMOR */}
        {activeTab === 'loadouts' && (
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto mil-scroll lg:grid-cols-12">
            {/* Saved WARDOGS Loadout Slots + Armor + Weight */}
            <div className="flex flex-col gap-3 lg:col-span-5">
              <div className="mil-panel mil-bracket p-4">
                <div className="mb-2.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aa396]">
                  <span>CUSTOM LOADOUT PRESETS</span>
                  <span className="text-[#d99b26]">3 DEPLOYMENT SLOTS</span>
                </div>
                <div className="space-y-2">
                  {progression.presets.map((preset, idx) => {
                    const active = progression.activePresetIndex === idx;
                    const pWpn = DT_Weapons[preset.primaryWeaponId];
                    const sWpn = DT_Weapons[preset.secondaryWeaponId];
                    const arm = DT_Armor_NIJ010107[preset.armorId];
                    return (
                      <div
                        key={preset.id}
                        className={`border p-3 ${
                          active
                            ? 'border-[#d99b26] bg-[#5a6b48]/22'
                            : 'border-[#e6e8e3]/12 bg-[#0b0e11]/80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-[0.12em] text-[#e6e8e3]">
                            0{idx + 1} // {preset.name}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onApplyPreset?.(idx)}
                              className="border border-[#73885c] bg-[#5a6b48]/40 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.12em] text-[#e6e8e3] hover:bg-[#5a6b48] cursor-pointer"
                            >
                              EQUIP
                            </button>
                            <button
                              type="button"
                              onClick={() => onSavePreset?.(idx)}
                              title="Save currently equipped Primary, Secondary, Role & Armor to this slot"
                              className="flex items-center gap-1 border border-[#e6e8e3]/20 bg-[#12161b] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.1em] text-[#d99b26] hover:border-[#d99b26] cursor-pointer"
                            >
                              <Save className="h-2.5 w-2.5" />
                              <span>SAVE</span>
                            </button>
                          </div>
                        </div>
                        <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-[9.5px] text-[#9aa396]">
                          <div className="truncate">PRI: {pWpn?.name}</div>
                          <div className="truncate">SEC: {sWpn?.name}</div>
                          <div className="truncate">ARM: {arm?.name}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* NIJ 0101.07 Ballistic Protection & Combat Load */}
              <div className="mil-panel p-4">
                <div className="mb-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aa396]">
                  <span className="flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5 text-[#73885c]" />
                    NIJ BALLISTIC ARMOR
                  </span>
                  <span className="text-[#d99b26] tabular-nums">TOTAL LOAD: {physiology.loadKg.toFixed(1)} KG</span>
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {Object.values(DT_Armor_NIJ010107).map((arm) => {
                    const active = physiology.armor.id === arm.id;
                    return (
                      <button
                        key={arm.id}
                        type="button"
                        onClick={() => onSelectArmor?.(arm.id)}
                        className={`border p-2 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-[#d99b26] bg-[#5a6b48]/30'
                            : 'border-[#e6e8e3]/12 bg-[#0b0e11]/80 hover:border-[#e6e8e3]/35'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10.5px] font-bold uppercase text-[#e6e8e3]">
                          <span>{arm.name}</span>
                          <span className="text-[#d99b26] tabular-nums">{arm.massKg}kg</span>
                        </div>
                        <div className="mt-0.5 text-[9px] text-[#9aa396] truncate">
                          RHA {arm.rhaResistanceMm}mm · {arm.stops.join(', ') || 'NONE'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Current TCCC Field Pack */}
              <div className="mil-panel p-4">
                <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aa396]">
                  ISSUED TCCC MEDICAL PACK
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(snapshot.medicalInventory)
                    .filter(([, qty]) => qty > 0)
                    .map(([medId, qty]) => (
                      <span
                        key={medId}
                        className="border border-[#5a6b48]/60 bg-[#5a6b48]/18 px-2 py-1 text-[10px] font-bold uppercase text-[#e6e8e3]"
                      >
                        {DT_Medical[medId]?.name ?? medId} <span className="text-[#d99b26]">x{qty}</span>
                      </span>
                    ))}
                </div>
              </div>
            </div>

            {/* Right: Standard-Issue Role Kits */}
            <div className="mil-panel flex flex-col p-4 lg:col-span-7">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aa396]">
                  STANDARD-ISSUE SPECIALIST ROLES (ZERO GEAR GAP)
                </span>
                <button
                  type="button"
                  onClick={() => switchTab('gunsmith')}
                  className="flex items-center gap-1 border border-[#d99b26]/70 bg-[#d99b26]/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#d99b26] hover:bg-[#d99b26]/25 cursor-pointer"
                >
                  <Wrench className="h-3 w-3" />
                  <span>OPEN 3D GUNSMITH</span>
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {Object.values(DT_Roles).map((role) => {
                  const active = snapshot.qualification.activeRoleId === role.id;
                  const primary = DT_Weapons[role.primaryWeaponId];
                  const secondary = DT_Weapons[role.secondaryWeaponId];
                  const armor = DT_Armor_NIJ010107[role.armorId];
                  return (
                    <div
                      key={role.id}
                      className={`flex flex-col justify-between border p-3 ${
                        active
                          ? 'border-[#d99b26] bg-[#5a6b48]/25'
                          : 'border-[#e6e8e3]/12 bg-[#0b0e11]/80 hover:border-[#e6e8e3]/35'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-[0.08em] text-[#e6e8e3]">
                            {role.callsignCode} · {role.name}
                          </span>
                          {active && (
                            <span className="border border-[#73885c] bg-[#5a6b48]/40 px-1.5 py-0.5 text-[8.5px] font-bold uppercase text-[#e6e8e3]">
                              ACTIVE
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[10px] leading-snug text-[#9aa396]">{role.description}</p>
                        <div className="mt-2 space-y-0.5 text-[10px] text-[#e6e8e3]/85">
                          <div>PRI: {primary?.name}</div>
                          <div>SEC: {secondary?.name}</div>
                          <div>ARM: {armor?.name}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectRole?.(role.id)}
                        className="mt-2.5 w-full border border-[#5a6b48]/70 bg-[#5a6b48]/25 py-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#e6e8e3] hover:bg-[#5a6b48] cursor-pointer"
                      >
                        {active ? 'RE-ISSUE ROLE KIT' : 'EQUIP ROLE KIT'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: OPERATOR CAREER, RANKS, CONTRACTS & WEAPON MASTERY */}
        {activeTab === 'career' && (
          <WardogsCareerPanel
            snapshot={snapshot}
            onChangeCallsign={(c) => onChangeCallsign?.(c)}
            onOpenWeaponInGunsmith={(weaponId) => {
              onSelectWeapon?.(weaponId);
              switchTab('gunsmith');
            }}
          />
        )}

        {/* TAB 5: AFTER-ACTION SORTIE DEBRIEF */}
        {activeTab === 'debrief' && progression.lastSortieDebrief && (
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center gap-4 overflow-y-auto mil-scroll">
            <div className="mil-panel mil-bracket p-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e6e8e3]/12 pb-4">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#d99b26]">
                    AFTER-ACTION REPORT // SORTIE COMPLETE
                  </div>
                  <h2 className="mt-1 text-2xl font-bold uppercase tracking-[0.12em] text-[#e6e8e3]">
                    {progression.lastSortieDebrief.operationName}
                  </h2>
                  <div className="mt-1 text-xs uppercase tracking-[0.12em] text-[#9aa396]">
                    {progression.lastSortieDebrief.sectorName} · DURATION{' '}
                    {Math.floor(progression.lastSortieDebrief.durationS)}S
                  </div>
                </div>
                <div className="border border-[#d99b26]/70 bg-[#d99b26]/15 px-4 py-2 text-right tabular-nums">
                  <div className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#d99b26]">
                    TOTAL XP EARNED
                  </div>
                  <div className="text-2xl font-bold text-[#e6e8e3]">
                    +{progression.lastSortieDebrief.xpEarned.toLocaleString()} XP
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <DebriefStat label="NEUTRALIZATIONS" value={String(progression.lastSortieDebrief.kills)} accent />
                <DebriefStat label="HEADSHOTS" value={String(progression.lastSortieDebrief.headshots)} />
                <DebriefStat
                  label="ACCURACY"
                  value={
                    progression.lastSortieDebrief.shotsFired > 0
                      ? `${((progression.lastSortieDebrief.shotsHit / progression.lastSortieDebrief.shotsFired) * 100).toFixed(1)}%`
                      : '0.0%'
                  }
                />
                <DebriefStat label="LONGEST HIT" value={`${progression.lastSortieDebrief.longestHitM}M`} accent />
                <DebriefStat label="ROUNDS FIRED" value={String(progression.lastSortieDebrief.shotsFired)} />
                <DebriefStat label="CONFIRMED HITS" value={String(progression.lastSortieDebrief.shotsHit)} />
                <DebriefStat label="WEAPON XP" value={`+${progression.lastSortieDebrief.weaponXpEarned}`} />
                <DebriefStat label="TCCC SAVES" value={String(progression.lastSortieDebrief.tcccSaves)} />
              </div>

              {(progression.lastSortieDebrief.weaponLevelsGained.length > 0 ||
                progression.lastSortieDebrief.attachmentsUnlocked.length > 0) && (
                <div className="mt-4 border-t border-[#e6e8e3]/12 pt-4">
                  <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#d99b26]">
                    NEW UNLOCKS &amp; PROMOTIONS
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {progression.lastSortieDebrief.weaponLevelsGained.map((w, i) => (
                      <span
                        key={`${w.weaponId}-${i}`}
                        className="border border-[#5a6b48] bg-[#5a6b48]/25 px-2.5 py-1 text-[10px] font-bold uppercase text-[#e6e8e3]"
                      >
                        {w.weaponName} → LV.{w.newLevel}
                      </span>
                    ))}
                    {progression.lastSortieDebrief.attachmentsUnlocked.map((a, i) => (
                      <span
                        key={`${a.attachmentId}-${i}`}
                        className="border border-[#d99b26]/70 bg-[#d99b26]/15 px-2.5 py-1 text-[10px] font-bold uppercase text-[#d99b26]"
                      >
                        UNLOCKED: {a.attachmentName}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => switchTab('gunsmith')}
                  className="border border-[#d99b26]/70 bg-[#d99b26]/15 px-4 py-2.5 text-xs font-bold uppercase tracking-[0.16em] text-[#d99b26] hover:bg-[#d99b26]/25 cursor-pointer"
                >
                  EQUIP UNLOCKS IN GUNSMITH
                </button>
                <button
                  type="button"
                  onClick={onDeploy}
                  className="border border-[#73885c] bg-[#5a6b48] px-5 py-2.5 text-xs font-bold uppercase tracking-[0.18em] text-[#e6e8e3] hover:bg-[#6a7e55] cursor-pointer"
                >
                  RE-DEPLOY TO OPERATION
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

interface NavTabButtonProps {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  badge?: string;
  highlight?: boolean;
  onClick: () => void;
}

const NavTabButton: React.FC<NavTabButtonProps> = ({ active, icon, label, badge, highlight, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.15em] whitespace-nowrap cursor-pointer ${
      active
        ? 'border-b-[#d99b26] bg-[#5a6b48]/25 text-[#e6e8e3]'
        : highlight
          ? 'border-b-transparent text-[#d99b26] hover:bg-[#181d23]'
          : 'border-b-transparent text-[#9aa396] hover:bg-[#181d23] hover:text-[#e6e8e3]'
    }`}
  >
    <span className={active ? 'text-[#d99b26]' : ''}>{icon}</span>
    <span>{label}</span>
    {badge && (
      <span className="border border-[#5a6b48] bg-[#5a6b48]/35 px-1 text-[8.5px] text-[#e6e8e3] tabular-nums">
        {badge}
      </span>
    )}
  </button>
);

const UtilityIconButton: React.FC<{
  title: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ title, active, onClick, children }) => (
  <button
    type="button"
    title={title}
    onClick={onClick}
    className={`border p-1.5 transition-colors cursor-pointer ${
      active
        ? 'border-[#5a6b48] bg-[#5a6b48]/30 text-[#e6e8e3]'
        : 'border-[#e6e8e3]/15 bg-[#12161b] text-[#9aa396] hover:border-[#d99b26]/70 hover:text-[#d99b26]'
    }`}
  >
    {children}
  </button>
);

const DebriefStat: React.FC<{ label: string; value: string; accent?: boolean }> = ({ label, value, accent }) => (
  <div className="border border-[#e6e8e3]/12 bg-[#0b0e11]/85 p-3 tabular-nums">
    <div className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#9aa396]">{label}</div>
    <div className={`mt-1 text-xl font-bold ${accent ? 'text-[#d99b26]' : 'text-[#e6e8e3]'}`}>{value}</div>
  </div>
);
