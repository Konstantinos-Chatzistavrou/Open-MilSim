'use client';

import React, { useState } from 'react';
import { Award, CheckCircle2, Crosshair, Medal, Shield, Target, Trophy } from 'lucide-react';
import {
  MAX_OPERATOR_LEVEL,
  MAX_WEAPON_LEVEL,
  OPERATOR_RANK_TIERS,
  xpRequiredForWeaponLevel,
} from '@/core';
import type { SimSnapshot } from '@/core/types';
import { DT_Qualifications, DT_Weapons } from '@/data';

export interface WardogsCareerPanelProps {
  snapshot: SimSnapshot;
  onChangeCallsign: (callsign: string) => void;
  onOpenWeaponInGunsmith: (weaponId: string) => void;
}

export const WardogsCareerPanel: React.FC<WardogsCareerPanelProps> = ({
  snapshot,
  onChangeCallsign,
  onOpenWeaponInGunsmith,
}) => {
  const { progression, qualification } = snapshot;
  const [editingCallsign, setEditingCallsign] = useState(false);
  const [draftCallsign, setDraftCallsign] = useState(progression.callsign);

  const accuracyPct =
    progression.career.totalShotsFired > 0
      ? ((progression.career.totalShotsHit / progression.career.totalShotsFired) * 100).toFixed(1)
      : '0.0';

  const unlockedQuals = new Set(qualification.unlockedQualificationIds);
  const nextRankTier =
    OPERATOR_RANK_TIERS.find((t) => t.minLevel > progression.operatorLevel) ??
    OPERATOR_RANK_TIERS[OPERATOR_RANK_TIERS.length - 1];

  const weaponRows = Object.values(DT_Weapons)
    .map((w) => ({
      weapon: w,
      mastery: progression.weapons[w.id] ?? {
        xp: 0,
        level: 1,
        kills: 0,
        hits: 0,
        headshots: 0,
        shotsFired: 0,
        longestHitM: 0,
      },
    }))
    .sort((a, b) => b.mastery.xp - a.mastery.xp || b.mastery.kills - a.mastery.kills);

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto mil-scroll lg:grid-cols-12">
      {/* LEFT / TOP DOSSIER & TELEMETRY */}
      <div className="flex flex-col gap-3 lg:col-span-5">
        {/* Operator Rank & Callsign Card */}
        <div className="mil-panel mil-bracket p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#9aa396]">
                OPERATOR SERVICE RECORD
              </div>
              {editingCallsign ? (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={draftCallsign}
                    maxLength={18}
                    onChange={(e) => setDraftCallsign(e.target.value)}
                    className="border border-[#d99b26] bg-[#0b0e11] px-2 py-1 text-sm font-bold uppercase tracking-[0.14em] text-[#e6e8e3] w-44"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onChangeCallsign(draftCallsign);
                      setEditingCallsign(false);
                    }}
                    className="border border-[#73885c] bg-[#5a6b48] px-2 py-1 text-[10px] font-bold uppercase text-[#e6e8e3] cursor-pointer"
                  >
                    SAVE
                  </button>
                </div>
              ) : (
                <div className="mt-1 flex items-center gap-2">
                  <h2 className="text-xl font-bold uppercase tracking-[0.14em] text-[#e6e8e3]">
                    {progression.callsign}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftCallsign(progression.callsign);
                      setEditingCallsign(true);
                    }}
                    className="border border-[#e6e8e3]/15 bg-[#12161b] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-[#9aa396] hover:text-[#d99b26] cursor-pointer"
                  >
                    EDIT
                  </button>
                </div>
              )}
              <div className="mt-1 text-xs font-bold uppercase tracking-[0.14em] text-[#d99b26]">
                {progression.rankCode} · {progression.rankTitle}
              </div>
            </div>

            <div className="border border-[#d99b26]/60 bg-[#d99b26]/12 px-3 py-2 text-center tabular-nums">
              <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#d99b26]">LEVEL</div>
              <div className="text-2xl font-bold leading-none text-[#e6e8e3]">{progression.operatorLevel}</div>
            </div>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.12em] tabular-nums">
              <span className="text-[#e6e8e3]">{progression.operatorXp.toLocaleString()} TOTAL CAREER XP</span>
              <span className="text-[#9aa396]">
                {progression.operatorLevel >= MAX_OPERATOR_LEVEL
                  ? 'MAX RANK ACHIEVED'
                  : `${progression.currentLevelXp} / ${progression.nextLevelXp} XP TO LV.${progression.operatorLevel + 1}`}
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full bg-[#12161b] border border-[#e6e8e3]/15 overflow-hidden">
              <div
                className="h-full bg-[#d99b26] transition-all duration-300"
                style={{ width: `${Math.round(progression.levelProgress01 * 100)}%` }}
              />
            </div>
            {progression.operatorLevel < MAX_OPERATOR_LEVEL && (
              <div className="mt-1.5 text-[9px] uppercase tracking-[0.12em] text-[#9aa396]">
                NEXT PROMOTION: <span className="text-[#e6e8e3]">{nextRankTier.code} {nextRankTier.title}</span> (LV.
                {nextRankTier.minLevel})
              </div>
            )}
          </div>
        </div>

        {/* Combat Telemetry Grid */}
        <div className="mil-panel p-4">
          <div className="mb-2.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aa396]">
            <Trophy className="h-3.5 w-3.5 text-[#d99b26]" />
            COMBAT TELEMETRY
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
            <TelemetryBox label="CONFIRMED KILLS" value={String(progression.career.totalKills)} accent />
            <TelemetryBox label="HEADSHOTS" value={String(progression.career.totalHeadshots)} />
            <TelemetryBox label="ACCURACY" value={`${accuracyPct}%`} />
            <TelemetryBox label="LONGEST HIT" value={`${progression.career.longestHitM}M`} accent />
            <TelemetryBox label="ROUNDS FIRED" value={String(progression.career.totalShotsFired)} />
            <TelemetryBox label="STEEL IMPACTS" value={String(progression.career.totalSteelHits)} />
            <TelemetryBox label="TCCC SAVES" value={String(progression.career.totalTcccSaves)} />
            <TelemetryBox label="SORTIES LOGGED" value={String(progression.career.sortiesCompleted)} />
          </div>
        </div>

        {/* Daily Tactical Contracts */}
        <div className="mil-panel p-4">
          <div className="mb-2.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aa396]">
            <Target className="h-3.5 w-3.5 text-[#73885c]" />
            ACTIVE TACTICAL CONTRACTS
          </div>
          <div className="space-y-2">
            {progression.contracts.map((c) => {
              const pct = Math.min(100, Math.round((c.progress / Math.max(1, c.target)) * 100));
              return (
                <div
                  key={c.id}
                  className={`border p-2.5 ${
                    c.completed
                      ? 'border-[#5a6b48]/70 bg-[#5a6b48]/18'
                      : 'border-[#e6e8e3]/12 bg-[#0b0e11]/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#e6e8e3]">
                      {c.completed && <CheckCircle2 className="h-3.5 w-3.5 text-[#8ec07c]" />}
                      {c.title}
                    </span>
                    <span className="text-[10px] font-bold text-[#d99b26] tabular-nums">+{c.rewardXp} XP</span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-[#9aa396]">{c.description}</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1 flex-1 bg-[#181d23]">
                      <div
                        className={`h-full ${c.completed ? 'bg-[#73885c]' : 'bg-[#d99b26]'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="text-[9px] font-bold text-[#e6e8e3] tabular-nums">
                      {c.progress}/{c.target}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: Per-Weapon Mastery Progression + Horizontal Qualifications */}
      <div className="flex flex-col gap-3 lg:col-span-7">
        <div className="mil-panel flex flex-col p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aa396]">
              <Crosshair className="h-3.5 w-3.5 text-[#d99b26]" />
              WEAPON MASTERY PROGRESSION (32 PLATFORMS)
            </span>
            <span className="text-[9px] uppercase tracking-[0.12em] text-[#9aa396]">
              CLICK ANY PLATFORM TO CUSTOMIZE
            </span>
          </div>

          <div className="grid max-h-[340px] grid-cols-1 gap-2 overflow-y-auto mil-scroll pr-1 sm:grid-cols-2">
            {weaponRows.map(({ weapon, mastery }) => {
              const floor = xpRequiredForWeaponLevel(mastery.level);
              const next =
                mastery.level >= MAX_WEAPON_LEVEL ? floor : xpRequiredForWeaponLevel(mastery.level + 1);
              const pct =
                mastery.level >= MAX_WEAPON_LEVEL
                  ? 100
                  : Math.max(0, Math.min(100, ((mastery.xp - floor) / Math.max(1, next - floor)) * 100));

              return (
                <button
                  key={weapon.id}
                  type="button"
                  onClick={() => onOpenWeaponInGunsmith(weapon.id)}
                  className="border border-[#e6e8e3]/12 bg-[#0b0e11]/80 p-2.5 text-left transition-colors hover:border-[#d99b26]/70 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#e6e8e3] truncate">
                      {weapon.name}
                    </span>
                    <span className="shrink-0 border border-[#5a6b48]/60 bg-[#5a6b48]/20 px-1.5 py-0.5 text-[9px] font-bold text-[#e6e8e3] tabular-nums">
                      LV.{mastery.level}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 w-full bg-[#181d23]">
                    <div className="h-full bg-[#d99b26]" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[9px] uppercase tracking-[0.08em] text-[#9aa396] tabular-nums">
                    <span>{weapon.weaponClass}</span>
                    <span>
                      {mastery.kills} KILLS · {mastery.xp} XP
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Horizontal Role Qualifications */}
        <div className="mil-panel p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aa396]">
              <Medal className="h-3.5 w-3.5 text-[#73885c]" />
              HORIZONTAL RANGE QUALIFICATIONS
            </span>
            <span className="text-[9px] uppercase tracking-[0.12em] text-[#b9cfa2]">
              {unlockedQuals.size} / {Object.keys(DT_Qualifications).length} CERTIFIED
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {Object.values(DT_Qualifications).map((q) => {
              const done = unlockedQuals.has(q.id);
              return (
                <div
                  key={q.id}
                  className={`border p-2.5 ${
                    done ? 'border-[#5a6b48]/70 bg-[#5a6b48]/18' : 'border-[#e6e8e3]/10 bg-[#0b0e11]/75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase">
                    <span className="flex items-center gap-1.5 text-[#e6e8e3]">
                      {done ? (
                        <Award className="h-3.5 w-3.5 text-[#8ec07c]" />
                      ) : (
                        <Shield className="h-3.5 w-3.5 text-[#9aa396]" />
                      )}
                      {q.name}
                    </span>
                    <span className={done ? 'text-[#8ec07c]' : 'text-[#9aa396]'}>
                      {done ? 'CERTIFIED' : 'IN PROGRESS'}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-[#9aa396]">{q.requirementText}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

const TelemetryBox: React.FC<{ label: string; value: string; accent?: boolean }> = ({
  label,
  value,
  accent,
}) => (
  <div className="border border-[#e6e8e3]/10 bg-[#0b0e11]/80 px-2.5 py-2 tabular-nums">
    <div className="text-[8.5px] font-bold uppercase tracking-[0.14em] text-[#9aa396]">{label}</div>
    <div className={`mt-0.5 text-base font-bold ${accent ? 'text-[#d99b26]' : 'text-[#e6e8e3]'}`}>{value}</div>
  </div>
);
