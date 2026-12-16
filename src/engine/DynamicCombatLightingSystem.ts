// ============================================================================
// LAYER 3A: DynamicCombatLightingSystem (Phase 19 — Muzzle & Blast Point Lights)
// Standalone, zero-allocation transient PointLight pool for ProvingGroundScene.
// Physically illuminates nearby terrain, cover, weapon surfaces, and smoke on
// GUNSHOT, EXPLOSION, STEEL_PING, and RICOCHET events.
// ============================================================================

import type { SimEvent, Vec3 } from '../core/types';
import type { GraphicsQuality } from './WebGPURendererAdapter';

interface PooledFlashLight {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  light: any;
  active: boolean;
  age: number;
  maxAge: number;
  peakIntensity: number;
  flicker: boolean;
}

export class DynamicCombatLightingSystem {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private scene: any;
  private pool: PooledFlashLight[] = [];
  private cursor = 0;
  private quality: GraphicsQuality = 'MEDIUM';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any, scene: any, quality: GraphicsQuality = 'MEDIUM') {
    this.THREE = THREE;
    this.scene = scene;
    this.quality = quality;
    this.rebuildPool(quality);
  }

  public rebuildPool(quality: GraphicsQuality): void {
    this.dispose();
    this.quality = quality;
    const count = quality === 'HIGH' ? 4 : quality === 'MEDIUM' ? 2 : 0;
    if (count === 0) return;

    for (let i = 0; i < count; i++) {
      const light = new this.THREE.PointLight(0xffb454, 0, 18, 2);
      light.castShadow = false;
      light.visible = false;
      this.scene.add(light);
      this.pool.push({ light, active: false, age: 0, maxAge: 0.06, peakIntensity: 0, flicker: false });
    }
    this.cursor = 0;
  }

  public setQuality(quality: GraphicsQuality): void {
    if (quality !== this.quality) this.rebuildPool(quality);
  }

  public reattachToScene(): void {
    for (const slot of this.pool) {
      if (slot.light && slot.light.parent !== this.scene) this.scene.add(slot.light);
    }
  }

  private triggerFlash(
    pos: Vec3,
    colorHex: number,
    peakIntensity: number,
    distance: number,
    maxAge: number,
    flicker = false,
  ): void {
    if (this.pool.length === 0) return;
    let slot: PooledFlashLight | undefined;
    for (let i = 0; i < this.pool.length; i++) {
      if (!this.pool[i].active) { slot = this.pool[i]; break; }
    }
    if (!slot) {
      slot = this.pool[this.cursor];
      this.cursor = (this.cursor + 1) % this.pool.length;
    }

    slot.active = true;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.peakIntensity = peakIntensity;
    slot.flicker = flicker;
    slot.light.position.set(pos.x, pos.y, pos.z);
    slot.light.color.setHex(colorHex);
    slot.light.distance = distance;
    slot.light.intensity = peakIntensity;
    slot.light.visible = true;
  }

  public processEvents(events: readonly SimEvent[]): void {
    if (this.pool.length === 0) return;
    for (const ev of events) {
      if (ev.type === 'GUNSHOT') {
        if (ev.suppressed) this.triggerFlash(ev.pos, 0xffc878, 3.2, 5.5, 0.038);
        else this.triggerFlash(ev.pos, 0xffb347, 18, 16, 0.058, true);
      } else if (ev.type === 'EXPLOSION') {
        const radius = Math.max(22, Math.min(55, ev.lethalRadiusM * 3.8));
        this.triggerFlash({ x: ev.pos.x, y: ev.pos.y + 0.85, z: ev.pos.z }, 0xff8c2b, 65, radius, 0.62, true);
      } else if (ev.type === 'STEEL_PING' || ev.type === 'RICOCHET') {
        this.triggerFlash(ev.pos, 0xffe099, 4.5, 6, 0.035);
      } else if (ev.type === 'BARRIER_IMPACT' && (ev.material === 'mild_steel' || ev.outcome === 'ricochet')) {
        this.triggerFlash(ev.pos, 0xffd166, 5.2, 6.5, 0.042);
      }
    }
  }

  public update(dt: number): void {
    for (const slot of this.pool) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= slot.maxAge) {
        slot.active = false;
        slot.light.intensity = 0;
        slot.light.visible = false;
        continue;
      }
      const t = slot.age / slot.maxAge;
      const decay = (1 - t) * (1 - t);
      const jitter = slot.flicker ? 0.85 + Math.random() * 0.3 : 1;
      slot.light.intensity = slot.peakIntensity * decay * jitter;
    }
  }

  public dispose(): void {
    for (const slot of this.pool) {
      if (slot.light) this.scene.remove(slot.light);
    }
    this.pool = [];
    this.cursor = 0;
  }
}
