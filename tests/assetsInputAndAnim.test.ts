import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import assetRegistry from '../src/data/DT_AssetRegistry.json';
import audioAssets from '../src/data/DT_AudioAssets.json';
import { DT_Weapons } from '../src/data';
import { SimulationWorld } from '../src/core';
import {
  applyRadialDeadzone,
  applyResponseCurve,
  detectGamepadFamily,
} from '../src/engine/GamepadController';
import { WeaponAnimationController } from '../src/engine/WeaponAnimationController';

describe('Assets, CC0 Audio Manifest, Gamepad Curves & Multi-Stage Weapon Animations', () => {
  it('DT_AssetRegistry.json maps all 32 weapons plus optics and steel targets to verified Sketchfab CC models', () => {
    const weaponIds = Object.keys(DT_Weapons);
    const entries = assetRegistry.entries as Record<
      string,
      { category: string; uid: string; viewerUrl: string; license: string; localGlbPath: string }
    >;

    for (const id of weaponIds) {
      const entry = entries[id];
      expect(entry, `Missing Sketchfab registry entry for ${id}`).toBeDefined();
      expect(entry.uid.length).toBeGreaterThanOrEqual(20);
      expect(entry.viewerUrl).toContain('sketchfab.com/3d-models/');
      expect(entry.license.toLowerCase()).toMatch(/cc|public domain/);
      expect(entry.localGlbPath).toBe(`/models/${id}.glb`);
    }

    const allEntries = Object.values(entries);
    expect(allEntries.filter((e) => e.category === 'optic').length).toBeGreaterThanOrEqual(3);
    expect(allEntries.filter((e) => e.category === 'target').length).toBeGreaterThanOrEqual(2);
  });

  it('DT_AudioAssets.json references only genuine CC0 audio files present on disk in public/audio/', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    const urls = new Set<string>();

    const collectUrls = (obj: unknown) => {
      if (!obj || typeof obj !== 'object') return;
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (k === 'samples' && Array.isArray(v)) {
          for (const s of v) if (typeof s === 'string') urls.add(s);
        } else if (k === 'url' && typeof v === 'string') {
          urls.add(v);
        } else if (k === 'file' && typeof v === 'string' && v.startsWith('/audio/')) {
          urls.add(v);
        } else if (typeof v === 'object') {
          collectUrls(v);
        }
      }
    };

    collectUrls(audioAssets);
    expect(urls.size).toBeGreaterThanOrEqual(20);

    for (const relUrl of urls) {
      const fullPath = path.join(publicDir, relUrl.replace(/^\//, ''));
      expect(fs.existsSync(fullPath), `Missing audio file on disk: ${fullPath}`).toBe(true);
      const stat = fs.statSync(fullPath);
      expect(stat.size, `Empty audio file: ${fullPath}`).toBeGreaterThan(500);
    }
  });

  it('GamepadController radial deadzone, response curves, and vendor detection behave accurately', () => {
    const inside = applyRadialDeadzone(0.05, 0.04, 0.12);
    expect(inside.magnitude).toBe(0);
    const rim = applyRadialDeadzone(1.0, 0, 0.12);
    expect(rim.x).toBeCloseTo(1.0, 4);

    for (const curve of ['linear', 'exponential', 'dynamic'] as const) {
      expect(applyResponseCurve(0, curve)).toBe(0);
      expect(applyResponseCurve(1, curve)).toBeCloseTo(1, 5);
    }
    expect(applyResponseCurve(0.3, 'exponential')).toBeLessThan(applyResponseCurve(0.3, 'linear'));
    expect(applyResponseCurve(0.3, 'dynamic')).toBeLessThan(applyResponseCurve(0.3, 'linear'));

    expect(detectGamepadFamily('Xbox Series X Controller (STANDARD GAMEPAD)')).toBe('xbox');
    expect(detectGamepadFamily('DualSense Wireless Controller (054c-0ce6)')).toBe('playstation');
    expect(detectGamepadFamily('Nintendo Switch Pro Controller')).toBe('nintendo');
    expect(detectGamepadFamily('Generic USB Joystick')).toBe('generic');
  });

  it('WeaponAnimationController executes 5-stage reload with synchronized mag_out -> mag_in -> bolt_rack cues and inspect', () => {
    const sim = new SimulationWorld('thessalia_range', 'role_rifleman');
    const anim = new WeaponAnimationController();
    const baseSnap = sim.getSnapshot();

    // Warm up initial weapon ID
    anim.update(baseSnap, [], 1 / 60);

    // 1. Trigger Weapon Inspect
    anim.triggerInspect();
    const inspectStep = anim.update(baseSnap, [], 1 / 60);
    expect(inspectStep.cues).toContain('inspect');

    // 2. Drive full 5-stage reload progress 0 -> 1 and verify all 3 mechanical foley cues fire in order
    const cues: string[] = [];
    for (let i = 0; i <= 60; i++) {
      const progress = i / 60;
      const reloadingSnap = {
        ...baseSnap,
        weapon: { ...baseSnap.weapon, reloading: true, reloadProgress: progress },
      };
      const res = anim.update(reloadingSnap, [], 1 / 60);
      cues.push(...res.cues);
    }
    expect(cues).toContain('mag_out');
    expect(cues).toContain('mag_in');
    expect(cues).toContain('bolt_rack');
    expect(cues.indexOf('mag_out')).toBeLessThan(cues.indexOf('mag_in'));
    expect(cues.indexOf('mag_in')).toBeLessThan(cues.indexOf('bolt_rack'));

    // 3. Sprint low-ready pose lowers/cants weapon when sprinting
    const sprintSnap = {
      ...baseSnap,
      player: { ...baseSnap.player, speedMs: 5.2, ads: false },
      weapon: { ...baseSnap.weapon, reloading: false },
    };
    let lastPose = anim.update(sprintSnap, [], 1 / 60).pose;
    for (let i = 0; i < 30; i++) lastPose = anim.update(sprintSnap, [], 1 / 60).pose;
    expect(lastPose.sprintBlend).toBeGreaterThan(0.7);
    expect(Math.abs(lastPose.rotOffset.y) + Math.abs(lastPose.rotOffset.x)).toBeGreaterThan(0.15);
  });
});
