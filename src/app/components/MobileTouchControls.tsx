'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronUp, Crosshair, Eye, Maximize2, RotateCw } from 'lucide-react';
import type { InputController } from '@/engine/InputController';
import { DEFAULT_USER_SETTINGS, type UserSettings } from '@/engine/UserSettings';

export interface MobileTouchControlsProps {
  input: InputController;
  visible: boolean;
  settings?: UserSettings;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onInspect?: () => void;
}

async function safeRequestFullscreen(): Promise<void> {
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

export const MobileTouchControls: React.FC<MobileTouchControlsProps> = ({
  input,
  visible,
  settings,
  isFullscreen: isFullscreenProp,
  onToggleFullscreen,
  onInspect,
}) => {
  const stickOrigin = useRef<{ id: number; x: number; y: number } | null>(null);
  const lookOrigin = useRef<{ id: number; x: number; y: number } | null>(null);

  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [sprintLocked, setSprintLocked] = useState(false);
  const [adsOn, setAdsOn] = useState(false);
  const [fireActive, setFireActive] = useState(false);
  const [internalFs, setInternalFs] = useState(false);

  useEffect(() => {
    const syncFs = () => setInternalFs(Boolean(document.fullscreenElement));
    syncFs();
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  const touchCfg = settings?.touch ?? DEFAULT_USER_SETTINGS.touch;
  const shouldRender = visible && touchCfg.mode !== 'off';

  if (!shouldRender) return null;

  const scale = Math.max(0.75, Math.min(1.3, touchCfg.buttonScale));
  const opacity = Math.max(0.35, Math.min(1.0, touchCfg.opacity));
  const leftHanded = touchCfg.leftHanded;
  const effectiveFs = isFullscreenProp ?? internalFs;

  const MAX_R = 38;

  const resetStick = () => {
    stickOrigin.current = null;
    setKnobOffset({ x: 0, y: 0 });
    setSprintLocked(false);
    input.setTouchMove(0, 0, false);
  };

  const handleInspect = () => {
    if (onInspect) {
      onInspect();
      return;
    }
    // Safe optional dispatch if InputController supports 'inspect' at runtime
    const maybeExtended = input as unknown as { triggerAction?: (action: string) => void };
    try {
      maybeExtended.triggerAction?.('inspect');
    } catch {
      // Ignore if inspect action is not wired on InputController yet
    }
  };

  const handleFullscreenTap = () => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
    } else {
      void safeRequestFullscreen();
    }
  };

  const fireStart = (e: React.TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setFireActive(true);
    input.setTouchFire(true);
  };

  const fireEnd = (e: React.TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setFireActive(false);
    input.setTouchFire(false);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 select-none overflow-hidden" style={{ opacity }}>
      {/* =================================================================== */}
      {/* Clean Corner TAP TO FULLSCREEN Pill (when not fullscreen)           */}
      {/* =================================================================== */}
      {!effectiveFs && (
        <button
          type="button"
          onClick={handleFullscreenTap}
          className="pointer-events-auto fixed top-11 left-2 sm:left-3 z-30 flex items-center gap-1.5 border border-[#d99b26]/70 bg-[#0b0e11]/86 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.15em] text-[#d99b26] backdrop-blur-sm active:bg-[#d99b26]/20 cursor-pointer"
        >
          <Maximize2 className="h-3 w-3 shrink-0" />
          <span>TAP TO FULLSCREEN</span>
        </button>
      )}

      {/* =================================================================== */}
      {/* Smooth Drag-to-Look Aim Zone (opposite the movement thumbstick)     */}
      {/* =================================================================== */}
      <div
        className={`pointer-events-auto fixed top-14 bottom-[210px] sm:bottom-[190px] w-1/2 touch-zone ${
          leftHanded ? 'left-0' : 'right-0'
        }`}
        onTouchStart={(e) => {
          const t = e.changedTouches[0];
          if (!t || lookOrigin.current) return;
          lookOrigin.current = { id: t.identifier, x: t.clientX, y: t.clientY };
        }}
        onTouchMove={(e) => {
          if (!lookOrigin.current) return;
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            if (t.identifier === lookOrigin.current.id) {
              input.addTouchLook(t.clientX - lookOrigin.current.x, t.clientY - lookOrigin.current.y);
              lookOrigin.current.x = t.clientX;
              lookOrigin.current.y = t.clientY;
            }
          }
        }}
        onTouchEnd={(e) => {
          const origin = lookOrigin.current;
          if (!origin) return;
          for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === origin.id) {
              lookOrigin.current = null;
              break;
            }
          }
        }}
        onTouchCancel={() => {
          lookOrigin.current = null;
        }}
      />

      {/* =================================================================== */}
      {/* Virtual Movement Thumbstick with Sprint-Lock Indicator (> 85% fwd)  */}
      {/* Positioned cleanly above bottom HUD cards on portrait & landscape   */}
      {/* =================================================================== */}
      <div
        className={`pointer-events-auto fixed bottom-[80px] sm:bottom-[84px] flex flex-col items-center touch-zone ${
          leftHanded ? 'right-3 sm:right-5' : 'left-3 sm:left-5'
        }`}
        style={{
          transform: `scale(${scale})`,
          transformOrigin: leftHanded ? 'bottom right' : 'bottom left',
        }}
      >
        {/* Sprint-Lock Indicator */}
        <div
          className={`mb-1 flex items-center gap-0.5 border px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-[0.14em] transition-all ${
            sprintLocked
              ? 'border-[#d99b26] bg-[#d99b26]/25 text-[#d99b26] opacity-100'
              : 'border-[#e6e8e3]/15 bg-[#0b0e11]/65 text-[#9aa396] opacity-55'
          }`}
        >
          <ChevronUp className="h-2.5 w-2.5" />
          <span>{sprintLocked ? 'SPRINT LOCK' : 'SPRINT'}</span>
        </div>

        {/* Tactile Matte Gunmetal Ring */}
        <div
          className={`relative flex h-24 w-24 items-center justify-center rounded-full border backdrop-blur-sm transition-colors touch-zone ${
            sprintLocked
              ? 'border-[#d99b26]/85 bg-[#182015]/75'
              : 'border-[#e6e8e3]/25 bg-[#0b0e11]/72'
          }`}
          onTouchStart={(e) => {
            e.preventDefault();
            const t = e.changedTouches[0];
            if (!t || stickOrigin.current) return;
            stickOrigin.current = { id: t.identifier, x: t.clientX, y: t.clientY };
          }}
          onTouchMove={(e) => {
            e.preventDefault();
            if (!stickOrigin.current) return;
            for (let i = 0; i < e.changedTouches.length; i++) {
              const t = e.changedTouches[i];
              if (t.identifier === stickOrigin.current.id) {
                const dx = t.clientX - stickOrigin.current.x;
                const dy = t.clientY - stickOrigin.current.y;
                const dist = Math.hypot(dx, dy);
                const clamped = Math.min(MAX_R, dist);
                const ang = Math.atan2(dy, dx);
                const kx = Math.cos(ang) * clamped;
                const ky = Math.sin(ang) * clamped;
                const normX = kx / MAX_R;
                const normZ = -ky / MAX_R;
                const isSprint = normZ > 0.85;
                setKnobOffset({ x: kx, y: ky });
                setSprintLocked(isSprint);
                input.setTouchMove(normX, normZ, isSprint);
              }
            }
          }}
          onTouchEnd={(e) => {
            const origin = stickOrigin.current;
            if (!origin) return;
            for (let i = 0; i < e.changedTouches.length; i++) {
              if (e.changedTouches[i].identifier === origin.id) {
                resetStick();
                break;
              }
            }
          }}
          onTouchCancel={resetStick}
        >
          {/* Subtle Cardinal Reference Ticks */}
          <span className="pointer-events-none absolute top-1.5 h-1.5 w-px bg-[#d99b26]/65" />
          <span className="pointer-events-none absolute bottom-1.5 h-1.5 w-px bg-[#e6e8e3]/25" />
          <span className="pointer-events-none absolute left-1.5 h-px w-1.5 bg-[#e6e8e3]/25" />
          <span className="pointer-events-none absolute right-1.5 h-px w-1.5 bg-[#e6e8e3]/25" />

          {/* Matte Olive / Gunmetal Thumb Knob */}
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
              sprintLocked
                ? 'border-[#d99b26] bg-[#5a6b48]/90'
                : 'border-[#e6e8e3]/45 bg-[#1b221a]/90'
            }`}
            style={{ transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)` }}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#e6e8e3]/75" />
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* Ergonomic Tactical Action Cluster (Right default / Left mirrored)   */}
      {/* Sits cleanly above Bottom-Right Weapon HUD on portrait & landscape  */}
      {/* =================================================================== */}
      <div
        className={`pointer-events-auto fixed bottom-[80px] sm:bottom-[84px] flex flex-col gap-1.5 touch-zone ${
          leftHanded ? 'left-3 sm:left-5 items-start' : 'right-3 sm:right-5 items-end'
        }`}
        style={{
          transform: `scale(${scale})`,
          transformOrigin: leftHanded ? 'bottom left' : 'bottom right',
        }}
      >
        {/* Upper Utility Row: ZERO +/-, OPTIC, INSP */}
        <div className="flex items-center gap-1">
          <TouchActionBtn
            label="Z-"
            ariaLabel="Zero Down"
            onTap={() => input.triggerAction('zeroDown')}
            compact
          />
          <TouchActionBtn
            label="Z+"
            ariaLabel="Zero Up"
            onTap={() => input.triggerAction('zeroUp')}
            compact
          />
          <TouchActionBtn
            label="OPTIC"
            ariaLabel="Cycle Optic"
            onTap={() => input.triggerAction('optic')}
          />
          <TouchActionBtn
            label="VEH"
            ariaLabel="Enter or Exit Vehicle"
            onTap={() => input.triggerAction('interact')}
            compact
          />
          <TouchActionBtn
            label="INSP"
            ariaLabel="Inspect Weapon"
            icon={<Eye className="h-3 w-3" />}
            onTap={handleInspect}
          />
        </div>

        {/* Primary Combat Row: CRCH/PRN stack + RLD + ADS + FIRE */}
        <div className={`flex items-end gap-1.5 ${leftHanded ? 'flex-row-reverse' : 'flex-row'}`}>
          {/* Stance Split Micro-Buttons: JUMP, CRCH/SLIDE & PRN */}
          <div className="flex flex-col gap-1">
            <TouchActionBtn
              label="JUMP"
              ariaLabel="Jump"
              onTap={() => input.triggerAction('jump')}
              compact
            />
            <TouchActionBtn
              label="CRCH"
              ariaLabel="Crouch or Tactical Slide"
              onTap={() => input.triggerAction('crouch')}
              compact
            />
            <TouchActionBtn
              label="PRN"
              ariaLabel="Prone"
              onTap={() => input.triggerAction('prone')}
              compact
            />
          </div>

          {/* Reload */}
          <button
            type="button"
            aria-label="Reload"
            onClick={() => input.triggerAction('reload')}
            className="flex h-11 w-11 flex-col items-center justify-center border border-[#e6e8e3]/25 bg-[#0b0e11]/82 text-[9px] font-bold uppercase tracking-[0.1em] text-[#e6e8e3] backdrop-blur-sm active:border-[#d99b26] active:bg-[#5a6b48]/45 touch-zone cursor-pointer"
          >
            <RotateCw className="h-3.5 w-3.5 mb-0.5 text-[#9aa396]" />
            <span>RLD</span>
          </button>

          {/* ADS Toggle */}
          <button
            type="button"
            aria-label="Aim Down Sights"
            onClick={() => setAdsOn(input.toggleTouchAds())}
            className={`flex h-12 w-12 flex-col items-center justify-center border text-[10px] font-bold uppercase tracking-[0.12em] backdrop-blur-sm transition-colors touch-zone cursor-pointer ${
              adsOn
                ? 'border-[#d99b26] bg-[#5a6b48]/75 text-[#e6e8e3]'
                : 'border-[#e6e8e3]/30 bg-[#0b0e11]/82 text-[#e6e8e3] active:bg-[#181d23]'
            }`}
          >
            <Crosshair className={`h-3.5 w-3.5 mb-0.5 ${adsOn ? 'text-[#d99b26]' : 'text-[#9aa396]'}`} />
            <span>ADS</span>
          </button>

          {/* Hold-to-Fire Tactical Trigger */}
          <button
            type="button"
            aria-label="Fire Weapon"
            onTouchStart={fireStart}
            onTouchEnd={fireEnd}
            onTouchCancel={fireEnd}
            onMouseDown={(e) => {
              e.preventDefault();
              setFireActive(true);
              input.setTouchFire(true);
            }}
            onMouseUp={() => {
              setFireActive(false);
              input.setTouchFire(false);
            }}
            onMouseLeave={() => {
              if (fireActive) {
                setFireActive(false);
                input.setTouchFire(false);
              }
            }}
            className={`relative flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 text-[11px] font-bold uppercase tracking-[0.16em] backdrop-blur-sm transition-colors touch-zone cursor-pointer ${
              fireActive
                ? 'border-[#d99b26] bg-[#5a6b48]/90 text-[#e6e8e3]'
                : 'border-[#d99b26]/80 bg-[#0b0e11]/86 text-[#d99b26]'
            }`}
          >
            <span className="pointer-events-none absolute inset-1 rounded-full border border-[#e6e8e3]/20" />
            <span>FIRE</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   Matte Gunmetal Tactical Touch Button Primitive
   ============================================================================ */

const TouchActionBtn: React.FC<{
  label: string;
  ariaLabel: string;
  onTap: () => void;
  icon?: React.ReactNode;
  compact?: boolean;
}> = ({ label, ariaLabel, onTap, icon, compact = false }) => (
  <button
    type="button"
    aria-label={ariaLabel}
    onClick={onTap}
    className={`flex items-center justify-center gap-1 border border-[#e6e8e3]/22 bg-[#0b0e11]/82 font-bold uppercase tracking-[0.1em] text-[#e6e8e3]/90 backdrop-blur-sm active:border-[#d99b26] active:bg-[#5a6b48]/50 touch-zone cursor-pointer ${
      compact ? 'h-6 min-w-[38px] px-1.5 text-[9px]' : 'h-7 min-w-[46px] px-2 text-[9px]'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);
