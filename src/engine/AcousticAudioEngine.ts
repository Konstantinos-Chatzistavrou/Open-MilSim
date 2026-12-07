// ============================================================================
// LAYER 3A: AcousticAudioEngine (Procedural Web Audio Synthesizer)
// Caliber-profiled gunshots, suppressor baffle filtering, delayed AR500 steel
// pings, brass casing clinks, ricochets, blasts, and ATLS shock heartbeat.
// ============================================================================

import type { SimEvent } from '../core/types';

export class AcousticAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public masterVolume = 0.7;
  public muted = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 1.5);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  public processEvents(events: readonly SimEvent[]): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    for (const ev of events) {
      switch (ev.type) {
        case 'GUNSHOT':
          this.playGunshot(ev.audioProfile, ev.suppressed, ev.supersonic);
          break;
        case 'STEEL_PING':
          this.playSteelPing(ev.rangeM);
          break;
        case 'RICOCHET':
          this.playRicochet();
          break;
        case 'EXPLOSION':
          this.playExplosion();
          break;
        case 'DRY_FIRE':
          this.playMechanicalClick(950, 0.03);
          break;
        case 'RELOAD_START':
          this.playMechanicalClick(420, 0.06);
          break;
        case 'RELOAD_COMPLETE':
          this.playMechanicalClick(680, 0.08);
          break;
        case 'SHELL_EJECT':
          setTimeout(() => this.playBrassClink(), 280 + Math.random() * 140);
          break;
        case 'PLAYER_TRAUMA':
          this.playTraumaThud();
          break;
        default:
          break;
      }
    }
  }

  private playGunshot(profile: string, suppressed: boolean, supersonic: boolean): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const vol = this.masterVolume * (suppressed ? 0.35 : 0.85);

    // 1. Muzzle blast noise burst
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    const isHeavy =
      profile.includes('338') ||
      profile.includes('127') ||
      profile.includes('762') ||
      profile.includes('shotgun') ||
      profile.includes('launcher');
    const isPistol = profile.includes('pistol') || profile.includes('smg') || profile.includes('pdw');

    filter.type = suppressed ? 'bandpass' : 'lowpass';
    filter.frequency.setValueAtTime(
      suppressed ? 1100 : isHeavy ? 1400 : isPistol ? 2600 : 2100,
      now,
    );
    filter.frequency.exponentialRampToValueAtTime(suppressed ? 340 : 180, now + (isHeavy ? 0.34 : 0.2));

    const gain = ctx.createGain();
    const decay = suppressed ? 0.09 : isHeavy ? 0.38 : isPistol ? 0.16 : 0.24;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + decay);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + decay + 0.02);

    // 2. Low-frequency pressure punch
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const baseHz = isHeavy ? 95 : isPistol ? 165 : 125;
    osc.frequency.setValueAtTime(suppressed ? baseHz * 1.3 : baseHz, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.11);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(vol * (suppressed ? 0.25 : 0.7), now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(oscGain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);

    // 3. Supersonic crack transient if v > c_air
    if (supersonic && !suppressed) {
      const crack = ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2800, now);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(vol * 0.45, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      crack.connect(hp).connect(cg).connect(ctx.destination);
      crack.start(now);
      crack.stop(now + 0.05);
    }
  }

  private playSteelPing(rangeM: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const atten = Math.max(0.18, 1 - rangeM / 1100);
    const vol = this.masterVolume * 0.48 * atten;

    const freqs = [1480, 2340, 3490];
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f + (Math.random() - 0.5) * 45, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol / freqs.length, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.48);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);
    }
  }

  private playRicochet(): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(2200 + Math.random() * 800, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.24);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * 0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  private playExplosion(): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, now);
    lp.frequency.exponentialRampToValueAtTime(55, now + 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * 0.95, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    src.connect(lp).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + 1.15);
  }

  private playMechanicalClick(freqHz: number, durS: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freqHz, now);
    osc.frequency.exponentialRampToValueAtTime(freqHz * 0.4, now + durS);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * 0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + durS);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durS + 0.01);
  }

  private playBrassClink(): void {
    if (this.muted || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(4200 + Math.random() * 900, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * 0.05, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.055);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  private playTraumaThud(): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.masterVolume * 0.6, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
