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

  // Per-pointer tracking keyed strictly by PointerEvent.pointerId (true multi-touch)
  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;

  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;

  private firePointerId: number | null = null;
  private fireLastX = 0;
  private fireLastY = 0;

  private interactPointerId: number | null = null;
  private readonly buttonPointers = new Map<HTMLElement, number>();

  // Smoothed camera look accumulator
  private rawLookX = 0;
  private rawLookY = 0;
  private smoothLookX = 0;
  private smoothLookY = 0;

  // Cached state strings/counts so DOM isn't mutated every frame unnecessarily
  private lastAds = false;
  private lastCrouching = false;
  private lastNvg = false;
  private lastFragCount = -1;
  private lastUtilCount = -1;
  private lastUtilLabel = '';
  private lastActionLabel: string | null = null;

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
    if (states.ads !== this.lastAds) {
      this.lastAds = states.ads;
      this.adsBtn.classList.toggle('active', states.ads);
    }
    if (states.crouching !== this.lastCrouching) {
      this.lastCrouching = states.crouching;
      this.crouchBtn.classList.toggle('active', states.crouching);
    }
    if (states.nvg !== this.lastNvg) {
      this.lastNvg = states.nvg;
      this.nvgBtn.classList.toggle('active-green', states.nvg);
    }
    if (states.fragCount !== this.lastFragCount) {
      this.lastFragCount = states.fragCount;
      this.fragBadgeEl.textContent = String(states.fragCount);
      this.fragBtn.classList.toggle('empty', states.fragCount <= 0);
    }
    if (states.utilCount !== this.lastUtilCount) {
      this.lastUtilCount = states.utilCount;
      this.utilBadgeEl.textContent = String(states.utilCount);
      this.utilBtn.classList.toggle('empty', states.utilCount <= 0);
    }
    if (states.utilLabel !== this.lastUtilLabel) {
      this.lastUtilLabel = states.utilLabel;
      this.utilLabelEl.textContent = states.utilLabel.slice(0, 5);
    }
    if (states.actionLabel !== this.lastActionLabel) {
      this.lastActionLabel = states.actionLabel;
      if (states.actionLabel) {
        this.hasActionContext = true;
        this.interactBtn.classList.remove('hidden');
        this.interactLabelEl.textContent = states.actionLabel;
      } else if (this.hasActionContext) {
        this.hasActionContext = false;
        this.interactPointerId = null;
        this.interactBtn.classList.add('hidden');
        this.interactBtn.classList.remove('active');
        this.callbacks.onInteractHold(false);
      }
    }
  }

  private syncVisibility(): void {
    this.rootEl.classList.toggle('hidden', !(this.touchEnabled && this.gameplayActive));
  }

  public resetAllTouches(): void {
    this.joyPointerId = null;
    this.lookPointerId = null;
    this.firePointerId = null;
    this.interactPointerId = null;
    for (const btn of this.buttonPointers.keys()) {
      btn.classList.remove('pressed');
    }
    this.buttonPointers.clear();

    this.rawLookX = 0;
    this.rawLookY = 0;
    this.smoothLookX = 0;
    this.smoothLookY = 0;

    this.joystickBaseEl.classList.add('idle');
    this.joystickBaseEl.classList.remove('sprinting');
    this.joystickBaseEl.style.left = '';
    this.joystickBaseEl.style.top = '';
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

    // Responsive exponential damping for jitter-free mobile camera look
    const blend = Math.min(1, dt * 38);
    this.smoothLookX += (this.rawLookX - this.smoothLookX) * blend;
    this.smoothLookY += (this.rawLookY - this.smoothLookY) * blend;

    const emitX = this.rawLookX * 0.76 + this.smoothLookX * 0.24;
    const emitY = this.rawLookY * 0.76 + this.smoothLookY * 0.24;

    this.rawLookX = 0;
    this.rawLookY = 0;
    this.smoothLookX *= Math.max(0, 1 - blend);
    this.smoothLookY *= Math.max(0, 1 - blend);

    if (Math.abs(emitX) > 0.001 || Math.abs(emitY) > 0.001) {
      // Precision-to-flick sensitivity curve: accurate micro-aim, snappy turns
      const mag = Math.hypot(emitX, emitY);
      const accel = 1 + Math.min(0.6, mag * 0.024);
      const gain = 2.0 * this.touchSensitivity * accel;
      this.callbacks.onLookDelta(emitX * gain, emitY * gain);
    }
  }

  private tryCapture(el: HTMLElement, pointerId: number): void {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Ignore if pointer already released or synthetic
    }
  }

  private isTouchLike(e: PointerEvent): boolean {
    return e.pointerType !== 'mouse';
  }

  private bindEvents(): void {
    // Enable touch controls automatically on first real touch/pen event
    window.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (e.pointerType === 'touch' || e.pointerType === 'pen') {
          if (!this.touchEnabled) {
            this.touchEnabled = true;
            this.syncVisibility();
          }
          this.callbacks.onFirstTouch();
        }
      },
      { passive: true, capture: true }
    );

    // Clear all active pointers cleanly on resize / orientation / window blur
    window.addEventListener('resize', () => this.resetAllTouches());
    window.addEventListener('orientationchange', () => this.resetAllTouches());
    window.addEventListener('blur', () => this.resetAllTouches());

    // ---------------- LEFT FLOATING JOYSTICK ----------------
    this.leftZoneEl.addEventListener('pointerdown', (e: PointerEvent) => {
      if (!this.isTouchLike(e) || !this.gameplayActive) return;
      e.preventDefault();
      if (this.joyPointerId !== null) return;
      this.joyPointerId = e.pointerId;
      this.tryCapture(this.leftZoneEl, e.pointerId);

      // Clamp origin slightly inward so floating ring never clips off screen edges
      const pad = Math.min(this.maxRadius * 0.65, 36);
      this.joyOriginX = Math.max(pad, Math.min(window.innerWidth * 0.45, e.clientX));
      this.joyOriginY = Math.max(pad, Math.min(window.innerHeight - pad, e.clientY));
      this.joystickBaseEl.style.left = `${this.joyOriginX}px`;
      this.joystickBaseEl.style.top = `${this.joyOriginY}px`;
      this.joystickBaseEl.classList.remove('idle');
      this.updateJoystickKnob(e.clientX, e.clientY);
    });

    this.leftZoneEl.addEventListener('pointermove', (e: PointerEvent) => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      this.updateJoystickKnob(e.clientX, e.clientY);
    });

    const endJoystick = (e: PointerEvent): void => {
      if (e.pointerId !== this.joyPointerId) return;
      this.joyPointerId = null;
      this.joystickBaseEl.classList.add('idle');
      this.joystickBaseEl.classList.remove('sprinting');
      this.joystickBaseEl.style.left = '';
      this.joystickBaseEl.style.top = '';
      this.joystickKnobEl.style.transform = 'translate(-50%, -50%)';
      this.joystickSprintBadgeEl.classList.add('hidden');
      this.callbacks.onMove(0, 0, false);
    };
    this.leftZoneEl.addEventListener('pointerup', endJoystick);
    this.leftZoneEl.addEventListener('pointercancel', endJoystick);
    this.leftZoneEl.addEventListener('lostpointercapture', endJoystick);

    // ---------------- RIGHT CAMERA LOOK ZONE ----------------
    this.rightLookZoneEl.addEventListener('pointerdown', (e: PointerEvent) => {
      if (!this.isTouchLike(e) || !this.gameplayActive) return;
      e.preventDefault();
      if (this.lookPointerId !== null) return;
      this.lookPointerId = e.pointerId;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      this.tryCapture(this.rightLookZoneEl, e.pointerId);
    });

    this.rightLookZoneEl.addEventListener('pointermove', (e: PointerEvent) => {
      if (e.pointerId !== this.lookPointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.lookLastX;
      const dy = e.clientY - this.lookLastY;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      this.rawLookX += dx;
      this.rawLookY += dy;
    });

    const endLook = (e: PointerEvent): void => {
      if (e.pointerId !== this.lookPointerId) return;
      this.lookPointerId = null;
    };
    this.rightLookZoneEl.addEventListener('pointerup', endLook);
    this.rightLookZoneEl.addEventListener('pointercancel', endLook);
    this.rightLookZoneEl.addEventListener('lostpointercapture', endLook);

    // ---------------- PRIMARY FIRE BUTTON (WITH DRAG-TO-AIM) ----------------
    this.fireBtn.addEventListener('pointerdown', (e: PointerEvent) => {
      if (!this.isTouchLike(e) || !this.gameplayActive) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.firePointerId !== null) return;
      this.firePointerId = e.pointerId;
      this.fireLastX = e.clientX;
      this.fireLastY = e.clientY;
      this.tryCapture(this.fireBtn, e.pointerId);
      this.fireBtn.classList.add('pressed');
      this.callbacks.onFireChange(true);
    });

    this.fireBtn.addEventListener('pointermove', (e: PointerEvent) => {
      if (e.pointerId !== this.firePointerId) return;
      e.preventDefault();
      e.stopPropagation();
      const dx = e.clientX - this.fireLastX;
      const dy = e.clientY - this.fireLastY;
      this.fireLastX = e.clientX;
      this.fireLastY = e.clientY;
      this.rawLookX += dx;
      this.rawLookY += dy;
    });

    const endFire = (e: PointerEvent): void => {
      if (e.pointerId !== this.firePointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this.firePointerId = null;
      this.fireBtn.classList.remove('pressed');
      this.callbacks.onFireChange(false);
    };
    this.fireBtn.addEventListener('pointerup', endFire);
    this.fireBtn.addEventListener('pointercancel', endFire);
    this.fireBtn.addEventListener('lostpointercapture', endFire);

    // ---------------- TACTICAL ACTION BUTTONS ----------------
    this.bindTap(this.adsBtn, () => this.callbacks.onAdsToggle());
    this.bindTap(this.jumpBtn, () => this.callbacks.onJump());
    this.bindTap(this.crouchBtn, () => {
      const crouched = this.callbacks.onCrouchToggle();
      this.lastCrouching = crouched;
      this.crouchBtn.classList.toggle('active', crouched);
    });
    this.bindTap(this.reloadBtn, () => this.callbacks.onReload());
    this.bindTap(this.swapBtn, () => this.callbacks.onSwapWeapon());
    this.bindTap(this.fragBtn, () => this.callbacks.onThrowFrag());
    this.bindTap(this.utilBtn, () => this.callbacks.onThrowUtility());
    this.bindTap(this.nvgBtn, () => this.callbacks.onToggleNvg());
    this.bindTap(this.pauseBtn, () => this.callbacks.onPause());

    // ---------------- CONTEXTUAL INTERACT BUTTON (TAP OR HOLD) ----------------
    this.interactBtn.addEventListener('pointerdown', (e: PointerEvent) => {
      if (!this.isTouchLike(e) || !this.gameplayActive) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.interactPointerId !== null) return;
      this.interactPointerId = e.pointerId;
      this.tryCapture(this.interactBtn, e.pointerId);
      this.interactBtn.classList.add('active');
      this.callbacks.onInteractTap();
      this.callbacks.onInteractHold(true);
    });

    const endInteract = (e: PointerEvent): void => {
      if (e.pointerId !== this.interactPointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this.interactPointerId = null;
      this.interactBtn.classList.remove('active');
      this.callbacks.onInteractHold(false);
    };
    this.interactBtn.addEventListener('pointerup', endInteract);
    this.interactBtn.addEventListener('pointercancel', endInteract);
    this.interactBtn.addEventListener('lostpointercapture', endInteract);
  }

  private bindTap(el: HTMLElement, fn: () => void): void {
    el.addEventListener('pointerdown', (e: PointerEvent) => {
      if (!this.isTouchLike(e) || !this.gameplayActive) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.buttonPointers.has(el)) return;
      this.buttonPointers.set(el, e.pointerId);
      this.tryCapture(el, e.pointerId);
      el.classList.add('pressed');
      fn();
    });

    const release = (e: PointerEvent): void => {
      if (this.buttonPointers.get(el) !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this.buttonPointers.delete(el);
      el.classList.remove('pressed');
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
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
    const clampedDist = Math.max(1, Math.min(dist, maxR));
    const ux = (clampedX / clampedDist) * rescaled;
    const uy = (-clampedY / clampedDist) * rescaled;
    const autoSprint = normMag >= 0.8 && uy > 0.35;

    this.joystickBaseEl.classList.toggle('sprinting', autoSprint);
    this.joystickSprintBadgeEl.classList.toggle('hidden', !autoSprint);
    this.callbacks.onMove(ux, uy, autoSprint);
  }
}
