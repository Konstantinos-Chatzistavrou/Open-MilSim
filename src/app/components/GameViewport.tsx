'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FIXED_SIM_DT, SimulationWorld } from '@/core';
import type { AtmosphereConfig, OpenGridWeatherPreset, RealWorldMapPayload, SimEvent, SimSnapshot } from '@/core';
import {
  AcousticAudioEngine,
  BallisticQualificationSystem,
  type QualificationState,
  SpatialBallisticAudioSystem,
  TacticalFoleyAndTinnitusAudio,
  createWebGPURenderer,
  DEFAULT_USER_SETTINGS,
  InputController,
  loadUserSettings,
  ProvingGroundScene,
  saveUserSettings,
  nextVisionMode,
  visionModeLabel,
  nextLaserMode,
  laserModeLabel,
  type RendererHandle,
  type TacticalVisionMode,
  type TacticalLaserMode,
  type UserSettings,
  computeRangefinderReadout,
  type RangefinderReadout,
} from '@/engine';
import { ArmoryModal } from './ArmoryModal';
import { DopeCardModal } from './DopeCardModal';
import { MobileTouchControls } from './MobileTouchControls';
import { SettingsModal } from './SettingsModal';
import { StartMenuOverlay, type InputDeviceStatus } from './StartMenuOverlay';
import { TacticalHUD, type HitMarkerState, type KillConfirmationBanner } from './TacticalHUD';
import { TacticalRangefinderHUD } from './TacticalRangefinderHUD';
import { QualificationRangeHUD } from './QualificationRangeHUD';
import { UE58ExportModal } from './UE58ExportModal';

interface FeedMsg {
  id: number;
  text: string;
  tone: 'info' | 'hit' | 'warn' | 'qual';
}

type ActiveOverlay = 'menu' | 'none' | 'armory' | 'dope' | 'ue58' | 'settings';

