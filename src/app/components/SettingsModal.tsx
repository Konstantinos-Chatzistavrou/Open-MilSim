'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  Gamepad2,
  Keyboard,
  Maximize2,
  Minimize2,
  Monitor,
  RotateCcw,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DEFAULT_KEYBINDS,
  DEFAULT_USER_SETTINGS,
  formatKeyCode,
  type AimResponseCurve,
  type GamepadLayout,
  type KeybindMap,
  type TouchVisibilityMode,
  type UserSettings,
} from '@/engine/UserSettings';
import type { GraphicsQuality } from '@/engine/WebGPURendererAdapter';
import type { InputDeviceStatus } from './StartMenuOverlay';

export type SettingsTabId = 'graphics' | 'audio' | 'kbm' | 'controller' | 'touch';

export interface SettingsModalProps {
  settings: UserSettings;
  onChange: (next: UserSettings) => void;
  onResetDefaults?: () => void;
  onClose: () => void;
  initialTab?: SettingsTabId;
  deviceStatus?: InputDeviceStatus;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

const KEYBIND_ENTRIES: Array<{ action: keyof KeybindMap; label: string; category: 'MOVEMENT' | 'WEAPON' | 'INTERFACE' }> = [
  { action: 'moveForward', label: 'MOVE FORWARD', category: 'MOVEMENT' },
  { action: 'moveBackward', label: 'MOVE BACKWARD', category: 'MOVEMENT' },
  { action: 'moveLeft', label: 'STRAFE LEFT', category: 'MOVEMENT' },
  { action: 'moveRight', label: 'STRAFE RIGHT', category: 'MOVEMENT' },
  { action: 'jump', label: 'JUMP / STAND UP', category: 'MOVEMENT' },
  { action: 'sprintBreath', label: 'SPRINT / HOLD BREATH', category: 'MOVEMENT' },
  { action: 'crouch', label: 'CROUCH / TACTICAL SLIDE (SPRINT)', category: 'MOVEMENT' },
  { action: 'prone', label: 'PRONE (Z / X)', category: 'MOVEMENT' },
  { action: 'leanLeft', label: 'LEAN LEFT', category: 'MOVEMENT' },
  { action: 'leanRight', label: 'LEAN RIGHT', category: 'MOVEMENT' },
  { action: 'interact', label: 'ENTER / EXIT VEHICLE', category: 'MOVEMENT' },
  { action: 'reload', label: 'RELOAD', category: 'WEAPON' },
  { action: 'cycleFireMode', label: 'FIRE MODE', category: 'WEAPON' },
  { action: 'cycleOptic', label: 'CYCLE OPTIC', category: 'WEAPON' },
  { action: 'zeroUp', label: 'ZERO DISTANCE +', category: 'WEAPON' },
  { action: 'zeroDown', label: 'ZERO DISTANCE -', category: 'WEAPON' },
  { action: 'inspect', label: 'INSPECT WEAPON', category: 'WEAPON' },
  { action: 'slot1', label: 'PRIMARY WEAPON', category: 'WEAPON' },
  { action: 'slot2', label: 'SECONDARY WEAPON', category: 'WEAPON' },
  { action: 'armory', label: 'ARMORY & ROLES', category: 'INTERFACE' },
  { action: 'dope', label: 'DOPE BALLISTICS CARD', category: 'INTERFACE' },
  { action: 'ue58', label: 'UE 5.8 LAB & EXPORT', category: 'INTERFACE' },
  { action: 'resetTargets', label: 'RESET RANGE TARGETS', category: 'INTERFACE' },
];

async function safeToggleDocumentFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
    } else {
      await document.exitFullscreen?.();
    }
  } catch {
    // Ignore browser restriction errors
  }
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onChange,
  onResetDefaults,
  onClose,
  initialTab = 'graphics',
  deviceStatus,
  isFullscreen: isFullscreenProp,
  onToggleFullscreen,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const [rebindingAction, setRebindingAction] = useState<keyof KeybindMap | null>(null);
  const [livePad, setLivePad] = useState<{ connected: boolean; name: string | null }>({
    connected: Boolean(deviceStatus?.gamepadConnected),
    name: deviceStatus?.gamepadName ?? null,
  });
  const [internalFs, setInternalFs] = useState(false);

  useEffect(() => {
    const syncFs = () => setInternalFs(Boolean(document.fullscreenElement));
    syncFs();
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  // Poll connected gamepad status live while Controller tab is open
  useEffect(() => {
    if (deviceStatus) {
      setLivePad({ connected: deviceStatus.gamepadConnected, name: deviceStatus.gamepadName });
    }
    const pollPads = () => {
      const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
      const active = Array.from(pads).find((p) => p && p.connected) ?? null;
      if (active) {
        setLivePad({ connected: true, name: active.id });
      } else if (!deviceStatus?.gamepadConnected) {
        setLivePad({ connected: false, name: null });
      }
    };
    pollPads();
    const timer = window.setInterval(pollPads, 600);
    window.addEventListener('gamepadconnected', pollPads);
    window.addEventListener('gamepaddisconnected', pollPads);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('gamepadconnected', pollPads);
      window.removeEventListener('gamepaddisconnected', pollPads);
    };
  }, [deviceStatus]);

  // Interactive Click-to-Rebind key listener
  useEffect(() => {
    if (!rebindingAction) return;
    const handleKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setRebindingAction(null);
        return;
      }
      onChange({
        ...settings,
        controls: {
          ...settings.controls,
          keybinds: {
            ...settings.controls.keybinds,
            [rebindingAction]: e.code,
          },
        },
      });
      setRebindingAction(null);
    };
    window.addEventListener('keydown', handleKey, { capture: true });
    return () => window.removeEventListener('keydown', handleKey, { capture: true });
  }, [rebindingAction, settings, onChange]);

  const effectiveFs = isFullscreenProp ?? internalFs;

  const updateGraphics = (patch: Partial<UserSettings['graphics']>) =>
    onChange({ ...settings, graphics: { ...settings.graphics, ...patch } });
  const updateAudio = (patch: Partial<UserSettings['audio']>) =>
    onChange({ ...settings, audio: { ...settings.audio, ...patch } });
  const updateControls = (patch: Partial<UserSettings['controls']>) =>
    onChange({ ...settings, controls: { ...settings.controls, ...patch } });
  const updateGamepad = (patch: Partial<UserSettings['gamepad']>) =>
    onChange({ ...settings, gamepad: { ...settings.gamepad, ...patch } });
  const updateTouch = (patch: Partial<UserSettings['touch']>) =>
    onChange({ ...settings, touch: { ...settings.touch, ...patch } });

  const handleResetAll = () => {
    setRebindingAction(null);
    if (onResetDefaults) {
      onResetDefaults();
    } else {
      onChange(structuredClone(DEFAULT_USER_SETTINGS));
    }
  };

  const handleFullscreenClick = () => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
    } else {
      void safeToggleDocumentFullscreen();
    }
  };

  const tabs: Array<{ id: SettingsTabId; label: string; shortLabel: string; icon: React.ReactNode }> = [
    { id: 'graphics', label: 'GRAPHICS', shortLabel: 'GFX', icon: <Monitor className="h-3.5 w-3.5" /> },
    { id: 'audio', label: 'AUDIO', shortLabel: 'AUDIO', icon: <Volume2 className="h-3.5 w-3.5" /> },
    { id: 'kbm', label: 'KEYBOARD & MOUSE', shortLabel: 'KB+M', icon: <Keyboard className="h-3.5 w-3.5" /> },
    { id: 'controller', label: 'CONTROLLER', shortLabel: 'PAD', icon: <Gamepad2 className="h-3.5 w-3.5" /> },
    { id: 'touch', label: 'TOUCH / MOBILE', shortLabel: 'TOUCH', icon: <Smartphone className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0e11]/82 backdrop-blur-sm p-2 sm:p-4 safe-inset select-none">
      <div className="mil-panel-solid mil-bracket flex h-full max-h-[820px] w-full max-w-4xl flex-col overflow-hidden">
        {/* Header Bar */}
        <div className="flex items-center justify-between border-b border-[#e6e8e3]/15 bg-[#12161b] px-3.5 py-2.5 sm:px-5 sm:py-3">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#9aa396]">
              SYSTEM CONFIGURATION // LIVE BINDING
            </div>
            <h2 className="text-sm sm:text-base font-bold uppercase tracking-[0.16em] text-[#e6e8e3] truncate">
              SETTINGS &amp; CONTROLS
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="flex h-8 w-8 items-center justify-center border border-[#e6e8e3]/15 bg-[#0b0e11] text-[#9aa396] transition-colors hover:border-[#d99b26] hover:text-[#e6e8e3] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Industrial Horizontal Tab Bar (scrollable on narrow mobile) */}
        <div className="flex overflow-x-auto border-b border-[#e6e8e3]/15 bg-[#0b0e11] mil-scroll shrink-0">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setRebindingAction(null);
                  setActiveTab(tab.id);
                }}
                className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 sm:px-4 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer ${
                  active
                    ? 'border-b-[#d99b26] bg-[#5a6b48]/25 text-[#e6e8e3]'
                    : 'border-b-transparent text-[#9aa396] hover:bg-[#12161b] hover:text-[#e6e8e3]'
                }`}
              >
                <span className={active ? 'text-[#d99b26]' : 'text-[#9aa396]'}>{tab.icon}</span>
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="sm:hidden">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Tab Body */}
        <div className="flex-1 overflow-y-auto mil-scroll p-3.5 sm:p-5 space-y-5">
          {/* ===================== GRAPHICS TAB ===================== */}
          {activeTab === 'graphics' && (
            <div className="space-y-4">
              <SectionHeader title="RENDERER & OPTICS" subtitle="WEBGPU r187 QUALITY & FIELD OF VIEW" />

              <SettingRow
                label="RENDER QUALITY"
                description="Controls shadow resolution, grass density, and renderer pixel ratio."
              >
                <SegmentedControl<GraphicsQuality>
                  value={settings.graphics.quality}
                  options={[
                    { value: 'LOW', label: 'LOW' },
                    { value: 'MEDIUM', label: 'MEDIUM' },
                    { value: 'HIGH', label: 'HIGH' },
                  ]}
                  onChange={(quality) => updateGraphics({ quality })}
                />
              </SettingRow>

              <SliderRow
                label="VERTICAL FIELD OF VIEW"
                valueDisplay={`${Math.round(settings.graphics.fovDeg)}°`}
                min={60}
                max={105}
                step={1}
                value={settings.graphics.fovDeg}
                onChange={(fovDeg) => updateGraphics({ fovDeg })}
              />

              <SettingRow
                label="WEATHER PARTICLES FX"
                description="Atmospheric rain, snow, and wind-driven debris across Alpine and Boreal sectors."
              >
                <ToggleButton
                  checked={settings.graphics.weatherParticles}
                  onChange={(weatherParticles) => updateGraphics({ weatherParticles })}
                />
              </SettingRow>

              <SectionHeader title="TACTICAL HUD PRESENTATION" subtitle="ARMA REFORGER DIEGETIC INTERFACE" />

              <SettingRow
                label="MINIMAL ARMA HUD"
                description="Hides UE 5.8 transform telemetry, non-critical feed lines, and healthy anatomical readouts."
              >
                <ToggleButton
                  checked={settings.graphics.minimalHud}
                  onChange={(minimalHud) => updateGraphics({ minimalHud })}
                />
              </SettingRow>

              <SliderRow
                label="HUD SCALE"
                valueDisplay={`${Math.round(settings.graphics.hudScale * 100)}%`}
                min={0.8}
                max={1.2}
                step={0.05}
                value={settings.graphics.hudScale}
                onChange={(hudScale) => updateGraphics({ hudScale })}
              />
            </div>
          )}

          {/* ===================== AUDIO TAB ===================== */}
          {activeTab === 'audio' && (
            <div className="space-y-4">
              <SectionHeader title="ACOUSTIC MIXER" subtitle="PROCEDURAL SUPERSONIC CRACK & BALLISTIC AUDIO" />

              <SettingRow
                label="MASTER AUDIO MUTE"
                description="Immediately silences all ballistic, foley, weather, and interface buses."
              >
                <button
                  type="button"
                  onClick={() => updateAudio({ muted: !settings.audio.muted })}
                  className={`flex items-center gap-2 border px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer ${
                    settings.audio.muted
                      ? 'border-[#c53030] bg-[#c53030]/25 text-[#fca5a5]'
                      : 'border-[#5a6b48] bg-[#5a6b48]/25 text-[#e6e8e3]'
                  }`}
                >
                  {settings.audio.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                  <span>{settings.audio.muted ? 'MUTED' : 'ACTIVE'}</span>
                </button>
              </SettingRow>

              <div className={settings.audio.muted ? 'opacity-50 space-y-3' : 'space-y-3'}>
                <SliderRow
                  label="MASTER VOLUME"
                  valueDisplay={`${Math.round(settings.audio.master * 100)}%`}
                  min={0}
                  max={1}
                  step={0.02}
                  value={settings.audio.master}
                  onChange={(master) => updateAudio({ master })}
                />
                <SliderRow
                  label="WEAPONS & MUZZLE REPORT"
                  valueDisplay={`${Math.round(settings.audio.weapons * 100)}%`}
                  min={0}
                  max={1}
                  step={0.02}
                  value={settings.audio.weapons}
                  onChange={(weapons) => updateAudio({ weapons })}
                />
                <SliderRow
                  label="FOLEY, RELOADS & CASINGS"
                  valueDisplay={`${Math.round(settings.audio.foley * 100)}%`}
                  min={0}
                  max={1}
                  step={0.02}
                  value={settings.audio.foley}
                  onChange={(foley) => updateAudio({ foley })}
                />
                <SliderRow
                  label="WEATHER & SECTOR AMBIENCE"
                  valueDisplay={`${Math.round(settings.audio.weather * 100)}%`}
                  min={0}
                  max={1}
                  step={0.02}
                  value={settings.audio.weather}
                  onChange={(weather) => updateAudio({ weather })}
                />
                <SliderRow
                  label="UI & TACTICAL CLICKS"
                  valueDisplay={`${Math.round(settings.audio.ui * 100)}%`}
                  min={0}
                  max={1}
                  step={0.02}
                  value={settings.audio.ui}
                  onChange={(ui) => updateAudio({ ui })}
                />
              </div>
            </div>
          )}

          {/* ===================== KEYBOARD & MOUSE TAB ===================== */}
          {activeTab === 'kbm' && (
            <div className="space-y-4">
              <SectionHeader title="MOUSE AIM TUNING" subtitle="RAW POINTER LOCK INPUT" />

              <SliderRow
                label="MOUSE SENSITIVITY"
                valueDisplay={(settings.controls.mouseSensitivity * 1000).toFixed(2)}
                min={0.0006}
                max={0.005}
                step={0.0001}
                value={settings.controls.mouseSensitivity}
                onChange={(mouseSensitivity) => updateControls({ mouseSensitivity })}
              />

              <SliderRow
                label="ADS SENSITIVITY MULTIPLIER"
                valueDisplay={`${settings.controls.adsSensitivityMult.toFixed(2)}x`}
                min={0.3}
                max={1.0}
                step={0.05}
                value={settings.controls.adsSensitivityMult}
                onChange={(adsSensitivityMult) => updateControls({ adsSensitivityMult })}
              />

              <SettingRow
                label="INVERT MOUSE Y-AXIS"
                description="Reverses vertical pitch look direction."
              >
                <ToggleButton
                  checked={settings.controls.invertY}
                  onChange={(invertY) => updateControls({ invertY })}
                />
              </SettingRow>

              <div className="flex items-center justify-between pt-2">
                <SectionHeader
                  title="INTERACTIVE KEYBIND GRID"
                  subtitle="CLICK ANY BINDING THEN PRESS NEW KEY (ESC TO CANCEL)"
                />
                <button
                  type="button"
                  onClick={() => {
                    setRebindingAction(null);
                    updateControls({ keybinds: { ...DEFAULT_KEYBINDS } });
                  }}
                  className="shrink-0 border border-[#e6e8e3]/15 bg-[#12161b] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#9aa396] hover:border-[#d99b26] hover:text-[#e6e8e3] cursor-pointer"
                >
                  RESET KEYS
                </button>
              </div>

              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {KEYBIND_ENTRIES.map(({ action, label }) => {
                  const isListening = rebindingAction === action;
                  const keyCode = settings.controls.keybinds[action];
                  return (
                    <div
                      key={action}
                      className={`flex items-center justify-between border px-3 py-2 transition-colors ${
                        isListening
                          ? 'border-[#d99b26] bg-[#d99b26]/15'
                          : 'border-[#e6e8e3]/12 bg-[#12161b]/85'
                      }`}
                    >
                      <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#e6e8e3]">
                        {label}
                      </span>
                      <button
                        type="button"
                        onClick={() => setRebindingAction(isListening ? null : action)}
                        className={`min-w-[88px] border px-2 py-1 text-center text-[10px] font-bold uppercase tracking-[0.12em] transition-colors cursor-pointer ${
                          isListening
                            ? 'border-[#d99b26] bg-[#d99b26] text-[#0b0e11] animate-pulse'
                            : 'border-[#5a6b48]/60 bg-[#0b0e11] text-[#d99b26] hover:border-[#d99b26]'
                        }`}
                      >
                        {isListening ? 'PRESS KEY...' : formatKeyCode(keyCode)}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===================== CONTROLLER TAB ===================== */}
          {activeTab === 'controller' && (
            <div className="space-y-4">
              {/* Live Connected Gamepad Status Banner */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border px-3.5 py-2.5 ${
                  livePad.connected
                    ? 'border-[#5a6b48] bg-[#5a6b48]/20'
                    : 'border-[#e6e8e3]/15 bg-[#12161b]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Gamepad2
                    className={`h-4 w-4 shrink-0 ${livePad.connected ? 'text-[#d99b26]' : 'text-[#9aa396]'}`}
                  />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9aa396]">
                      GAMEPAD HARDWARE STATUS
                    </div>
                    <div className="text-xs font-bold uppercase tracking-[0.08em] text-[#e6e8e3] truncate">
                      {livePad.connected ? livePad.name || 'STANDARD GAMEPAD CONNECTED' : 'NO CONTROLLER DETECTED'}
                    </div>
                  </div>
                </div>
                <span
                  className={`border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] ${
                    livePad.connected
                      ? 'border-[#73885c] bg-[#5a6b48]/40 text-[#e6e8e3]'
                      : 'border-[#e6e8e3]/15 bg-[#0b0e11] text-[#9aa396]'
                  }`}
                >
                  {livePad.connected ? 'ONLINE' : 'PRESS ANY BUTTON'}
                </span>
              </div>

              <SettingRow
                label="ENABLE GAMEPAD INPUT"
                description="Reads standard Xbox, DualSense, and Switch Pro controllers via Web Gamepad API."
              >
                <ToggleButton
                  checked={settings.gamepad.enabled}
                  onChange={(enabled) => updateGamepad({ enabled })}
                />
              </SettingRow>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <SliderRow
                  label="HORIZONTAL SENSITIVITY (X)"
                  valueDisplay={`${settings.gamepad.sensitivityX.toFixed(2)} rad/s`}
                  min={0.8}
                  max={4.5}
                  step={0.05}
                  value={settings.gamepad.sensitivityX}
                  onChange={(sensitivityX) => updateGamepad({ sensitivityX })}
                />
                <SliderRow
                  label="VERTICAL SENSITIVITY (Y)"
                  valueDisplay={`${settings.gamepad.sensitivityY.toFixed(2)} rad/s`}
                  min={0.6}
                  max={3.5}
                  step={0.05}
                  value={settings.gamepad.sensitivityY}
                  onChange={(sensitivityY) => updateGamepad({ sensitivityY })}
                />
                <SliderRow
                  label="ADS SENSITIVITY MULTIPLIER"
                  valueDisplay={`${settings.gamepad.adsSensitivityMult.toFixed(2)}x`}
                  min={0.3}
                  max={1.0}
                  step={0.05}
                  value={settings.gamepad.adsSensitivityMult}
                  onChange={(adsSensitivityMult) => updateGamepad({ adsSensitivityMult })}
                />
                <SliderRow
                  label="ANALOG STICK DEADZONE"
                  valueDisplay={`${Math.round(settings.gamepad.deadzone * 100)}%`}
                  min={0.04}
                  max={0.25}
                  step={0.01}
                  value={settings.gamepad.deadzone}
                  onChange={(deadzone) => updateGamepad({ deadzone })}
                />
              </div>

              <SettingRow
                label="AIM RESPONSE CURVE"
                description={
                  settings.gamepad.responseCurve === 'linear'
                    ? 'Direct 1:1 raw stick deflection.'
                    : settings.gamepad.responseCurve === 'exponential'
                      ? 'Fine precision micro-aim near center with faster edge turn.'
                      : 'S-curve precision for long-range optics with brisk CQB snap.'
                }
              >
                <SegmentedControl<AimResponseCurve>
                  value={settings.gamepad.responseCurve}
                  options={[
                    { value: 'linear', label: 'LINEAR' },
                    { value: 'exponential', label: 'EXP' },
                    { value: 'dynamic', label: 'DYNAMIC' },
                  ]}
                  onChange={(responseCurve) => updateGamepad({ responseCurve })}
                />
              </SettingRow>

              <SettingRow
                label="CONTROLLER LAYOUT"
                description={
                  settings.gamepad.layout === 'tactical'
                    ? 'R3 Crouch / Hold Prone, B/Circle Inspect & Quick Action.'
                    : 'B/Circle Crouch / Hold Prone, R3 Quick Inspect.'
                }
              >
                <SegmentedControl<GamepadLayout>
                  value={settings.gamepad.layout}
                  options={[
                    { value: 'tactical', label: 'TACTICAL' },
                    { value: 'default', label: 'DEFAULT' },
                  ]}
                  onChange={(layout) => updateGamepad({ layout })}
                />
              </SettingRow>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <SettingRow label="INVERT RIGHT STICK Y" description="Reverse vertical look pitch.">
                  <ToggleButton
                    checked={settings.gamepad.invertY}
                    onChange={(invertY) => updateGamepad({ invertY })}
                  />
                </SettingRow>
                <SettingRow label="DUAL-RUMBLE VIBRATION" description="Ballistic recoil & steel impact haptics.">
                  <ToggleButton
                    checked={settings.gamepad.vibration}
                    onChange={(vibration) => updateGamepad({ vibration })}
                  />
                </SettingRow>
              </div>

              {/* Controller Button Diagram Legend */}
              <div className="border border-[#e6e8e3]/15 bg-[#12161b] p-3.5">
                <div className="mb-2.5 flex items-center justify-between border-b border-[#e6e8e3]/10 pb-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#d99b26]">
                    CONTROLLER SCHEMATIC // {settings.gamepad.layout.toUpperCase()} LAYOUT
                  </span>
                  <span className="text-[10px] uppercase tracking-[0.12em] text-[#9aa396]">XBOX / DUALSENSE</span>
                </div>

                {/* Minimal Schematic SVG + Dual-Column Mapping Legend */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:items-center">
                  <div className="space-y-1 text-[10px]">
                    <LegendRow btn="LT / L2" desc="AIM DOWN SIGHTS (ADS)" />
                    <LegendRow btn="LB / L1" desc="LEAN LEFT" />
                    <LegendRow btn="LS / L3" desc="MOVE / SPRINT & BREATH" />
                    <LegendRow btn="D-UP / DN" desc="ZEROING + / -" />
                    <LegendRow btn="D-LEFT" desc="CYCLE FIRE MODE" />
                    <LegendRow btn="D-RIGHT" desc="CYCLE OPTIC" />
                  </div>

                  {/* Clean Industrial Gamepad Silhouette */}
                  <div className="flex items-center justify-center py-1">
                    <svg viewBox="0 0 220 124" className="h-24 w-44 text-[#e6e8e3]">
                      {/* Bumpers & Triggers */}
                      <rect x="34" y="10" width="40" height="8" fill="#5a6b48" stroke="#e6e8e3" strokeWidth="1" />
                      <rect x="146" y="10" width="40" height="8" fill="#5a6b48" stroke="#e6e8e3" strokeWidth="1" />
                      <rect x="38" y="21" width="34" height="6" fill="#181d23" stroke="#9aa396" strokeWidth="1" />
                      <rect x="148" y="21" width="34" height="6" fill="#181d23" stroke="#9aa396" strokeWidth="1" />
                      {/* Controller Body */}
                      <path
                        d="M42 29 H178 L194 56 L186 106 Q180 116 168 112 L144 86 H76 L52 112 Q40 116 34 106 L26 56 Z"
                        fill="#0b0e11"
                        stroke="#9aa396"
                        strokeWidth="1.5"
                      />
                      {/* Left Stick */}
                      <circle cx="64" cy="54" r="12" fill="#181d23" stroke="#d99b26" strokeWidth="1.4" />
                      <circle cx="64" cy="54" r="4" fill="#d99b26" />
                      {/* D-Pad */}
                      <path d="M84 68 H92 V60 H98 V68 H106 V74 H98 V82 H92 V74 H84 Z" fill="#181d23" stroke="#9aa396" strokeWidth="1" />
                      {/* Right Stick */}
                      <circle cx="132" cy="72" r="11" fill="#181d23" stroke="#d99b26" strokeWidth="1.4" />
                      <circle cx="132" cy="72" r="3.5" fill="#d99b26" />
                      {/* Face Buttons */}
                      <circle cx="164" cy="44" r="4.5" fill="#181d23" stroke="#e6e8e3" strokeWidth="1.1" />
                      <circle cx="176" cy="54" r="4.5" fill="#181d23" stroke="#e6e8e3" strokeWidth="1.1" />
                      <circle cx="164" cy="64" r="4.5" fill="#181d23" stroke="#e6e8e3" strokeWidth="1.1" />
                      <circle cx="152" cy="54" r="4.5" fill="#181d23" stroke="#e6e8e3" strokeWidth="1.1" />
                      {/* Center Start / View */}
                      <rect x="97" y="46" width="9" height="4" fill="#5a6b48" />
                      <rect x="114" y="46" width="9" height="4" fill="#d99b26" />
                    </svg>
                  </div>

                  <div className="space-y-1 text-[10px]">
                    <LegendRow btn="RT / R2" desc="FIRE WEAPON" />
                    <LegendRow btn="RB / R1" desc="LEAN RIGHT" />
                    <LegendRow
                      btn="RS / R3"
                      desc={settings.gamepad.layout === 'tactical' ? 'CROUCH / HOLD PRONE' : 'INSPECT WEAPON'}
                    />
                    <LegendRow btn="X / SQR" desc="RELOAD WEAPON" />
                    <LegendRow btn="Y / TRI" desc="SWAP PRIMARY / SECONDARY" />
                    <LegendRow
                      btn="B / CIR"
                      desc={settings.gamepad.layout === 'tactical' ? 'INSPECT WEAPON' : 'CROUCH / HOLD PRONE'}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===================== TOUCH / MOBILE TAB ===================== */}
          {activeTab === 'touch' && (
            <div className="space-y-4">
              <SectionHeader title="TOUCHSCREEN ERGONOMICS" subtitle="SMARTPHONE & TABLET OVERLAY CONTROLS" />

              <SettingRow
                label="TOUCH CONTROLS VISIBILITY"
                description="Auto shows touch overlay on touch-capable devices; Always On forces overlay on desktop testing."
              >
                <SegmentedControl<TouchVisibilityMode>
                  value={settings.touch.mode}
                  options={[
                    { value: 'auto', label: 'AUTO' },
                    { value: 'on', label: 'ALWAYS ON' },
                    { value: 'off', label: 'OFF' },
                  ]}
                  onChange={(mode) => updateTouch({ mode })}
                />
              </SettingRow>

              <SliderRow
                label="BUTTON & STICK SCALE"
                valueDisplay={`${Math.round(settings.touch.buttonScale * 100)}%`}
                min={0.75}
                max={1.3}
                step={0.05}
                value={settings.touch.buttonScale}
                onChange={(buttonScale) => updateTouch({ buttonScale })}
              />

              <SliderRow
                label="OVERLAY OPACITY"
                valueDisplay={`${Math.round(settings.touch.opacity * 100)}%`}
                min={0.35}
                max={1.0}
                step={0.05}
                value={settings.touch.opacity}
                onChange={(opacity) => updateTouch({ opacity })}
              />

              <SettingRow
                label="LEFT-HANDED LAYOUT"
                description="Mirrors virtual movement thumbstick to the right and fire/ADS action cluster to the left."
              >
                <ToggleButton
                  checked={settings.touch.leftHanded}
                  onChange={(leftHanded) => updateTouch({ leftHanded })}
                />
              </SettingRow>

              <SectionHeader title="DISPLAY IMMERSION" subtitle="FULLSCREEN VIEWPORT LOCK" />

              <button
                type="button"
                onClick={handleFullscreenClick}
                className={`flex w-full items-center justify-between border px-4 py-3 text-xs font-bold uppercase tracking-[0.16em] transition-colors cursor-pointer ${
                  effectiveFs
                    ? 'border-[#5a6b48] bg-[#5a6b48]/25 text-[#e6e8e3]'
                    : 'border-[#d99b26]/75 bg-[#d99b26]/15 text-[#d99b26] hover:bg-[#d99b26]/25'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {effectiveFs ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  <span>{effectiveFs ? 'FULLSCREEN ACTIVE — TAP TO EXIT' : 'TAP TO FULLSCREEN'}</span>
                </span>
                <span className="border border-current/40 px-2 py-0.5 text-[10px]">
                  {effectiveFs ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Footer Actions Bar */}
        <div className="flex items-center justify-between gap-2 border-t border-[#e6e8e3]/15 bg-[#12161b] px-3.5 py-2.5 sm:px-5 sm:py-3 shrink-0">
          <button
            type="button"
            onClick={handleResetAll}
            className="flex items-center gap-1.5 border border-[#e6e8e3]/20 bg-[#0b0e11] px-3 py-2 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.14em] text-[#9aa396] transition-colors hover:border-[#d99b26] hover:text-[#d99b26] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>RESET TO DEFAULTS</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 border border-[#73885c] bg-[#5a6b48] px-5 py-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#e6e8e3] transition-colors hover:bg-[#6a7e55] cursor-pointer"
          >
            <Check className="h-3.5 w-3.5" />
            <span>DONE</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   Reusable Industrial Settings Primitives
   ============================================================================ */

const SectionHeader: React.FC<{ title: string; subtitle: string }> = ({ title, subtitle }) => (
  <div className="border-l-2 border-[#5a6b48] pl-2.5">
    <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#e6e8e3]">{title}</div>
    <div className="text-[9px] uppercase tracking-[0.14em] text-[#9aa396]">{subtitle}</div>
  </div>
);

const SettingRow: React.FC<{ label: string; description?: string; children: React.ReactNode }> = ({
  label,
  description,
  children,
}) => (
  <div className="flex flex-col gap-2 border border-[#e6e8e3]/10 bg-[#12161b]/75 p-3 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0">
      <div className="text-[11px] font-bold uppercase tracking-[0.13em] text-[#e6e8e3]">{label}</div>
      {description && <div className="mt-0.5 text-[10px] leading-snug text-[#9aa396]">{description}</div>}
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const SliderRow: React.FC<{
  label: string;
  valueDisplay: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (val: number) => void;
}> = ({ label, valueDisplay, min, max, step, value, onChange }) => (
  <div className="border border-[#e6e8e3]/10 bg-[#12161b]/75 p-3">
    <div className="mb-2 flex items-center justify-between gap-2">
      <span className="text-[11px] font-bold uppercase tracking-[0.13em] text-[#e6e8e3]">{label}</span>
      <span className="border border-[#e6e8e3]/15 bg-[#0b0e11] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#d99b26]">
        {valueDisplay}
      </span>
    </div>
    <input
      type="range"
      className="mil-range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
    />
  </div>
);

const ToggleButton: React.FC<{ checked: boolean; onChange: (val: boolean) => void }> = ({ checked, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className={`min-w-[74px] border px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] transition-colors cursor-pointer ${
      checked
        ? 'border-[#73885c] bg-[#5a6b48]/40 text-[#e6e8e3]'
        : 'border-[#e6e8e3]/15 bg-[#0b0e11] text-[#9aa396] hover:text-[#e6e8e3]'
    }`}
  >
    {checked ? 'ENABLED' : 'OFF'}
  </button>
);

function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex border border-[#e6e8e3]/15 bg-[#0b0e11]">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.12em] transition-colors cursor-pointer ${
              active
                ? 'bg-[#5a6b48] text-[#e6e8e3]'
                : 'text-[#9aa396] hover:bg-[#181d23] hover:text-[#e6e8e3]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

const LegendRow: React.FC<{ btn: string; desc: string }> = ({ btn, desc }) => (
  <div className="flex items-center justify-between gap-2 border-b border-[#e6e8e3]/8 py-0.5">
    <span className="font-bold text-[#d99b26] shrink-0">{btn}</span>
    <span className="text-right text-[#e6e8e3]/85 truncate">{desc}</span>
  </div>
);
