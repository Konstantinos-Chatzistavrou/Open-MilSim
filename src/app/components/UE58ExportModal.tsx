'use client';

import React, { useMemo, useState } from 'react';
import {
  buildAllUE58Artifacts,
  FIXED_SIM_DT,
  runAllWeaponsSanityAudit,
  runPhysicsVerificationSuite,
  UWeaponRecoilSubsystem,
} from '@/core';
import type { PhysicsBenchmarkResult, Stance, VerificationCategory } from '@/core/types';
import { DT_Ammunition, DT_Weapons } from '@/data';
import { Activity, CheckCircle2, Copy, Download, Play, X, XCircle } from 'lucide-react';

interface UE58ExportModalProps {
  onClose: () => void;
}

const CATEGORY_LABELS: Record<'all' | VerificationCategory, string> = {
  all: 'All Domains',
  atmosphere: 'Atmosphere',
  ballistics: 'Ballistics',
  recoil_feel: 'Recoil & Feel',
  terminal_armor: 'NIJ / Terminal',
  physiology: 'Physiology',
  ue58_engine: 'UE 5.8 Contract',
};

export const UE58ExportModal: React.FC<UE58ExportModalProps> = ({ onClose }) => {
  const artifacts = useMemo(() => buildAllUE58Artifacts(), []);
  const [selectedFile, setSelectedFile] = useState(artifacts[0]?.filename ?? '');
  const [activeTab, setActiveTab] = useState<'verification' | 'recoil_lab' | 'artifacts'>('verification');
  const [catFilter, setCatFilter] = useState<'all' | VerificationCategory>('all');
  const [copied, setCopied] = useState(false);
  const [benchmarks, setBenchmarks] = useState<PhysicsBenchmarkResult[]>(() => runPhysicsVerificationSuite());
  const [weaponAudit, setWeaponAudit] = useState(() => runAllWeaponsSanityAudit());

  // Live Recoil Biomechanics Curve Inspector state
  const [labWeaponId, setLabWeaponId] = useState('wpn_br_mk17h');
  const [labStance, setLabStance] = useState<Stance>('stand');

  const recoilCurve = useMemo(() => {
    const wpn = DT_Weapons[labWeaponId] ?? DT_Weapons.wpn_ar_c4a;
    const ammo = DT_Ammunition[wpn.ammoId];
    const sys = new UWeaponRecoilSubsystem();
    const impulse = sys.applyShotImpulse(wpn, ammo, labStance, true, 100, 1.0, () => 0.5);
    const points: Array<{ tMs: number; wDeg: number; cDeg: number; kickMm: number }> = [];
    for (let i = 0; i <= 42; i++) {
      const s = sys.getSnapshot();
      points.push({
        tMs: Math.round(i * FIXED_SIM_DT * 1000),
        wDeg: (s.weaponPitchRad * 180) / Math.PI,
        cDeg: (s.cameraPitchRad * 180) / Math.PI,
        kickMm: s.weaponKickBackM * 1000,
      });
      sys.tick(FIXED_SIM_DT, wpn, labStance, true, 100, 1.0, 0, 0, 0, 18);
    }
    const peakWDeg = Math.max(...points.map((p) => p.wDeg), 0.1);
    const peakCDeg = Math.max(...points.map((p) => p.cDeg), 0.1);
    const peakKickMm = Math.max(...points.map((p) => p.kickMm), 0.1);
    return { wpn, ammo, impulse, points, peakWDeg, peakCDeg, peakKickMm };
  }, [labWeaponId, labStance]);

  const currentArtifact = artifacts.find((a) => a.filename === selectedFile) ?? artifacts[0];
  const filteredBenchmarks = benchmarks.filter((b) => catFilter === 'all' || b.category === catFilter);
  const passCount = benchmarks.filter((b) => b.pass).length;

  const handleCopy = async () => {
    if (!currentArtifact) return;
    await navigator.clipboard.writeText(currentArtifact.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadBundleJson = () => {
    const bundle = Object.fromEntries(artifacts.map((a) => [a.filename, a.content]));
    handleDownload('OpenMilSim_UE58_ExportBundle.json', JSON.stringify(bundle, null, 2));
  };

  const maxDegScale = Math.max(2.5, recoilCurve.peakWDeg * 1.15);
  const toSvgPath = (getter: (p: (typeof recoilCurve.points)[number]) => number, maxVal: number) =>
    recoilCurve.points
      .map((pt, idx) => {
        const x = 40 + (idx / (recoilCurve.points.length - 1)) * 540;
        const y = 180 - (Math.max(0, getter(pt)) / maxVal) * 155;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
      <div className="flex h-[86vh] w-full max-w-6xl flex-col rounded-lg border border-emerald-500/35 bg-slate-900 text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold tracking-wider text-emerald-400">
              REALISM VERIFICATION LAB &amp; UNREAL ENGINE 5.8 EXPORT STUDIO
            </h2>
            <p className="text-xs text-slate-400">
              6-Domain Published-Reference Benchmarks · Spring-Damper Recoil Inspector · Ready-to-Import UE 5.8 DataTables &amp; C++ Headers
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('verification')}
              className={`rounded px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                activeTab === 'verification'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Verifications ({passCount}/{benchmarks.length})
            </button>
            <button
              onClick={() => setActiveTab('recoil_lab')}
              className={`flex items-center gap-1 rounded px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                activeTab === 'recoil_lab'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Recoil Lab
            </button>
            <button
              onClick={() => setActiveTab('artifacts')}
              className={`rounded px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                activeTab === 'artifacts'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              UE 5.8 Artifacts ({artifacts.length})
            </button>
            <button
              onClick={onClose}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* TAB 1: Exhaustive Multi-Domain Verification Suite */}
        {activeTab === 'verification' && (
          <div className="flex min-h-0 flex-1 flex-col p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(CATEGORY_LABELS) as Array<'all' | VerificationCategory>).map((c) => (
                  <button
                    key={c}
                    onClick={() => setCatFilter(c)}
                    className={`rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      catFilter === c ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {CATEGORY_LABELS[c]}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-emerald-300 font-semibold">
                  32-Weapon Audit: {weaponAudit.totalChecked - weaponAudit.failures.length}/{weaponAudit.totalChecked} OK
                </span>
                <button
                  onClick={() => {
                    setBenchmarks(runPhysicsVerificationSuite());
                    setWeaponAudit(runAllWeaponsSanityAudit());
                  }}
                  className="flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-500 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" />
                  Re-Run All
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-900">
                  <tr className="border-b border-slate-700 text-[10px] uppercase text-slate-400">
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Domain</th>
                    <th className="py-2 pr-3">Benchmark</th>
                    <th className="py-2 pr-3">Reference / Invariant</th>
                    <th className="py-2 pr-3">Measured</th>
                    <th className="py-2 pr-3">Expected</th>
                    <th className="py-2">Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {filteredBenchmarks.map((b) => (
                    <tr key={b.name} className="hover:bg-slate-800/40">
                      <td className="py-2 pr-3">
                        {b.pass ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" /> PASS
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-400">
                            <XCircle className="h-3.5 w-3.5" /> FAIL
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-[10px] uppercase text-slate-400">{CATEGORY_LABELS[b.category]}</td>
                      <td className="py-2 pr-3 font-semibold text-slate-100">{b.name}</td>
                      <td className="py-2 pr-3 text-slate-400">{b.source}</td>
                      <td className="py-2 pr-3 text-amber-300">
                        {b.measured} {b.unit}
                      </td>
                      <td className="py-2 pr-3 text-slate-200">
                        {b.expected} {b.unit}
                      </td>
                      <td className="py-2 text-slate-400">{b.tolPct > 0 ? `${b.errPct}% / ≤${b.tolPct}%` : 'Invariant'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: Live Biomechanical Recoil Curve Inspector */}
        {activeTab === 'recoil_lab' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400">Weapon:</span>
                <select
                  value={labWeaponId}
                  onChange={(e) => setLabWeaponId(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                >
                  {Object.values(DT_Weapons).map((w) => (
                    <option key={w.id} value={w.id}>
                      [{w.weaponClass}] {w.name} ({w.massKg} kg)
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                {(['stand', 'crouch', 'prone'] as const).map((st) => (
                  <button
                    key={st}
                    onClick={() => setLabStance(st)}
                    className={`rounded px-3 py-1 text-xs font-semibold uppercase cursor-pointer ${
                      labStance === st ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[10px] text-slate-400">SAAMI IMPULSE / ENERGY</div>
                <div className="mt-1 font-bold text-amber-300">
                  {recoilCurve.impulse.momentumNs.toFixed(2)} N·s · {recoilCurve.impulse.energyJ.toFixed(1)} J
                </div>
              </div>
              <div className="rounded border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[10px] text-slate-400">PEAK BARREL CLIMB</div>
                <div className="mt-1 font-bold text-amber-400">{recoilCurve.peakWDeg.toFixed(2)}°</div>
              </div>
              <div className="rounded border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[10px] text-slate-400">PEAK CAMERA PITCH (DECOUPLED)</div>
                <div className="mt-1 font-bold text-sky-400">{recoilCurve.peakCDeg.toFixed(2)}°</div>
              </div>
              <div className="rounded border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[10px] text-slate-400">LINEAR SHOULDER PUSHBACK</div>
                <div className="mt-1 font-bold text-emerald-400">{recoilCurve.peakKickMm.toFixed(1)} mm</div>
              </div>
            </div>

            <div className="rounded border border-slate-800 bg-slate-950 p-4">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-200">
                  Second-Order Spring-Damper Time Response (0 – 700 ms, 60 Hz)
                </span>
                <div className="flex gap-4 text-[11px]">
                  <span className="text-amber-400">— Weapon Barrel Pitch (°)</span>
                  <span className="text-sky-400">— Decoupled Camera Pitch (°)</span>
                  <span className="text-emerald-400">— Shoulder Z-Kick (scaled)</span>
                </div>
              </div>
              <svg viewBox="0 0 600 210" className="w-full h-56">
                {/* Grid lines */}
                {[0, 0.25, 0.5, 0.75, 1].map((g) => (
                  <g key={g}>
                    <line x1="40" y1={180 - g * 155} x2="580" y2={180 - g * 155} stroke="#1e293b" strokeWidth="1" />
                    <text x="6" y={184 - g * 155} fill="#64748b" fontSize="9" fontFamily="monospace">
                      {(g * maxDegScale).toFixed(1)}°
                    </text>
                  </g>
                ))}
                {[0, 175, 350, 525, 700].map((ms, idx) => (
                  <text key={ms} x={40 + (idx / 4) * 540 - 12} y="198" fill="#64748b" fontSize="9" fontFamily="monospace">
                    {ms}ms
                  </text>
                ))}
                <path d={toSvgPath((p) => p.wDeg, maxDegScale)} fill="none" stroke="#fbbf24" strokeWidth="2.4" />
                <path d={toSvgPath((p) => p.cDeg, maxDegScale)} fill="none" stroke="#38bdf8" strokeWidth="2.0" />
                <path
                  d={toSvgPath((p) => (p.kickMm / Math.max(1, recoilCurve.peakKickMm)) * maxDegScale * 0.7, maxDegScale)}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="1.6"
                  strokeDasharray="4 3"
                />
              </svg>
            </div>
          </div>
        )}

        {/* TAB 3: UE 5.8 Codegen & DataTable Exporter */}
        {activeTab === 'artifacts' && (
          <div className="flex min-h-0 flex-1">
            <div className="flex w-72 flex-col border-r border-slate-800 bg-slate-950/60 p-3">
              <button
                onClick={handleDownloadBundleJson}
                className="mb-3 flex items-center justify-center gap-1.5 rounded bg-emerald-600 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-500 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Download All (Bundle JSON)
              </button>
              <div className="flex-1 space-y-1 overflow-y-auto pr-1">
                {artifacts.map((art) => (
                  <button
                    key={art.filename}
                    onClick={() => setSelectedFile(art.filename)}
                    className={`w-full rounded px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                      art.filename === currentArtifact?.filename
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                        : 'text-slate-300 hover:bg-slate-800/80 border border-transparent'
                    }`}
                  >
                    <div className="font-semibold truncate">{art.filename}</div>
                    <div className="text-[10px] uppercase text-slate-500">{art.category.replace('_', ' ')}</div>
                  </button>
                ))}
              </div>
            </div>

            {currentArtifact && (
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/40 px-4 py-2.5">
                  <div>
                    <div className="text-xs font-bold text-slate-100">{currentArtifact.filename}</div>
                    <div className="text-[11px] text-slate-400">{currentArtifact.description}</div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={handleCopy}
                      className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copied ? 'Copied!' : 'Copy'}
                    </button>
                    <button
                      onClick={() => handleDownload(currentArtifact.filename, currentArtifact.content)}
                      className="flex items-center gap-1 rounded bg-amber-500/20 px-2.5 py-1.5 text-xs text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                  </div>
                </div>
                <pre className="flex-1 overflow-auto bg-slate-950 p-4 text-[11px] leading-relaxed text-slate-200">
                  <code>{currentArtifact.content}</code>
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
