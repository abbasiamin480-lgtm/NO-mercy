export interface TouchControlCallbacks {
  onFirstTouch: () => void;
  onMove: (moveRight: number, moveForward: number, autoSprint: boolean) => void;
  onLookDelta: (dx: number, dy: number) => void;
  onFireChange: (held: boolean) => void;
  onAdsToggle: () => void;
  onJump: () => void;
  onCrouchToggle: () => boolean;
  onReload: () => void;
  onSwapWeapon: () => void;
  onThrowFrag: () => void;
  onThrowUtility: () => void;
  onToggleNvg: () => void;
  onInteractHold: (held: boolean) => void;
  onInteractTap: () => void;
  onPause: () => void;
}

export function isLikelyTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches
  );
}

export class TouchControls {
  private readonly rootEl: HTMLElement;
  private readonly leftZoneEl: HTMLElement;
  private readonly rightLookZoneEl: HTMLElement;
  private readonly joystickBaseEl: HTMLElement;
  private readonly joystickKnobEl: HTMLElement;
  private readonly joystickSprintBadgeEl: HTMLElement;

  private readonly fireBtn: HTMLElement;
  private readonly adsBtn: HTMLElement;
  private readonly jumpBtn: HTMLElement;
  private readonly crouchBtn: HTMLElement;
  private readonly reloadBtn: HTMLElement;
  private readonly swapBtn: HTMLElement;
  private readonly fragBtn: HTMLElement;
  private readonly fragBadgeEl: HTMLElement;
  private readonly utilBtn: HTMLElement;
  private readonly utilBadgeEl: HTMLElement;
  private readonly utilLabelEl: HTMLElement;
  private readonly nvgBtn: HTMLElement;
  private readonly interactBtn: HTMLElement;
  private readonly interactLabelEl: HTMLElement;
  private readonly pauseBtn: HTMLElement;

  private readonly callbacks: TouchControlCallbacks;

  private touchEnabled = isLikelyTouchDevice();
  private gameplayActive = false;
  private hasActionContext = false;

  private touchSensitivity = 1.0;
  private maxRadius = 54;

  // Floating joystick tracking
  private joyTouchId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;

  // Look drag tracking (right zone OR dragging while holding FIRE)
  private lookTouchId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;

  private fireTouchId: number | null = null;
  private fireLastX = 0;
  private fireLastY = 0;

  // Smoothed camera look accumulator
  private rawLookX = 0;
  private rawLookY = 0;
  private smoothLookX = 0;
  private smoothLookY = 0;

  constructor(callbacks: TouchControlCallbacks) {
    this.callbacks = callbacks;

    this.rootEl = this.req('touch-controls');
    this.leftZoneEl = this.req('touch-zone-left');
    this.rightLookZoneEl = this.req('touch-zone-right');
    this.joystickBaseEl = this.req('touch-joystick-base');
    this.joystickKnobEl = this.req('touch-joystick-knob');
    this.joystickSprintBadgeEl = this.req('touch-sprint-tag');

    this.fireBtn = this.req('tb-fire');
    this.adsBtn = this.req('tb-ads');
    this.jumpBtn = this.req('tb-jump');
    this.crouchBtn = this.req('tb-crouch');
    this.reloadBtn = this.req('tb-reload');
    this.swapBtn = this.req('tb-swap');
    this.fragBtn = this.req('tb-frag');
    this.fragBadgeEl = this.req('tb-frag-count');
    this.utilBtn = this.req('tb-util');
    this.utilBadgeEl = this.req('tb-util-count');
    this.utilLabelEl = this.req('tb-util-label');
    this.nvgBtn = this.req('tb-nvg');
    this.interactBtn = this.req('tb-interact');
    this.interactLabelEl = this.req('tb-interact-label');
    this.pauseBtn = this.req('tb-pause');

    this.bindEvents();
    this.syncVisibility();
  }

