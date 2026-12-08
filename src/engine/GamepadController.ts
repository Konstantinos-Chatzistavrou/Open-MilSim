// ============================================================================
// LAYER 3A: GamepadController (Full Web Gamepad API Driver + Dual-Rumble)
// Supports Xbox Series/One, PlayStation DualSense/DualShock, Nintendo Switch
// Pro, Steam Deck, and generic XInput/DirectInput controllers via the W3C
// Gamepad API with radial deadzones, 3 tactical aim response curves, tap/hold
// stance detection, live telemetry, and dual-rumble haptics.
// ============================================================================

import {
  DEFAULT_USER_SETTINGS,
  type AimResponseCurve,
  type GamepadLayout,
  type UserSettings,
} from './UserSettings';

export type GamepadFamily = 'xbox' | 'playstation' | 'nintendo' | 'generic' | null;
export type GamepadSettings = UserSettings['gamepad'];

export interface StickSample {
  x: number;
  y: number;
  magnitude: number;
}

export interface GamepadTelemetry {
  connected: boolean;
  name: string | null;
  family: GamepadFamily;
  index: number | null;
  mapping: string;
  axes: number[];
  buttons: number[];
  leftStick: { x: number; y: number };
  rightStick: { x: number; y: number };
  triggers: { lt: number; rt: number };
  hasRumble: boolean;
}

export interface GamepadPollResult {
  hasActivity: boolean;
  moveX: number;
  moveZ: number;
  yawDeltaRad: number;
  pitchDeltaRad: number;
  sprint: boolean;
  ads: boolean;
  holdBreath: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  reloadPressed: boolean;
  cycleFireModePressed: boolean;
  cycleOpticPressed: boolean;
  zeroUpPressed: boolean;
  zeroDownPressed: boolean;
  stanceCrouchPressed: boolean;
  stancePronePressed: boolean;
  jumpPressed: boolean;
  lean: -1 | 0 | 1;
  cycleSlotPressed: boolean;
  inspectPressed: boolean;
  toggleDopePressed: boolean;
  toggleMenuPressed: boolean;
}

// Browser-safe extended Gamepad haptic actuator typings (Chrome/Edge/Safari/Firefox)
interface DualRumbleParams {
  startDelay?: number;
  duration: number;
  weakMagnitude: number;
  strongMagnitude: number;
}

interface ExtendedVibrationActuator {
  type?: string;
  playEffect?: (type: string, params: DualRumbleParams) => Promise<string> | void;
  reset?: () => Promise<string> | void;
}

interface LegacyHapticActuator {
  pulse?: (value: number, duration: number) => Promise<boolean> | boolean;
}

type ExtendedGamepad = Gamepad & {
  vibrationActuator?: ExtendedVibrationActuator | null;
  hapticActuators?: readonly LegacyHapticActuator[] | null;
};

// Standard W3C Gamepad button indices
const BTN_A_CROSS = 0;
const BTN_B_CIRCLE = 1;
const BTN_X_SQUARE = 2;
const BTN_Y_TRIANGLE = 3;
const BTN_LB_L1 = 4;
const BTN_RB_R1 = 5;
const BTN_LT_L2 = 6;
const BTN_RT_R2 = 7;
const BTN_SELECT_VIEW = 8;
const BTN_START_MENU = 9;
const BTN_L3 = 10;
const BTN_R3 = 11;
const BTN_DPAD_UP = 12;
const BTN_DPAD_DOWN = 13;
const BTN_DPAD_LEFT = 14;
const BTN_DPAD_RIGHT = 15;

const TRIGGER_PRESS_THRESHOLD = 0.25;
const TRIGGER_RELEASE_THRESHOLD = 0.18;
const PRONE_HOLD_SECONDS = 0.35;

/**
 * Identify controller family from Web Gamepad `id` string (VID/PID & labels).
 */
