// ============================================================================
// LAYER 3A: AcousticAudioEngine (Hybrid CC0 Sample + Web Audio Synthesizer)
// Real CC0 field-recorded weapon/foley/weather/footstep buffers layered with
// deterministic Web Audio procedural synthesis fallback, outdoor convolution
// reverb tail, per-channel settings mixer, dynamic weather & wind soundscape,
// surface-aware locomotion footsteps, and ATLS shock/exhaustion heartbeat.
// ============================================================================

import type { PhysiologySnapshot, SimEvent, SimSnapshot } from '../core/types';
import type { UserSettings } from './UserSettings';
import audioManifestData from '../data/DT_AudioAssets.json';

export type AudioSettings = UserSettings['audio'];

export type WeaponAudioCategory =
  | 'rifle_556'
  | 'rifle_762'
  | 'sniper_magnum'
  | 'amr_50'
  | 'smg_pistol'
  | 'shotgun'
  | 'launcher'
  | 'suppressed';

export type FoleyCue =
  | 'mag_out'
  | 'mag_in'
  | 'bolt_rack'
  | 'pump'
  | 'ui_click'
  | 'inspect'
  | 'dry_fire'
  | 'brass_clink';

export type FootstepSurface = 'range_pad' | 'road' | 'grass' | 'rock' | 'mud';

interface WeaponProceduralSpec {
  filterType: BiquadFilterType;
  startCutoffHz: number;
  endCutoffHz: number;
  decayS: number;
  punchHz: number;
  punchGain: number;
  crackGain: number;
}

interface WeaponAssetEntry {
  metaSoundAsset: string;
  samples: string[];
  playbackRateBase: number;
  pitchJitter: number;
  gain: number;
  reverbSend: number;
  subPunchHz: number;
  proceduralFallback: WeaponProceduralSpec;
}

interface FoleyAssetEntry {
  metaSoundAsset: string;
  samples: string[];
  playbackRateBase: number;
  pitchJitter: number;
  gain: number;
  proceduralFallback: {
    freqHz: number;
    endFreqHz: number;
    durS: number;
    noiseGain: number;
  };
}

interface WeatherAssetEntry {
  metaSoundAsset: string;
  samples: string[];
  loop: boolean;
  baseGain: number;
  minCutoffHz: number;
  maxCutoffHz: number;
}

interface FootstepAssetEntry {
  metaSoundAsset: string;
  samples: string[];
  playbackRateBase: number;
  pitchJitter: number;
  gain: number;
  proceduralFallback: {
    bandHz: number;
    q: number;
    durS: number;
    thumpHz: number;
  };
}

interface AudioAssetManifest {
  weapons: Record<WeaponAudioCategory, WeaponAssetEntry>;
  foley: Record<
    'mag_out' | 'mag_in' | 'bolt_rack' | 'pump' | 'dry_fire' | 'brass_clink' | 'steel_ping' | 'ricochet' | 'explosion' | 'ui_click',
    FoleyAssetEntry
  >;
  weather: Record<'wind_loop' | 'rain_loop' | 'thunder_distant', WeatherAssetEntry>;
  footsteps: Record<FootstepSurface, FootstepAssetEntry>;
}

const MANIFEST = audioManifestData as unknown as AudioAssetManifest;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function jitterRate(base: number, jitter: number): number {
  return Math.max(0.25, base * (1 + (Math.random() * 2 - 1) * jitter));
}

