'use client';

import React from 'react';
import type { DopeTable, SimSnapshot } from '@/core/types';
import { X } from 'lucide-react';

interface DopeCardModalProps {
  dope: DopeTable;
  snapshot: SimSnapshot;
  onClose: () => void;
}

export const DopeCardModal: React.FC<DopeCardModalProps> = ({ dope, snapshot, onClose }) => {
  const { weapon, atmosphere } = snapshot;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-4xl rounded-lg border border-amber-500/30 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold tracking-wider text-amber-400">
              LIVE RK4 BALLISTICS DOPE RANGE CARD
            </h2>
            <p className="text-xs text-slate-400">
              {weapon.weapon.name} ({weapon.weapon.barrelMm}mm, 1:{weapon.weapon.twistIn}&quot; twist) · {weapon.ammo.name}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 border-b border-slate-800 bg-slate-950/60 px-5 py-3 text-xs sm:grid-cols-4">
          <div>
            <div className="text-[10px] text-slate-400">BARREL MV (SCALED)</div>
            <div className="font-bold text-amber-300">{dope.effectiveMuzzleVelMs.toFixed(1)} m/s</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400">MILLER STABILITY (Sg)</div>
            <div className="font-bold text-emerald-300">{dope.sg.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400">ZERO / BORE PITCH</div>
            <div className="font-bold text-slate-100">
              {dope.zeroDistM}m ({dope.zeroPitchMil.toFixed(2)} MIL)
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400">ATMOSPHERE</div>
            <div className="font-bold text-slate-100">
              {atmosphere.tempC.toFixed(0)}°C · {atmosphere.rhoBaseKgM3.toFixed(3)} kg/m³
            </div>
          </div>
        </div>

        <div className="overflow-x-auto p-5">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-700 text-[10px] uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-3">Range</th>
                <th className="py-2 pr-3">Velocity</th>
                <th className="py-2 pr-3">Mach</th>
                <th className="py-2 pr-3">Energy</th>
                <th className="py-2 pr-3">TOF</th>
                <th className="py-2 pr-3">Drop</th>
                <th className="py-2 pr-3 text-amber-400">Elev Hold</th>
                <th className="py-2 pr-3 text-sky-400">Wind + Spin</th>
                <th className="py-2 text-slate-400">Spin Drift</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {dope.rows.map((row) => (
                <tr key={row.rangeM} className="hover:bg-slate-800/40">
                  <td className="py-2 pr-3 font-bold text-slate-100">{row.rangeM} m</td>
                  <td className="py-2 pr-3">{row.velMs.toFixed(1)} m/s</td>
                  <td className={`py-2 pr-3 ${row.mach < 1.15 ? 'text-orange-400 font-semibold' : 'text-slate-200'}`}>
                    {row.mach.toFixed(2)} M
                  </td>
                  <td className="py-2 pr-3">{Math.round(row.energyJ)} J</td>
                  <td className="py-2 pr-3">{row.tofS.toFixed(3)} s</td>
                  <td className="py-2 pr-3">{row.dropCm.toFixed(1)} cm</td>
                  <td className="py-2 pr-3 font-bold text-amber-300">
                    {row.elevMil >= 0 ? `+${row.elevMil.toFixed(2)}` : row.elevMil.toFixed(2)} MIL
                  </td>
                  <td className="py-2 pr-3 font-semibold text-sky-300">
                    {row.windCm.toFixed(1)} cm ({row.windMil.toFixed(2)} MIL)
                  </td>
                  <td className="py-2 text-slate-400">{row.spinDriftCm.toFixed(1)} cm</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[11px] text-slate-400">
            Computed via Layer 2 <code className="text-slate-200">UBallisticsWorldSubsystem.generateDopeTable()</code> using RK4
            integration, {weapon.ammo.dragModel} drag curve (BC {weapon.ammo.dragModel === 'G7' ? weapon.ammo.bcG7 : weapon.ammo.bcG1}),
            wind {atmosphere.windMs.toFixed(1)} m/s @ {Math.round(atmosphere.windAzDeg)}°, 3D Coriolis (lat {atmosphere.latDeg}°), and Bryan Litz spin drift.
          </p>
        </div>
      </div>
    </div>
  );
};