export function detectGamepadFamily(id: string | null | undefined): GamepadFamily {
  if (!id) return null;
  const lower = id.toLowerCase();

  // PlayStation DualSense / DualShock / Sony (USB VID 054c)
  if (
    lower.includes('dualsense') ||
    lower.includes('dualshock') ||
    lower.includes('playstation') ||
    lower.includes('sony') ||
    lower.includes('ps5') ||
    lower.includes('ps4') ||
    lower.includes('ps3') ||
    lower.includes('054c') ||
    lower.includes('wireless controller')
  ) {
    return 'playstation';
  }

  // Nintendo Switch Pro / Joy-Con (USB VID 057e)
  if (
    lower.includes('nintendo') ||
    lower.includes('switch') ||
    lower.includes('joy-con') ||
    lower.includes('joycon') ||
    lower.includes('pro controller') ||
    lower.includes('057e')
  ) {
    return 'nintendo';
  }

  // Xbox Series / One / 360 / XInput / Steam Deck (uses Xbox ABXY/LT/RT layout)
  if (
    lower.includes('xbox') ||
    lower.includes('x-box') ||
    lower.includes('xinput') ||
    lower.includes('microsoft') ||
    lower.includes('steam deck') ||
    lower.includes('valve') ||
    lower.includes('045e') ||
    lower.includes('28de') ||
    lower.includes('0e6f') ||
    lower.includes('24c6')
  ) {
    return 'xbox';
  }

  return 'generic';
}

/**
 * Radial deadzone with smooth rescaling `(mag - dz) / (1 - dz)`.
 */
export function applyRadialDeadzone(x: number, y: number, deadzone: number): StickSample {
  const safeX = Number.isFinite(x) ? x : 0;
  const safeY = Number.isFinite(y) ? y : 0;
  const dz = Math.max(0.01, Math.min(0.45, Number.isFinite(deadzone) ? deadzone : 0.11));

  const rawMag = Math.hypot(safeX, safeY);
  if (rawMag <= dz || rawMag === 0) {
    return { x: 0, y: 0, magnitude: 0 };
  }

  const clampedMag = Math.min(1, rawMag);
  const rescaled = Math.max(0, Math.min(1, (clampedMag - dz) / (1 - dz)));
  const invRaw = 1 / rawMag;
  return {
    x: safeX * invRaw * rescaled,
    y: safeY * invRaw * rescaled,
    magnitude: rescaled,
  };
}

/**
 * Aim response curve mapping rescaled stick magnitude [0..1] -> [0..1]:
 * - 'linear': 1:1 direct response
 * - 'exponential': mag^2.1 for ultra-fine long-range micro-aiming
 * - 'dynamic': smooth tactical S-curve (fine precision center + crisp fast outer rim)
 */
export function applyResponseCurve(magnitude: number, curve: AimResponseCurve): number {
  const m = Math.max(0, Math.min(1, Number.isFinite(magnitude) ? magnitude : 0));
  if (m === 0) return 0;
  if (m === 1) return 1;

  if (curve === 'linear') {
    return m;
  }
  if (curve === 'exponential') {
    return Math.pow(m, 2.1);
  }
  // 'dynamic': Arma / CoD tactical S-curve (fine precision center + crisp outer turn)
  const smoothS = m * m * (3 - 2 * m);
  const fineCore = Math.pow(m, 2.4);
  return 0.65 * smoothS + 0.35 * fineCore;
}

function createEmptyPollResult(): GamepadPollResult {
  return {
    hasActivity: false,
    moveX: 0,
    moveZ: 0,
    yawDeltaRad: 0,
    pitchDeltaRad: 0,
    sprint: false,
    ads: false,
    holdBreath: false,
    fireHeld: false,
    fireJustPressed: false,
    reloadPressed: false,
    cycleFireModePressed: false,
    cycleOpticPressed: false,
    zeroUpPressed: false,
    zeroDownPressed: false,
    stanceCrouchPressed: false,
    stancePronePressed: false,
    jumpPressed: false,
    lean: 0,
    cycleSlotPressed: false,
    inspectPressed: false,
    toggleDopePressed: false,
    toggleMenuPressed: false,
  };
}

function readAxis(gp: Gamepad, index: number): number {
  const val = gp.axes[index];
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.max(-1, Math.min(1, val));
}