  private req(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing touch element #${id}`);
    return el;
  }

  public isTouchActive(): boolean {
    return this.touchEnabled;
  }

  public setSettings(sensitivity: number, opacity: number, scale: number): void {
    this.touchSensitivity = Math.max(0.25, Math.min(3.0, sensitivity));
    this.maxRadius = 54 * Math.max(0.75, Math.min(1.4, scale));
    this.rootEl.style.setProperty('--touch-opacity', String(Math.max(0.3, Math.min(1, opacity))));
    this.rootEl.style.setProperty('--touch-scale', String(Math.max(0.75, Math.min(1.35, scale))));
  }

  public setGameplayVisible(visible: boolean, spectating = false): void {
    this.gameplayActive = visible;
    this.rootEl.classList.toggle('spectate-only', spectating);
    if (!visible) {
      this.resetAllTouches();
    }
    this.syncVisibility();
  }

  public syncStates(states: {
    ads: boolean;
    crouching: boolean;
    nvg: boolean;
    fragCount: number;
    utilCount: number;
    utilLabel: string;
    actionLabel: string | null;
  }): void {
    this.adsBtn.classList.toggle('active', states.ads);
    this.crouchBtn.classList.toggle('active', states.crouching);
    this.nvgBtn.classList.toggle('active-green', states.nvg);
    this.fragBadgeEl.textContent = String(states.fragCount);
    this.utilBadgeEl.textContent = String(states.utilCount);
    this.utilLabelEl.textContent = states.utilLabel.slice(0, 5);
    this.fragBtn.classList.toggle('empty', states.fragCount <= 0);
    this.utilBtn.classList.toggle('empty', states.utilCount <= 0);

    if (states.actionLabel) {
      this.hasActionContext = true;
      this.interactBtn.classList.remove('hidden');
      this.interactLabelEl.textContent = states.actionLabel;
    } else if (this.hasActionContext) {
      this.hasActionContext = false;
      this.interactBtn.classList.add('hidden');
      this.interactBtn.classList.remove('active');
      this.callbacks.onInteractHold(false);
    }
  }

  private syncVisibility(): void {
    this.rootEl.classList.toggle('hidden', !(this.touchEnabled && this.gameplayActive));
  }

  public resetAllTouches(): void {
    this.joyTouchId = null;
    this.lookTouchId = null;
    this.fireTouchId = null;
    this.rawLookX = 0;
    this.rawLookY = 0;
    this.smoothLookX = 0;
    this.smoothLookY = 0;
    this.joystickBaseEl.classList.add('idle');
    this.joystickBaseEl.classList.remove('sprinting');
    this.joystickKnobEl.style.transform = 'translate(-50%, -50%)';
    this.joystickSprintBadgeEl.classList.add('hidden');
    this.fireBtn.classList.remove('pressed');
    this.interactBtn.classList.remove('active');
    this.callbacks.onMove(0, 0, false);
    this.callbacks.onFireChange(false);
    this.callbacks.onInteractHold(false);
  }

  public update(dt: number): void {
    if (!this.touchEnabled || !this.gameplayActive) return;

    // Exponential damping for responsive, jitter-free touch camera rotation
    const blend = Math.min(1, dt * 36);
    this.smoothLookX += (this.rawLookX - this.smoothLookX) * blend;
    this.smoothLookY += (this.rawLookY - this.smoothLookY) * blend;

    const emitX = this.rawLookX * 0.72 + this.smoothLookX * 0.28;
    const emitY = this.rawLookY * 0.72 + this.smoothLookY * 0.28;

    this.rawLookX = 0;
    this.rawLookY = 0;
    this.smoothLookX *= Math.max(0, 1 - blend);
    this.smoothLookY *= Math.max(0, 1 - blend);

    if (Math.abs(emitX) > 0.001 || Math.abs(emitY) > 0.001) {
      // Scale mobile pixel deltas into balanced camera yaw/pitch
      const gain = 2.05 * this.touchSensitivity;
      this.callbacks.onLookDelta(emitX * gain, emitY * gain);
    }
  }

