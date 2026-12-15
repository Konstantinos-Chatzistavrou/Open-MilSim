// ============================================================================
// LAYER 3A: SpatialBallisticAudioSystem (Phase 16 — Procedural 3D Acoustics)
// Web Audio API only; no external audio assets. Safe in headless environments.
// ============================================================================
import type { SimEvent, SimSnapshot, Vec3 } from '../core/types';

const SPEED_OF_SOUND_MPS = 343;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export class SpatialBallisticAudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private muted = false;
  private volume = 0.65;
  private lastLightning = 0;
  private disposed = false;

  /** Call from a trusted pointer/key gesture; context creation is intentionally lazy. */
  public unlock(): void {
    if (this.disposed || typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        const ctx = new AudioCtx();
        const master = ctx.createGain();
        master.gain.value = this.muted ? 0 : this.volume;
        master.connect(ctx.destination);
        const length = Math.max(1, Math.floor(ctx.sampleRate * 2));
        const noise = ctx.createBuffer(1, length, ctx.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;
        this.ctx = ctx;
        this.master = master;
        this.noise = noise;
        this.initAmbience();
      } catch {
        this.ctx = null;
        this.master = null;
        this.noise = null;
        return;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  private initAmbience(): void {
    const ctx = this.ctx;
    const noise = this.noise;
    const master = this.master;
    if (!ctx || !noise || !master) return;

    const windSource = ctx.createBufferSource();
    windSource.buffer = noise;
    windSource.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 260;
    windFilter.Q.value = 1.4;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSource.connect(windFilter).connect(windGain).connect(master);
    windSource.start();

    const rainSource = ctx.createBufferSource();
    rainSource.buffer = noise;
    rainSource.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 2400;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainSource.connect(rainFilter).connect(rainGain).connect(master);
    rainSource.start();

    this.windSource = windSource;
    this.windFilter = windFilter;
    this.windGain = windGain;
    this.rainSource = rainSource;
    this.rainGain = rainGain;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
  }

  public setVolume(volume01: number): void {
    this.volume = clamp(volume01, 0, 1);
    if (this.ctx && this.master && !this.muted) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  private spatial(pos: Vec3, snapshot: SimSnapshot): { dist: number; delay: number; pan: number; attenuation: number } {
    const p = snapshot.player;
    const dx = pos.x - p.position.x;
    const dy = pos.y - (p.position.y + p.eyeHeightM);
    const dz = pos.z - p.position.z;
    const dist = Math.hypot(dx, dy, dz);
    const rightX = Math.cos(p.yawRad);
    const rightZ = -Math.sin(p.yawRad);
    const horizontal = Math.max(0.5, Math.hypot(dx, dz));
    return {
      dist,
      delay: Math.min(2.2, dist / SPEED_OF_SOUND_MPS),
      pan: clamp((dx * rightX + dz * rightZ) / horizontal, -1, 1),
      attenuation: 1 / (1 + dist * 0.022),
    };
  }

  private makePanner(pan: number, at: number): StereoPannerNode | null {
    if (!this.ctx || !this.master) return null;
    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, at);
    panner.connect(this.master);
    return panner;
  }

  private playGunshot(pos: Vec3, suppressed: boolean, snapshot: SimSnapshot): void {
    const ctx = this.ctx;
    const noise = this.noise;
    if (!ctx || !noise) return;
    const { dist, delay, pan, attenuation } = this.spatial(pos, snapshot);
    if (attenuation < 0.015) return;
    const at = ctx.currentTime + delay;
    const panner = this.makePanner(pan, at);
    if (!panner) return;

    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.max(380, (suppressed ? 1800 : 6200) * Math.exp(-dist * 0.0055)), at);
    const env = ctx.createGain();
    const peak = (suppressed ? 0.24 : 0.62) * attenuation;
    const decay = suppressed ? 0.09 : 0.22;
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    src.connect(filter).connect(env).connect(panner);
    src.start(at);
    src.stop(at + decay + 0.03);

    const thump = ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(suppressed ? 140 : 185, at);
    thump.frequency.exponentialRampToValueAtTime(42, at + 0.075);
    const thumpEnv = ctx.createGain();
    thumpEnv.gain.setValueAtTime(Math.max(0.0002, peak * 0.65), at);
    thumpEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.08);
    thump.connect(thumpEnv).connect(panner);
    thump.start(at);
    thump.stop(at + 0.09);

    if (!suppressed && attenuation > 0.08) {
      const echoAt = at + 0.24;
      const echo = ctx.createBufferSource();
      echo.buffer = noise;
      const echoFilter = ctx.createBiquadFilter();
      echoFilter.type = 'lowpass';
      echoFilter.frequency.setValueAtTime(680, echoAt);
      const echoEnv = ctx.createGain();
      echoEnv.gain.setValueAtTime(0.0001, echoAt);
      echoEnv.gain.linearRampToValueAtTime(peak * 0.16, echoAt + 0.06);
      echoEnv.gain.exponentialRampToValueAtTime(0.0001, echoAt + 0.65);
      echo.connect(echoFilter).connect(echoEnv).connect(panner);
      echo.start(echoAt);
      echo.stop(echoAt + 0.7);
    }
  }

  private playMetallic(pos: Vec3, steel: boolean, snapshot: SimSnapshot): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { delay, pan, attenuation } = this.spatial(pos, snapshot);
    if (attenuation < 0.02) return;
    const at = ctx.currentTime + delay;
    const panner = this.makePanner(pan, at);
    if (!panner) return;
    const osc = ctx.createOscillator();
    osc.type = steel ? 'sine' : 'sawtooth';
    const freq = steel ? 2325 : 1900;
    osc.frequency.setValueAtTime(freq, at);
    osc.frequency.exponentialRampToValueAtTime(steel ? freq * 0.94 : 420, at + (steel ? 0.32 : 0.18));
    const env = ctx.createGain();
    env.gain.setValueAtTime(Math.max(0.0002, (steel ? 0.28 : 0.18) * attenuation), at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + (steel ? 0.34 : 0.2));
    osc.connect(env).connect(panner);
    osc.start(at);
    osc.stop(at + 0.36);
  }

  private playExplosion(pos: Vec3, snapshot: SimSnapshot): void {
    const ctx = this.ctx;
    const noise = this.noise;
    if (!ctx || !noise) return;
    const { dist, delay, pan, attenuation } = this.spatial(pos, snapshot);
    const level = Math.min(1, attenuation * 2.2);
    if (level < 0.02) return;
    const at = ctx.currentTime + delay;
    const panner = this.makePanner(pan, at);
    if (!panner) return;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(95, at);
    sub.frequency.exponentialRampToValueAtTime(24, at + 0.65);
    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(Math.max(0.0002, 0.75 * level), at);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.72);
    sub.connect(subEnv).connect(panner);
    sub.start(at);
    sub.stop(at + 0.75);

    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.max(240, 1400 * Math.exp(-dist * 0.003)), at);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.68 * level), at + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 1.35);
    src.connect(filter).connect(env).connect(panner);
    src.start(at);
    src.stop(at + 1.4);
  }

  private playThunder(delayS = 0): void {
    const ctx = this.ctx;
    const noise = this.noise;
    const master = this.master;
    if (!ctx || !noise || !master) return;
    const at = ctx.currentTime + Math.max(0, delayS);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(190, at);
    filter.frequency.exponentialRampToValueAtTime(52, at + 2.6);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.linearRampToValueAtTime(0.32, at + 0.18);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 1.9);
    src.connect(filter).connect(env).connect(master);
    src.start(at);
    src.stop(at + 1.95);
  }

  public processEvents(events: SimEvent[], snapshot: SimSnapshot): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    for (const ev of events) {
      switch (ev.type) {
        case 'GUNSHOT':
          this.playGunshot(ev.pos, ev.suppressed, snapshot);
          break;
        case 'STEEL_PING':
          this.playMetallic(ev.pos, true, snapshot);
          break;
        case 'RICOCHET':
          this.playMetallic(ev.pos, false, snapshot);
          break;
        case 'EXPLOSION':
          this.playExplosion(ev.pos, snapshot);
          break;
        case 'THUNDERCLAP':
          this.playThunder(ev.delayS);
          break;
        default:
          break;
      }
    }
  }

  public update(snapshot: SimSnapshot): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const weather = snapshot.weather;
    const wind01 = clamp(weather.windSpeedMps / 22, 0, 1);
    if (this.windGain && this.windFilter) {
      this.windGain.gain.setTargetAtTime(wind01 * 0.14, now, 0.2);
      this.windFilter.frequency.setTargetAtTime(180 + wind01 * 520, now, 0.2);
    }
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(clamp(weather.rainMmPerHr / 16, 0, 1) * 0.16, now, 0.2);
    }
    if (weather.lightningFlash01 > 0.45 && this.lastLightning <= 0.45) {
      this.playThunder(Math.random() * 0.8 + 0.35);
    }
    this.lastLightning = weather.lightningFlash01;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try { this.windSource?.stop(); } catch { /* already stopped */ }
    try { this.rainSource?.stop(); } catch { /* already stopped */ }
    this.windSource?.disconnect();
    this.rainSource?.disconnect();
    this.windGain?.disconnect();
    this.windFilter?.disconnect();
    this.rainGain?.disconnect();
    this.master?.disconnect();
    if (this.ctx) void this.ctx.close().catch(() => undefined);
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.windSource = null;
    this.rainSource = null;
    this.windGain = null;
    this.windFilter = null;
    this.rainGain = null;
  }
}
