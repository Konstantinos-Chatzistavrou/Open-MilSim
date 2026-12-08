'use client';

import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Database,
  Gamepad2,
  Keyboard,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Play,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Target,
  Thermometer,
  Wind,
} from 'lucide-react';
import type { SimSnapshot } from '@/core/types';
import { DT_Roles, DT_Sectors } from '@/data';

export interface InputDeviceStatus {
  activeDevice: 'kbm' | 'gamepad' | 'touch';
  gamepadConnected: boolean;
  gamepadName: string | null;
}

export interface StartMenuOverlayProps {
  snapshot: SimSnapshot;
  backendLabel: string;
  hasDeployed: boolean;
  isFullscreen?: boolean;
  deviceStatus?: InputDeviceStatus;
  onDeploy: () => void;
  onOpenArmory: () => void;
  onOpenSettings: () => void;
  onOpenDope: () => void;
  onOpenUE58: () => void;
  onSelectSector: (sectorId: string) => void;
  onLoadCustomCoords?: (latDeg: number, lonDeg: number, label: string) => void;
  osmStatus?: string;
  onToggleFullscreen?: () => void;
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
    // Ignore browser gesture or unsupported fullscreen errors (e.g., iOS Safari)
  }
}

export const StartMenuOverlay: React.FC<StartMenuOverlayProps> = ({
  snapshot,
  backendLabel,
  hasDeployed,
  isFullscreen: isFullscreenProp,
  deviceStatus,
  onDeploy,
  onOpenArmory,
  onOpenSettings,
  onOpenDope,
  onOpenUE58,
  onSelectSector,
  onLoadCustomCoords,
  osmStatus,
  onToggleFullscreen,
}) => {
  const [internalFullscreen, setInternalFullscreen] = useState(false);
  const [briefingExpandedMobile, setBriefingExpandedMobile] = useState(false);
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

  // Fallback live device detection when parent does not provide deviceStatus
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

  const effectiveFullscreen = isFullscreenProp ?? internalFullscreen;
  const effectiveDevice = deviceStatus ?? detectedDevice;

  const handleFullscreenClick = () => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
    } else {
      void safeToggleDocumentFullscreen();
    }
  };

  const activeRole = DT_Roles[snapshot.qualification.activeRoleId];
  const { atmosphere, sector, weapon, physiology } = snapshot;

  const deviceBadge = (() => {
    if (effectiveDevice.gamepadConnected || effectiveDevice.activeDevice === 'gamepad') {
      return {
        label: formatGamepadLabel(effectiveDevice.gamepadName),
        sub: effectiveDevice.activeDevice === 'gamepad' ? 'ACTIVE' : 'CONNECTED',
        icon: <Gamepad2 className="h-3.5 w-3.5 text-[#d99b26]" />,
      };
    }
    if (effectiveDevice.activeDevice === 'touch') {
      return {
        label: 'TOUCH',
        sub: 'MOBILE',
        icon: <Smartphone className="h-3.5 w-3.5 text-[#d99b26]" />,
      };
    }
    return {
      label: 'KB+MOUSE',
      sub: 'DESKTOP',
      icon: <Keyboard className="h-3.5 w-3.5 text-[#9aa396]" />,
    };
  })();

  return (
    <div className="fixed inset-0 z-30 select-none overflow-y-auto mil-scroll safe-inset">
      {/* Translucent tactical scrim keeping the live 3D WebGPU Proving Ground visible */}
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'linear-gradient(105deg, rgba(11,14,17,0.92) 0%, rgba(11,14,17,0.62) 44%, rgba(11,14,17,0.34) 68%, rgba(11,14,17,0.78) 100%)',
        }}
      />
      <div className="pointer-events-none fixed inset-0 mil-grid-bg opacity-60" />

      {/* Main Responsive Container */}
      <div className="relative z-10 mx-auto flex min-h-full w-full max-w-[1440px] flex-col justify-between gap-4 px-3 py-3 sm:px-6 sm:py-6 md:flex-row md:items-stretch md:gap-8 lg:px-10 lg:py-8">
        {/* LEFT INDUSTRIAL VERTICAL NAVIGATION RAIL */}
        <div className="flex w-full flex-col justify-between gap-4 md:w-[370px] lg:w-[410px] shrink-0">
          {/* Title & Engine Identification Block */}
          <div className="border-l-2 border-[#5a6b48] pl-3.5 sm:pl-4">
            <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#9aa396]">
              <span>FIELD OPERATIONS</span>
              <span className="text-[#5a6b48]">//</span>
              <span className="text-[#d99b26]">{hasDeployed ? 'DEPLOYMENT PAUSED' : 'STANDBY'}</span>
            </div>

            <h1 className="mt-1.5 text-2xl font-bold uppercase tracking-[0.12em] text-[#e6e8e3] sm:text-3xl lg:text-[34px] leading-none">
              OPEN-MILSIM
            </h1>
            <div className="mt-1 text-xs font-semibold uppercase tracking-[0.24em] text-[#9aa396] sm:text-sm">
              // PROVING GROUND
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 border border-[#5a6b48]/60 bg-[#5a6b48]/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#e6e8e3]">
                <span className="h-1.5 w-1.5 bg-[#73885c]" />
                WEBGPU r187 · UE 5.8 CORE
              </span>
              <span className="border border-[#e6e8e3]/15 bg-[#0b0e11]/80 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[#9aa396] truncate max-w-[200px]">
                {backendLabel}
              </span>
            </div>
          </div>

          {/* Primary & Secondary Vertical Menu Rail */}
          <nav className="flex flex-col gap-1.5 sm:gap-2" aria-label="Main Menu">
            {/* Primary Deployment CTA */}
            <button
              type="button"
              onClick={onDeploy}
              className="group relative flex w-full items-center justify-between border border-[#73885c] bg-[#5a6b48] px-4 py-3 sm:py-3.5 text-left transition-colors hover:bg-[#6a7e55] active:bg-[#4e5d3e] cursor-pointer mil-bracket"
            >
              <div className="flex items-center gap-3">
                <Play className="h-4 w-4 fill-current text-[#e6e8e3] shrink-0" />
                <div>
                  <div className="text-sm sm:text-base font-bold uppercase tracking-[0.18em] text-[#e6e8e3]">
                    {hasDeployed ? 'RESUME DEPLOYMENT' : 'DEPLOY TO RANGE'}
                  </div>
                  <div className="text-[10px] uppercase tracking-[0.14em] text-[#e6e8e3]/75">
                    {hasDeployed ? 'RETURN TO ACTIVE FIRING LINE' : 'ENTER 60HZ BALLISTICS PROVING GROUND'}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#e6e8e3] transition-transform group-hover:translate-x-0.5 shrink-0" />
            </button>

            <div className="my-0.5 h-px w-full bg-[#e6e8e3]/10" />

            <MenuRailButton
              icon={<Shield className="h-4 w-4" />}
              label="ARMORY & ROLES"
              sublabel="WEAPONS · BALLISTIC ARMOR · TCCC KIT"
              shortcut="TAB"
              onClick={onOpenArmory}
            />
            <MenuRailButton
              icon={<SlidersHorizontal className="h-4 w-4" />}
              label="SETTINGS & CONTROLS"
              sublabel="GRAPHICS · AUDIO · KEYBINDS · GAMEPAD · TOUCH"
              shortcut="CFG"
              onClick={onOpenSettings}
            />
            <MenuRailButton
              icon={<Target className="h-4 w-4" />}
              label="DOPE BALLISTICS CARD"
              sublabel="RK4 G1/G7 ELEVATION · WINDAGE · SPIN DRIFT"
              shortcut="K"
              onClick={onOpenDope}
            />
            <MenuRailButton
              icon={<Database className="h-4 w-4" />}
              label="UE 5.8 EXPORT & VERIFICATION LAB"
              sublabel="LH Z-UP TELEMETRY · DATATABLES · BENCHMARKS"
              shortcut="U"
              onClick={onOpenUE58}
            />
          </nav>

          {/* Compact Engine / Open-Data Attribution Footer */}
          <div className="hidden md:flex flex-col gap-1 border-t border-[#e6e8e3]/10 pt-2.5 text-[10px] uppercase tracking-[0.14em] text-[#9aa396]">
            <div className="flex items-center justify-between">
              <span>SIM TICK: 60HZ DETERMINISTIC</span>
              <span className="tabular-nums text-[#e6e8e3]/75">
                {snapshot.targets.length} RANGE TARGETS ACTIVE
              </span>
            </div>
            <div className="text-[8.5px] normal-case tracking-[0.04em] text-[#9aa396]/80">
              Map Data © OpenStreetMap contributors (ODbL 1.0) · Elevation: Copernicus DEM (CC-BY 4.0) · Imagery: Sentinel-2 cloudless by EOX (CC-BY 4.0)
            </div>
          </div>
        </div>

        {/* RIGHT COMPACT TACTICAL BRIEFING CARD */}
        <div className="flex w-full flex-col justify-end md:w-[340px] lg:w-[380px] md:justify-between shrink-0">
          {/* Mobile Quick Fullscreen & Briefing Toggle Row */}
          <div className="flex items-center gap-2 md:hidden">
            <button
              type="button"
              onClick={handleFullscreenClick}
              className={`flex flex-1 items-center justify-center gap-2 border px-3 py-2 text-[11px] font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer ${
                effectiveFullscreen
                  ? 'border-[#5a6b48] bg-[#5a6b48]/25 text-[#e6e8e3]'
                  : 'border-[#d99b26]/70 bg-[#d99b26]/15 text-[#d99b26] hover:bg-[#d99b26]/25'
              }`}
            >
              {effectiveFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              <span>{effectiveFullscreen ? 'EXIT FULLSCREEN' : 'TAP TO FULLSCREEN'}</span>
            </button>

            <button
              type="button"
              onClick={() => setBriefingExpandedMobile((prev) => !prev)}
              className="mil-panel flex items-center gap-1.5 px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#e6e8e3] cursor-pointer"
            >
              <span>BRIEFING</span>
              {briefingExpandedMobile ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>

          {/* Briefing Card Body (always visible on md+, collapsible on smartphones) */}
          <aside
            className={`mil-panel mil-bracket mt-2 md:mt-0 flex-col divide-y divide-[#e6e8e3]/10 ${
              briefingExpandedMobile ? 'flex' : 'hidden md:flex'
            }`}
          >
            {/* Card Header + Live Input Device Badge */}
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-[#0b0e11]/70">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aa396]">
                  TACTICAL BRIEFING
                </div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#e6e8e3]">
                  SECTOR &amp; LOADOUT DOSSIER
                </div>
              </div>
              <div className="flex items-center gap-1.5 border border-[#e6e8e3]/15 bg-[#12161b] px-2 py-1">
                {deviceBadge.icon}
                <div className="leading-tight">
                  <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#e6e8e3]">
                    {deviceBadge.label}
                  </div>
                  <div className="text-[8px] uppercase tracking-[0.14em] text-[#9aa396]">{deviceBadge.sub}</div>
                </div>
              </div>
            </div>

            {/* Active Sector Quick-Switcher */}
            <div className="p-3.5">
              <div className="mb-2 flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-[#9aa396]">
                <span className="flex items-center gap-1.5">
                  <MapPin className="h-3 w-3 text-[#d99b26]" />
                  ACTIVE SECTOR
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
                  <div className="text-[10px] text-[#9aa396] truncate">
                    {sector.theater} · {sector.latDeg.toFixed(4)}°N, {sector.lonDeg.toFixed(4)}°E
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
                <div className="mt-1.5 border border-[#5a6b48]/40 bg-[#5a6b48]/15 px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-[#b9cfa2] truncate">
                  {osmStatus}
                </div>
              )}

              {customOpen && onLoadCustomCoords && (
                <div className="mt-2 border border-[#e6e8e3]/15 bg-[#0b0e11]/90 p-2 space-y-1.5">
                  <div className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#9aa396]">
                    LOAD ANY REAL-WORLD 1:1 OSM LOCATION
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={customLat}
                      onChange={(e) => setCustomLat(e.target.value)}
                      placeholder="Lat (e.g. 39.9171)"
                      className="border border-[#e6e8e3]/20 bg-[#12161b] px-2 py-1 text-[10px] text-[#e6e8e3] tabular-nums"
                    />
                    <input
                      type="text"
                      value={customLon}
                      onChange={(e) => setCustomLon(e.target.value)}
                      placeholder="Lon (e.g. 25.2363)"
                      className="border border-[#e6e8e3]/20 bg-[#12161b] px-2 py-1 text-[10px] text-[#e6e8e3] tabular-nums"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1">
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
                      className="flex-1 border border-[#73885c] bg-[#5a6b48]/80 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.12em] text-[#e6e8e3] hover:bg-[#6a7e55] cursor-pointer"
                    >
                      STREAM 1:1 OSM + DEM
                    </button>
                  </div>
                </div>
              )}

              {/* Live Atmosphere Summary Grid */}
              <div className="mt-2.5 grid grid-cols-3 gap-1.5 border border-[#e6e8e3]/10 bg-[#0b0e11]/75 p-2 text-[10px] tabular-nums">
                <div>
                  <div className="flex items-center gap-1 text-[9px] uppercase tracking-[0.12em] text-[#9aa396]">
                    <Thermometer className="h-2.5 w-2.5" />
                    TEMP
                  </div>
                  <div className="mt-0.5 font-bold text-[#e6e8e3]">{atmosphere.tempC.toFixed(1)}°C</div>
                </div>
                <div>
                  <div className="flex items-center gap-1 text-[9px] uppercase tracking-[0.12em] text-[#9aa396]">
                    <Wind className="h-2.5 w-2.5" />
                    WIND
                  </div>
                  <div className="mt-0.5 font-bold text-[#d99b26]">
                    {atmosphere.windMs.toFixed(1)}m/s {Math.round(atmosphere.windAzDeg)}°
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase tracking-[0.12em] text-[#9aa396]">PRESSURE</div>
                  <div className="mt-0.5 font-bold text-[#e6e8e3]">{atmosphere.pressureHpa.toFixed(0)} hPa</div>
                </div>
              </div>
            </div>

            {/* Active Role & Weapon Readout */}
            <div className="p-3.5">
              <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-[#9aa396]">
                <span className="flex items-center gap-1.5">
                  <Crosshair className="h-3 w-3 text-[#73885c]" />
                  ASSIGNED ROLE &amp; WEAPON
                </span>
                {activeRole && (
                  <span className="border border-[#5a6b48]/60 bg-[#5a6b48]/20 px-1.5 py-0.5 text-[9px] font-bold text-[#e6e8e3]">
                    {activeRole.callsignCode}
                  </span>
                )}
              </div>

              <div className="text-xs font-bold uppercase tracking-[0.1em] text-[#e6e8e3]">
                {activeRole ? activeRole.name : snapshot.qualification.activeRoleId}
              </div>

              <div className="mt-2 space-y-1 border border-[#e6e8e3]/10 bg-[#0b0e11]/75 p-2 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-[0.12em] text-[#9aa396]">PRIMARY</span>
                  <span className="font-bold text-[#e6e8e3] truncate">{weapon.weapon.name}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-[0.12em] text-[#9aa396]">AMMO</span>
                  <span className="text-[#d99b26] truncate">{weapon.ammo.name}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-[0.12em] text-[#9aa396]">PROTECTION</span>
                  <span className="text-[#e6e8e3]/90 truncate">
                    {physiology.armor.name} · {physiology.loadKg.toFixed(1)}KG
                  </span>
                </div>
              </div>
            </div>

            {/* Desktop & Expanded Prominent Fullscreen Toggle Button */}
            <div className="p-3.5">
              <button
                type="button"
                onClick={handleFullscreenClick}
                className={`flex w-full items-center justify-between border px-3 py-2.5 text-xs font-bold uppercase tracking-[0.16em] transition-colors cursor-pointer ${
                  effectiveFullscreen
                    ? 'border-[#5a6b48] bg-[#5a6b48]/25 text-[#e6e8e3] hover:bg-[#5a6b48]/35'
                    : 'border-[#d99b26]/75 bg-[#d99b26]/15 text-[#d99b26] hover:bg-[#d99b26]/25'
                }`}
              >
                <span className="flex items-center gap-2">
                  {effectiveFullscreen ? (
                    <Minimize2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <Maximize2 className="h-4 w-4 shrink-0" />
                  )}
                  <span>{effectiveFullscreen ? 'FULLSCREEN ACTIVE' : 'TAP TO FULLSCREEN'}</span>
                </span>
                <span className="border border-current/40 px-1.5 py-0.5 text-[9px] tracking-[0.14em]">
                  {effectiveFullscreen ? 'EXIT' : 'F11'}
                </span>
              </button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

interface MenuRailButtonProps {
  icon: React.ReactNode;
  label: string;
  sublabel: string;
  shortcut: string;
  onClick: () => void;
}

const MenuRailButton: React.FC<MenuRailButtonProps> = ({ icon, label, sublabel, shortcut, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="group mil-panel flex w-full items-center justify-between border-l-2 border-l-transparent px-3.5 py-2.5 text-left transition-all hover:border-l-[#d99b26] hover:bg-[#181d23]/95 active:bg-[#1f262e] cursor-pointer"
  >
    <div className="flex items-center gap-3 min-w-0">
      <span className="text-[#9aa396] transition-colors group-hover:text-[#d99b26] shrink-0">{icon}</span>
      <div className="min-w-0">
        <div className="text-xs sm:text-[13px] font-bold uppercase tracking-[0.15em] text-[#e6e8e3] truncate">
          {label}
        </div>
        <div className="hidden sm:block text-[9px] uppercase tracking-[0.12em] text-[#9aa396] truncate">
          {sublabel}
        </div>
      </div>
    </div>
    <span className="ml-2 shrink-0 border border-[#e6e8e3]/15 bg-[#0b0e11]/80 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-[#9aa396] group-hover:border-[#d99b26]/50 group-hover:text-[#d99b26]">
      {shortcut}
    </span>
  </button>
);
