// ============================================================================
// LAYER 3A: UserSettings (Persisted Graphics, Audio, Keybinds, Gamepad, Touch)
// Shared contract between InputController, GamepadController, AudioEngine,
// ProvingGroundScene, StartMenuOverlay, SettingsModal, and MobileTouchControls.
// ============================================================================

import type { GraphicsQuality } from './WebGPURendererAdapter';

export type AimResponseCurve = 'linear' | 'exponential' | 'dynamic';
export type TouchVisibilityMode = 'auto' | 'on' | 'off';
export type GamepadLayout = 'tactical' | 'default';

export interface KeybindMap {
  moveForward: string;
  moveBackward: string;
  moveLeft: string;
  moveRight: string;
  jump: string;
  sprintBreath: string;
  reload: string;
  cycleFireMode: string;
  cycleOptic: string;
  zeroUp: string;
  zeroDown: string;
  crouch: string;
  prone: string;
  leanLeft: string;
  leanRight: string;
  interact: string;
  inspect: string;
  slot1: string;
  slot2: string;
  armory: string;
  dope: string;
  ue58: string;
  resetTargets: string;
}

export interface UserSettings {
  graphics: {
    quality: GraphicsQuality;
    fovDeg: number;
    weatherParticles: boolean;
    minimalHud: boolean;
    hudScale: number; // 0.8 .. 1.2
  };
  audio: {
    master: number; // 0 .. 1
    weapons: number;
    foley: number;
    weather: number;
    ui: number;
    muted: boolean;
  };
  controls: {
    mouseSensitivity: number; // 0.0006 .. 0.005
    adsSensitivityMult: number; // 0.3 .. 1.0
    invertY: boolean;
    keybinds: KeybindMap;
  };
  gamepad: {
    enabled: boolean;
    sensitivityX: number; // 0.8 .. 4.5 rad/s
    sensitivityY: number; // 0.6 .. 3.5 rad/s
    adsSensitivityMult: number;
    deadzone: number; // 0.04 .. 0.25
    responseCurve: AimResponseCurve;
    invertY: boolean;
    vibration: boolean;
    layout: GamepadLayout;
  };
  touch: {
    mode: TouchVisibilityMode;
    buttonScale: number; // 0.75 .. 1.3
    opacity: number; // 0.35 .. 1.0
    leftHanded: boolean;
  };
}

export const DEFAULT_KEYBINDS: KeybindMap = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  jump: 'Space',
  sprintBreath: 'ShiftLeft',
  reload: 'KeyR',
  cycleFireMode: 'KeyB',
  cycleOptic: 'KeyV',
  zeroUp: 'BracketRight',
  zeroDown: 'BracketLeft',
  crouch: 'KeyC',
  prone: 'KeyZ',
  leanLeft: 'KeyQ',
  leanRight: 'KeyE',
  interact: 'KeyF',
  inspect: 'KeyI',
  slot1: 'Digit1',
  slot2: 'Digit2',
  armory: 'Tab',
  dope: 'KeyK',
  ue58: 'KeyU',
  resetTargets: 'KeyT',
};

export const DEFAULT_USER_SETTINGS: UserSettings = {
  graphics: {
    quality: 'MEDIUM',
    fovDeg: 72,
    weatherParticles: true,
    minimalHud: false,
    hudScale: 1.0,
  },
  audio: {
    master: 0.75,
    weapons: 0.9,
    foley: 0.8,
    weather: 0.55,
    ui: 0.6,
    muted: false,
  },
  controls: {
    mouseSensitivity: 0.0021,
    adsSensitivityMult: 0.65,
    invertY: false,
    keybinds: { ...DEFAULT_KEYBINDS },
  },
  gamepad: {
    enabled: true,
    sensitivityX: 2.2,
    sensitivityY: 1.65,
    adsSensitivityMult: 0.55,
    deadzone: 0.11,
    responseCurve: 'dynamic',
    invertY: false,
    vibration: true,
    layout: 'tactical',
  },
  touch: {
    mode: 'auto',
    buttonScale: 1.0,
    opacity: 0.82,
    leftHanded: false,
  },
};

const STORAGE_KEY = 'open_milsim_settings_v1';

export function loadUserSettings(): UserSettings {
  if (typeof window === 'undefined') return structuredClone(DEFAULT_USER_SETTINGS);
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_USER_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return {
      graphics: { ...DEFAULT_USER_SETTINGS.graphics, ...(parsed.graphics ?? {}) },
      audio: { ...DEFAULT_USER_SETTINGS.audio, ...(parsed.audio ?? {}) },
      controls: {
        ...DEFAULT_USER_SETTINGS.controls,
        ...(parsed.controls ?? {}),
        keybinds: { ...DEFAULT_KEYBINDS, ...(parsed.controls?.keybinds ?? {}) },
      },
      gamepad: { ...DEFAULT_USER_SETTINGS.gamepad, ...(parsed.gamepad ?? {}) },
      touch: { ...DEFAULT_USER_SETTINGS.touch, ...(parsed.touch ?? {}) },
    };
  } catch {
    return structuredClone(DEFAULT_USER_SETTINGS);
  }
}

export function saveUserSettings(settings: UserSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatKeyCode(code: string): string {
  return code
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace('BracketLeft', '[')
    .replace('BracketRight', ']')
    .replace('ShiftLeft', 'L-SHIFT')
    .replace('ShiftRight', 'R-SHIFT')
    .replace('ControlLeft', 'L-CTRL')
    .replace('Space', 'SPACE');
}
