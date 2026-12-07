'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FIXED_SIM_DT, SimulationWorld } from '@/core';
import type { AtmosphereConfig, SimEvent, SimSnapshot } from '@/core';
import {
  AcousticAudioEngine,
  createWebGPURenderer,
  InputController,
  ProvingGroundScene,
  type GraphicsQuality,
  type RendererHandle,
} from '@/engine';
import { ArmoryModal } from './ArmoryModal';
import { DopeCardModal } from './DopeCardModal';
import { MobileTouchControls } from './MobileTouchControls';
import { TacticalHUD } from './TacticalHUD';
import { UE58ExportModal } from './UE58ExportModal';

interface FeedMsg {
  id: number;
  text: string;
  tone: 'info' | 'hit' | 'warn' | 'qual';
}

export const GameViewport: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<SimulationWorld | null>(null);
  const inputRef = useRef<InputController | null>(null);
  const audioRef = useRef<AcousticAudioEngine | null>(null);
  const rendererRef = useRef<RendererHandle | null>(null);
  const sceneRef = useRef<ProvingGroundScene | null>(null);
  const qualityRef = useRef<GraphicsQuality>('MEDIUM');
  const feedIdRef = useRef(1);

  const [snapshot, setSnapshot] = useState<SimSnapshot | null>(null);
  const [backendLabel, setBackendLabel] = useState('INITIALIZING WEBGPU...');
  const [pointerLocked, setPointerLocked] = useState(false);
  const [activeModal, setActiveModal] = useState<'none' | 'armory' | 'dope' | 'ue58'>('none');
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [feedMessages, setFeedMessages] = useState<FeedMsg[]>([]);

  const pushFeed = useCallback((text: string, tone: FeedMsg['tone'] = 'info') => {
    const id = feedIdRef.current++;
    setFeedMessages((prev) => [...prev.slice(-8), { id, text, tone }]);
  }, []);

  const openModal = useCallback((modal: 'none' | 'armory' | 'dope' | 'ue58') => {
    setActiveModal(modal);
    if (modal !== 'none' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    if (inputRef.current) {
      inputRef.current.enabled = modal === 'none';
    }
  }, []);

  useEffect(() => {
    setIsTouchDevice('ontouchstart' in window || navigator.maxTouchPoints > 0);

    const canvas = canvasRef.current;
    if (!canvas) return;

    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    const input = new InputController();
    const audio = new AcousticAudioEngine();

    simRef.current = sim;
    inputRef.current = input;
    audioRef.current = audio;

    input.attach(canvas, (locked) => {
      setPointerLocked(locked);
      if (locked) audio.unlock();
    });

    const initialSnap = sim.getSnapshot();
    setSnapshot(initialSnap);

    let disposed = false;
    let rafId = 0;

    const handleGlobalKeys = (e: KeyboardEvent) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        setActiveModal((cur) => {
          const next = cur === 'armory' ? 'none' : 'armory';
          if (next !== 'none' && document.pointerLockElement) document.exitPointerLock?.();
          if (inputRef.current) inputRef.current.enabled = next === 'none';
          return next;
        });
      } else if (e.code === 'KeyK') {
        e.preventDefault();
        setActiveModal((cur) => {
          const next = cur === 'dope' ? 'none' : 'dope';
          if (next !== 'none' && document.pointerLockElement) document.exitPointerLock?.();
          if (inputRef.current) inputRef.current.enabled = next === 'none';
          return next;
        });
      } else if (e.code === 'KeyU') {
        e.preventDefault();
        setActiveModal((cur) => {
          const next = cur === 'ue58' ? 'none' : 'ue58';
          if (next !== 'none' && document.pointerLockElement) document.exitPointerLock?.();
          if (inputRef.current) inputRef.current.enabled = next === 'none';
          return next;
        });
      } else if (e.code === 'KeyT' && input.enabled) {
        sim.resetAllTargets();
        pushFeed('All Proving Ground targets reset.', 'info');
      } else if (e.code === 'Escape') {
        setActiveModal('none');
        input.enabled = true;
      }
    };
    window.addEventListener('keydown', handleGlobalKeys);

    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      rendererRef.current?.resize(w, h);
      sceneRef.current?.setAspect(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Boot Three.js r187 WebGPU renderer
    createWebGPURenderer(canvas, qualityRef.current)
      .then((handle) => {
        if (disposed) {
          handle.dispose();
          return;
        }
        rendererRef.current = handle;
        setBackendLabel(handle.backendLabel);
        handle.resize(window.innerWidth, window.innerHeight);

        const sceneView = new ProvingGroundScene(handle.THREE, sim.getSnapshot(), qualityRef.current);
        sceneView.setAspect(window.innerWidth, window.innerHeight);
        sceneRef.current = sceneView;

        let lastTimeMs = performance.now();
        let accumulator = 0;
        let hudSyncCounter = 0;

        const frame = (nowMs: number) => {
          if (disposed) return;
          rafId = requestAnimationFrame(frame);

          const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
          lastTimeMs = nowMs;
          accumulator += rawDt;

          const frameEvents: SimEvent[] = [];

          // Fixed 60 Hz deterministic simulation ticks
          while (accumulator >= FIXED_SIM_DT) {
            const simInput = input.consumeInput();
            const stepEvents = sim.step(simInput, FIXED_SIM_DT);
            if (stepEvents.length > 0) frameEvents.push(...stepEvents);
            accumulator -= FIXED_SIM_DT;
          }

          if (frameEvents.length > 0) {
            audio.processEvents(frameEvents);
            for (const ev of frameEvents) {
              if (ev.type === 'IMPACT_TARGET') {
                pushFeed(
                  `HIT ${ev.targetLabel} [${ev.zone.toUpperCase()}] @ ${ev.rangeM}m · ${ev.impactVelMs.toFixed(0)} m/s`,
                  'hit',
                );
              } else if (ev.type === 'QUALIFICATION_UNLOCKED') {
                pushFeed(`QUALIFICATION CERTIFIED: ${ev.qualName}`, 'qual');
              } else if (ev.type === 'PLAYER_TRAUMA') {
                pushFeed(`${ev.label} (${ev.penetrated ? 'PENETRATED' : 'STOPPED'})`, 'warn');
              } else if (ev.type === 'MED_COMPLETE') {
                pushFeed(`TCCC Complete: ${ev.itemName}`, 'info');
              }
            }
          }

          const snap = sim.getSnapshot();
          const optic = snap.weapon.weapon.optics[snap.weapon.opticIndex] ?? snap.weapon.weapon.optics[0];
          input.activeMagnification = snap.player.ads ? optic.magnification : 1.0;

          sceneView.sync(snap, frameEvents, rawDt, qualityRef.current);
          handle.render(sceneView.scene, sceneView.camera);

          // Sync React HUD at ~20 Hz to keep WebGPU frame pacing silky smooth
          hudSyncCounter += 1;
          if (hudSyncCounter >= 3 || frameEvents.length > 0) {
            hudSyncCounter = 0;
            setSnapshot(snap);
          }
        };

        rafId = requestAnimationFrame(frame);
      })
      .catch((err) => {
        setBackendLabel(`RENDERER INIT ERROR: ${String(err?.message ?? err)}`);
      });

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', handleGlobalKeys);
      window.removeEventListener('resize', handleResize);
      input.detach();
      audio.dispose();
      rendererRef.current?.dispose();
    };
  }, [pushFeed]);

  const handleCanvasClick = () => {
    if (activeModal !== 'none') return;
    audioRef.current?.unlock();
    inputRef.current?.requestPointerLock();
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950">
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        className="block h-full w-full cursor-crosshair"
      />

      {snapshot && (
        <TacticalHUD
          snapshot={snapshot}
          backendLabel={backendLabel}
          pointerLocked={pointerLocked}
          feedMessages={feedMessages}
          onOpenArmory={() => openModal('armory')}
          onOpenDope={() => openModal('dope')}
          onOpenUE58={() => openModal('ue58')}
          onResetTargets={() => {
            simRef.current?.resetAllTargets();
            pushFeed('All Proving Ground targets reset.', 'info');
          }}
          onUseMed={(itemId) => {
            if (!simRef.current) return;
            const evs = simRef.current.useMedicalItem(itemId);
            audioRef.current?.processEvents(evs);
            setSnapshot(simRef.current.getSnapshot());
          }}
          onRequestLock={handleCanvasClick}
        />
      )}

      {inputRef.current && (
        <MobileTouchControls input={inputRef.current} visible={isTouchDevice && activeModal === 'none'} />
      )}

      {activeModal === 'armory' && snapshot && simRef.current && (
        <ArmoryModal
          snapshot={snapshot}
          onSelectRole={(roleId) => {
            simRef.current?.equipRole(roleId, true);
            setSnapshot(simRef.current!.getSnapshot());
            pushFeed(`Deployed standard-issue role kit: ${roleId}`, 'info');
          }}
          onSelectWeapon={(weaponId) => {
            simRef.current?.equipWeaponInProvingGround(weaponId);
            setSnapshot(simRef.current!.getSnapshot());
            pushFeed(`Equipped weapon: ${weaponId}`, 'info');
          }}
          onSelectArmor={(armorId) => {
            simRef.current?.equipArmor(armorId);
            setSnapshot(simRef.current!.getSnapshot());
          }}
          onSelectSector={(sectorId) => {
            simRef.current?.setSector(sectorId);
            setSnapshot(simRef.current!.getSnapshot());
            pushFeed(`Loaded sector: ${sectorId}`, 'info');
          }}
          onUpdateAtmosphere={(patch: Partial<AtmosphereConfig>) => {
            simRef.current?.updateAtmosphere(patch);
            setSnapshot(simRef.current!.getSnapshot());
          }}
          onTriggerTraumaDrill={(kind) => {
            if (!simRef.current) return;
            const evs = simRef.current.triggerTraumaDrill(kind);
            audioRef.current?.processEvents(evs);
            for (const ev of evs) {
              if (ev.type === 'PLAYER_TRAUMA') pushFeed(ev.label, 'warn');
            }
            setSnapshot(simRef.current.getSnapshot());
          }}
          onUseMed={(itemId) => {
            if (!simRef.current) return;
            const evs = simRef.current.useMedicalItem(itemId);
            audioRef.current?.processEvents(evs);
            setSnapshot(simRef.current.getSnapshot());
          }}
          onHealAndResupply={() => {
            simRef.current?.healAndResupply();
            setSnapshot(simRef.current!.getSnapshot());
            pushFeed('Operator healed & standard kit resupplied.', 'info');
          }}
          onClose={() => openModal('none')}
        />
      )}

      {activeModal === 'dope' && snapshot && simRef.current && (
        <DopeCardModal
          dope={simRef.current.getCurrentDopeTable()}
          snapshot={snapshot}
          onClose={() => openModal('none')}
        />
      )}

      {activeModal === 'ue58' && <UE58ExportModal onClose={() => openModal('none')} />}
    </div>
  );
};
