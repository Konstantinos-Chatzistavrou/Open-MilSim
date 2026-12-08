'use client';

import React, { useState } from 'react';
import { UBallisticsWorldSubsystem } from '@/core';
import type { AtmosphereConfig, OpenGridWeatherPreset, SimSnapshot } from '@/core';
import {
  DT_Ammunition,
  DT_Armor_NIJ010107,
  DT_Medical,
  DT_Qualifications,
  DT_Roles,
  DT_Sectors,
  DT_Weapons,
} from '@/data';
import type { WeaponClass } from '@/data/schemas';
import { Shield, Stethoscope, Wind, X } from 'lucide-react';

interface ArmoryModalProps {
  snapshot: SimSnapshot;
  onSelectRole: (roleId: string) => void;
  onSelectWeapon: (weaponId: string) => void;
  onSelectArmor: (armorId: string) => void;
  onSelectSector: (sectorId: string) => void;
  onLoadCustomCoords?: (latDeg: number, lonDeg: number, label: string) => void;
  osmStatus?: string;
  onSelectWeatherPreset?: (preset: OpenGridWeatherPreset) => void;
  onSetLocalHour?: (hour: number) => void;
  onUpdateAtmosphere: (patch: Partial<AtmosphereConfig>) => void;
  onTriggerTraumaDrill: (kind: 'arterial_arm' | 'thorax_plate_test' | 'leg_fracture') => void;
  onUseMed: (itemId: string) => void;
  onHealAndResupply: () => void;
  onClose: () => void;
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

export const ArmoryModal: React.FC<ArmoryModalProps> = ({
  snapshot,
  onSelectRole,
  onSelectWeapon,
  onSelectArmor,
  onSelectSector,
  onLoadCustomCoords,
  osmStatus,
  onSelectWeatherPreset,
  onSetLocalHour,
  onUpdateAtmosphere,
  onTriggerTraumaDrill,
  onUseMed,
  onHealAndResupply,
  onClose,
}) => {
  const [tab, setTab] = useState<'roles' | 'weapons' | 'weather'>('roles');
  const [weaponFilter, setWeaponFilter] = useState<'ALL' | WeaponClass>('ALL');
  const [customLat, setCustomLat] = useState(() => snapshot.sector.latDeg.toFixed(4));
  const [customLon, setCustomLon] = useState(() => snapshot.sector.lonDeg.toFixed(4));

  const allWeapons = Object.values(DT_Weapons).filter(
    (w) => weaponFilter === 'ALL' || w.weaponClass === weaponFilter,
  );
  const unlockedSet = new Set(snapshot.qualification.unlockedQualificationIds);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
      <div className="flex h-[86vh] w-full max-w-6xl flex-col rounded-lg border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold tracking-wider text-amber-400">
              OPEN-MILSIM PROVING GROUND CONSOLE
            </h2>
            <p className="text-xs text-slate-400">
              Free Standard-Issue Roles (Zero Gear Gap) · Full 32-Weapon Ballistics Bench · Live Atmosphere &amp; TCCC Drills
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setTab('roles')}
              className={`rounded px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                tab === 'roles'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Roles &amp; Qualifications
            </button>
            <button
              onClick={() => setTab('weapons')}
              className={`rounded px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                tab === 'weapons'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              32-Weapon Catalog
            </button>
            <button
              onClick={() => setTab('weather')}
              className={`rounded px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                tab === 'weather'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Weather &amp; TCCC Trauma
            </button>
            <button
              onClick={onClose}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* TAB 1: Horizontal Roles & Qualifications */}
        {tab === 'roles' && (
          <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 lg:grid-cols-3">
            <div className="space-y-3 lg:col-span-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Free Standard-Issue Roles (Proving Ground Sandbox Unlocked)
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {Object.values(DT_Roles).map((role) => {
                  const active = snapshot.qualification.activeRoleId === role.id;
                  const qualified = !role.requiredQualificationId || unlockedSet.has(role.requiredQualificationId);
                  const primary = DT_Weapons[role.primaryWeaponId];
                  const secondary = DT_Weapons[role.secondaryWeaponId];
                  const armor = DT_Armor_NIJ010107[role.armorId];
                  return (
                    <div
                      key={role.id}
                      className={`rounded-lg border p-3.5 ${
                        active
                          ? 'border-amber-400/70 bg-amber-500/10'
                          : 'border-slate-800 bg-slate-950/60 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-100">
                          {role.callsignCode} · {role.name}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            qualified ? 'bg-emerald-950 text-emerald-300' : 'bg-slate-800 text-amber-300'
                          }`}
                        >
                          {qualified ? 'QUALIFIED' : 'SANDBOX TEST'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">{role.description}</p>
                      <div className="mt-2 space-y-0.5 text-[11px] text-slate-300">
                        <div>Primary: {primary?.name}</div>
                        <div>Secondary: {secondary?.name}</div>
                        <div>Armor: {armor?.name}</div>
                      </div>
                      <button
                        onClick={() => onSelectRole(role.id)}
                        className="mt-3 w-full rounded bg-slate-800 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                      >
                        {active ? 'Equipped (Re-Issue Standard Kit)' : 'Deploy With Standard Kit'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Horizontal Qualification Progress */}
            <div className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Horizontal Qualifications (Zero Stat Buffs)
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    Hits ≥300m: <strong className="text-amber-300">{snapshot.qualification.hits300mPlus}/3</strong>
                  </div>
                  <div>
                    Hits ≥500m: <strong className="text-amber-300">{snapshot.qualification.hits500mPlus}/2</strong>
                  </div>
                  <div>
                    Hits ≤50m: <strong className="text-amber-300">{snapshot.qualification.hitsWithin50m}/3</strong>
                  </div>
                  <div>
                    Rounds Fired: <strong className="text-amber-300">{snapshot.qualification.roundsFired}/30</strong>
                  </div>
                  <div className="col-span-2">
                    Arterial Bleeds Arrested:{' '}
                    <strong className="text-emerald-300">{snapshot.qualification.arterialBleedsTreated}/1</strong>
                  </div>
                </div>
              </div>

              {Object.values(DT_Qualifications).map((q) => {
                const done = unlockedSet.has(q.id);
                return (
                  <div
                    key={q.id}
                    className={`rounded-lg border p-3 ${
                      done ? 'border-emerald-500/40 bg-emerald-950/20' : 'border-slate-800 bg-slate-950/50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-100">{q.name}</span>
                      <span className={done ? 'text-emerald-400 font-bold' : 'text-slate-500'}>
                        {done ? 'CERTIFIED' : 'LOCKED'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">{q.requirementText}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: Full 32-Weapon Catalog Bench */}
        {tab === 'weapons' && (
          <div className="flex min-h-0 flex-1 flex-col p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {WEAPON_CLASSES.map((cls) => (
                  <button
                    key={cls}
                    onClick={() => setWeaponFilter(cls)}
                    className={`rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      weaponFilter === cls
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {cls}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 text-xs">
                <Shield className="h-4 w-4 text-slate-400" />
                <select
                  value={snapshot.physiology.armor.id}
                  onChange={(e) => onSelectArmor(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                >
                  {Object.values(DT_Armor_NIJ010107).map((arm) => (
                    <option key={arm.id} value={arm.id}>
                      {arm.name} ({arm.massKg} kg)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {allWeapons.map((w) => {
                const ammo = DT_Ammunition[w.ammoId];
                const mv = UBallisticsWorldSubsystem.computeBarrelMuzzleVelocity(w, ammo, snapshot.atmosphere.tempC);
                const sg = UBallisticsWorldSubsystem.computeMillerSg(
                  ammo,
                  w.twistIn,
                  snapshot.atmosphere.tempC,
                  snapshot.atmosphere.pressureHpa,
                  mv,
                );
                const recoil = UBallisticsWorldSubsystem.computeSAAMIRecoil(w, ammo, w.suppressed, false);
                const equipped = snapshot.weapon.weapon.id === w.id;
                return (
                  <div
                    key={w.id}
                    className={`flex flex-col justify-between rounded-lg border p-3 text-xs ${
                      equipped ? 'border-amber-400/70 bg-amber-500/10' : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-100">{w.name}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-amber-300">
                          {w.weaponClass}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {ammo.name} · ID: <code className="text-slate-500">{w.id}</code>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-slate-300">
                        <div>Barrel: {w.barrelMm} mm</div>
                        <div>
                          MV: <strong className="text-amber-300">{mv.toFixed(0)} m/s</strong>
                        </div>
                        <div>MOA: {w.moa}</div>
                        <div>Sg: {sg.toFixed(2)}</div>
                        <div>RPM: {w.rpm}</div>
                        <div>Recoil: {recoil.energyJ.toFixed(1)} J</div>
                      </div>
                    </div>
                    <button
                      onClick={() => onSelectWeapon(w.id)}
                      className="mt-3 w-full rounded bg-slate-800 py-1.5 text-xs font-semibold text-slate-100 hover:bg-amber-500/20 hover:text-amber-300 cursor-pointer"
                    >
                      {equipped ? 'Equipped on Firing Line' : 'Test on Firing Line'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: Live Atmosphere, Sectors & TCCC Trauma Drills */}
        {tab === 'weather' && (
          <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-2">
            {/* Sector & Atmospheric Controls */}
            <div className="space-y-4 rounded-lg border border-slate-800 bg-slate-950/60 p-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-400">
                <Wind className="h-4 w-4" />
                Proving Ground Sector &amp; Live Atmosphere
              </div>

              <div className="grid grid-cols-1 gap-2">
                {DT_Sectors.map((sec) => (
                  <button
                    key={sec.id}
                    onClick={() => onSelectSector(sec.id)}
                    className={`rounded border p-2.5 text-left text-xs cursor-pointer ${
                      snapshot.sector.id === sec.id
                        ? 'border-sky-400/70 bg-sky-500/15'
                        : 'border-slate-800 bg-slate-900 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex justify-between font-bold text-slate-100">
                      <span>{sec.name}</span>
                      <span className="text-[10px] text-sky-300">{sec.theater}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">{sec.description}</p>
                  </button>
                ))}
              </div>

              {osmStatus && (
                <div className="rounded border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300">
                  {osmStatus}
                </div>
              )}

              {onLoadCustomCoords && (
                <div className="space-y-2 rounded border border-slate-800 bg-slate-900/70 p-3 text-xs">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    1:1 Real-World OSM / Copernicus DEM Teleport
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-[10px] text-slate-400">
                      Latitude (WGS84)
                      <input
                        type="text"
                        value={customLat}
                        onChange={(e) => setCustomLat(e.target.value)}
                        className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                      />
                    </label>
                    <label className="block text-[10px] text-slate-400">
                      Longitude (WGS84)
                      <input
                        type="text"
                        value={customLon}
                        onChange={(e) => setCustomLon(e.target.value)}
                        className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const lat = Number.parseFloat(customLat);
                      const lon = Number.parseFloat(customLon);
                      if (Number.isFinite(lat) && Number.isFinite(lon)) {
                        onLoadCustomCoords(lat, lon, `Custom AO (${lat.toFixed(3)}°, ${lon.toFixed(3)}°)`);
                      }
                    }}
                    className="w-full rounded bg-sky-600/80 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 cursor-pointer"
                  >
                    Stream 1:1 Real-World Location (OSM + Copernicus DEM + Sentinel-2)
                  </button>
                  <div className="text-[10px] text-slate-400">
                    Legal Open Data: © OpenStreetMap contributors (ODbL 1.0) · Copernicus DEM (CC-BY 4.0) · Sentinel-2 cloudless by EOX (CC-BY 4.0).
                  </div>
                </div>
              )}

              {onSelectWeatherPreset && (
                <div className="space-y-2 rounded border border-slate-800 bg-slate-900/70 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      Open-Grid Dynamic Weather v2
                    </span>
                    <span className="text-[10px] text-slate-400 tabular-nums">
                      Rain {snapshot.weather.rainMmPerHr.toFixed(1)}mm/h · Water {snapshot.weather.surfaceWaterMm.toFixed(2)}mm · Ice {Math.round(snapshot.weather.ice01 * 100)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['clear', 'Clear Sky'],
                        ['partly_cloudy', 'Partly Cloudy'],
                        ['dynamic_front', 'Dynamic Front'],
                        ['light_rain', 'Light Rain'],
                        ['heavy_storm', 'Heavy Storm'],
                        ['drying_ground', 'Drying Track'],
                      ] as const
                    ).map(([presetId, label]) => (
                      <button
                        key={presetId}
                        type="button"
                        onClick={() => onSelectWeatherPreset(presetId)}
                        className={`rounded border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                          snapshot.weather.preset === presetId
                            ? 'border-sky-400 bg-sky-500/25 text-sky-200'
                            : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {onSetLocalHour && (
                    <label className="block pt-1">
                      <div className="flex justify-between text-[11px]">
                        <span>Solar Time of Day (NOAA Ephemeris)</span>
                        <span className="text-amber-300 tabular-nums">
                          {Math.floor(snapshot.weather.localHour).toString().padStart(2, '0')}:
                          {Math.floor((snapshot.weather.localHour % 1) * 60).toString().padStart(2, '0')} (Sun{' '}
                          {snapshot.weather.sunElevationDeg.toFixed(0)}°)
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={21}
                        step={0.5}
                        value={snapshot.weather.localHour}
                        onChange={(e) => onSetLocalHour(Number(e.target.value))}
                        className="w-full accent-sky-400"
                      />
                    </label>
                  )}
                </div>
              )}

              <div className="space-y-3 border-t border-slate-800 pt-3 text-xs">
                <label className="block">
                  <div className="flex justify-between">
                    <span>Temperature</span>
                    <span className="text-amber-300">{snapshot.atmosphere.tempC.toFixed(0)} °C (c={snapshot.atmosphere.cAirMs.toFixed(1)} m/s)</span>
                  </div>
                  <input
                    type="range"
                    min={-20}
                    max={45}
                    value={snapshot.atmosphere.tempC}
                    onChange={(e) => onUpdateAtmosphere({ tempC: Number(e.target.value) })}
                    className="w-full accent-amber-400"
                  />
                </label>
                <label className="block">
                  <div className="flex justify-between">
                    <span>Wind Speed</span>
                    <span className="text-amber-300">{snapshot.atmosphere.windMs.toFixed(1)} m/s</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={25}
                    step={0.5}
                    value={snapshot.atmosphere.windMs}
                    onChange={(e) => onUpdateAtmosphere({ windMs: Number(e.target.value) })}
                    className="w-full accent-amber-400"
                  />
                </label>
                <label className="block">
                  <div className="flex justify-between">
                    <span>Wind Azimuth</span>
                    <span className="text-amber-300">{Math.round(snapshot.atmosphere.windAzDeg)}°</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={355}
                    step={5}
                    value={snapshot.atmosphere.windAzDeg}
                    onChange={(e) => onUpdateAtmosphere({ windAzDeg: Number(e.target.value) })}
                    className="w-full accent-amber-400"
                  />
                </label>
                <label className="block">
                  <div className="flex justify-between">
                    <span>Barometric Pressure</span>
                    <span className="text-amber-300">{snapshot.atmosphere.pressureHpa.toFixed(0)} hPa (ρ={snapshot.atmosphere.rhoBaseKgM3.toFixed(3)} kg/m³)</span>
                  </div>
                  <input
                    type="range"
                    min={800}
                    max={1050}
                    step={1}
                    value={snapshot.atmosphere.pressureHpa}
                    onChange={(e) => onUpdateAtmosphere({ pressureHpa: Number(e.target.value) })}
                    className="w-full accent-amber-400"
                  />
                </label>
              </div>
            </div>

            {/* TCCC Trauma & ATLS Shock Training Console */}
            <div className="space-y-4 rounded-lg border border-slate-800 bg-slate-950/60 p-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
                <Stethoscope className="h-4 w-4" />
                TCCC Trauma &amp; ATLS Shock Simulator (No PvE Required)
              </div>
              <p className="text-[11px] text-slate-400">
                Induce controlled ballistic trauma to practice arterial tourniquet arrest, hemostatic packing, splinting,
                NIJ 0101.07 plate testing, and ATLS Class I–IV fluid resuscitation.
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  onClick={() => onTriggerTraumaDrill('arterial_arm')}
                  className="rounded border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-900/50 cursor-pointer"
                >
                  Arterial Arm Bleed
                </button>
                <button
                  onClick={() => onTriggerTraumaDrill('leg_fracture')}
                  className="rounded border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-900/50 cursor-pointer"
                >
                  Leg Fracture + Venous
                </button>
                <button
                  onClick={() => onTriggerTraumaDrill('thorax_plate_test')}
                  className="rounded border border-sky-500/40 bg-sky-950/40 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-900/50 cursor-pointer"
                >
                  Test NIJ Plate (5.56)
                </button>
              </div>

              <div className="border-t border-slate-800 pt-3">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-300">
                  <span>Field Medical Pack</span>
                  <button
                    onClick={onHealAndResupply}
                    className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-500 cursor-pointer"
                  >
                    Full Heal &amp; Resupply
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {Object.values(DT_Medical).map((med) => {
                    const qty = snapshot.medicalInventory[med.id] ?? 0;
                    return (
                      <button
                        key={med.id}
                        disabled={qty <= 0 || Boolean(snapshot.physiology.activeMed)}
                        onClick={() => onUseMed(med.id)}
                        className="rounded border border-slate-800 bg-slate-900 p-2 text-left text-xs hover:border-emerald-500/50 disabled:opacity-40 cursor-pointer"
                      >
                        <div className="flex justify-between font-semibold text-slate-100">
                          <span>{med.name}</span>
                          <span className="text-emerald-400">x{qty}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {med.useSec}s · {med.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