export class AcousticAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private sampleCache = new Map<string, AudioBuffer>();
  private loadingUrls = new Set<string>();
  private preloadStarted = false;
  private disposed = false;

  // Per-channel mixer nodes
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private weaponsGain: GainNode | null = null;
  private foleyGain: GainNode | null = null;
  private weatherGain: GainNode | null = null;
  private uiGain: GainNode | null = null;

  // Outdoor gunshot reverb bus
  private reverbConvolver: ConvolverNode | null = null;
  private reverbReturnGain: GainNode | null = null;

  // Continuous ambience graph
  private ambienceStarted = false;
  private procWindSrc: AudioBufferSourceNode | null = null;
  private procWindFilter: BiquadFilterNode | null = null;
  private procWindGain: GainNode | null = null;
  private ridgeHowlFilter: BiquadFilterNode | null = null;
  private ridgeHowlGain: GainNode | null = null;

  private sampleWindSrc: AudioBufferSourceNode | null = null;
  private sampleWindFilter: BiquadFilterNode | null = null;
  private sampleWindGain: GainNode | null = null;

  private sampleRainSrc: AudioBufferSourceNode | null = null;
  private sampleRainFilter: BiquadFilterNode | null = null;
  private sampleRainGain: GainNode | null = null;

  private ambienceTimeS = 0;
  private thunderCooldownS = 14;

  // Locomotion footstep state
  private strideAccumM = 0;
  private stepParity = 0;
  private wasMoving = false;

  // Heartbeat state
  private heartbeatAccumS = 0;

  // Scheduled timeouts tracked for clean dispose()
  private pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  // Public backwards-compatible fields + full settings state
  public masterVolume = 0.75;
  public muted = false;
  private settings: AudioSettings = {
    master: 0.75,
    weapons: 0.9,
    foley: 0.8,
    weather: 0.55,
    ui: 0.6,
    muted: false,
  };

  public unlock(): void {
    if (typeof window === 'undefined' || this.disposed) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;
      this.noiseBuffer = this.createWhiteNoiseBuffer(ctx, 2.0);
      this.pinkNoiseBuffer = this.createPinkNoiseBuffer(ctx, 4.0);
      this.buildMixerGraph(ctx);
      this.syncChannelGains(true);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.preloadStarted) {
      this.preloadStarted = true;
      void this.preloadAllSamples();
    }
  }

  public applySettings(audio: AudioSettings): void {
    this.settings = {
      master: clamp(audio.master, 0, 1),
      weapons: clamp(audio.weapons, 0, 1),
      foley: clamp(audio.foley, 0, 1),
      weather: clamp(audio.weather, 0, 1),
      ui: clamp(audio.ui, 0, 1),
      muted: Boolean(audio.muted),
    };
    this.masterVolume = this.settings.master;
    this.muted = this.settings.muted;
    this.syncChannelGains(false);
  }

  public getLoadedSampleCount(): number {
    return this.sampleCache.size;
  }

  private buildMixerGraph(ctx: AudioContext): void {
    const masterGain = ctx.createGain();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 14;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.002;
    compressor.release.value = 0.16;

    const weaponsGain = ctx.createGain();
    const foleyGain = ctx.createGain();
    const weatherGain = ctx.createGain();
    const uiGain = ctx.createGain();

    weaponsGain.connect(compressor);
    foleyGain.connect(compressor);
    weatherGain.connect(compressor);
    compressor.connect(masterGain);

    // UI stays clean outside the weapon compressor
    uiGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Outdoor convolution / slapback reverb bus for unsuppressed gunshots & explosions
    const convolver = ctx.createConvolver();
    convolver.buffer = this.createOutdoorImpulseResponse(ctx, 2.05);
    const reverbReturnGain = ctx.createGain();
    reverbReturnGain.gain.value = 0.55;
    convolver.connect(reverbReturnGain);
    reverbReturnGain.connect(weaponsGain);

    this.masterGain = masterGain;
    this.compressor = compressor;
    this.weaponsGain = weaponsGain;
    this.foleyGain = foleyGain;
    this.weatherGain = weatherGain;
    this.uiGain = uiGain;
    this.reverbConvolver = convolver;
    this.reverbReturnGain = reverbReturnGain;
  }

  private syncChannelGains(immediate: boolean): void {
    if (!this.ctx || !this.masterGain || !this.weaponsGain || !this.foleyGain || !this.weatherGain || !this.uiGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const isMuted = this.muted || this.settings.muted;
    const masterVal = isMuted ? 0 : clamp(this.masterVolume, 0, 1);

    const setParam = (param: AudioParam, value: number) => {
      if (immediate) {
        param.setValueAtTime(value, now);
      } else {
        param.setTargetAtTime(value, now, 0.025);
      }
    };

    setParam(this.masterGain.gain, masterVal);
    setParam(this.weaponsGain.gain, this.settings.weapons);
    setParam(this.foleyGain.gain, this.settings.foley);
    setParam(this.weatherGain.gain, this.settings.weather);
    setParam(this.uiGain.gain, this.settings.ui);
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Paul Kellet's refined pink-noise filter with gentle end crossfade for gapless looping
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    // Crossfade last 2048 samples into start for seamless loop
    const fade = Math.min(2048, Math.floor(length / 8));
    for (let i = 0; i < fade; i++) {
      const alpha = i / fade;
      data[i] = data[i] * alpha + data[length - fade + i] * (1 - alpha);
    }
    return buf;
  }

  private createOutdoorImpulseResponse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * durationSec);
    const ir = ctx.createBuffer(2, length, sr);

    // Early ground/berm reflections + valley slapback echoes (ms, amp)
    const reflections: Array<[number, number, number]> = [
      [0.022, 0.34, 0.31], // Firing line shelter / ground bounce
      [0.058, 0.24, 0.27], // Side berm reflection
      [0.135, 0.20, 0.16], // Near treeline slapback
      [0.245, 0.14, 0.17], // Mid ridge echo
      [0.390, 0.095, 0.085], // Far valley wall slapback
      [0.620, 0.055, 0.062], // Distant hillside return
    ];

    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        // Fast initial decay + long open-valley tail
        const env = Math.exp(-t * 2.45) * 0.32 + Math.exp(-t * 7.5) * 0.28;
        const white = Math.random() * 2 - 1;
        // Progressive air absorption (high frequencies decay much faster with distance)
        const alpha = clamp(0.45 * Math.exp(-t * 2.2) + 0.04, 0.03, 0.5);
        lp += alpha * (white - lp);
        data[i] = lp * env;
      }

      // Inject stereo-decorrelated slapback taps
      for (const [delayS, ampL, ampR] of reflections) {
        const stereoOffset = ch === 0 ? 0 : 0.0045;
        const baseIdx = Math.floor((delayS + stereoOffset) * sr);
        const amp = ch === 0 ? ampL : ampR;
        const spread = Math.floor(sr * 0.012);
        for (let k = 0; k < spread && baseIdx + k < length; k++) {
          const burstEnv = Math.exp(-k / (spread * 0.35));
          data[baseIdx + k] += (Math.random() * 2 - 1) * amp * burstEnv;
        }
      }
    }
    return ir;
  }

  private async preloadAllSamples(): Promise<void> {
    if (!this.ctx || typeof fetch === 'undefined') return;
    const urls = new Set<string>();
    for (const entry of Object.values(MANIFEST.weapons)) {
      for (const u of entry.samples) urls.add(u);
    }
    for (const entry of Object.values(MANIFEST.foley)) {
      for (const u of entry.samples) urls.add(u);
    }
    for (const entry of Object.values(MANIFEST.weather)) {
      for (const u of entry.samples) urls.add(u);
    }
    for (const entry of Object.values(MANIFEST.footsteps)) {
      for (const u of entry.samples) urls.add(u);
    }

    await Promise.allSettled(Array.from(urls).map((url) => this.loadSample(url)));
  }

  private async loadSample(url: string): Promise<AudioBuffer | null> {
    if (this.disposed || !this.ctx) return null;
    const cached = this.sampleCache.get(url);
    if (cached) return cached;
    if (this.loadingUrls.has(url)) return null;
    this.loadingUrls.add(url);

    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      if (this.disposed || !this.ctx) return null;
      const decoded = await this.ctx.decodeAudioData(arr);
      if (!this.disposed) {
        this.sampleCache.set(url, decoded);
      }
      return decoded;
    } catch {
      return null;
    } finally {
      this.loadingUrls.delete(url);
    }
  }

  private pickLoadedBuffer(samples: readonly string[]): AudioBuffer | null {
    const loaded: AudioBuffer[] = [];
    for (const url of samples) {
      const buf = this.sampleCache.get(url);
      if (buf) loaded.push(buf);
    }
    if (loaded.length === 0) return null;
    return loaded[Math.floor(Math.random() * loaded.length)] ?? loaded[0];
  }

  private resolveWeaponCategory(profile: string, suppressed: boolean): WeaponAudioCategory {
    const p = profile.toLowerCase();
    if (suppressed || p.includes('suppressed') || p.includes('subsonic')) {
      return 'suppressed';
    }
    if (p.includes('launcher') || p.includes('40mm') || p.includes('rocket')) {
      return 'launcher';
    }
    if (p.includes('amr') || p.includes('127') || p.includes('50')) {
      return 'amr_50';
    }
    if (p.includes('338') || p.includes('bolt_')) {
      return 'sniper_magnum';
    }
    if (p.includes('shotgun') || p.includes('12g')) {
      return 'shotgun';
    }
    if (p.includes('pistol') || p.includes('smg') || p.includes('pdw') || p.includes('9mm') || p.includes('45')) {
      return 'smg_pistol';
    }
    if (p.includes('762') || p.includes('mmg') || p.includes('dmr')) {
      return 'rifle_762';
    }
    return 'rifle_556';
  }

  private scheduleTimer(fn: () => void, delayMs: number): void {
    const id = setTimeout(() => {
      this.pendingTimers.delete(id);
      if (!this.disposed) fn();
    }, delayMs);
    this.pendingTimers.add(id);
  }

  public processEvents(events: readonly SimEvent[]): void {
    if (this.muted || this.settings.muted || !this.ctx || !this.noiseBuffer) return;
    // Keep public masterVolume synced if caller mutated it directly
    if (Math.abs(this.masterVolume - this.settings.master) > 0.001) {
      this.settings.master = clamp(this.masterVolume, 0, 1);
      this.syncChannelGains(false);
    }

    for (const ev of events) {
      switch (ev.type) {
        case 'GUNSHOT':
          this.playGunshot(ev.audioProfile, ev.suppressed, ev.supersonic);
          break;
        case 'STEEL_PING':
          this.playSteelPing(ev.rangeM);
          break;
        case 'RICOCHET':
          if (ev.delayS && ev.delayS > 0.01) {
            this.scheduleTimer(() => this.playRicochet(), Math.min(2500, ev.delayS * 1000));
          } else {
            this.playRicochet();
          }
          break;
        case 'EXPLOSION':
          this.playExplosion();
          break;
        case 'DRY_FIRE':
          this.playFoleyCue('dry_fire');
          break;
        case 'RELOAD_START':
          this.playFoleyCue('mag_out');
          break;
        case 'RELOAD_COMPLETE':
          this.playFoleyCue('mag_in');
          this.scheduleTimer(() => this.playFoleyCue('bolt_rack'), 160);
          break;
        case 'SHELL_EJECT':
          this.scheduleTimer(() => this.playBrassClink(), 280 + Math.random() * 160);
          break;
        case 'SUPERSONIC_CRACK':
          this.playSupersonicCrack(ev.mach);
          break;
        case 'PLAYER_TRAUMA':
          this.playTraumaThud();
          break;
        case 'IMPACT_TARGET':
          if (ev.kind === 'anatomical') {
            if (!ev.penetrated) {
              this.playArmorPlateClack(ev.rangeM);
            } else {
              this.playFleshImpact(ev.zone === 'head', ev.killed, ev.rangeM);
            }
          }
          break;
        case 'PLAYER_MOVEMENT':
          this.playMovementFoley(ev.action, ev.intensity ?? 1.0);
          break;
        case 'THUNDERCLAP':
          this.scheduleTimer(() => this.playThunderclap(), Math.max(80, Math.round(ev.delayS * 1000)));
          break;
        case 'TYRE_PUNCTURE':
          this.playTyrePunctureHiss();
          break;
        case 'MED_START':
        case 'MED_COMPLETE':
        case 'QUALIFICATION_UNLOCKED':
          this.playFoleyCue('ui_click');
          break;
        default:
          break;
      }
    }
  }

  public playFoleyCue(cue: FoleyCue): void {
    if (this.muted || this.settings.muted || !this.ctx || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (cue === 'inspect') {
      // Tactical weapon inspect: soft slide + metallic latch double-tap
      this.playFoleyEntry('dry_fire', this.foleyGain!, 0.42, 0.85);
      this.scheduleTimer(() => {
        if (!this.ctx || !this.foleyGain) return;
        this.playFoleyEntry('mag_in', this.foleyGain, 0.28, 1.18);
      }, 155);
      return;
    }

    if (cue === 'ui_click') {
      this.playFoleyEntry('ui_click', this.uiGain!, 1.0, 1.0);
      return;
    }

    if (cue === 'brass_clink') {
      this.playBrassClink();
      return;
    }

    const bus = this.foleyGain!;
    this.playFoleyEntry(cue, bus, 1.0, 1.0);

    // Add subtle crisp bolt-slide transient texture on bolt_rack & pump
    if ((cue === 'bolt_rack' || cue === 'pump') && this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(cue === 'pump' ? 1650 : 2400, now);
      bp.Q.value = 2.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      noise.connect(bp).connect(g).connect(bus);
      noise.start(now);
      noise.stop(now + 0.1);
    }
  }

  private playFoleyEntry(
    key: keyof AudioAssetManifest['foley'],
    dest: AudioNode,
    gainScale: number,
    rateScale: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const spec = MANIFEST.foley[key];
    const now = ctx.currentTime;
    const buf = this.pickLoadedBuffer(spec.samples);

    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(jitterRate(spec.playbackRateBase * rateScale, spec.pitchJitter), now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(spec.gain * gainScale, now);
      src.connect(gain).connect(dest);
      src.start(now);
      return;
    }

    // Procedural fallback
    const fb = spec.proceduralFallback;
    const osc = ctx.createOscillator();
    osc.type = key === 'ui_click' ? 'triangle' : 'square';
    osc.frequency.setValueAtTime(fb.freqHz * rateScale, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, fb.endFreqHz * rateScale), now + fb.durS);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16 * spec.gain * gainScale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + fb.durS);
    osc.connect(g).connect(dest);
    osc.start(now);
    osc.stop(now + fb.durS + 0.015);

    if (this.noiseBuffer && fb.noiseGain > 0.01) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(fb.freqHz * 1.6, now);
      bp.Q.value = 1.6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(fb.noiseGain * 0.45 * gainScale, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + fb.durS);
      n.connect(bp).connect(ng).connect(dest);
      n.start(now);
      n.stop(now + fb.durS + 0.015);
    }
  }

  private playGunshot(profile: string, suppressed: boolean, supersonic: boolean): void {
    const ctx = this.ctx;
    const dest = this.weaponsGain;
    if (!ctx || !dest || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const category = this.resolveWeaponCategory(profile, suppressed);
    const spec = MANIFEST.weapons[category];
    const buf = this.pickLoadedBuffer(spec.samples);

    // Subtle caliber-specific rate tuning even within the same category
    let profileRateMod = 1.0;
    if (profile.includes('545') || profile.includes('fast') || profile.includes('zip')) profileRateMod = 1.05;
    else if (profile.includes('long') || profile.includes('heavy') || profile.includes('thunder')) profileRateMod = 0.94;
    else if (profile.includes('45')) profileRateMod = 0.91;

    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(
        jitterRate(spec.playbackRateBase * profileRateMod, spec.pitchJitter),
        now,
      );

      let tailNode: AudioNode = src;
      if (suppressed || category === 'suppressed') {
        // Suppressor baffle shaping: tame muzzle blast boom & shave harsh top-end
        const baffle = ctx.createBiquadFilter();
        baffle.type = 'bandpass';
        baffle.frequency.setValueAtTime(1250, now);
        baffle.Q.value = 0.72;
        src.connect(baffle);
        tailNode = baffle;
      }

      const dryGain = ctx.createGain();
      dryGain.gain.setValueAtTime(spec.gain, now);
      tailNode.connect(dryGain).connect(dest);

      // Outdoor canyon/valley convolution reverb send (much stronger on unsuppressed heavy calibers)
      if (this.reverbConvolver && !suppressed && spec.reverbSend > 0.05) {
        const sendGain = ctx.createGain();
        sendGain.gain.setValueAtTime(spec.reverbSend * spec.gain, now);
        tailNode.connect(sendGain).connect(this.reverbConvolver);
      }

      src.start(now);

      // Subtle tactile sub-bass chest thump layered under real sample (gives .338/.50/12G authority)
      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(spec.subPunchHz, now);
      subOsc.frequency.exponentialRampToValueAtTime(30, now + 0.095);
      const subGain = ctx.createGain();
      const subAmp = suppressed ? 0.09 : category === 'amr_50' || category === 'sniper_magnum' ? 0.36 : 0.2;
      subGain.gain.setValueAtTime(subAmp * spec.gain, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      subOsc.connect(subGain).connect(dest);
      subOsc.start(now);
      subOsc.stop(now + 0.12);
    } else {
      // Multi-layered procedural gunshot fallback (works seamlessly before/without samples)
      const fb = spec.proceduralFallback;
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = suppressed ? 'bandpass' : fb.filterType;
      filter.frequency.setValueAtTime(fb.startCutoffHz, now);
      filter.frequency.exponentialRampToValueAtTime(fb.endCutoffHz, now + fb.decayS * 0.85);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(spec.gain * 0.85, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + fb.decayS);

      noise.connect(filter).connect(gain);
      gain.connect(dest);

      if (this.reverbConvolver && !suppressed && spec.reverbSend > 0.05) {
        const sendGain = ctx.createGain();
        sendGain.gain.setValueAtTime(spec.reverbSend * 0.75, now);
        gain.connect(sendGain).connect(this.reverbConvolver);
      }

      noise.start(now);
      noise.stop(now + fb.decayS + 0.02);

      // Low-frequency pressure punch
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(fb.punchHz, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.11);
      const oscGain = ctx.createGain();
      oscGain.gain.setValueAtTime(spec.gain * fb.punchGain * 0.65, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.125);
      osc.connect(oscGain).connect(dest);
      osc.start(now);
      osc.stop(now + 0.135);
    }

    // Supersonic ballistic whip transient if projectile v > c_air
    if (supersonic && !suppressed) {
      const crack = ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(3000, now);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(spec.gain * (buf ? 0.18 : spec.proceduralFallback.crackGain * 0.55), now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      crack.connect(hp).connect(cg).connect(dest);
      crack.start(now);
      crack.stop(now + 0.048);
    }
  }

  private playSupersonicCrack(mach: number): void {
    const ctx = this.ctx;
    const dest = this.weaponsGain;
    if (!ctx || !dest || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const intensity = clamp((mach - 0.9) * 0.6, 0.25, 0.9);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3400, now);
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(intensity * 0.5, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    src.connect(bp).connect(g).connect(dest);
    src.start(now);
    src.stop(now + 0.065);
  }

  private playSteelPing(rangeM: number): void {
    const ctx = this.ctx;
    const dest = this.foleyGain;
    if (!ctx || !dest) return;
    const now = ctx.currentTime;
    const atten = clamp(1 - rangeM / 1150, 0.18, 1.0);
    const spec = MANIFEST.foley.steel_ping;
    const buf = this.pickLoadedBuffer(spec.samples);

    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(jitterRate(spec.playbackRateBase, spec.pitchJitter), now);
      // Distance air-absorption lowpass on far gongs
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(clamp(12000 - rangeM * 10, 2200, 12000), now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(spec.gain * atten, now);
      src.connect(lp).connect(g).connect(dest);
      src.start(now);
      return;
    }

    // Metallic AR500 harmonic ring fallback
    const vol = 0.5 * atten;
    const freqs = [1480, 2340, 3490];
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f + (Math.random() - 0.5) * 45, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol / freqs.length, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.48);
      osc.connect(g).connect(dest);
      osc.start(now);
      osc.stop(now + 0.5);
    }
  }

  private playRicochet(): void {
    const ctx = this.ctx;
    const dest = this.foleyGain;
    if (!ctx || !dest) return;
    const now = ctx.currentTime;
    const spec = MANIFEST.foley.ricochet;
    const buf = this.pickLoadedBuffer(spec.samples);

    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(jitterRate(spec.playbackRateBase, spec.pitchJitter), now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(spec.gain * 0.75, now);
      src.connect(g).connect(dest);
      src.start(now);
    }

    // Subtle Doppler whine layer
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(2200 + Math.random() * 850, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.24);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.Q.value = 3.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(buf ? 0.08 : 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(bp).connect(g).connect(dest);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  private playExplosion(): void {
    const ctx = this.ctx;
    const dest = this.weaponsGain;
    if (!ctx || !dest || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const spec = MANIFEST.foley.explosion;
    const buf = this.pickLoadedBuffer(spec.samples);

    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(jitterRate(spec.playbackRateBase, spec.pitchJitter), now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(spec.gain, now);
      src.connect(g).connect(dest);
      if (this.reverbConvolver) {
        const send = ctx.createGain();
        send.gain.setValueAtTime(0.65, now);
        g.connect(send).connect(this.reverbConvolver);
      }
      src.start(now);
      return;
    }

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, now);
    lp.frequency.exponentialRampToValueAtTime(52, now + 0.95);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.95, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
    src.connect(lp).connect(g).connect(dest);
    if (this.reverbConvolver) {
      const send = ctx.createGain();
      send.gain.setValueAtTime(0.6, now);
      g.connect(send).connect(this.reverbConvolver);
    }
    src.start(now);
    src.stop(now + 1.2);
  }

  private playBrassClink(): void {
    if (this.muted || this.settings.muted || !this.ctx || !this.foleyGain) return;
    const ctx = this.ctx;
    const dest = this.foleyGain;
    const now = ctx.currentTime;
    const spec = MANIFEST.foley.brass_clink;
    const buf = this.pickLoadedBuffer(spec.samples);

    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(jitterRate(spec.playbackRateBase, spec.pitchJitter), now);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2600, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(spec.gain, now);
      src.connect(hp).connect(g).connect(dest);
      src.start(now);
      return;
    }

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(4200 + Math.random() * 900, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.055);
    osc.connect(g).connect(dest);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  private playArmorPlateClack(rangeM: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.foleyGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const atten = Math.max(0.25, 1 - rangeM / 500);
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.065);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32 * atten, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(g).connect(this.foleyGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  private playFleshImpact(isHeadshot: boolean, isKill: boolean, rangeM: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.foleyGain || !this.uiGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const atten = Math.max(0.3, 1 - rangeM / 600);

    // 1. Punchy low flesh thud
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isHeadshot ? 165 : 120, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.11);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime((isKill ? 0.52 : 0.36) * atten, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(thudGain).connect(this.foleyGain);
    osc.start(now);
    osc.stop(now + 0.13);

    // 2. Crisp wet/headshot impact transient
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isHeadshot ? 1950 : 920, now);
    bp.Q.value = isHeadshot ? 1.8 : 1.1;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime((isHeadshot ? 0.45 : 0.24) * atten, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (isHeadshot ? 0.095 : 0.07));
    noise.connect(bp).connect(nGain).connect(this.foleyGain);
    noise.start(now);
    noise.stop(now + 0.11);

    // 3. Subtle rewarding tactical kill-confirm tone (Hell Let Loose / Insurgency style)
    if (isKill) {
      const kOsc = ctx.createOscillator();
      kOsc.type = 'triangle';
      kOsc.frequency.setValueAtTime(isHeadshot ? 1180 : 640, now + 0.018);
      kOsc.frequency.exponentialRampToValueAtTime(isHeadshot ? 880 : 420, now + 0.15);
      const kGain = ctx.createGain();
      kGain.gain.setValueAtTime(0.0001, now);
      kGain.gain.linearRampToValueAtTime(isHeadshot ? 0.26 : 0.18, now + 0.024);
      kGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.19);
      kOsc.connect(kGain).connect(this.uiGain);
      kOsc.start(now + 0.015);
      kOsc.stop(now + 0.21);

      if (isHeadshot) {
        const dink = ctx.createOscillator();
        dink.type = 'sine';
        dink.frequency.setValueAtTime(2150, now + 0.01);
        dink.frequency.exponentialRampToValueAtTime(1420, now + 0.11);
        const dGain = ctx.createGain();
        dGain.gain.setValueAtTime(0.18, now + 0.01);
        dGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.13);
        dink.connect(dGain).connect(this.uiGain);
        dink.start(now + 0.01);
        dink.stop(now + 0.14);
      }
    }
  }

  private playTraumaThud(): void {
    const ctx = this.ctx;
    const dest = this.foleyGain;
    if (!ctx || !dest) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(112, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.68, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g).connect(dest);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  // --------------------------------------------------------------------------
  // Continuous Live Weather & Wind Soundscape + Shock/Stamina Heartbeat
  // --------------------------------------------------------------------------
  private ensureAmbienceGraph(): void {
    if (!this.ctx || !this.weatherGain || !this.pinkNoiseBuffer) return;
    const ctx = this.ctx;

    if (!this.ambienceStarted) {
      this.ambienceStarted = true;

      // Layer A: Always-available procedural bandpassed wind bed (pink noise)
      const procSrc = ctx.createBufferSource();
      procSrc.buffer = this.pinkNoiseBuffer;
      procSrc.loop = true;

      const procFilter = ctx.createBiquadFilter();
      procFilter.type = 'bandpass';
      procFilter.frequency.value = 380;
      procFilter.Q.value = 1.1;

      const procGain = ctx.createGain();
      procGain.gain.value = 0.0001;

      procSrc.connect(procFilter).connect(procGain).connect(this.weatherGain);

      // Ridge-line / eerie bog harmonic whistle branch (shared pink source)
      const howlFilter = ctx.createBiquadFilter();
      howlFilter.type = 'bandpass';
      howlFilter.frequency.value = 780;
      howlFilter.Q.value = 6.5;

      const howlGain = ctx.createGain();
      howlGain.gain.value = 0.0001;

      procSrc.connect(howlFilter).connect(howlGain).connect(this.weatherGain);
      procSrc.start();

      this.procWindSrc = procSrc;
      this.procWindFilter = procFilter;
      this.procWindGain = procGain;
      this.ridgeHowlFilter = howlFilter;
      this.ridgeHowlGain = howlGain;
    }

    // Layer B: Attach CC0 wind loop once decoded
    if (!this.sampleWindSrc) {
      const windBuf = this.pickLoadedBuffer(MANIFEST.weather.wind_loop.samples);
      if (windBuf) {
        const src = ctx.createBufferSource();
        src.buffer = windBuf;
        src.loop = true;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 900;
        const g = ctx.createGain();
        g.gain.value = 0.0001;
        src.connect(lp).connect(g).connect(this.weatherGain);
        src.start();
        this.sampleWindSrc = src;
        this.sampleWindFilter = lp;
        this.sampleWindGain = g;
      }
    }

    // Layer C: Attach CC0 rain/sleet loop once decoded
    if (!this.sampleRainSrc) {
      const rainBuf = this.pickLoadedBuffer(MANIFEST.weather.rain_loop.samples);
      if (rainBuf) {
        const src = ctx.createBufferSource();
        src.buffer = rainBuf;
        src.loop = true;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1800;
        bp.Q.value = 0.7;
        const g = ctx.createGain();
        g.gain.value = 0.0001;
        src.connect(bp).connect(g).connect(this.weatherGain);
        src.start();
        this.sampleRainSrc = src;
        this.sampleRainFilter = bp;
        this.sampleRainGain = g;
      }
    }
  }

  public updateAmbience(snapshot: SimSnapshot, dt: number): void {
    if (this.disposed || !this.ctx || this.ctx.state !== 'running') return;
    if (this.muted || this.settings.muted) return;

    const safeDt = clamp(dt, 0, 0.25);
    this.ambienceTimeS += safeDt;
    this.ensureAmbienceGraph();

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const { windMs, tempC, rhPct } = snapshot.atmosphere;
    const sectorId = snapshot.sector.id;

    // Multi-frequency organic wind gust envelope (0.65 .. 1.45)
    const gustWave =
      0.55 * Math.sin(this.ambienceTimeS * 0.41) +
      0.32 * Math.sin(this.ambienceTimeS * 0.93 + 1.4) +
      0.13 * Math.sin(this.ambienceTimeS * 1.87 + 0.7);
    const gustFactor = clamp(1.0 + gustWave * 0.36, 0.55, 1.48);

    const effectiveWind = Math.max(0.5, windMs * gustFactor);
    const windNorm = clamp(effectiveWind / 14.0, 0.04, 1.0);
    const coldBoost = tempC < 0 ? clamp(-tempC / 15, 0, 0.5) : 0;

    // Sector-specific acoustic character
    const isAlpine = sectorId === 'alpine_ridge';
    const isBog = sectorId === 'boreal_bog';

    const windSpec = MANIFEST.weather.wind_loop;
    const targetCutoff =
      windSpec.minCutoffHz +
      (windSpec.maxCutoffHz - windSpec.minCutoffHz) * Math.pow(windNorm, 0.85) * (isAlpine ? 1.25 : isBog ? 0.9 : 0.8);

    // Procedural wind bed (softer once real CC0 wind loop is active, never zero)
    const hasWindSample = Boolean(this.sampleWindSrc);
    if (this.procWindFilter && this.procWindGain) {
      this.procWindFilter.frequency.setTargetAtTime(clamp(targetCutoff, 160, 2200), now, 0.18);
      this.procWindFilter.Q.setTargetAtTime(isAlpine ? 1.8 : isBog ? 1.5 : 0.95, now, 0.2);
      const procTargetGain = (hasWindSample ? 0.12 : 0.34) * (0.18 + windNorm * 0.85);
      this.procWindGain.gain.setTargetAtTime(procTargetGain, now, 0.2);
    }

    // Real CC0 wind loop layer
    if (this.sampleWindFilter && this.sampleWindGain) {
      this.sampleWindFilter.frequency.setTargetAtTime(clamp(targetCutoff * 1.45, 280, 4800), now, 0.18);
      const sampleTargetGain = windSpec.baseGain * (0.22 + windNorm * 1.05) * (isAlpine ? 1.2 : isBog ? 1.15 : 0.85);
      this.sampleWindGain.gain.setTargetAtTime(sampleTargetGain, now, 0.2);
    }

    // High-altitude ridge gusts (alpine_ridge) & eerie cold whistle (boreal_bog)
    if (this.ridgeHowlFilter && this.ridgeHowlGain) {
      if (isAlpine) {
        const howlHz = 540 + 620 * Math.pow(clamp((gustFactor - 0.6) / 0.85, 0, 1), 1.3);
        const howlGain = 0.03 + 0.14 * windNorm * Math.max(0, gustWave + 0.25);
        this.ridgeHowlFilter.frequency.setTargetAtTime(howlHz, now, 0.14);
        this.ridgeHowlFilter.Q.setTargetAtTime(7.5, now, 0.2);
        this.ridgeHowlGain.gain.setTargetAtTime(howlGain, now, 0.16);
      } else if (isBog) {
        const eerieHz = 310 + 180 * Math.sin(this.ambienceTimeS * 0.27) + coldBoost * 90;
        const eerieGain = 0.04 + 0.1 * windNorm * (0.65 + 0.35 * Math.max(0, gustWave));
        this.ridgeHowlFilter.frequency.setTargetAtTime(eerieHz, now, 0.22);
        this.ridgeHowlFilter.Q.setTargetAtTime(9.0, now, 0.25);
        this.ridgeHowlGain.gain.setTargetAtTime(eerieGain, now, 0.22);
      } else {
        this.ridgeHowlGain.gain.setTargetAtTime(0.0001, now, 0.25);
      }
    }

    // Rain / sleet / bog-mist loop layer
    if (this.sampleRainFilter && this.sampleRainGain) {
      const rainSpec = MANIFEST.weather.rain_loop;
      const wetFactor = isBog
        ? clamp(0.42 + coldBoost * 0.45, 0.35, 0.85)
        : rhPct >= 72
          ? clamp((rhPct - 70) / 30, 0, 0.55)
          : 0;
      const rainCutoff = tempC < 0 ? 2900 : 1750;
      this.sampleRainFilter.frequency.setTargetAtTime(rainCutoff, now, 0.25);
      this.sampleRainGain.gain.setTargetAtTime(
        wetFactor > 0.01 ? rainSpec.baseGain * wetFactor : 0.0001,
        now,
        0.3,
      );
    }

    // Boreal bog occasional distant cold-front rumble / thunder
    if (isBog || (isAlpine && windMs >= 7.0)) {
      this.thunderCooldownS -= safeDt;
      if (this.thunderCooldownS <= 0) {
        this.thunderCooldownS = isBog ? 18 + Math.random() * 18 : 28 + Math.random() * 24;
        this.playDistantRumble(isBog ? 0.95 : 0.55);
      }
    }

    // ATLS Shock Class >= 3 or Stamina < 15% heartbeat thump
    this.updateHeartbeat(snapshot.physiology, safeDt);
  }

  private playDistantRumble(intensity: number): void {
    const ctx = this.ctx;
    const dest = this.weatherGain;
    if (!ctx || !dest) return;
    const now = ctx.currentTime;
    const spec = MANIFEST.weather.thunder_distant;
    const buf = this.pickLoadedBuffer(spec.samples);

    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(jitterRate(0.86, 0.1), now);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(260 + Math.random() * 140, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(spec.baseGain * intensity, now + 0.35);
      g.gain.exponentialRampToValueAtTime(0.001, now + Math.min(4.2, buf.duration / 0.85));
      src.connect(lp).connect(g).connect(dest);
      src.start(now);
      return;
    }

    if (!this.pinkNoiseBuffer) return;
    const n = ctx.createBufferSource();
    n.buffer = this.pinkNoiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(160, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.32 * intensity, now + 0.45);
    g.gain.exponentialRampToValueAtTime(0.001, now + 3.4);
    n.connect(lp).connect(g).connect(dest);
    n.start(now);
    n.stop(now + 3.5);
  }

  private updateHeartbeat(phys: PhysiologySnapshot, dt: number): void {
    if (phys.dead) return;
    const lowStamina = phys.stamina < 15;
    const highShock = phys.shockClass >= 3;
    if (!lowStamina && !highShock) {
      this.heartbeatAccumS = 0;
      return;
    }

    const bpm = clamp(phys.hrBpm || (highShock ? 128 : 110), 58, 185);
    const beatPeriodS = 60 / bpm;
    this.heartbeatAccumS += dt;

    if (this.heartbeatAccumS >= beatPeriodS) {
      this.heartbeatAccumS -= beatPeriodS;
      const shockStrength = phys.shockClass === 4 ? 1.0 : phys.shockClass === 3 ? 0.72 : 0;
      const staminaStrength = lowStamina ? clamp((15 - phys.stamina) / 15, 0.25, 0.85) : 0;
      const intensity = Math.max(shockStrength, staminaStrength);
      this.playHeartbeatDoubleThump(intensity);
    }
  }

  private playHeartbeatDoubleThump(intensity: number): void {
    const ctx = this.ctx;
    const dest = this.foleyGain;
    if (!ctx || !dest) return;
    const now = ctx.currentTime;
    const amp = clamp(0.18 + intensity * 0.42, 0.15, 0.62);

    const pulse = (offsetS: number, startHz: number, gainMult: number) => {
      const t = now + offsetS;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startHz, t);
      osc.frequency.exponentialRampToValueAtTime(32, t + 0.11);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(amp * gainMult, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(g).connect(dest);
      osc.start(t);
      osc.stop(t + 0.15);
    };

    // S1 ("lub") + S2 ("dub") cardiac cycle
    pulse(0, 68, 1.0);
    pulse(0.145, 56, 0.68);
  }

  // --------------------------------------------------------------------------
  // Dynamic Footstep Foley Synchronized to Speed & Terrain Surface
  // --------------------------------------------------------------------------
  public updateLocomotion(speedMs: number, surface: FootstepSurface | string, dt: number): void {
    if (this.disposed || !this.ctx || this.ctx.state !== 'running') return;
    if (this.muted || this.settings.muted) return;

    const safeDt = clamp(dt, 0, 0.25);
    if (speedMs < 0.28) {
      if (this.wasMoving) {
        this.wasMoving = false;
        this.strideAccumM = 0;
      }
      return;
    }

    // Trigger an immediate subtle first step shortly after starting locomotion
    if (!this.wasMoving) {
      this.wasMoving = true;
      this.strideAccumM = 0.95;
    }

    // Stride distance scales subtly from crouch/walk (~1.35m) to sprint (~1.95m)
    const speedNorm = clamp((speedMs - 0.5) / 5.5, 0, 1);
    const strideLenM = 1.32 + speedNorm * 0.62;
    this.strideAccumM += speedMs * safeDt;

    if (this.strideAccumM >= strideLenM) {
      this.strideAccumM -= strideLenM;
      this.stepParity = 1 - this.stepParity;
      const normalizedSurface = this.normalizeSurface(surface);
      this.playFootstep(normalizedSurface, speedNorm);
    }
  }

  private normalizeSurface(surface: string): FootstepSurface {
    switch (surface) {
      case 'range_pad':
      case 'road':
      case 'grass':
      case 'rock':
      case 'mud':
        return surface;
      default:
        return 'grass';
    }
  }

  private playFootstep(surface: FootstepSurface, speedNorm: number): void {
    const ctx = this.ctx;
    const dest = this.foleyGain;
    if (!ctx || !dest) return;

    const now = ctx.currentTime;
    const spec = MANIFEST.footsteps[surface];
    const buf = this.pickLoadedBuffer(spec.samples);
    const volScale = (0.45 + speedNorm * 0.7) * (this.stepParity === 0 ? 1.0 : 0.92);
    const parityPitch = this.stepParity === 0 ? 1.0 : 0.96;

    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(
        jitterRate(spec.playbackRateBase * parityPitch * (0.95 + speedNorm * 0.12), spec.pitchJitter),
        now,
      );
      const g = ctx.createGain();
      g.gain.setValueAtTime(spec.gain * volScale, now);
      src.connect(g).connect(dest);
      src.start(now);
      return;
    }

    // Surface-profiled procedural footstep fallback
    const fb = spec.proceduralFallback;
    if (this.noiseBuffer) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(fb.bandHz * parityPitch * (0.9 + Math.random() * 0.2), now);
      bp.Q.value = fb.q;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(spec.gain * volScale * 0.55, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + fb.durS);
      n.connect(bp).connect(ng).connect(dest);
      n.start(now);
      n.stop(now + fb.durS + 0.015);
    }

    // Boot heel impact thud
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(fb.thumpHz * parityPitch, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.055);
    const og = ctx.createGain();
    og.gain.setValueAtTime(spec.gain * volScale * 0.35, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(og).connect(dest);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  private playMovementFoley(
    action: 'jump' | 'land' | 'slide' | 'crouch' | 'prone' | 'stand',
    intensity = 1.0,
  ): void {
    if (this.muted || this.settings.muted || !this.ctx || !this.foleyGain || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dest = this.foleyGain;
    const lvl = Math.max(0.25, Math.min(1.25, intensity));

    if (action === 'slide') {
      // Tactical combat knee-slide: gritty gravel/cloth friction sweep (~0.52s)
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.52);
      bp.Q.value = 1.1;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.01, now);
      ng.gain.linearRampToValueAtTime(0.32 * lvl, now + 0.05);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.54);
      n.connect(bp).connect(ng).connect(dest);
      n.start(now);
      n.stop(now + 0.56);

      // Initial knee/gear impact thud
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.22 * lvl, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(og).connect(dest);
      osc.start(now);
      osc.stop(now + 0.11);
      return;
    }

    if (action === 'land') {
      // Heavy double-boot gear touchdown thud + grit scatter
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.11);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.36 * lvl, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(og).connect(dest);
      osc.start(now);
      osc.stop(now + 0.13);

      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(950, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.2 * lvl, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      n.connect(lp).connect(ng).connect(dest);
      n.start(now);
      n.stop(now + 0.14);
      return;
    }

    // Jump push-off / crouch / prone / stand tactical gear rustle
    const dur = action === 'prone' ? 0.24 : action === 'jump' ? 0.13 : 0.15;
    const freq = action === 'prone' ? 680 : action === 'jump' ? 1180 : 920;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, now);
    bp.frequency.exponentialRampToValueAtTime(freq * 0.55, now + dur);
    bp.Q.value = 1.6;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.16 * lvl, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
    n.connect(bp).connect(ng).connect(dest);
    n.start(now);
    n.stop(now + dur + 0.02);
  }

  private playThunderclap(): void {
    if (this.muted || this.settings.muted || !this.ctx || !this.weatherGain || !this.pinkNoiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(190, now);
    lp.frequency.exponentialRampToValueAtTime(52, now + 2.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.68, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.001, now + 2.9);
    src.connect(lp).connect(g).connect(this.weatherGain);
    src.start(now);
    src.stop(now + 3.0);
  }

  private playTyrePunctureHiss(): void {
    if (this.muted || this.settings.muted || !this.ctx || !this.foleyGain || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2800, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
    src.connect(hp).connect(g).connect(this.foleyGain);
    src.start(now);
    src.stop(now + 1.4);
  }

  public dispose(): void {
    this.disposed = true;
    for (const id of this.pendingTimers) {
      clearTimeout(id);
    }
    this.pendingTimers.clear();

    const stopNode = (node: AudioBufferSourceNode | null) => {
      if (!node) return;
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore already-stopped source nodes
      }
    };

    stopNode(this.procWindSrc);
    stopNode(this.sampleWindSrc);
    stopNode(this.sampleRainSrc);
    this.procWindSrc = null;
    this.sampleWindSrc = null;
    this.sampleRainSrc = null;
    this.ambienceStarted = false;
    this.sampleCache.clear();
    this.loadingUrls.clear();

    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