function readButtonValue(gp: Gamepad, index: number): number {
  const btn = gp.buttons[index];
  if (!btn) return 0;
  if (typeof btn.value === 'number' && Number.isFinite(btn.value)) {
    return Math.max(0, Math.min(1, btn.value));
  }
  return btn.pressed ? 1 : 0;
}

function readButtonPressed(gp: Gamepad, index: number, threshold = 0.5): boolean {
  const btn = gp.buttons[index];
  if (!btn) return false;
  if (btn.pressed) return true;
  return typeof btn.value === 'number' && Number.isFinite(btn.value) && btn.value > threshold;
}

function safeGetGamepads(): (ExtendedGamepad | null)[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return [];
  }
  try {
    const raw = navigator.getGamepads();
    if (!raw) return [];
    const list: (ExtendedGamepad | null)[] = [];
    for (let i = 0; i < raw.length; i++) {
      list.push((raw[i] as ExtendedGamepad | null) ?? null);
    }
    return list;
  } catch {
    return [];
  }
}

export class GamepadController {
  private settings: GamepadSettings = { ...DEFAULT_USER_SETTINGS.gamepad };
  private preferredIndex: number | null = null;
  private attached = false;

  // Live telemetry fields (readable directly or via getTelemetry())
  public connected = false;
  public name: string | null = null;
  public family: GamepadFamily = null;
  public index: number | null = null;
  public mapping = '';
  public axes: number[] = [0, 0, 0, 0];
  public buttons: number[] = new Array(17).fill(0);

  private leftStickTelemetry = { x: 0, y: 0 };
  private rightStickTelemetry = { x: 0, y: 0 };
  private triggersTelemetry = { lt: 0, rt: 0 };
  private hasRumbleCapability = false;

  // Edge detection & hold state
  private prevButtons: boolean[] = new Array(20).fill(false);
  private fireHeldState = false;
  private adsHeldState = false;
  private sprintLatched = false;
  private stanceHeldTimeS = 0;
  private stanceProneFired = false;
  private prevStanceHeld = false;

  public attach(): void {
    if (this.attached || typeof window === 'undefined') return;
    this.attached = true;
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    this.refreshTelemetry();
  }