export const GameViewport: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<SimulationWorld | null>(null);
  const inputRef = useRef<InputController | null>(null);
  const audioRef = useRef<AcousticAudioEngine | null>(null);
  const spatialAudioRef = useRef<SpatialBallisticAudioSystem | null>(null);
  const foleyAudioRef = useRef<TacticalFoleyAndTinnitusAudio | null>(null);
  const rendererRef = useRef<RendererHandle | null>(null);
  const sceneRef = useRef<ProvingGroundScene | null>(null);
  const qualSystemRef = useRef<BallisticQualificationSystem | null>(null);
  const settingsRef = useRef<UserSettings>(DEFAULT_USER_SETTINGS);
  const activeOverlayRef = useRef<ActiveOverlay>('menu');
  const feedIdRef = useRef(1);

  const [snapshot, setSnapshot] = useState<SimSnapshot | null>(null);
  const [showTacticalHud, setShowTacticalHud] = useState(true);
  const [hudReadout, setHudReadout] = useState<RangefinderReadout | null>(null);
  const [qualState, setQualState] = useState<QualificationState>(() => new BallisticQualificationSystem().getState());
  const [backendLabel, setBackendLabel] = useState('INITIALIZING WEBGPU...');
  const [pointerLocked, setPointerLocked] = useState(false);
  const [activeOverlay, setActiveOverlay] = useState<ActiveOverlay>('menu');
  const [hasDeployed, setHasDeployed] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const [deviceStatus, setDeviceStatus] = useState<InputDeviceStatus>({
    activeDevice: 'kbm',
    gamepadConnected: false,
    gamepadName: null,
  });
  const [feedMessages, setFeedMessages] = useState<FeedMsg[]>([]);
  const [visionMode, setVisionMode] = useState<TacticalVisionMode>('normal');
  const [laserMode, setLaserMode] = useState<TacticalLaserMode>('off');
  const [hitMarker, setHitMarker] = useState<HitMarkerState | null>(null);
  const [killBanner, setKillBanner] = useState<KillConfirmationBanner | null>(null);
  const [confirmedKills, setConfirmedKills] = useState(0);
  const [osmStatus, setOsmStatus] = useState('INITIALIZING 1:1 OSM + COPERNICUS DEM...');
  const confirmedKillsRef = useRef(0);
  const geoReqGenRef = useRef(0);
  const pendingGeoPayloadRef = useRef<RealWorldMapPayload | null>(null);
  const hitMarkerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const killBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushFeed = useCallback((text: string, tone: FeedMsg['tone'] = 'info') => {
    const id = feedIdRef.current++;
    setFeedMessages((prev) => [...prev.slice(-8), { id, text, tone }]);
  }, []);

  // N cycles the live post-processing mode without rebuilding the render pipeline.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'KeyN' || event.repeat || activeOverlayRef.current !== 'none') return;
      spatialAudioRef.current?.unlock();
      event.preventDefault();
      const next = nextVisionMode(visionMode);
      setVisionMode(next);
      rendererRef.current?.setPostFX({ visionMode: next });
      sceneRef.current?.setVisionMode(next);
      audioRef.current?.playFoleyCue('ui_click');
      pushFeed(visionModeLabel(next), 'info');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visionMode, pushFeed]);

  // H toggles the tactical compass, rangefinder and minimap without touching the renderer.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'KeyH' || event.repeat || activeOverlayRef.current !== 'none') return;
      event.preventDefault();
      setShowTacticalHud((visible) => !visible);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // K starts or resets the 60-second marksmanship qualification course.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'KeyK' || event.repeat || activeOverlayRef.current !== 'none') return;
      event.preventDefault();
      qualSystemRef.current?.startOrResetDrill();
      if (qualSystemRef.current) setQualState(qualSystemRef.current.getState());
      audioRef.current?.playFoleyCue('ui_click');
      pushFeed('QUALIFICATION COURSE // 60S LIVE', 'qual');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pushFeed]);

  // L cycles the weapon-mounted PEQ-15 between OFF, visible green, and NVG-only IR.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'KeyL' || event.repeat || activeOverlayRef.current !== 'none') return;
      spatialAudioRef.current?.unlock();
      event.preventDefault();
      const next = nextLaserMode(laserMode);
      setLaserMode(next);
      sceneRef.current?.setLaserMode(next);
      audioRef.current?.playFoleyCue('ui_click');
      pushFeed(laserModeLabel(next), 'info');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [laserMode, pushFeed]);

  const loadRealWorldSectorData = useCallback(
    async (latDeg: number, lonDeg: number, radiusM: number, sectorId: string, name: string) => {
      const reqGen = ++geoReqGenRef.current;
      setOsmStatus(`STREAMING 1:1 OSM + DEM (${latDeg.toFixed(3)}°N, ${lonDeg.toFixed(3)}°E)...`);
      try {
        const qs = new URLSearchParams({
          lat: String(latDeg),
          lon: String(lonDeg),
          radius: String(radiusM),
          sectorId,
          name,
        });
        const res = await fetch(`/api/geodata?${qs.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = (await res.json()) as RealWorldMapPayload;
        if (reqGen !== geoReqGenRef.current) return;

        pendingGeoPayloadRef.current = payload;
        if (simRef.current) {
          simRef.current.applyRealWorldDem(payload.demGrid);
          const nextSnap = simRef.current.getSnapshot();
          setSnapshot(nextSnap);
          if (sceneRef.current) {
            sceneRef.current.applyRealWorldMap(payload, nextSnap, settingsRef.current.graphics.quality);
            pendingGeoPayloadRef.current = null;
          }
        }
        const sourceTag = payload.fetchedFromLiveOsm ? '1:1 OSM LIVE' : '1:1 OSM REGIONAL';
        const demElev = payload.demGrid ? `${Math.round(payload.demGrid.baseElevationM)}m DEM` : 'PROCEDURAL DEM';
        setOsmStatus(
          `${sourceTag} · ${payload.buildings.length} BLDGS · ${payload.roads.length} ROADS · ${demElev}`,
        );
        pushFeed(
          `Loaded ${sourceTag}: ${payload.buildings.length} real buildings, ${payload.roads.length} roads, ${demElev}.`,
          'info',
        );
      } catch {
        if (reqGen !== geoReqGenRef.current) return;
        setOsmStatus('1:1 OSM OFFLINE · PROCEDURAL TERRAIN ACTIVE');
      }
    },
    [pushFeed],
  );

  const handleSelectSector = useCallback(
    (sectorId: string) => {
      audioRef.current?.unlock();
      spatialAudioRef.current?.unlock();
      audioRef.current?.playFoleyCue('ui_click');
      if (!simRef.current) return;
      foleyAudioRef.current?.reset();
      simRef.current.setSector(sectorId);
      qualSystemRef.current?.resetStats();
      if (qualSystemRef.current) setQualState(qualSystemRef.current.getState());
      const snap = simRef.current.getSnapshot();
      setSnapshot(snap);
      pushFeed(`Loaded sector: ${snap.sector.name}`, 'info');
      void loadRealWorldSectorData(
        snap.sector.latDeg,
        snap.sector.lonDeg,
        snap.sector.osmRadiusM ?? 480,
        snap.sector.id,
        snap.sector.name,
      );
    },
    [loadRealWorldSectorData, pushFeed],
  );

  const handleLoadCustomCoords = useCallback(
    (latDeg: number, lonDeg: number, label: string) => {
      audioRef.current?.unlock();
      spatialAudioRef.current?.unlock();
      audioRef.current?.playFoleyCue('ui_click');
      if (!simRef.current) return;
      foleyAudioRef.current?.reset();
      simRef.current.setCustomRealWorldLocation(latDeg, lonDeg, label);
      qualSystemRef.current?.resetStats();
      if (qualSystemRef.current) setQualState(qualSystemRef.current.getState());
      const snap = simRef.current.getSnapshot();
      setSnapshot(snap);
      pushFeed(`Teleporting 1:1 Proving Ground to ${latDeg.toFixed(4)}°N, ${lonDeg.toFixed(4)}°E...`, 'info');
      void loadRealWorldSectorData(
        snap.sector.latDeg,
        snap.sector.lonDeg,
        snap.sector.osmRadiusM ?? 480,
        snap.sector.id,
        snap.sector.name,
      );
    },
    [loadRealWorldSectorData, pushFeed],
  );

  const setOverlay = useCallback((next: ActiveOverlay) => {
    activeOverlayRef.current = next;
    setActiveOverlay(next);
    if (next !== 'none' && typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    if (inputRef.current) {
      inputRef.current.enabled = next === 'none';
    }
    if (sceneRef.current) {
      sceneRef.current.setMenuCameraMode(next === 'menu');
    }
  }, []);

  const applySettingsLive = useCallback((next: UserSettings) => {
    settingsRef.current = next;
    setSettings(next);
    saveUserSettings(next);
    rendererRef.current?.setQuality(next.graphics.quality);
    audioRef.current?.applySettings(next.audio);
    inputRef.current?.applySettings(next);
    sceneRef.current?.setWeatherParticlesEnabled(next.graphics.weatherParticles);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    audioRef.current?.unlock();
    audioRef.current?.playFoleyCue('ui_click');
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    } catch {
      // Ignore fullscreen restrictions on unsupported browsers
    }
  }, []);

  const deployToRange = useCallback(() => {
    audioRef.current?.unlock();
    spatialAudioRef.current?.unlock();
    audioRef.current?.playFoleyCue('ui_click');
    setHasDeployed(true);
    setOverlay('none');
    const dev = inputRef.current?.getDeviceStatus();
    if (dev?.activeDevice === 'kbm' && !('ontouchstart' in window && navigator.maxTouchPoints > 0)) {
      inputRef.current?.requestPointerLock();
    }
  }, [setOverlay]);

  useEffect(() => {
    const loaded = loadUserSettings();
    settingsRef.current = loaded;
    setSettings(loaded);

    const detectedTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    setIsTouchDevice(detectedTouch);

    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);

    const canvas = canvasRef.current;
    if (!canvas) {
      return () => {
        document.removeEventListener('fullscreenchange', onFullscreenChange);
      };
    }

    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    const input = new InputController();
    const audio = new AcousticAudioEngine();
    const spatialAudio = new SpatialBallisticAudioSystem();
    const foleyAudio = new TacticalFoleyAndTinnitusAudio();
    const qualification = new BallisticQualificationSystem();
    qualSystemRef.current = qualification;
    setQualState(qualification.getState());

    input.applySettings(loaded);
    input.enabled = false; // starts on Start Menu
    audio.applySettings(loaded.audio);

    simRef.current = sim;
    inputRef.current = input;
    audioRef.current = audio;
    spatialAudioRef.current = spatialAudio;
    foleyAudioRef.current = foleyAudio;

    input.attach(canvas, (locked) => {
      setPointerLocked(locked);
      if (locked) {
        audio.unlock();
        spatialAudio.unlock();
        foleyAudio.unlock();
      }
    });

    // Web Audio is created headlessly for CI safety and resumed on the first real user gesture.
    const unlockFoleyOnGesture = () => foleyAudioRef.current?.unlock();
    window.addEventListener('pointerdown', unlockFoleyOnGesture, { once: true });
    window.addEventListener('keydown', unlockFoleyOnGesture, { once: true });

    const initialSnap = sim.getSnapshot();
    setSnapshot(initialSnap);
    void loadRealWorldSectorData(
      initialSnap.sector.latDeg,
      initialSnap.sector.lonDeg,
      initialSnap.sector.osmRadiusM ?? 480,
      initialSnap.sector.id,
      initialSnap.sector.name,
    );

    let disposed = false;
    let rafId = 0;

    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      rendererRef.current?.resize(w, h);
      sceneRef.current?.setAspect(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Boot Three.js r187 WebGPU renderer
    createWebGPURenderer(canvas, loaded.graphics.quality)
      .then((handle) => {
        if (disposed) {
          handle.dispose();
          return;
        }
        rendererRef.current = handle;
        setBackendLabel(handle.backendLabel);
        handle.resize(window.innerWidth, window.innerHeight);

        const sceneView = new ProvingGroundScene(handle.THREE, sim.getSnapshot(), loaded.graphics.quality);
        sceneView.setAspect(window.innerWidth, window.innerHeight);
        sceneView.setWeatherParticlesEnabled(loaded.graphics.weatherParticles);
        sceneView.setMenuCameraMode(activeOverlayRef.current === 'menu');
        sceneRef.current = sceneView;
        void sceneView.configureAssetDecoders(handle.renderer);

        // Bake a sky/ground environment once so supported PMREM backends can
        // provide broad ambient reflections to metallic scene materials.
        const bakeSkyIBL = () => {
          const { THREE } = handle;
          if (!THREE.PMREMGenerator) return;
          const envScene = new THREE.Scene();
          const skyGeo = new THREE.SphereGeometry(20, 24, 16);
          const skyMat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(sim.getSnapshot().sector.skyHex || '#7fb1df'),
            side: THREE.BackSide,
          });
          envScene.add(new THREE.Mesh(skyGeo, skyMat));

          const groundGeo = new THREE.CircleGeometry(20, 24);
          groundGeo.rotateX(-Math.PI / 2);
          const groundMat = new THREE.MeshBasicMaterial({ color: 0x3a3f34 });
          const ground = new THREE.Mesh(groundGeo, groundMat);
          ground.position.y = -2;
          envScene.add(ground);

          const sunGeo = new THREE.SphereGeometry(1.6, 12, 12);
          const sunMat = new THREE.MeshBasicMaterial({ color: 0xfff4d6 });
          const sun = new THREE.Mesh(sunGeo, sunMat);
          sun.position.set(8, 12, -10);
          envScene.add(sun);

          const envTexture = handle.bakeEnvironment(envScene);
          if (envTexture) {
            sceneView.scene.environment = envTexture;
            if ('environmentIntensity' in sceneView.scene) sceneView.scene.environmentIntensity = 0.85;
          }

          skyGeo.dispose();
          skyMat.dispose();
          groundGeo.dispose();
          groundMat.dispose();
          sunGeo.dispose();
          sunMat.dispose();
        };

        bakeSkyIBL();
        void handle.precompile(sceneView.scene, sceneView.camera);

        if (pendingGeoPayloadRef.current) {
          sceneView.applyRealWorldMap(
            pendingGeoPayloadRef.current,
            sim.getSnapshot(),
            settingsRef.current.graphics.quality,
          );
          pendingGeoPayloadRef.current = null;
        }

        let lastTimeMs = performance.now();
        let adaptedExposureGain = 1.0;
        let accumulator = 0;
        let hudSyncCounter = 0;
        let lastRangefinderUpdateMs = -Infinity;
        let lastQualificationUpdateMs = -Infinity;

        const frame = (nowMs: number) => {
          if (disposed) return;
          rafId = requestAnimationFrame(frame);

          const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
          lastTimeMs = nowMs;
          const curSettings = settingsRef.current;
          const curOverlay = activeOverlayRef.current;

          // Poll UI/Menu triggers from keyboard keybinds & Gamepad Start/Select every frame
          if (curOverlay !== 'none') {
            // Keep gamepad polling alive in menus so Start/Select & Settings tester update live
            input.consumeInput(rawDt);
          }
          const uiActions = input.consumeUiActions();
          if (uiActions.toggleMenu) {
            audio.playFoleyCue('ui_click');
            if (curOverlay === 'none') setOverlay('menu');
            else if (curOverlay === 'menu') {
              setHasDeployed(true);
              setOverlay('none');
            } else {
              setOverlay('none');
            }
          } else if (uiActions.toggleArmory) {
            audio.playFoleyCue('ui_click');
            setOverlay(curOverlay === 'armory' ? 'none' : 'armory');
          } else if (uiActions.toggleDope) {
            audio.playFoleyCue('ui_click');
            setOverlay(curOverlay === 'dope' ? 'none' : 'dope');
          } else if (uiActions.toggleUE58) {
            audio.playFoleyCue('ui_click');
            setOverlay(curOverlay === 'ue58' ? 'none' : 'ue58');
          } else if (uiActions.resetTargets && curOverlay === 'none') {
            sim.resetAllTargets();
            sceneView.clearImpactDecals();
            audio.playFoleyCue('ui_click');
            pushFeed('All Proving Ground targets & decals reset.', 'info');
          }
          if (uiActions.inspect && curOverlay === 'none') {
            sceneView.triggerWeaponInspect();
          }

          const frameEvents: SimEvent[] = [];

          // Fixed 60 Hz deterministic simulation ticks when deployed
          if (activeOverlayRef.current === 'none') {
            accumulator += rawDt;
            while (accumulator >= FIXED_SIM_DT) {
              const simInput = input.consumeInput(FIXED_SIM_DT);
              const stepEvents = sim.step(simInput, FIXED_SIM_DT);
              if (stepEvents.length > 0) frameEvents.push(...stepEvents);
              accumulator -= FIXED_SIM_DT;
            }
          } else {
            accumulator = 0;
          }

          const snap = sim.getSnapshot();
          qualification.processEvents(frameEvents, snap);
          qualification.update(activeOverlayRef.current === 'none' ? rawDt : 0);
          if (nowMs - lastQualificationUpdateMs >= 100) {
            lastQualificationUpdateMs = nowMs;
            setQualState(qualification.getState());
          }
          if (nowMs - lastRangefinderUpdateMs >= 100) {
            lastRangefinderUpdateMs = nowMs;
            setHudReadout(
              computeRangefinderReadout(
                snap,
                sceneView.getTerrainMath(),
                snap.weapon.effectiveMuzzleVelMs,
              ),
            );
          }
          spatialAudio.processEvents(frameEvents, snap);
          spatialAudio.update(snap);
          foleyAudio.processEvents(frameEvents, snap);
          foleyAudio.update(snap, sceneView.getTerrainMath(), rawDt);
          const optic = snap.weapon.weapon.optics[snap.weapon.opticIndex] ?? snap.weapon.weapon.optics[0];
          input.activeMagnification = snap.player.ads ? optic.magnification : 1.0;

          if (frameEvents.length > 0) {
            audio.processEvents(frameEvents);
            input.triggerHapticsForEvents(frameEvents, snap.weapon.recoilEnergyJ);
            for (const ev of frameEvents) {
              if (ev.type === 'IMPACT_TARGET') {
                // Trigger crisp reticle hitmarker flash
                const markerKind: HitMarkerState['kind'] = ev.killed
                  ? ev.zone === 'head'
                    ? 'headshot'
                    : 'kill'
                  : ev.zone === 'steel'
                    ? 'steel'
                    : ev.penetrated
                      ? 'flesh'
                      : 'armor';
                const markerId = feedIdRef.current++;
                setHitMarker({ id: markerId, kind: markerKind });
                if (hitMarkerTimerRef.current) clearTimeout(hitMarkerTimerRef.current);
                hitMarkerTimerRef.current = setTimeout(() => setHitMarker(null), ev.killed ? 260 : 160);

                if (ev.killed) {
                  confirmedKillsRef.current += 1;
                  const total = confirmedKillsRef.current;
                  setConfirmedKills(total);
                  setKillBanner({
                    id: markerId,
                    targetLabel: ev.targetLabel,
                    zone: ev.zone,
                    rangeM: ev.rangeM,
                    impactVelMs: ev.impactVelMs,
                    energyJ: ev.energyJ,
                    tofS: ev.tofS,
                    headshot: ev.zone === 'head',
                    totalKills: total,
                  });
                  if (killBannerTimerRef.current) clearTimeout(killBannerTimerRef.current);
                  killBannerTimerRef.current = setTimeout(() => setKillBanner(null), 2900);
                  pushFeed(
                    `${ev.zone === 'head' ? 'HEADSHOT KILL' : 'NEUTRALIZED'} ${ev.targetLabel} @ ${ev.rangeM}m (${Math.round(ev.energyJ)} J)`,
                    'hit',
                  );
                } else {
                  pushFeed(
                    `HIT ${ev.targetLabel} [${ev.zone.toUpperCase()}] @ ${ev.rangeM}m · ${ev.impactVelMs.toFixed(0)} m/s`,
                    'hit',
                  );
                }
              } else if (ev.type === 'QUALIFICATION_UNLOCKED') {
                pushFeed(`QUALIFICATION CERTIFIED: ${ev.qualName}`, 'qual');
              } else if (ev.type === 'PLAYER_TRAUMA') {
                pushFeed(`${ev.label} (${ev.penetrated ? 'PENETRATED' : 'STOPPED'})`, 'warn');
              } else if (ev.type === 'TYRE_PUNCTURE') {
                pushFeed(`BALLISTIC TYRE PUNCTURE: ${ev.wheelId} deflating (Ideal Gas leak)`, 'warn');
              } else if (ev.type === 'MED_COMPLETE') {
                pushFeed(`TCCC Complete: ${ev.itemName}`, 'info');
              }
            }
          }

          // Continuous weather soundscape + surface footsteps + ATLS heartbeat
          audio.updateAmbience(snap, rawDt);
          if (activeOverlayRef.current === 'none') {
            const surf = sim.terrain.getSurface(snap.player.position.x, snap.player.position.z);
            const walkSpeed = snap.player.grounded && !snap.player.sliding ? snap.player.speedMs : 0;
            audio.updateLocomotion(walkSpeed, surf, rawDt);
          }

          // Sync 3D PBR scene + multi-stage weapon animations -> play emitted foley cues
          const foleyCues = sceneView.sync(snap, frameEvents, rawDt, curSettings.graphics.quality, {
            baseFovDeg: curSettings.graphics.fovDeg,
            weatherParticles: curSettings.graphics.weatherParticles,
          });
          for (const cue of foleyCues) {
            audio.playFoleyCue(cue);
          }

          const sunElevFactor = Math.max(0.0, Math.min(1.0, (snap.weather.sunElevationDeg + 6) / 50));
          const stormDim = 1.0 - snap.weather.cloudCover * 0.16;
          // Bright sun and lightning pull exposure down; overcast and dusk lift it.
          const targetExposureGain = Math.max(
            0.88,
            Math.min(1.14, 1.14 - sunElevFactor * 0.26 + snap.weather.cloudCover * 0.06 - snap.weather.lightningFlash01 * 0.10),
          );
          const adaptationAlpha = 1.0 - Math.exp(-rawDt * 1.8);
          adaptedExposureGain += (targetExposureGain - adaptedExposureGain) * adaptationAlpha;
          handle.setPostFX({
            exposure: (0.86 + sunElevFactor * 0.22) * stormDim,
            exposureGain: adaptedExposureGain,
            microContrast: 0.22,
            vignetteStrength: snap.player.ads ? 0.42 : 0.24 + snap.physiology.suppression * 0.25,
            suppression01: snap.physiology.suppression,
            trauma01: Math.max(
              0,
              Math.min(
                1,
                Math.max(
                  1 - snap.physiology.bloodMl / 5000,
                  (snap.physiology.shockClass - 1) / 3,
                ),
              ),
            ),
            rainLens01: curSettings.graphics.weatherParticles && !snap.player.inVehicleId
              ? Math.min(1, snap.weather.rainMmPerHr / 14)
              : 0,
            wetness01: snap.weather.wetness01,
          });
          handle.render(sceneView.scene, sceneView.camera);

          // Sync React HUD & live device badge at ~20 Hz
          hudSyncCounter += 1;
          if (hudSyncCounter >= 3 || frameEvents.length > 0) {
            hudSyncCounter = 0;
            setSnapshot(snap);
            const st = input.getDeviceStatus();
            setDeviceStatus((prev) =>
              prev.activeDevice === st.activeDevice &&
              prev.gamepadConnected === st.gamepadConnected &&
              prev.gamepadName === st.gamepadName
                ? prev
                : {
                    activeDevice: st.activeDevice,
                    gamepadConnected: st.gamepadConnected,
                    gamepadName: st.gamepadName,
                  },
            );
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
      if (hitMarkerTimerRef.current) clearTimeout(hitMarkerTimerRef.current);
      if (killBannerTimerRef.current) clearTimeout(killBannerTimerRef.current);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointerdown', unlockFoleyOnGesture);
      window.removeEventListener('keydown', unlockFoleyOnGesture);
      input.detach();
      audio.dispose();
      spatialAudio.dispose();
      foleyAudio.dispose();
      foleyAudioRef.current = null;
      spatialAudioRef.current = null;
      qualSystemRef.current = null;
      sceneRef.current?.dispose();
      rendererRef.current?.dispose();
    };
  }, [loadRealWorldSectorData, pushFeed, setOverlay]);

  const handleCanvasClick = () => {
    if (activeOverlay !== 'none') return;
    audioRef.current?.unlock();
    spatialAudioRef.current?.unlock();
    if (!isTouchDevice) {
      inputRef.current?.requestPointerLock();
    }
  };

  const showTouchControls =
    activeOverlay === 'none' &&
    (settings.touch.mode === 'on' || (settings.touch.mode === 'auto' && isTouchDevice));

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#090c0f]">
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        className="block h-full w-full cursor-crosshair"
      />

      {snapshot && activeOverlay === 'none' && (
        <QualificationRangeHUD state={qualState} visible={showTacticalHud} />
      )}

      {snapshot && activeOverlay === 'none' && hudReadout && (
        <TacticalRangefinderHUD
          snapshot={snapshot}
          readout={hudReadout}
          visible={showTacticalHud}
        />
      )}

      {/* Live Arma Reforger x WARDOGS Tactical HUD (visible while deployed) */}
      {snapshot && activeOverlay !== 'menu' && (
        <TacticalHUD
          snapshot={snapshot}
          backendLabel={backendLabel}
          pointerLocked={pointerLocked}
          feedMessages={feedMessages}
          hitMarker={hitMarker}
          killBanner={killBanner}
          confirmedKills={confirmedKills}
          settings={settings}
          isFullscreen={isFullscreen}
          deviceStatus={deviceStatus}
          onOpenMenu={() => {
            audioRef.current?.playFoleyCue('ui_click');
            setOverlay('menu');
          }}
          onOpenArmory={() => {
            audioRef.current?.playFoleyCue('ui_click');
            setOverlay('armory');
          }}
          onOpenDope={() => {
            audioRef.current?.playFoleyCue('ui_click');
            setOverlay('dope');
          }}
          onOpenUE58={() => {
            audioRef.current?.playFoleyCue('ui_click');
            setOverlay('ue58');
          }}
          onOpenSettings={() => {
            audioRef.current?.playFoleyCue('ui_click');
            setOverlay('settings');
          }}
          onToggleFullscreen={toggleFullscreen}
          onResetTargets={() => {
            simRef.current?.resetAllTargets();
            sceneRef.current?.clearImpactDecals();
            audioRef.current?.playFoleyCue('ui_click');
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

      {/* Ergonomic Smartphone / Tablet Touch Controls + Tap-to-Fullscreen */}
      {inputRef.current && (
        <MobileTouchControls
          input={inputRef.current}
          visible={showTouchControls}
          settings={settings}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          onInspect={() => sceneRef.current?.triggerWeaponInspect()}
        />
      )}

      {/* Arma Reforger x WARDOGS Starting / Pause Menu over Live 3D Proving Ground */}
      {activeOverlay === 'menu' && snapshot && (
        <StartMenuOverlay
          snapshot={snapshot}
          backendLabel={backendLabel}
          hasDeployed={hasDeployed}
          isFullscreen={isFullscreen}
          deviceStatus={deviceStatus}
          onDeploy={deployToRange}
          onOpenArmory={() => {
            audioRef.current?.unlock();
            audioRef.current?.playFoleyCue('ui_click');
            setOverlay('armory');
          }}
          onOpenSettings={() => {
            audioRef.current?.unlock();
            audioRef.current?.playFoleyCue('ui_click');
            setOverlay('settings');
          }}
          onOpenDope={() => {
            audioRef.current?.unlock();
            audioRef.current?.playFoleyCue('ui_click');
            setOverlay('dope');
          }}
          onOpenUE58={() => {
            audioRef.current?.unlock();
            audioRef.current?.playFoleyCue('ui_click');
            setOverlay('ue58');
          }}
          onSelectSector={handleSelectSector}
          onLoadCustomCoords={handleLoadCustomCoords}
          osmStatus={osmStatus}
          onToggleFullscreen={toggleFullscreen}
        />
      )}

      {/* Full Settings, Audio Mixer, Rebindable Keybinds, Gamepad & Touch Customizer */}
      {activeOverlay === 'settings' && (
        <SettingsModal
          settings={settings}
          onChange={applySettingsLive}
          onResetDefaults={() => applySettingsLive(structuredClone(DEFAULT_USER_SETTINGS))}
          onClose={() => setOverlay(hasDeployed ? 'none' : 'menu')}
          deviceStatus={deviceStatus}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
        />
      )}

      {/* Armory, Roles, Live Atmosphere & TCCC Trauma Drills */}
      {activeOverlay === 'armory' && snapshot && simRef.current && (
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
          onSelectSector={handleSelectSector}
          onLoadCustomCoords={handleLoadCustomCoords}
          osmStatus={osmStatus}
          onSelectWeatherPreset={(preset: OpenGridWeatherPreset) => {
            simRef.current?.setWeatherPreset(preset);
            setSnapshot(simRef.current!.getSnapshot());
            pushFeed(`Open-Grid Dynamic Weather: ${preset.replace('_', ' ').toUpperCase()}`, 'info');
          }}
          onSetLocalHour={(hour: number) => {
            simRef.current?.setLocalTimeHour(hour);
            setSnapshot(simRef.current!.getSnapshot());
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
          onClose={() => setOverlay(hasDeployed ? 'none' : 'menu')}
        />
      )}

      {/* Live RK4 Ballistics DOPE Card */}
      {activeOverlay === 'dope' && snapshot && simRef.current && (
        <DopeCardModal
          dope={simRef.current.getCurrentDopeTable()}
          snapshot={snapshot}
          onClose={() => setOverlay(hasDeployed ? 'none' : 'menu')}
        />
      )}

      {/* UE 5.8 Export Studio & Realism Verification Lab */}
      {activeOverlay === 'ue58' && (
        <UE58ExportModal onClose={() => setOverlay(hasDeployed ? 'none' : 'menu')} />
      )}
    </div>
  );
};