  private bindEvents(): void {
    // Enable touch controls automatically on first real touch event
    window.addEventListener(
      'touchstart',
      () => {
        if (!this.touchEnabled) {
          this.touchEnabled = true;
          this.syncVisibility();
        }
        this.callbacks.onFirstTouch();
      },
      { passive: true }
    );

    // Floating Virtual Joystick (Left zone)
    this.leftZoneEl.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        e.preventDefault();
        if (this.joyTouchId !== null) return;
        const touch = e.changedTouches[0];
        if (!touch) return;
        this.joyTouchId = touch.identifier;
        this.joyOriginX = touch.clientX;
        this.joyOriginY = touch.clientY;
        this.joystickBaseEl.style.left = `${this.joyOriginX}px`;
        this.joystickBaseEl.style.top = `${this.joyOriginY}px`;
        this.joystickBaseEl.classList.remove('idle');
        this.updateJoystickKnob(touch.clientX, touch.clientY);
      },
      { passive: false }
    );

    this.leftZoneEl.addEventListener(
      'touchmove',
      (e: TouchEvent) => {
        e.preventDefault();
        if (this.joyTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.joyTouchId) {
            this.updateJoystickKnob(t.clientX, t.clientY);
            break;
          }
        }
      },
      { passive: false }
    );

    const endJoystick = (e: TouchEvent): void => {
      if (this.joyTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.joyTouchId) {
          this.joyTouchId = null;
          this.joystickBaseEl.classList.add('idle');
          this.joystickBaseEl.classList.remove('sprinting');
          this.joystickKnobEl.style.transform = 'translate(-50%, -50%)';
          this.joystickSprintBadgeEl.classList.add('hidden');
          this.callbacks.onMove(0, 0, false);
          break;
        }
      }
    };
    this.leftZoneEl.addEventListener('touchend', endJoystick, { passive: false });
    this.leftZoneEl.addEventListener('touchcancel', endJoystick, { passive: false });

    // Right Camera Look Zone
    this.rightLookZoneEl.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        e.preventDefault();
        if (this.lookTouchId !== null) return;
        const t = e.changedTouches[0];
        if (!t) return;
        this.lookTouchId = t.identifier;
        this.lookLastX = t.clientX;
        this.lookLastY = t.clientY;
      },
      { passive: false }
    );

    this.rightLookZoneEl.addEventListener(
      'touchmove',
      (e: TouchEvent) => {
        e.preventDefault();
        if (this.lookTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.lookTouchId) {
            const dx = t.clientX - this.lookLastX;
            const dy = t.clientY - this.lookLastY;
            this.lookLastX = t.clientX;
            this.lookLastY = t.clientY;
            this.rawLookX += dx;
            this.rawLookY += dy;
            break;
          }
        }
      },
      { passive: false }
    );

    const endLook = (e: TouchEvent): void => {
      if (this.lookTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.lookTouchId) {
          this.lookTouchId = null;
          break;
        }
      }
    };
    this.rightLookZoneEl.addEventListener('touchend', endLook, { passive: false });
    this.rightLookZoneEl.addEventListener('touchcancel', endLook, { passive: false });

    // Primary FIRE Button (supports dragging finger while holding FIRE to track moving targets!)
    this.fireBtn.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.fireTouchId !== null) return;
        const t = e.changedTouches[0];
        if (!t) return;
        this.fireTouchId = t.identifier;
        this.fireLastX = t.clientX;
        this.fireLastY = t.clientY;
        this.fireBtn.classList.add('pressed');
        this.callbacks.onFireChange(true);
      },
      { passive: false }
    );

    this.fireBtn.addEventListener(
      'touchmove',
      (e: TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.fireTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.fireTouchId) {
            const dx = t.clientX - this.fireLastX;
            const dy = t.clientY - this.fireLastY;
            this.fireLastX = t.clientX;
            this.fireLastY = t.clientY;
            this.rawLookX += dx;
            this.rawLookY += dy;
            break;
          }
        }
      },
      { passive: false }
    );

    const endFire = (e: TouchEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (this.fireTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.fireTouchId) {
          this.fireTouchId = null;
          this.fireBtn.classList.remove('pressed');
          this.callbacks.onFireChange(false);
          break;
        }
      }
    };
    this.fireBtn.addEventListener('touchend', endFire, { passive: false });
    this.fireBtn.addEventListener('touchcancel', endFire, { passive: false });

    // Simple Tap Buttons
    this.bindTap(this.adsBtn, () => this.callbacks.onAdsToggle());
    this.bindTap(this.jumpBtn, () => this.callbacks.onJump());
    this.bindTap(this.crouchBtn, () => {
      const crouched = this.callbacks.onCrouchToggle();
      this.crouchBtn.classList.toggle('active', crouched);
    });
    this.bindTap(this.reloadBtn, () => this.callbacks.onReload());
    this.bindTap(this.swapBtn, () => this.callbacks.onSwapWeapon());
    this.bindTap(this.fragBtn, () => this.callbacks.onThrowFrag());
    this.bindTap(this.utilBtn, () => this.callbacks.onThrowUtility());
    this.bindTap(this.nvgBtn, () => this.callbacks.onToggleNvg());
    this.bindTap(this.pauseBtn, () => this.callbacks.onPause());

    // Contextual Interact Button (Tap OR Hold)
    this.interactBtn.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();
        this.interactBtn.classList.add('active');
        this.callbacks.onInteractTap();
        this.callbacks.onInteractHold(true);
      },
      { passive: false }
    );
    const endInteract = (e: TouchEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      this.interactBtn.classList.remove('active');
      this.callbacks.onInteractHold(false);
    };
    this.interactBtn.addEventListener('touchend', endInteract, { passive: false });
    this.interactBtn.addEventListener('touchcancel', endInteract, { passive: false });
  }

  private bindTap(el: HTMLElement, fn: () => void): void {
    el.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.add('pressed');
        fn();
      },
      { passive: false }
    );
    const release = (e: TouchEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('pressed');
    };
    el.addEventListener('touchend', release, { passive: false });
    el.addEventListener('touchcancel', release, { passive: false });
  }

  private updateJoystickKnob(clientX: number, clientY: number): void {
    const dx = clientX - this.joyOriginX;
    const dy = clientY - this.joyOriginY;
    const dist = Math.hypot(dx, dy);
    const maxR = this.maxRadius;

    let clampedX = dx;
    let clampedY = dy;
    if (dist > maxR && dist > 0.001) {
      const k = maxR / dist;
      clampedX = dx * k;
      clampedY = dy * k;
    }

    this.joystickKnobEl.style.transform = `translate(calc(-50% + ${clampedX.toFixed(1)}px), calc(-50% + ${clampedY.toFixed(1)}px))`;

    const normMag = Math.min(1, dist / maxR);
    if (normMag < 0.12) {
      this.joystickBaseEl.classList.remove('sprinting');
      this.joystickSprintBadgeEl.classList.add('hidden');
      this.callbacks.onMove(0, 0, false);
      return;
    }

    const rescaled = (normMag - 0.12) / 0.88;
    const ux = (clampedX / Math.max(1, Math.min(dist, maxR))) * rescaled;
    const uy = (-clampedY / Math.max(1, Math.min(dist, maxR))) * rescaled;
    const autoSprint = normMag >= 0.8 && uy > 0.35;

    this.joystickBaseEl.classList.toggle('sprinting', autoSprint);
    this.joystickSprintBadgeEl.classList.toggle('hidden', !autoSprint);
    this.callbacks.onMove(ux, uy, autoSprint);
  }
}
