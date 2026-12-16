'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Lock,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Unlock,
  Wrench,
} from 'lucide-react';
import {
  ATTACHMENT_SLOTS,
  getCompatibleAttachments,
  getSlotKey,
  MAX_WEAPON_LEVEL,
  UBallisticsWorldSubsystem,
  UWeaponCustomizationSubsystem,
  xpRequiredForWeaponLevel,
} from '@/core';
import type { SimSnapshot } from '@/core/types';
import { DT_Ammunition, DT_Attachments, DT_Weapons } from '@/data';
import type { AttachmentSlot, WeaponClass } from '@/data/schemas';

export interface WardogsGunsmithPanelProps {
  snapshot: SimSnapshot;
  onSelectWeapon: (weaponId: string) => void;
  onEquipAttachment: (weaponId: string, slot: AttachmentSlot, attachmentId: string) => void;
  onResetWeapon: (weaponId: string) => void;
  onToggleSandboxUnlock: (enabled: boolean) => void;
  onOrbitWeapon: (deltaYaw: number, deltaPitch: number) => void;
  onZoomWeapon: (delta: number) => void;
  onResetOrbit: () => void;
}

const WEAPON_CLASSES: Array<'ALL' | WeaponClass> = [
  'ALL',
  'AR',
  'BR',
  'DMR',
  'SNIPER',
  'SMG',
  'LMG',
  'SHOTGUN',
  'PISTOL',
  'LAUNCHER',
];

const SLOT_LABELS: Record<AttachmentSlot, string> = {
  optic: 'OPTIC',
  muzzle: 'MUZZLE',
  barrel: 'BARREL',
  underbarrel: 'UNDERBARREL',
  magazine: 'MAGAZINE',
  stock: 'STOCK',
  finish: 'FINISH',
};

