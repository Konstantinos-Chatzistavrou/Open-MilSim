// ============================================================================
// LAYER 3A: InputController (Unified KBM + Gamepad + Mobile Multi-Touch)
// Consumes UserSettings dynamically, merges Keyboard/Mouse + GamepadController
// + Mobile Touch into deterministic SimInput snapshots, emits UI action pulses,
// tracks active input device, and dispatches Dual-Rumble & mobile haptics.
// ============================================================================

import type { SimEvent, SimInput } from '../core/types';
import {
  GamepadController,
  applyRadialDeadzone,
  applyResponseCurve,
  detectGamepadFamily,
  type GamepadFamily,
  type GamepadSettings,
  type GamepadTelemetry,
} from './GamepadController';
import {
  DEFAULT_KEYBINDS,
  DEFAULT_USER_SETTINGS,
  type KeybindMap,
  type UserSettings,
} from './UserSettings';

export {
  GamepadController,
  applyRadialDeadzone,
  applyResponseCurve,
  detectGamepadFamily,
  type GamepadFamily,
  type GamepadSettings,
  type GamepadTelemetry,
};

export type ActiveInputDevice = 'kbm' | 'gamepad' | 'touch';

export interface UiActionFlags {
  inspect: boolean;
  toggleMenu: boolean;
  toggleArmory: boolean;
  toggleDope: boolean;
  toggleUE58: boolean;
  resetTargets: boolean;
}

export interface InputDeviceStatus {
  activeDevice: ActiveInputDevice;
  gamepadConnected: boolean;
  gamepadName: string | null;
  gamepadFamily: GamepadFamily;
}

export type TriggerableAction =
  | 'reload'
  | 'fireMode'
  | 'optic'
  | 'zeroUp'
  | 'zeroDown'
  | 'jump'
  | 'interact'
  | 'crouch'
  | 'prone'
  | 'slot1'
  | 'slot2'
  | 'inspect';