  public detach(): void {
    if (!this.attached || typeof window === 'undefined') return;
    this.attached = false;
    window.removeEventListener('gamepadconnected', this.handleGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    this.resetInputState();
  }

  public applySettings(settings: GamepadSettings): void {
    this.settings = { ...settings };
    if (!this.settings.enabled) {
      this.sprintLatched = false;
      this.fireHeldState = false;
      this.adsHeldState = false;
    }
  }

  public getSettings(): GamepadSettings {
    return { ...this.settings };
  }

  /**
   * Read hardware state for live SettingsModal telemetry without advancing
   * gameplay edge triggers or hold timers.
   */
  public refreshTelemetry(): GamepadTelemetry {
    const gp = this.selectActiveGamepad();
    this.syncTelemetryFromGamepad(gp);
    return this.getTelemetry();
  }

  public getTelemetry(): GamepadTelemetry {
    return {
      connected: this.connected,
      name: this.name,
      family: this.family,
      index: this.index,
      mapping: this.mapping,
      axes: [...this.axes],
      buttons: [...this.buttons],
      leftStick: { ...this.leftStickTelemetry },
      rightStick: { ...this.rightStickTelemetry },
      triggers: { ...this.triggersTelemetry },
      hasRumble: this.hasRumbleCapability,
    };
  }

  /**
   * Poll active gamepad for one simulation step (`dt` in seconds).
   * Always keeps telemetry & menu/DOPE UI triggers alive; gameplay actions are
   * gated by `gameplayEnabled && settings.enabled`.
   */
  public poll(
    dt: number,
    activeMagnification = 1.0,
    gameplayEnabled = true,
    externalAdsHeld = false,
  ): GamepadPollResult {
    const gp = this.selectActiveGamepad();
    this.syncTelemetryFromGamepad(gp);

    const out = createEmptyPollResult();
    if (!gp) {
      this.resetInputState();
      return out;
    }

    const safeDt = Math.max(0.001, Math.min(0.1, Number.isFinite(dt) ? dt : 1 / 60));

    // Read current digital button states (0..19)
    const currButtons: boolean[] = new Array(20).fill(false);
    const btnCount = Math.min(20, gp.buttons.length);
    for (let i = 0; i < btnCount; i++) {
      currButtons[i] = readButtonPressed(gp, i);
    }

    const justPressed = (idx: number): boolean => Boolean(currButtons[idx] && !this.prevButtons[idx]);

    // Check raw activity across sticks, triggers, and buttons for active-device switching
    const rawLx = readAxis(gp, 0);
    const rawLy = readAxis(gp, 1);
    const rawRx = readAxis(gp, 2);
    const rawRy = readAxis(gp, 3);
    const ls = applyRadialDeadzone(rawLx, rawLy, this.settings.deadzone);
    const rs = applyRadialDeadzone(rawRx, rawRy, this.settings.deadzone);
    const ltVal = readButtonValue(gp, BTN_LT_L2);
    const rtVal = readButtonValue(gp, BTN_RT_R2);

    const anyDigitalPressed = currButtons.some(Boolean);
    out.hasActivity =
      ls.magnitude > 0 ||
      rs.magnitude > 0 ||
      ltVal > TRIGGER_PRESS_THRESHOLD ||
      rtVal > TRIGGER_PRESS_THRESHOLD ||
      anyDigitalPressed;

    // UI navigation buttons work whenever gamepad is enabled (even while a menu/modal is open)
    if (this.settings.enabled) {
      out.toggleDopePressed = justPressed(BTN_SELECT_VIEW);
      out.toggleMenuPressed = justPressed(BTN_START_MENU);
    }

    if (!this.settings.enabled || !gameplayEnabled) {
      this.fireHeldState = false;
      this.adsHeldState = false;
      this.sprintLatched = false;
      this.stanceHeldTimeS = 0;
      this.stanceProneFired = false;
      this.prevStanceHeld = false;
      this.prevButtons = currButtons;
      return out;
    }

    // --- Triggers (Analog LT / RT with hysteresis around 0.25) ---
    const prevFire = this.fireHeldState;
    this.fireHeldState = this.fireHeldState
      ? rtVal > TRIGGER_RELEASE_THRESHOLD
      : rtVal > TRIGGER_PRESS_THRESHOLD;
    out.fireHeld = this.fireHeldState;
    out.fireJustPressed = this.fireHeldState && !prevFire;

    this.adsHeldState = this.adsHeldState
      ? ltVal > TRIGGER_RELEASE_THRESHOLD
      : ltVal > TRIGGER_PRESS_THRESHOLD;
    out.ads = this.adsHeldState;

    const effectiveAds = this.adsHeldState || externalAdsHeld;

    // --- Left Stick: Move X / Z ---
    out.moveX = ls.x;
    out.moveZ = -ls.y; // stick up (negative Y) = forward (+Z)

    // --- Right Stick: Aim Yaw / Pitch with Response Curve + ADS + Optic Scaling ---
    if (rs.magnitude > 0) {
      const curvedMag = applyResponseCurve(rs.magnitude, this.settings.responseCurve);
      const scaleRatio = curvedMag / rs.magnitude;
      const curvedX = rs.x * scaleRatio;
      const curvedY = rs.y * scaleRatio;

      const magScale = Math.max(1, activeMagnification * 0.72);
      const adsMult = effectiveAds ? this.settings.adsSensitivityMult : 1.0;
      const ySign = this.settings.invertY ? 1 : -1;

      out.yawDeltaRad = (-curvedX * this.settings.sensitivityX * adsMult * safeDt) / magScale;
      out.pitchDeltaRad = (curvedY * ySign * this.settings.sensitivityY * adsMult * safeDt) / magScale;
    }

    // --- Layout-aware Stance (Tap = Crouch, Hold >= 0.35s = Prone) ---
    const layout: GamepadLayout = this.settings.layout;
    const stanceBtnIndex = layout === 'tactical' ? BTN_R3 : BTN_B_CIRCLE;
    const altBreathBtnIndex = layout === 'tactical' ? BTN_B_CIRCLE : BTN_R3;
    const stanceHeld = currButtons[stanceBtnIndex];

    if (stanceHeld) {
      this.stanceHeldTimeS += safeDt;
      if (!this.stanceProneFired && this.stanceHeldTimeS >= PRONE_HOLD_SECONDS) {
        out.stancePronePressed = true;
        this.stanceProneFired = true;
      }
    } else if (this.prevStanceHeld) {
      if (!this.stanceProneFired) {
        out.stanceCrouchPressed = true;
      }
      this.stanceHeldTimeS = 0;
      this.stanceProneFired = false;
    }
    this.prevStanceHeld = stanceHeld;

    // --- L3: Sprint (hold or click-toggle while pushing forward) / Hold Breath ---
    const l3Held = currButtons[BTN_L3];
    const l3JustPressed = justPressed(BTN_L3);
    const altBreathHeld = currButtons[altBreathBtnIndex];

    if (l3JustPressed && out.moveZ > 0.35 && !effectiveAds) {
      this.sprintLatched = !this.sprintLatched;
    }
    if (out.moveZ <= 0.25 || effectiveAds || out.fireHeld) {
      this.sprintLatched = false;
    }

    out.sprint = (l3Held || this.sprintLatched) && !effectiveAds;
    out.holdBreath = l3Held || altBreathHeld;

    // --- Bumpers (LB / RB): Lean Left / Lean Right ---
    const lbHeld = currButtons[BTN_LB_L1];
    const rbHeld = currButtons[BTN_RB_R1];
    out.lean = rbHeld && !lbHeld ? 1 : lbHeld && !rbHeld ? -1 : 0;

    // --- Face Buttons & D-Pad ---
    out.jumpPressed = justPressed(BTN_A_CROSS);
    out.reloadPressed = justPressed(BTN_X_SQUARE);
    out.cycleSlotPressed = justPressed(BTN_Y_TRIANGLE);
    out.zeroUpPressed = justPressed(BTN_DPAD_UP);
    out.zeroDownPressed = justPressed(BTN_DPAD_DOWN);
    out.cycleFireModePressed = justPressed(BTN_DPAD_LEFT);
    out.cycleOpticPressed = justPressed(BTN_DPAD_RIGHT);

    this.prevButtons = currButtons;
    return out;
  }

  /**
   * Trigger dual-rumble haptic feedback safely across all browsers & controllers.
   */
  public triggerRumble(strongMag: number, weakMag: number, durationMs: number): void {
    if (!this.settings.enabled || !this.settings.vibration) return;
    const gp = this.selectActiveGamepad();
    if (!gp) return;

    const strong = Math.max(0, Math.min(1, Number.isFinite(strongMag) ? strongMag : 0));
    const weak = Math.max(0, Math.min(1, Number.isFinite(weakMag) ? weakMag : 0));
    const duration = Math.max(0, Math.min(5000, Math.round(Number.isFinite(durationMs) ? durationMs : 0)));
    if (duration <= 0 || (strong <= 0 && weak <= 0)) return;

    // Modern W3C Gamepad vibrationActuator (Chromium, Edge, Safari 16.4+, Steam Deck)
    const actuator = gp.vibrationActuator;
    if (actuator && typeof actuator.playEffect === 'function') {
      try {
        const res = actuator.playEffect('dual-rumble', {
          startDelay: 0,
          duration,
          strongMagnitude: strong,
          weakMagnitude: weak,
        });
        if (res && typeof (res as Promise<string>).catch === 'function') {
          (res as Promise<string>).catch(() => {
            // Ignore browser rejections when tab is backgrounded or effect unsupported
          });
        }
        return;
      } catch {
        // Fall through to legacy hapticActuators fallback
      }
    }

    // Legacy Firefox hapticActuators fallback
    const legacy = gp.hapticActuators?.[0];
    if (legacy && typeof legacy.pulse === 'function') {
      try {
        const res = legacy.pulse(Math.max(strong, weak), duration);
        if (res && typeof (res as Promise<boolean>).catch === 'function') {
          (res as Promise<boolean>).catch(() => {});
        }
      } catch {
        // Silently ignore unsupported haptic hardware
      }
    }
  }

  private selectActiveGamepad(): ExtendedGamepad | null {
    const pads = safeGetGamepads();
    if (pads.length === 0) return null;

    // Prefer tracked controller index if still connected
    if (this.preferredIndex !== null) {
      const preferred = pads[this.preferredIndex];
      if (preferred && preferred.connected) {
        return preferred;
      }
    }

    // Prefer first connected gamepad with standard mapping
    let fallback: ExtendedGamepad | null = null;
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      if (gp.mapping === 'standard') {
        this.preferredIndex = gp.index;
        return gp;
      }
      if (!fallback) fallback = gp;
    }

    this.preferredIndex = fallback ? fallback.index : null;
    return fallback;
  }

