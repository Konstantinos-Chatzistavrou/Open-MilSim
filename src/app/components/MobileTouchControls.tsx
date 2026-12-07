'use client';

import React, { useRef, useState } from 'react';
import type { InputController } from '@/engine/InputController';

interface MobileTouchControlsProps {
  input: InputController;
  visible: boolean;
}

export const MobileTouchControls: React.FC<MobileTouchControlsProps> = ({ input, visible }) => {
  const stickOrigin = useRef<{ id: number; x: number; y: number } | null>(null);
  const lookOrigin = useRef<{ id: number; x: number; y: number } | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [adsOn, setAdsOn] = useState(false);

  if (!visible) return null;

  const MAX_R = 42;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* Left Virtual Movement Stick */}
      <div
        className="pointer-events-auto fixed bottom-24 left-6 flex h-28 w-28 items-center justify-center rounded-full border border-slate-500/40 bg-slate-900/50 touch-none"
        onTouchStart={(e) => {
          const t = e.changedTouches[0];
          if (!t || stickOrigin.current) return;
          stickOrigin.current = { id: t.identifier, x: t.clientX, y: t.clientY };
        }}
        onTouchMove={(e) => {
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
              setKnobOffset({ x: kx, y: ky });
              input.setTouchMove(kx / MAX_R, -ky / MAX_R, -ky / MAX_R > 0.85);
            }
          }
        }}
        onTouchEnd={(e) => {
          const origin = stickOrigin.current;
          if (!origin) return;
          for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === origin.id) {
              stickOrigin.current = null;
              setKnobOffset({ x: 0, y: 0 });
              input.setTouchMove(0, 0, false);
              break;
            }
          }
        }}
      >
        <div
          className="h-11 w-11 rounded-full bg-amber-400/70 border border-amber-200"
          style={{ transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)` }}
        />
      </div>

      {/* Right Look Drag Area */}
      <div
        className="pointer-events-auto fixed right-0 top-16 bottom-36 w-1/2 touch-none"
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
      />

      {/* Right Action Buttons */}
      <div className="pointer-events-auto fixed bottom-24 right-6 flex items-center gap-2.5">
        <button
          onClick={() => input.triggerAction('optic')}
          className="h-11 w-11 rounded-full border border-slate-500/50 bg-slate-900/75 text-[10px] font-bold text-slate-100"
        >
          OPTIC
        </button>
        <button
          onClick={() => input.triggerAction('reload')}
          className="h-11 w-11 rounded-full border border-slate-500/50 bg-slate-900/75 text-[10px] font-bold text-slate-100"
        >
          RLD
        </button>
        <button
          onClick={() => setAdsOn(input.toggleTouchAds())}
          className={`h-12 w-12 rounded-full border text-[11px] font-bold ${
            adsOn
              ? 'border-amber-400 bg-amber-500/30 text-amber-200'
              : 'border-slate-500/50 bg-slate-900/75 text-slate-100'
          }`}
        >
          ADS
        </button>
        <button
          onTouchStart={(e) => {
            e.preventDefault();
            input.setTouchFire(true);
          }}
          onTouchEnd={(e) => {
            e.preventDefault();
            input.setTouchFire(false);
          }}
          className="h-16 w-16 rounded-full border-2 border-red-400 bg-red-600/70 text-xs font-bold text-white"
        >
          FIRE
        </button>
      </div>
    </div>
  );
};