export const WardogsGunsmithPanel: React.FC<WardogsGunsmithPanelProps> = ({
  snapshot,
  onSelectWeapon,
  onEquipAttachment,
  onResetWeapon,
  onToggleSandboxUnlock,
  onOrbitWeapon,
  onZoomWeapon,
  onResetOrbit,
}) => {
  const [classFilter, setClassFilter] = useState<'ALL' | WeaponClass>('ALL');
  const [activeSlot, setActiveSlot] = useState<AttachmentSlot>('optic');
  const [hoveredAttId, setHoveredAttId] = useState<string | null>(null);
  const draggingRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const activeWeapon = snapshot.weapon.weapon;
  const activeAmmo = snapshot.weapon.ammo;
  const baseWeapon = DT_Weapons[activeWeapon.id] ?? activeWeapon;
  const mastery = snapshot.progression.weapons[activeWeapon.id] ?? {
    xp: 0,
    level: 1,
    kills: 0,
    hits: 0,
    headshots: 0,
    shotsFired: 0,
    longestHitM: 0,
  };

  const wpnCurFloor = xpRequiredForWeaponLevel(mastery.level);
  const wpnNextFloor =
    mastery.level >= MAX_WEAPON_LEVEL ? wpnCurFloor : xpRequiredForWeaponLevel(mastery.level + 1);
  const wpnProgressPct =
    mastery.level >= MAX_WEAPON_LEVEL
      ? 100
      : Math.max(0, Math.min(100, ((mastery.xp - wpnCurFloor) / Math.max(1, wpnNextFloor - wpnCurFloor)) * 100));

  const filteredWeapons = useMemo(
    () => Object.values(DT_Weapons).filter((w) => classFilter === 'ALL' || w.weaponClass === classFilter),
    [classFilter],
  );

  const compatibleAttachments = useMemo(
    () => getCompatibleAttachments(baseWeapon, activeSlot),
    [baseWeapon, activeSlot],
  );

  // Preview ballistic delta when hovering an attachment
  const previewMetrics = useMemo(() => {
    const tempCust = new UWeaponCustomizationSubsystem(snapshot.weaponConfigs);
    const currentResolved = tempCust.resolveWeapon(baseWeapon.id);
    const previewResolved =
      hoveredAttId && DT_Attachments[hoveredAttId]?.slot === activeSlot
        ? tempCust.resolveWeapon(baseWeapon.id, { [getSlotKey(activeSlot)]: hoveredAttId })
        : currentResolved;

    const baseMv = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(
      baseWeapon,
      activeAmmo,
      snapshot.atmosphere.tempC,
    );
    const curMv = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(
      currentResolved,
      activeAmmo,
      snapshot.atmosphere.tempC,
    );
    const prevMv = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(
      previewResolved,
      activeAmmo,
      snapshot.atmosphere.tempC,
    );

    const curRec =
      UBallisticsWorldSubsystem.computeSAAMIRecoil(currentResolved, activeAmmo, currentResolved.suppressed, false)
        .energyJ * currentResolved.recoilMult;
    const prevRec =
      UBallisticsWorldSubsystem.computeSAAMIRecoil(previewResolved, activeAmmo, previewResolved.suppressed, false)
        .energyJ * previewResolved.recoilMult;

    return {
      baseMv,
      curMv,
      prevMv,
      curMoa: currentResolved.moa,
      prevMoa: previewResolved.moa,
      curRec,
      prevRec,
      curMass: currentResolved.massKg,
      prevMass: previewResolved.massKg,
      curMag: currentResolved.magSize,
      prevMag: previewResolved.magSize,
      curReload: currentResolved.reloadSec,
      prevReload: previewResolved.reloadSec,
      curSuppressed: currentResolved.suppressed,
      prevSuppressed: previewResolved.suppressed,
    };
  }, [activeAmmo, activeSlot, baseWeapon, hoveredAttId, snapshot.atmosphere.tempC, snapshot.weaponConfigs]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current.active) return;
    const dx = e.clientX - draggingRef.current.lastX;
    const dy = e.clientY - draggingRef.current.lastY;
    draggingRef.current.lastX = e.clientX;
    draggingRef.current.lastY = e.clientY;
    onOrbitWeapon(dx * 0.01, dy * 0.006);
  };

  const handlePointerUp = () => {
    draggingRef.current.active = false;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
      {/* LEFT RAIL: Weapon Platform Catalog */}
      <aside className="mil-panel flex w-full flex-col lg:w-[295px] shrink-0 overflow-hidden max-h-[260px] lg:max-h-none">
        <div className="border-b border-[#e6e8e3]/10 bg-[#0b0e11]/85 px-3 py-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-[#d99b26]">
              <Wrench className="h-3.5 w-3.5" />
              ARMORY PLATFORMS
            </span>
            <span className="text-[10px] text-[#9aa396] tabular-nums">{filteredWeapons.length} / 32</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {WEAPON_CLASSES.map((cls) => (
              <button
                key={cls}
                type="button"
                onClick={() => setClassFilter(cls)}
                className={`border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.1em] transition-colors cursor-pointer ${
                  classFilter === cls
                    ? 'border-[#d99b26] bg-[#d99b26]/20 text-[#d99b26]'
                    : 'border-[#e6e8e3]/12 bg-[#12161b] text-[#9aa396] hover:text-[#e6e8e3]'
                }`}
              >
                {cls}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto mil-scroll divide-y divide-[#e6e8e3]/8">
          {filteredWeapons.map((w) => {
            const isSelected = w.id === activeWeapon.id;
            const wm = snapshot.progression.weapons[w.id];
            const lv = wm?.level ?? 1;
            const ammo = DT_Ammunition[w.ammoId];
            const cfg = snapshot.weaponConfigs[w.id];
            const modCount = cfg
              ? ATTACHMENT_SLOTS.filter((s) => {
                  const key = getSlotKey(s);
                  return cfg[key] && !cfg[key].endsWith('_factory') && cfg[key] !== 'ub_none';
                }).length
              : 0;

            return (
              <button
                key={w.id}
                type="button"
                onClick={() => onSelectWeapon(w.id)}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#5a6b48]/30 border-l-2 border-l-[#d99b26]'
                    : 'hover:bg-[#181d23]/80 border-l-2 border-l-transparent'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#e6e8e3] truncate">
                      {w.name}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[9px] uppercase tracking-[0.1em] text-[#9aa396]">
                    <span className="text-[#d99b26]/90">{w.weaponClass}</span>
                    <span>·</span>
                    <span className="truncate">{ammo?.name.split(' ')[0]}</span>
                    {modCount > 0 && (
                      <span className="border border-[#5a6b48]/60 bg-[#5a6b48]/25 px-1 text-[#b9cfa2]">
                        +{modCount} MOD
                      </span>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className="border border-[#e6e8e3]/15 bg-[#0b0e11] px-1.5 py-0.5 text-[9px] font-bold text-[#e6e8e3]">
                    LV.{lv}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* CENTER STAGE: Live Transparent 3D Gunsmith Viewport + Ballistic Telemetry */}
      <section className="flex min-h-[300px] flex-1 flex-col justify-between gap-2">
        {/* Top Weapon Identity & Weapon Mastery XP Bar */}
        <div className="mil-panel mil-bracket flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div>
            <div className="flex items-center gap-2">
              <span className="border border-[#5a6b48] bg-[#5a6b48]/25 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-[#e6e8e3]">
                {activeWeapon.weaponClass}
              </span>
              <span className="text-[10px] uppercase tracking-[0.14em] text-[#9aa396]">{activeAmmo.name}</span>
              {activeWeapon.suppressed && (
                <span className="border border-[#d99b26]/60 bg-[#d99b26]/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.12em] text-[#d99b26]">
                  SUPPRESSED
                </span>
              )}
            </div>
            <h2 className="mt-1 text-lg font-bold uppercase tracking-[0.12em] text-[#e6e8e3] sm:text-xl">
              {activeWeapon.name}
            </h2>
          </div>

          <div className="min-w-[200px] flex-1 max-w-[280px]">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.14em] tabular-nums">
              <span className="text-[#d99b26]">WEAPON MASTERY LV.{mastery.level}</span>
              <span className="text-[#9aa396]">
                {mastery.level >= MAX_WEAPON_LEVEL
                  ? 'MAX LEVEL'
                  : `${mastery.xp - wpnCurFloor} / ${wpnNextFloor - wpnCurFloor} XP`}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full bg-[#12161b] border border-[#e6e8e3]/15 overflow-hidden">
              <div
                className="h-full bg-[#d99b26] transition-all duration-300"
                style={{ width: `${wpnProgressPct}%` }}
              />
            </div>
            <div className="mt-1 flex items-center justify-between text-[9px] uppercase tracking-[0.1em] text-[#9aa396] tabular-nums">
              <span>KILLS: {mastery.kills}</span>
              <span>HITS: {mastery.hits}</span>
              <span>LONGEST: {mastery.longestHitM}M</span>
            </div>
          </div>
        </div>

        {/* Interactive 3D Weapon Orbit Hitbox (transparent so the live WebGPU 3D weapon shines through!) */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={(e) => onZoomWeapon(e.deltaY < 0 ? 0.1 : -0.1)}
          className="relative flex flex-1 min-h-[210px] items-end justify-between p-3 cursor-grab active:cursor-grabbing touch-none border border-[#e6e8e3]/10"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(11,14,17,0.02) 0%, rgba(11,14,17,0.28) 72%, rgba(11,14,17,0.68) 100%)',
          }}
        >
          <div className="pointer-events-none flex items-center gap-2 border border-[#e6e8e3]/15 bg-[#0b0e11]/75 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-[#9aa396]">
            <Crosshair className="h-3 w-3 text-[#d99b26]" />
            <span>DRAG TO ROTATE 360° · SCROLL TO ZOOM</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onResetOrbit();
              }}
              className="border border-[#e6e8e3]/20 bg-[#0b0e11]/85 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.14em] text-[#e6e8e3] hover:border-[#d99b26] cursor-pointer"
            >
              RESET VIEW
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onResetWeapon(activeWeapon.id);
              }}
              className="flex items-center gap-1 border border-[#e6e8e3]/20 bg-[#0b0e11]/85 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.14em] text-[#9aa396] hover:border-red-400/60 hover:text-red-300 cursor-pointer"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              <span>STOCK BUILD</span>
            </button>
          </div>
        </div>

        {/* Bottom Live Ballistics & SAAMI Performance Bench */}
        <div className="mil-panel p-3">
          <div className="mb-2 flex items-center justify-between text-[9px] font-bold uppercase tracking-[0.16em] text-[#9aa396]">
            <span>LIVE RK4 BALLISTICS &amp; SAAMI BENCH (AT {snapshot.atmosphere.tempC.toFixed(0)}°C)</span>
            <span className="text-[#e6e8e3] tabular-nums">
              BARREL {activeWeapon.barrelMm}MM · OPTIC {activeWeapon.optics[0]?.name}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            <StatBarCell
              label="MUZZLE VEL"
              value={`${previewMetrics.prevMv.toFixed(0)} m/s`}
              delta={previewMetrics.prevMv - previewMetrics.curMv}
              unit="m/s"
              higherIsBetter
              pct={Math.min(100, (previewMetrics.prevMv / 1050) * 100)}
            />
            <StatBarCell
              label="PRECISION"
              value={`${previewMetrics.prevMoa.toFixed(2)} MOA`}
              delta={previewMetrics.prevMoa - previewMetrics.curMoa}
              unit="MOA"
              higherIsBetter={false}
              pct={Math.max(10, Math.min(100, (1 - previewMetrics.prevMoa / 5.5) * 100))}
            />
            <StatBarCell
              label="SAAMI RECOIL"
              value={`${previewMetrics.prevRec.toFixed(1)} J`}
              delta={previewMetrics.prevRec - previewMetrics.curRec}
              unit="J"
              higherIsBetter={false}
              pct={Math.max(8, Math.min(100, (1 - previewMetrics.prevRec / 36) * 100))}
            />
            <StatBarCell
              label="MASS"
              value={`${previewMetrics.prevMass.toFixed(2)} kg`}
              delta={previewMetrics.prevMass - previewMetrics.curMass}
              unit="kg"
              higherIsBetter={false}
              pct={Math.max(12, Math.min(100, (1 - previewMetrics.prevMass / 12) * 100))}
            />
            <StatBarCell
              label="MAGAZINE"
              value={`${previewMetrics.prevMag} RDS`}
              delta={previewMetrics.prevMag - previewMetrics.curMag}
              unit=""
              higherIsBetter
              pct={Math.min(100, (previewMetrics.prevMag / 100) * 100)}
            />
            <StatBarCell
              label="RELOAD"
              value={`${previewMetrics.prevReload.toFixed(2)} s`}
              delta={previewMetrics.prevReload - previewMetrics.curReload}
              unit="s"
              higherIsBetter={false}
              pct={Math.max(12, Math.min(100, (1 - previewMetrics.prevReload / 5.5) * 100))}
            />
          </div>
        </div>
      </section>

      {/* RIGHT RAIL: 7 Modular Attachment Slots & Unlock Matrix */}
      <aside className="mil-panel flex w-full flex-col lg:w-[360px] shrink-0 overflow-hidden">
        <div className="border-b border-[#e6e8e3]/10 bg-[#0b0e11]/85 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#e6e8e3]">
              MODULAR ATTACHMENTS
            </span>
            <button
              type="button"
              onClick={() => onToggleSandboxUnlock(!snapshot.progression.sandboxUnlockAll)}
              className={`flex items-center gap-1 border px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.12em] transition-colors cursor-pointer ${
                snapshot.progression.sandboxUnlockAll
                  ? 'border-[#d99b26] bg-[#d99b26]/20 text-[#d99b26]'
                  : 'border-[#5a6b48]/60 bg-[#5a6b48]/20 text-[#b9cfa2] hover:border-[#d99b26]/60'
              }`}
              title="Toggle between authentic Weapon XP unlock progression and Proving Ground Sandbox full access"
            >
              {snapshot.progression.sandboxUnlockAll ? (
                <Unlock className="h-2.5 w-2.5" />
              ) : (
                <Sparkles className="h-2.5 w-2.5" />
              )}
              <span>{snapshot.progression.sandboxUnlockAll ? 'SANDBOX: ALL OPEN' : 'XP PROGRESSION'}</span>
            </button>
          </div>

          {/* 7 Attachment Slot Tabs */}
          <div className="mt-2 grid grid-cols-4 gap-1">
            {ATTACHMENT_SLOTS.map((slot) => {
              const mountedId = activeWeapon.attachments[getSlotKey(slot)];
              const mountedAtt = DT_Attachments[mountedId];
              const isCustomized = mountedId && !mountedId.endsWith('_factory') && mountedId !== 'ub_none';
              const selected = activeSlot === slot;
              return (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setActiveSlot(slot)}
                  className={`border px-1.5 py-1.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#d99b26] bg-[#5a6b48]/35 text-[#e6e8e3]'
                      : isCustomized
                        ? 'border-[#5a6b48]/65 bg-[#12161b] text-[#b9cfa2] hover:border-[#e6e8e3]/35'
                        : 'border-[#e6e8e3]/12 bg-[#12161b]/80 text-[#9aa396] hover:text-[#e6e8e3]'
                  }`}
                >
                  <div className="text-[8px] font-bold uppercase tracking-[0.12em] opacity-75">
                    {SLOT_LABELS[slot]}
                  </div>
                  <div className="mt-0.5 text-[9px] font-bold uppercase truncate">
                    {mountedAtt?.shortName ?? 'FACTORY'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Compatible Options for Selected Slot */}
        <div className="flex-1 overflow-y-auto mil-scroll p-2.5 space-y-2">
          {compatibleAttachments.map((att) => {
            const isEquipped = activeWeapon.attachments[getSlotKey(activeSlot)] === att.id;
            const isUnlocked = snapshot.progression.sandboxUnlockAll || mastery.level >= att.unlockWeaponLevel;

            const badges: Array<{ text: string; good: boolean }> = [];
            if (att.deltaBarrelMm !== 0) {
              badges.push({
                text: `${att.deltaBarrelMm > 0 ? '+' : ''}${att.deltaBarrelMm}MM BRL`,
                good: att.deltaBarrelMm > 0,
              });
            }
            if (att.deltaMoa !== 0) {
              badges.push({
                text: `${att.deltaMoa > 0 ? '+' : ''}${att.deltaMoa.toFixed(2)} MOA`,
                good: att.deltaMoa < 0,
              });
            }
            if (att.recoilMult !== 1.0) {
              const pct = Math.round((att.recoilMult - 1) * 100);
              badges.push({
                text: `${pct > 0 ? '+' : ''}${pct}% RECOIL`,
                good: pct < 0,
              });
            }
            if (att.swayMult !== 1.0) {
              const pct = Math.round((att.swayMult - 1) * 100);
              badges.push({
                text: `${pct > 0 ? '+' : ''}${pct}% SWAY`,
                good: pct < 0,
              });
            }
            if (att.deltaMagMult !== 1.0) {
              const pct = Math.round((att.deltaMagMult - 1) * 100);
              badges.push({ text: `+${pct}% CAP`, good: true });
            }
            if (att.deltaReloadMult !== 1.0) {
              const pct = Math.round((att.deltaReloadMult - 1) * 100);
              badges.push({ text: `${pct > 0 ? '+' : ''}${pct}% RELOAD`, good: pct < 0 });
            }
            if (att.suppressedOverride === true) {
              badges.push({ text: 'SUPPRESSED', good: true });
            }
            if (att.deltaMassKg !== 0) {
              badges.push({
                text: `${att.deltaMassKg > 0 ? '+' : ''}${att.deltaMassKg.toFixed(2)}KG`,
                good: att.deltaMassKg < 0,
              });
            }

            return (
              <button
                key={att.id}
                type="button"
                disabled={!isUnlocked}
                onMouseEnter={() => setHoveredAttId(att.id)}
                onMouseLeave={() => setHoveredAttId(null)}
                onClick={() => isUnlocked && onEquipAttachment(activeWeapon.id, activeSlot, att.id)}
                className={`w-full border p-2.5 text-left ${
                  isEquipped
                    ? 'border-[#d99b26] bg-[#5a6b48]/28 cursor-pointer'
                    : isUnlocked
                      ? 'border-[#e6e8e3]/15 bg-[#0b0e11]/85 hover:border-[#d99b26]/70 hover:bg-[#151a20] cursor-pointer'
                      : 'border-[#e6e8e3]/8 bg-[#0b0e11]/55 opacity-60 cursor-not-allowed'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#e6e8e3]">
                    {att.name}
                  </span>
                  {isEquipped ? (
                    <span className="flex items-center gap-1 border border-[#73885c] bg-[#5a6b48]/40 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-[0.14em] text-[#e6e8e3]">
                      <ShieldCheck className="h-2.5 w-2.5" />
                      MOUNTED
                    </span>
                  ) : isUnlocked ? (
                    <span className="border border-[#e6e8e3]/15 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-[0.12em] text-[#9aa396]">
                      LV.{att.unlockWeaponLevel}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 border border-[#d99b26]/40 bg-[#d99b26]/10 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-[0.12em] text-[#d99b26]">
                      <Lock className="h-2.5 w-2.5" />
                      REQ LV.{att.unlockWeaponLevel}
                    </span>
                  )}
                </div>

                <p className="mt-1 text-[10px] leading-snug text-[#9aa396]">{att.description}</p>

                {badges.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {badges.map((b) => (
                      <span
                        key={b.text}
                        className={`border px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-[0.08em] tabular-nums ${
                          b.good
                            ? 'border-[#5a6b48]/60 bg-[#5a6b48]/20 text-[#b9cfa2]'
                            : 'border-[#d99b26]/45 bg-[#d99b26]/12 text-[#e6c27a]'
                        }`}
                      >
                        {b.text}
                      </span>
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
};

interface StatBarCellProps {
  label: string;
  value: string;
  delta: number;
  unit: string;
  higherIsBetter: boolean;
  pct: number;
}

const StatBarCell: React.FC<StatBarCellProps> = ({ label, value, delta, unit, higherIsBetter, pct }) => {
  const hasDelta = Math.abs(delta) >= 0.01;
  const isGood = higherIsBetter ? delta > 0 : delta < 0;
  return (
    <div className="border border-[#e6e8e3]/10 bg-[#0b0e11]/85 p-2">
      <div className="flex items-center justify-between text-[8.5px] font-bold uppercase tracking-[0.12em] text-[#9aa396]">
        <span>{label}</span>
        {hasDelta && (
          <span className={`tabular-nums ${isGood ? 'text-[#8ec07c]' : 'text-[#d99b26]'}`}>
            {delta > 0 ? '+' : ''}
            {Math.abs(delta) >= 10 ? delta.toFixed(0) : delta.toFixed(2)}
            {unit ? ` ${unit}` : ''}
          </span>
        )}
      </div>
      <div className="mt-0.5 text-xs font-bold text-[#e6e8e3] tabular-nums">{value}</div>
      <div className="mt-1 h-1 w-full bg-[#181d23]">
        <div
          className={`h-full transition-all duration-200 ${hasDelta ? (isGood ? 'bg-[#73885c]' : 'bg-[#d99b26]') : 'bg-[#5a6b48]'}`}
          style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
        />
      </div>
    </div>
  );
};
