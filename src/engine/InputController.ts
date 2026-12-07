// ============================================================================
// LAYER 3A: InputController (Unified Desktop PointerLock + Mobile Multi-Touch)
// Produces clean SimInput snapshots for the fixed 60 Hz SimulationWorld.
// ============================================================================

import type { SimInput } from '../core/types';

export class InputController {
  private keys = new Set<string>();
  private mouseFireHeld = false;
  private mouseAdsHeld = false;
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
  private switchSlot: 1 | 2 | null = null;

  // Touch state
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchSprint = false;
  private touchFireHeld = false;
  private touchAds = false;
  private touchHoldBreath = false;
  private touchLean: -1 | 0 | 1 = 0;

  public baseSensitivity = 0.0021;
  public activeMagnification = 1.0;
  public isPointerLocked = false;
  public enabled = true;

  private canvas: HTMLCanvasElement | null = null;
  private onPointerLockChangeCb?: (locked: boolean) => void;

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
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  public detach(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    this.keys.clear();
  }

  public requestPointerLock(): void {
    if (this.canvas && document.pointerLockElement !== this.canvas) {
      this.canvas.requestPointerLock?.();
    }
  }

  // Mobile Touch Hooks
  public setTouchMove(mx: number, mz: number, sprint = false): void {
    this.touchMoveX = Math.max(-1, Math.min(1, mx));
    this.touchMoveZ = Math.max(-1, Math.min(1, mz));
    this.touchSprint = sprint;
  }

  public addTouchLook(dxPx: number, dyPx: number): void {
    const sens = (this.baseSensitivity * 1.4) / Math.max(1, Math.sqrt(this.activeMagnification));
    this.pendingYawRad -= dxPx * sens;
    this.pendingPitchRad -= dyPx * sens;
  }

  public setTouchFire(held: boolean): void {
    if (held && !this.touchFireHeld) this.fireJustPressed = true;
    this.touchFireHeld = held;
  }

  public toggleTouchAds(): boolean {
    this.touchAds = !this.touchAds;
    return this.touchAds;
  }

  public toggleTouchBreath(): boolean {
    this.touchHoldBreath = !this.touchHoldBreath;
    return this.touchHoldBreath;
  }

  public triggerAction(
    action: 'reload' | 'fireMode' | 'optic' | 'zeroUp' | 'zeroDown' | 'crouch' | 'prone' | 'slot1' | 'slot2',
  ): void {
    if (action === 'reload') this.reloadPressed = true;
    else if (action === 'fireMode') this.cycleFireModePressed = true;
    else if (action === 'optic') this.cycleOpticPressed = true;
    else if (action === 'zeroUp') this.zeroUpPressed = true;
    else if (action === 'zeroDown') this.zeroDownPressed = true;
    else if (action === 'crouch') this.stanceCrouchPressed = true;
    else if (action === 'prone') this.stancePronePressed = true;
    else if (action === 'slot1') this.switchSlot = 1;
    else if (action === 'slot2') this.switchSlot = 2;
  }

  public setTouchLean(lean: -1 | 0 | 1): void {
    this.touchLean = lean;
  }

  public consumeInput(): SimInput {
    if (!this.enabled) {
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
      this.switchSlot = null;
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
        lean: 0,
        switchSlot: null,
      };
    }

    const kbX = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const kbZ = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const kbLean: -1 | 0 | 1 = this.keys.has('KeyE') ? 1 : this.keys.has('KeyQ') ? -1 : 0;

    const input: SimInput = {
      moveX: kbX !== 0 ? kbX : this.touchMoveX,
      moveZ: kbZ !== 0 ? kbZ : this.touchMoveZ,
      yawDeltaRad: this.pendingYawRad,
      pitchDeltaRad: this.pendingPitchRad,
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint,
      ads: this.mouseAdsHeld || this.touchAds,
      holdBreath: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchHoldBreath,
      fireHeld: this.mouseFireHeld || this.touchFireHeld,
      fireJustPressed: this.fireJustPressed,
      reloadPressed: this.reloadPressed,
      cycleFireModePressed: this.cycleFireModePressed,
      cycleOpticPressed: this.cycleOpticPressed,
      zeroUpPressed: this.zeroUpPressed,
      zeroDownPressed: this.zeroDownPressed,
      stanceCrouchPressed: this.stanceCrouchPressed,
      stancePronePressed: this.stancePronePressed,
      lean: kbLean !== 0 ? kbLean : this.touchLean,
      switchSlot: this.switchSlot,
    };

    // Clear one-shot deltas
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
    this.switchSlot = null;

    return input;
  }

  private handlePointerLockChange = (): void => {
    this.isPointerLocked = Boolean(this.canvas && document.pointerLockElement === this.canvas);
    if (!this.isPointerLocked) {
      this.mouseFireHeld = false;
      this.mouseAdsHeld = false;
    }
    this.onPointerLockChangeCb?.(this.isPointerLocked);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return;
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'KeyR') this.reloadPressed = true;
    else if (e.code === 'KeyB') this.cycleFireModePressed = true;
    else if (e.code === 'KeyV') this.cycleOpticPressed = true;
    else if (e.code === 'PageUp' || e.code === 'BracketRight') this.zeroUpPressed = true;
    else if (e.code === 'PageDown' || e.code === 'BracketLeft') this.zeroDownPressed = true;
    else if (e.code === 'KeyC') this.stanceCrouchPressed = true;
    else if (e.code === 'KeyZ') this.stancePronePressed = true;
    else if (e.code === 'Digit1') this.switchSlot = 1;
    else if (e.code === 'Digit2') this.switchSlot = 2;
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.enabled || !this.isPointerLocked) return;
    const magScale = Math.max(1, this.activeMagnification * 0.72);
    const sens = this.baseSensitivity / magScale;
    this.pendingYawRad -= e.movementX * sens;
    this.pendingPitchRad -= e.movementY * sens;
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.enabled || !this.isPointerLocked) return;
    if (e.button === 0) {
      this.mouseFireHeld = true;
      this.fireJustPressed = true;
    } else if (e.button === 2) {
      this.mouseAdsHeld = true;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseFireHeld = false;
    else if (e.button === 2) this.mouseAdsHeld = false;
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this.enabled || !this.isPointerLocked) return;
    if (e.deltaY < 0) this.zeroUpPressed = true;
    else if (e.deltaY > 0) this.zeroDownPressed = true;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.isPointerLocked) e.preventDefault();
  };
}
