// ============================================================================
// LAYER 3A: TacticalFoleyAndTinnitusAudio (Phase 23 — Foley & Overpressure Audio)
// Pure Web Audio API engine (zero external audio files required):
//   1. Overpressure blast/gunfire tinnitus ring + temporary low-pass muffling
//   2. Surface-aware footsteps (concrete pad, gravel/dirt, wet mud) + rig foley
//   3. Exertion breathing cadence coupled to movement speed & blast shock
// ============================================================================

import type { SimEvent, SimSnapshot } from '../core/types';
import type { UWorldTerrainMath } from '../core/UWorldTerrainMath';

export class TacticalFoleyAndTinnitusAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private foleyFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private tinnitusOsc: OscillatorNode | null = null;
  private tinnitusGain: GainNode | null = null;
  private tinnitusLevel01 = 0;
  private strideAccumM = 0;
  private stepParity = 0;
  private breathTimerS = 1.6;
  private inhaleNext = true;
  private lastX = 0;
  private lastZ = 0;
  private hasLastPos = false;
  private muted = false;
  private masterVolume = 0.6;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
        this.masterGain.connect(this.ctx.destination);

        this.foleyFilter = this.ctx.createBiquadFilter();
        this.foleyFilter.type = 'lowpass';
        this.foleyFilter.frequency.value = 16000;
        this.foleyFilter.connect(this.masterGain);

        this.noiseBuffer = this.createNoiseBuffer(this.ctx, 1.5);
        this.initTinnitusOscillator(this.ctx);
      } catch {
        this.ctx = null;
        this.masterGain = null;
        this.foleyFilter = null;
        this.noiseBuffer = null;
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(ctx: AudioContext, durationS: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationS));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  private initTinnitusOscillator(ctx: AudioContext): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 3420;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start();
    this.tinnitusOsc = osc;
    this.tinnitusGain = gain;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  public setVolume(volume01: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume01));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  public reset(): void {
    this.tinnitusLevel01 = 0;
    this.strideAccumM = 0;
    this.hasLastPos = false;
    this.breathTimerS = 1.6;
    this.inhaleNext = true;
    if (this.ctx?.state === 'running') {
      const now = this.ctx.currentTime;
      this.tinnitusGain?.gain.setTargetAtTime(0, now, 0.04);
      this.foleyFilter?.frequency.setTargetAtTime(16000, now, 0.06);
    }
  }

  public processEvents(events: SimEvent[], snapshot: SimSnapshot): void {
    if (events.length === 0) return;
    const px = snapshot.player.position.x;
    const py = snapshot.player.position.y + (snapshot.player.eyeHeightM ?? 1.65);
    const pz = snapshot.player.position.z;

    for (const ev of events) {
      if (ev.type === 'BLAST_WAVE_HIT') {
        // Real Kingery-Bulmash blast wave arrival: 35 kPa eardrum threshold drives ringing & low-pass muffle
        const shock = Math.min(1, ev.peakOverpressureKpa / 65);
        this.tinnitusLevel01 = Math.min(1, this.tinnitusLevel01 + shock * 0.92);
      } else if (ev.type === 'EXPLOSION') {
        const dist = Math.hypot(ev.pos.x - px, ev.pos.y - py, ev.pos.z - pz);
        const blastRadius = Math.max(18, ev.lethalRadiusM * 4.5);
        if (dist < blastRadius) {
          const shock = Math.pow(1 - dist / blastRadius, 1.4);
          this.tinnitusLevel01 = Math.min(1, this.tinnitusLevel01 + shock * 0.55);
        }
      } else if (ev.type === 'GUNSHOT' && !ev.suppressed) {
        const dist = Math.hypot(ev.pos.x - px, ev.pos.y - py, ev.pos.z - pz);
        if (dist < 4.5) this.tinnitusLevel01 = Math.min(0.65, this.tinnitusLevel01 + 0.045);
      }
    }
  }

  private playFootstep(surface: string, wetness01: number, isProne: boolean, speed01: number): void {
    if (!this.ctx || !this.foleyFilter || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const isHard = surface === 'range_pad' || surface === 'road';
    const isMud = surface === 'mud';
    const isWet = wetness01 > 0.35 && !isHard;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    if (isProne) {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(620, now);
      filter.Q.value = 1.6;
    } else if (isHard) {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1150 + (this.stepParity % 2) * 140, now);
      filter.Q.value = 2.2;
    } else if (isWet || isMud) {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isMud ? 560 : 780, now);
      filter.Q.value = 3;
    } else {
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(surface === 'rock' ? 1250 : 950, now);
    }

    const env = this.ctx.createGain();
    const peak = isProne ? 0.06 : 0.11 + speed01 * 0.11;
    const dur = isProne ? 0.16 : isHard ? 0.065 : isMud || isWet ? 0.19 : 0.11;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.foleyFilter);
    src.start(now, Math.random() * 0.8, dur + 0.02);

    if (!isProne) {
      const gearSrc = this.ctx.createBufferSource();
      gearSrc.buffer = this.noiseBuffer;
      const gearFilter = this.ctx.createBiquadFilter();
      gearFilter.type = 'bandpass';
      gearFilter.frequency.setValueAtTime(2400 + Math.random() * 400, now + 0.02);
      gearFilter.Q.value = 3.5;
      const gearEnv = this.ctx.createGain();
      gearEnv.gain.setValueAtTime(0.0001, now + 0.02);
      gearEnv.gain.exponentialRampToValueAtTime(0.028 * (0.4 + speed01 * 0.6), now + 0.032);
      gearEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      gearSrc.connect(gearFilter);
      gearFilter.connect(gearEnv);
      gearEnv.connect(this.foleyFilter);
      gearSrc.start(now + 0.02, Math.random() * 0.8, 0.08);
    }
    this.stepParity++;
  }

  private playBreath(exertion01: number, inhale: boolean): void {
    if (!this.ctx || !this.foleyFilter || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(inhale ? 480 : 360, now);
    filter.Q.value = 1.8;
    const dur = Math.max(0.28, 0.68 - exertion01 * 0.28);
    const peak = 0.012 + exertion01 * 0.032;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + dur * 0.42);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.foleyFilter);
    src.start(now, Math.random() * 0.5, dur + 0.02);
  }

  public update(snapshot: SimSnapshot, terrain: UWorldTerrainMath | null, dt: number): void {
    const clampedDt = Math.max(0.001, Math.min(0.05, dt));
    const { player, weather } = snapshot;
    this.tinnitusLevel01 = Math.max(0, this.tinnitusLevel01 - clampedDt * 0.18);

    if (this.ctx && this.ctx.state === 'running') {
      const now = this.ctx.currentTime;
      if (this.tinnitusGain) {
        const ringGain = Math.pow(this.tinnitusLevel01, 1.5) * 0.055;
        this.tinnitusGain.gain.setTargetAtTime(ringGain, now, 0.05);
      }
      if (this.foleyFilter) {
        const cutoff = 16000 - this.tinnitusLevel01 * 15100;
        this.foleyFilter.frequency.setTargetAtTime(Math.max(850, cutoff), now, 0.08);
      }
    }

    const px = player.position.x;
    const pz = player.position.z;
    let distMoved = 0;
    if (this.hasLastPos) distMoved = Math.hypot(px - this.lastX, pz - this.lastZ);
    else this.hasLastPos = true;
    this.lastX = px;
    this.lastZ = pz;

    const speedMs = distMoved / clampedDt;
    const speed01 = Math.max(0, Math.min(1, speedMs / 5.2));
    const isProne = (player.eyeHeightM ?? 1.65) < 0.78;
    const stepLengthM = isProne ? 0.65 : speedMs > 3.8 ? 1.45 : 1.15;
    if (speedMs > 0.25) {
      this.strideAccumM += distMoved;
      if (this.strideAccumM >= stepLengthM) {
        this.strideAccumM %= stepLengthM;
        this.playFootstep(terrain ? terrain.getSurface(px, pz) : 'grass', weather.wetness01, isProne, speed01);
      }
    } else {
      this.strideAccumM = stepLengthM * 0.75;
    }

    const exertion01 = Math.max(speed01, this.tinnitusLevel01 * 0.8);
    this.breathTimerS -= clampedDt;
    if (this.breathTimerS <= 0) {
      this.playBreath(exertion01, this.inhaleNext);
      this.inhaleNext = !this.inhaleNext;
      this.breathTimerS = Math.max(0.45, 1.75 - exertion01 * 1.05);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      try {
        this.tinnitusOsc?.stop();
      } catch {
        // Oscillator may already have stopped.
      }
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.foleyFilter = null;
    this.noiseBuffer = null;
    this.tinnitusOsc = null;
    this.tinnitusGain = null;
  }
}