  private syncTelemetryFromGamepad(gp: ExtendedGamepad | null): void {
    if (!gp || !gp.connected) {
      this.connected = false;
      this.name = null;
      this.family = null;
      this.index = null;
      this.mapping = '';
      this.axes = [0, 0, 0, 0];
      this.buttons = new Array(17).fill(0);
      this.leftStickTelemetry = { x: 0, y: 0 };
      this.rightStickTelemetry = { x: 0, y: 0 };
      this.triggersTelemetry = { lt: 0, rt: 0 };
      this.hasRumbleCapability = false;
      return;
    }

    this.connected = true;
    this.name = gp.id?.trim() || 'Generic Gamepad';
    this.family = detectGamepadFamily(gp.id);
    this.index = gp.index;
    this.mapping = gp.mapping || 'unknown';

    const axisLen = Math.max(4, gp.axes.length);
    const nextAxes: number[] = new Array(axisLen);
    for (let i = 0; i < axisLen; i++) {
      nextAxes[i] = readAxis(gp, i);
    }
    this.axes = nextAxes;

    const btnLen = Math.max(17, gp.buttons.length);
    const nextButtons: number[] = new Array(btnLen);
    for (let i = 0; i < btnLen; i++) {
      nextButtons[i] = readButtonValue(gp, i);
    }
    this.buttons = nextButtons;

    const ls = applyRadialDeadzone(nextAxes[0] ?? 0, nextAxes[1] ?? 0, this.settings.deadzone);
    const rs = applyRadialDeadzone(nextAxes[2] ?? 0, nextAxes[3] ?? 0, this.settings.deadzone);
    this.leftStickTelemetry = { x: ls.x, y: ls.y };
    this.rightStickTelemetry = { x: rs.x, y: rs.y };
    this.triggersTelemetry = {
      lt: nextButtons[BTN_LT_L2] ?? 0,
      rt: nextButtons[BTN_RT_R2] ?? 0,
    };

    this.hasRumbleCapability = Boolean(
      (gp.vibrationActuator && typeof gp.vibrationActuator.playEffect === 'function') ||
        (gp.hapticActuators?.[0] && typeof gp.hapticActuators[0].pulse === 'function'),
    );
  }

  private resetInputState(): void {
    this.prevButtons.fill(false);
    this.fireHeldState = false;
    this.adsHeldState = false;
    this.sprintLatched = false;
    this.stanceHeldTimeS = 0;
    this.stanceProneFired = false;
    this.prevStanceHeld = false;
  }

  private handleGamepadConnected = (e: GamepadEvent): void => {
    const gp = e.gamepad as ExtendedGamepad | undefined;
    if (gp && gp.connected) {
      if (this.preferredIndex === null || gp.mapping === 'standard') {
        this.preferredIndex = gp.index;
      }
      this.syncTelemetryFromGamepad(gp);
    }
  };

  private handleGamepadDisconnected = (e: GamepadEvent): void => {
    if (this.preferredIndex === e.gamepad?.index) {
      this.preferredIndex = null;
      this.resetInputState();
    }
    this.refreshTelemetry();
  };
}