function clampAxis(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export class InputController {
  public readonly gamepad = new GamepadController();

  private keys = new Set<string>();
  private keybinds: KeybindMap = { ...DEFAULT_KEYBINDS };
  private adsSensitivityMult = DEFAULT_USER_SETTINGS.controls.adsSensitivityMult;
  private invertY = DEFAULT_USER_SETTINGS.controls.invertY;
  private vibrationEnabled = DEFAULT_USER_SETTINGS.gamepad.vibration;

  private mouseFireHeld = false;
  private mouseAdsHeld = false;
  private mouseDragLooking = false;
  private lastDragClientX = 0;
  private lastDragClientY = 0;
  private pendingYawRad = 0;
  private pendingPitchRad = 0;
  private fireJustPressed = false;
  private reloadPressed = false;
  private cycleFireModePressed = false;
  private cycleOpticPressed = false;
  private zeroUpPressed = false;
  private zeroDownPressed = false;
  private stanceCrouchPressed = false;
  private stancePronePressed = false;
  private jumpPressed = false;
  private interactPressed = false;
  private switchSlot: 1 | 2 | null = null;

  // Auxiliary UI / animation action flags
  private uiInspect = false;
  private uiToggleMenu = false;
  private uiToggleArmory = false;
  private uiToggleDope = false;
  private uiToggleUE58 = false;
  private uiResetTargets = false;

  // Touch state
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchSprint = false;
  private touchFireHeld = false;
  private touchAds = false;
  private touchHoldBreath = false;
  private touchLean: -1 | 0 | 1 = 0;

  // Active device tracking
  private activeDevice: ActiveInputDevice = 'kbm';

  public baseSensitivity = DEFAULT_USER_SETTINGS.controls.mouseSensitivity;
  public activeMagnification = 1.0;
  public activeSlot: 1 | 2 = 1;
  public isPointerLocked = false;
  public enabled = true;

  private canvas: HTMLCanvasElement | null = null;
  private onPointerLockChangeCb?: (locked: boolean) => void;

  public constructor(initialSettings?: UserSettings) {
    if (initialSettings) {
      this.applySettings(initialSettings);
    }
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches &&
      !window.matchMedia('(pointer: fine)').matches
    ) {
      this.activeDevice = 'touch';
    }
  }

  public applySettings(settings: UserSettings): void {
    this.baseSensitivity = settings.controls.mouseSensitivity;
    this.adsSensitivityMult = settings.controls.adsSensitivityMult;
    this.invertY = settings.controls.invertY;
    this.keybinds = { ...DEFAULT_KEYBINDS, ...settings.controls.keybinds };
    this.vibrationEnabled = settings.gamepad.vibration;
    this.gamepad.applySettings(settings.gamepad);
  }

  public attach(canvas: HTMLCanvasElement, onPointerLockChange?: (locked: boolean) => void): void {
    this.canvas = canvas;
    this.onPointerLockChangeCb = onPointerLockChange;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('wheel', this.handleWheel, { passive: true });
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    this.gamepad.attach();
  }

  public detach(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    this.gamepad.detach();
    this.keys.clear();
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
  }

  public requestPointerLock(): void {
    if (!this.canvas || document.pointerLockElement === this.canvas) return;
    try {
      const maybePromise = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          // Ignore Chrome pointer-lock cooldown (SecurityError) or gesture restrictions (NotAllowedError)
        });
      }
    } catch {
      // Ignore synchronous pointer lock errors on unsupported browsers
    }
  }

  // Mobile Touch Hooks
  public setTouchMove(mx: number, mz: number, sprint = false): void {
    this.touchMoveX = clampAxis(mx);
    this.touchMoveZ = clampAxis(mz);
    this.touchSprint = sprint;
    if (Math.abs(mx) > 0.02 || Math.abs(mz) > 0.02 || sprint) {
      this.activeDevice = 'touch';
    }
  }

  public addTouchLook(dxPx: number, dyPx: number): void {
    const magScale = Math.max(1, Math.sqrt(this.activeMagnification));
    const adsMult = this.touchAds ? this.adsSensitivityMult : 1.0;
    const sens = (this.baseSensitivity * 1.4 * adsMult) / magScale;
    const ySign = this.invertY ? 1 : -1;
    this.pendingYawRad -= dxPx * sens;
    this.pendingPitchRad += dyPx * sens * ySign;
    if (Math.abs(dxPx) > 0.1 || Math.abs(dyPx) > 0.1) {
      this.activeDevice = 'touch';
    }
  }

  public setTouchFire(held: boolean): void {
    if (held && !this.touchFireHeld) this.fireJustPressed = true;
    this.touchFireHeld = held;
    if (held) this.activeDevice = 'touch';
  }

  public toggleTouchAds(): boolean {
    this.touchAds = !this.touchAds;
    this.activeDevice = 'touch';
    return this.touchAds;
  }

  public toggleTouchBreath(): boolean {
    this.touchHoldBreath = !this.touchHoldBreath;
    this.activeDevice = 'touch';
    return this.touchHoldBreath;
  }

  public triggerAction(action: TriggerableAction): void {
    if (action === 'reload') this.reloadPressed = true;
    else if (action === 'fireMode') this.cycleFireModePressed = true;
    else if (action === 'optic') this.cycleOpticPressed = true;
    else if (action === 'zeroUp') this.zeroUpPressed = true;
    else if (action === 'zeroDown') this.zeroDownPressed = true;
    else if (action === 'jump') this.jumpPressed = true;
    else if (action === 'interact') this.interactPressed = true;
    else if (action === 'crouch') this.stanceCrouchPressed = true;
    else if (action === 'prone') this.stancePronePressed = true;
    else if (action === 'slot1') {
      this.switchSlot = 1;
      this.activeSlot = 1;
    } else if (action === 'slot2') {
      this.switchSlot = 2;
      this.activeSlot = 2;
    } else if (action === 'inspect') {
      this.uiInspect = true;
    }
  }

  public setTouchLean(lean: -1 | 0 | 1): void {
    this.touchLean = lean;
    if (lean !== 0) this.activeDevice = 'touch';
  }

  public consumeInput(dt = 1 / 60): SimInput {
    const externalAds = this.mouseAdsHeld || this.touchAds;
    const gp = this.gamepad.poll(dt, this.activeMagnification, this.enabled, externalAds);

    if (gp.hasActivity) {
      this.activeDevice = 'gamepad';
    }

    // Always propagate gamepad menu/DOPE toggles even when gameplay input is paused
    if (gp.toggleMenuPressed) this.uiToggleMenu = true;
    if (gp.toggleDopePressed) this.uiToggleDope = true;

    if (!this.enabled) {
      this.clearOneShotGameplayFlags();
      return {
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
        interactPressed: false,
        lean: 0,
        switchSlot: null,
      };
    }

    if (gp.inspectPressed) this.uiInspect = true;

    const kb = this.keybinds;
    const kbX =
      (this.keys.has(kb.moveRight) || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has(kb.moveLeft) || this.keys.has('ArrowLeft') ? 1 : 0);
    const kbZ =
      (this.keys.has(kb.moveForward) || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has(kb.moveBackward) || this.keys.has('ArrowDown') ? 1 : 0);
    const kbLean: -1 | 0 | 1 = this.keys.has(kb.leanRight)
      ? 1
      : this.keys.has(kb.leanLeft)
        ? -1
        : 0;

    const shiftFallback =
      kb.sprintBreath === 'ShiftLeft' &&
      !this.isKeyBoundElsewhere('ShiftRight', 'sprintBreath') &&
      this.keys.has('ShiftRight');
    const kbSprintBreath = this.keys.has(kb.sprintBreath) || shiftFallback;

    let resolvedSwitchSlot: 1 | 2 | null = this.switchSlot;
    if (resolvedSwitchSlot !== null) {
      this.activeSlot = resolvedSwitchSlot;
    } else if (gp.cycleSlotPressed) {
      this.activeSlot = this.activeSlot === 1 ? 2 : 1;
      resolvedSwitchSlot = this.activeSlot;
    }

    const input: SimInput = {
      moveX: clampAxis(kbX + gp.moveX + this.touchMoveX),
      moveZ: clampAxis(kbZ + gp.moveZ + this.touchMoveZ),
      yawDeltaRad: this.pendingYawRad + gp.yawDeltaRad,
      pitchDeltaRad: this.pendingPitchRad + gp.pitchDeltaRad,
      sprint: kbSprintBreath || this.touchSprint || gp.sprint,
      ads: this.mouseAdsHeld || this.touchAds || gp.ads,
      holdBreath: kbSprintBreath || this.touchHoldBreath || gp.holdBreath,
      fireHeld: this.mouseFireHeld || this.touchFireHeld || gp.fireHeld,
      fireJustPressed: this.fireJustPressed || gp.fireJustPressed,
      reloadPressed: this.reloadPressed || gp.reloadPressed,
      cycleFireModePressed: this.cycleFireModePressed || gp.cycleFireModePressed,
      cycleOpticPressed: this.cycleOpticPressed || gp.cycleOpticPressed,
      zeroUpPressed: this.zeroUpPressed || gp.zeroUpPressed,
      zeroDownPressed: this.zeroDownPressed || gp.zeroDownPressed,
      stanceCrouchPressed: this.stanceCrouchPressed || gp.stanceCrouchPressed,
      stancePronePressed: this.stancePronePressed || gp.stancePronePressed,
      jumpPressed: this.jumpPressed || gp.jumpPressed,
      interactPressed: this.interactPressed,
      lean: kbLean !== 0 ? kbLean : gp.lean !== 0 ? gp.lean : this.touchLean,
      switchSlot: resolvedSwitchSlot,
    };

    this.clearOneShotGameplayFlags();
    return input;
  }

  public consumeUiActions(): UiActionFlags {
    const actions: UiActionFlags = {
      inspect: this.uiInspect,
      toggleMenu: this.uiToggleMenu,
      toggleArmory: this.uiToggleArmory,
      toggleDope: this.uiToggleDope,
      toggleUE58: this.uiToggleUE58,
      resetTargets: this.uiResetTargets,
    };
    this.uiInspect = false;
    this.uiToggleMenu = false;
    this.uiToggleArmory = false;
    this.uiToggleDope = false;
    this.uiToggleUE58 = false;
    this.uiResetTargets = false;
    return actions;
  }

  public triggerHapticsForEvents(events: readonly SimEvent[], recoilEnergyJ?: number): void {
    if (events.length === 0) return;

    let bestPriority = 0;
    let strong = 0;
    let weak = 0;
    let durationMs = 0;
    let mobilePattern: number | number[] = 0;

    const consider = (
      priority: number,
      s: number,
      w: number,
      durMs: number,
      vibe: number | number[],
    ): void => {
      if (priority > bestPriority || (priority === bestPriority && s + w > strong + weak)) {
        bestPriority = priority;
        strong = s;
        weak = w;
        durationMs = durMs;
        mobilePattern = vibe;
      }
    };

    for (const ev of events) {
      switch (ev.type) {
        case 'EXPLOSION':
          consider(100, 1.0, 0.85, 380, [90, 35, 110]);
          break;
        case 'PLAYER_TRAUMA':
          consider(
            90,
            ev.penetrated ? 0.95 : 0.7,
            0.65,
            ev.penetrated ? 260 : 170,
            ev.penetrated ? [65, 30, 65] : [45, 25, 35],
          );
          break;
        case 'GUNSHOT': {
          const energy = Math.max(1, Number.isFinite(recoilEnergyJ) ? recoilEnergyJ! : 14);
          const norm = Math.min(1, Math.pow(energy / 36, 0.6));
          const supStrong = ev.suppressed ? 0.88 : 1.0;
          const supWeak = ev.suppressed ? 0.78 : 1.0;
          const s = Math.min(1, (0.25 + norm * 0.75) * supStrong);
          const w = Math.min(1, (0.2 + norm * 0.65) * supWeak);
          const dur = Math.round(55 + norm * 75);
          const vibeMs = Math.round(18 + norm * 32);
          consider(80, s, w, dur, vibeMs);
          break;
        }
        case 'SUPERSONIC_CRACK':
          consider(50, 0.15, 0.55, 65, 18);
          break;
        case 'RELOAD_COMPLETE':
          consider(40, 0.28, 0.42, 75, [15, 25, 22]);
          break;
        case 'RELOAD_START':
          consider(30, 0.12, 0.25, 45, 12);
          break;
        case 'DRY_FIRE':
          consider(25, 0.0, 0.3, 30, 10);
          break;
        case 'STEEL_PING':
          consider(20, 0.08, 0.22, 50, 12);
          break;
        case 'MED_COMPLETE':
          consider(15, 0.15, 0.25, 80, [18, 25, 18]);
          break;
        default:
          break;
      }
    }

    if (bestPriority === 0) return;

    // Dual-rumble on connected gamepad (respects settings.gamepad.vibration)
    this.gamepad.triggerRumble(strong, weak, durationMs);

    // Mobile touch haptic pulse via Web Vibration API
    if (
      this.vibrationEnabled &&
      this.activeDevice === 'touch' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      try {
        navigator.vibrate(mobilePattern);
      } catch {
        // Ignore restricted vibration contexts
      }
    }
  }

  public getDeviceStatus(): InputDeviceStatus {
    if (!this.gamepad.connected) {
      this.gamepad.refreshTelemetry();
    }
    return {
      activeDevice: this.activeDevice,
      gamepadConnected: this.gamepad.connected,
      gamepadName: this.gamepad.name,
      gamepadFamily: this.gamepad.family,
    };
  }

  public getGamepadTelemetry(): GamepadTelemetry {
    return this.gamepad.refreshTelemetry();
  }

  private clearOneShotGameplayFlags(): void {
    this.pendingYawRad = 0;
    this.pendingPitchRad = 0;
    this.fireJustPressed = false;
    this.reloadPressed = false;
    this.cycleFireModePressed = false;
    this.cycleOpticPressed = false;
    this.zeroUpPressed = false;
    this.zeroDownPressed = false;
    this.stanceCrouchPressed = false;
    this.stancePronePressed = false;
    this.jumpPressed = false;
    this.interactPressed = false;
    this.switchSlot = null;
  }

  private isKeyBoundElsewhere(code: string, excludeKey: keyof KeybindMap): boolean {
    const entries = Object.entries(this.keybinds) as Array<[keyof KeybindMap, string]>;
    for (const [k, boundCode] of entries) {
      if (k !== excludeKey && boundCode === code) return true;
    }
    return false;
  }

  private handlePointerLockChange = (): void => {
    this.isPointerLocked = Boolean(this.canvas && document.pointerLockElement === this.canvas);
    if (!this.isPointerLocked) {
      this.mouseFireHeld = false;
      this.mouseAdsHeld = false;
    }
    this.onPointerLockChangeCb?.(this.isPointerLocked);
  };

  private handleWindowBlur = (): void => {
    this.keys.clear();
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (isEditableEventTarget(e.target)) return;
    if (e.metaKey) return;
    if (e.ctrlKey && e.code !== 'ControlLeft' && e.code !== 'ControlRight') return;

    const kb = this.keybinds;

    // Prevent browser scrolling / button click when Space, Tab, or Arrow keys are pressed during gameplay
    if (
      (e.code === kb.armory && kb.armory === 'Tab') ||
      (this.enabled &&
        ((e.code === kb.jump && kb.jump === 'Space') ||
          e.code === 'ArrowUp' ||
          e.code === 'ArrowDown' ||
          e.code === 'ArrowLeft' ||
          e.code === 'ArrowRight'))
    ) {
      e.preventDefault();
    }

    // Always track held movement keys even on repeat events (e.g. if held across menu close)
    if (this.enabled) {
      this.keys.add(e.code);
    }

    if (e.repeat) return;
    this.activeDevice = 'kbm';

    // UI toggles work even while modals/menus are open
    if (e.code === 'Escape') {
      this.uiToggleMenu = true;
      return;
    }
    if (e.code === kb.armory) {
      this.uiToggleArmory = true;
      return;
    }
    if (e.code === kb.dope) {
      this.uiToggleDope = true;
      return;
    }
    if (e.code === kb.ue58) {
      this.uiToggleUE58 = true;
      return;
    }

    if (!this.enabled) return;

    this.keys.add(e.code);

    if (e.code === kb.reload) {
      this.reloadPressed = true;
    } else if (e.code === kb.cycleFireMode) {
      this.cycleFireModePressed = true;
    } else if (e.code === kb.cycleOptic) {
      this.cycleOpticPressed = true;
    } else if (
      e.code === kb.zeroUp ||
      (e.code === 'PageUp' && kb.zeroUp === 'BracketRight' && !this.isKeyBoundElsewhere('PageUp', 'zeroUp'))
    ) {
      this.zeroUpPressed = true;
    } else if (
      e.code === kb.zeroDown ||
      (e.code === 'PageDown' && kb.zeroDown === 'BracketLeft' && !this.isKeyBoundElsewhere('PageDown', 'zeroDown'))
    ) {
      this.zeroDownPressed = true;
    } else if (e.code === kb.jump) {
      this.jumpPressed = true;
    } else if (e.code === kb.interact) {
      this.interactPressed = true;
    } else if (
      e.code === kb.crouch ||
      (e.code === 'ControlLeft' && kb.crouch === 'KeyC' && !this.isKeyBoundElsewhere('ControlLeft', 'crouch'))
    ) {
      this.stanceCrouchPressed = true;
    } else if (
      e.code === kb.prone ||
      (e.code === 'KeyX' && kb.prone === 'KeyZ' && !this.isKeyBoundElsewhere('KeyX', 'prone'))
    ) {
      this.stancePronePressed = true;
    } else if (e.code === kb.slot1) {
      this.switchSlot = 1;
      this.activeSlot = 1;
    } else if (e.code === kb.slot2) {
      this.switchSlot = 2;
      this.activeSlot = 2;
    } else if (e.code === kb.inspect) {
      this.uiInspect = true;
    } else if (e.code === kb.resetTargets) {
      this.uiResetTargets = true;
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.enabled) return;
    let dx = 0;
    let dy = 0;
    if (this.isPointerLocked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (this.mouseDragLooking) {
      dx = e.clientX - this.lastDragClientX;
      dy = e.clientY - this.lastDragClientY;
      this.lastDragClientX = e.clientX;
      this.lastDragClientY = e.clientY;
    } else {
      return;
    }
    if (Math.abs(dx) + Math.abs(dy) >= 2) {
      this.activeDevice = 'kbm';
    }
    const magScale = Math.max(1, this.activeMagnification * 0.72);
    const adsActive = this.mouseAdsHeld || this.touchAds;
    const adsMult = adsActive ? this.adsSensitivityMult : 1.0;
    const sens = (this.baseSensitivity * adsMult) / magScale;
    const ySign = this.invertY ? 1 : -1;
    this.pendingYawRad -= dx * sens;
    this.pendingPitchRad += dy * sens * ySign;
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.enabled) return;
    this.activeDevice = 'kbm';
    if (!this.isPointerLocked) {
      if (e.target === this.canvas) {
        this.mouseDragLooking = true;
        this.lastDragClientX = e.clientX;
        this.lastDragClientY = e.clientY;
        if (e.button === 2) {
          this.mouseAdsHeld = true;
        }
      }
      return;
    }
    if (e.button === 0) {
      this.mouseFireHeld = true;
      this.fireJustPressed = true;
    } else if (e.button === 2) {
      this.mouseAdsHeld = true;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    this.mouseDragLooking = false;
    if (e.button === 0) this.mouseFireHeld = false;
    else if (e.button === 2) this.mouseAdsHeld = false;
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this.enabled || !this.isPointerLocked) return;
    this.activeDevice = 'kbm';
    if (e.deltaY < 0) this.zeroUpPressed = true;
    else if (e.deltaY > 0) this.zeroDownPressed = true;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.isPointerLocked) e.preventDefault();
  };
}
