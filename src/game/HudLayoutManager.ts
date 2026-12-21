export type HudControlId =
  | 'hipFire'
  | 'adsFire'
  | 'adsOnly'
  | 'crouch'
  | 'jump'
  | 'reload'
  | 'equipPair'
  | 'nvg'
  | 'joystick'
  | 'minimap'
  | 'weaponBar';

export interface HudControlPlacement {
  /** Normalized center X (0..1 of viewport width), null = use responsive CSS default */
  xPct: number | null;
  /** Normalized center Y (0..1 of viewport height), null = use responsive CSS default */
  yPct: number | null;
  /** Scale multiplier 0.60..1.60 */
  scale: number;
  /** Opacity 0.20..1.00 */
  opacity: number;
}

export type HudLayoutMap = Record<HudControlId, HudControlPlacement>;

interface ControlSpec {
  id: HudControlId;
  label: string;
  elementId: string;
  /** Preview dimensions (px) in customizer when live element might be hidden on desktop */
  previewW: number;
  previewH: number;
  circular: boolean;
  defaultXPct: number;
  defaultYPct: number;
  defaultScale: number;
  defaultOpacity: number;
}

const HUD_LAYOUT_STORAGE_KEY = 'no_mercy_hud_layout_v1';

const CONTROL_SPECS: ControlSpec[] = [
  {
    id: 'minimap',
    label: 'MINIMAP / RADAR',
    elementId: 'minimap-wrap',
    previewW: 138,
    previewH: 152,
    circular: false,
    defaultXPct: 0.1,
    defaultYPct: 0.22,
    defaultScale: 1,
    defaultOpacity: 0.94,
  },
  {
    id: 'nvg',
    label: 'NVG TOGGLE',
    elementId: 'tb-nvg',
    previewW: 48,
    previewH: 48,
    circular: true,
    defaultXPct: 0.046,
    defaultYPct: 0.48,
    defaultScale: 1,
    defaultOpacity: 0.88,
  },
  {
    id: 'hipFire',
    label: 'LEFT HIP-FIRE',
    elementId: 'tb-fire-left',
    previewW: 66,
    previewH: 66,
    circular: true,
    defaultXPct: 0.135,
    defaultYPct: 0.54,
    defaultScale: 1,
    defaultOpacity: 0.88,
  },
  {
    id: 'joystick',
    label: 'MOVE JOYSTICK',
    elementId: 'touch-joystick-base',
    previewW: 110,
    previewH: 110,
    circular: true,
    defaultXPct: 0.115,
    defaultYPct: 0.79,
    defaultScale: 1,
    defaultOpacity: 0.82,
  },
  {
    id: 'weaponBar',
    label: 'WEAPON BAR',
    elementId: 'hud-loadout-bar',
    previewW: 224,
    previewH: 42,
    circular: false,
    defaultXPct: 0.5,
    defaultYPct: 0.92,
    defaultScale: 1,
    defaultOpacity: 0.92,
  },
  {
    id: 'adsFire',
    label: 'ADS + FIRE',
    elementId: 'tb-ads-fire',
    previewW: 78,
    previewH: 78,
    circular: true,
    defaultXPct: 0.91,
    defaultYPct: 0.81,
    defaultScale: 1,
    defaultOpacity: 0.9,
  },
  {
    id: 'adsOnly',
    label: 'ADS (AIM)',
    elementId: 'tb-ads-only',
    previewW: 56,
    previewH: 56,
    circular: true,
    defaultXPct: 0.84,
    defaultYPct: 0.70,
    defaultScale: 1,
    defaultOpacity: 0.88,
  },
  {
    id: 'jump',
    label: 'JUMP',
    elementId: 'tb-jump',
    previewW: 54,
    previewH: 54,
    circular: true,
    defaultXPct: 0.915,
    defaultYPct: 0.58,
    defaultScale: 1,
    defaultOpacity: 0.88,
  },
  {
    id: 'crouch',
    label: 'CROUCH TOGGLE',
    elementId: 'tb-crouch',
    previewW: 54,
    previewH: 54,
    circular: true,
    defaultXPct: 0.81,
    defaultYPct: 0.83,
    defaultScale: 1,
    defaultOpacity: 0.88,
  },
  {
    id: 'reload',
    label: 'RELOAD',
    elementId: 'tb-reload',
    previewW: 48,
    previewH: 48,
    circular: true,
    defaultXPct: 0.825,
    defaultYPct: 0.65,
    defaultScale: 1,
    defaultOpacity: 0.88,
  },
  {
    id: 'equipPair',
    label: 'EQUIPMENT PAIR',
    elementId: 'touch-equip-pair',
    previewW: 96,
    previewH: 48,
    circular: false,
    defaultXPct: 0.84,
    defaultYPct: 0.46,
    defaultScale: 1,
    defaultOpacity: 0.88,
  },
];

function createDefaultLayout(): HudLayoutMap {
  const map = {} as HudLayoutMap;
  for (const spec of CONTROL_SPECS) {
    map[spec.id] = {
      xPct: null,
      yPct: null,
      scale: spec.defaultScale,
      opacity: spec.defaultOpacity,
    };
  }
  return map;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class HudLayoutManager {
  private savedLayout: HudLayoutMap;
  private draftLayout: HudLayoutMap;
  private selectedId: HudControlId = 'adsFire';

  private readonly overlayEl: HTMLElement;
  private readonly canvasEl: HTMLElement;
  private readonly selectedLabelEl: HTMLElement;
  private readonly scaleSlider: HTMLInputElement;
  private readonly scaleValueEl: HTMLElement;
  private readonly opacitySlider: HTMLInputElement;
  private readonly opacityValueEl: HTMLElement;
  private readonly saveBtn: HTMLElement;
  private readonly resetBtn: HTMLElement;
  private readonly cancelBtn: HTMLElement;

  private readonly ghostEls = new Map<HudControlId, HTMLElement>();
  private dragPointerId: number | null = null;
  private dragControlId: HudControlId | null = null;
  private dragOffsetX = 0;
  private dragOffsetY = 0;

  private onJoystickIdleChanged?: (
    anchor: { xPct: number | null; yPct: number | null },
    scale: number
  ) => void;

  constructor(options?: {
    onJoystickIdleChanged?: (
      anchor: { xPct: number | null; yPct: number | null },
      scale: number
    ) => void;
  }) {
    this.onJoystickIdleChanged = options?.onJoystickIdleChanged;
    this.savedLayout = this.loadFromStorage();
    this.draftLayout = this.cloneLayout(this.savedLayout);

    this.overlayEl = this.req('hud-customizer-overlay');
    this.canvasEl = this.req('hud-customizer-stage');
    this.selectedLabelEl = this.req('hud-cust-selected-label');
    this.scaleSlider = this.req('hud-cust-scale-slider') as HTMLInputElement;
    this.scaleValueEl = this.req('hud-cust-scale-value');
    this.opacitySlider = this.req('hud-cust-opacity-slider') as HTMLInputElement;
    this.opacityValueEl = this.req('hud-cust-opacity-value');
    this.saveBtn = this.req('hud-cust-save-btn');
    this.resetBtn = this.req('hud-cust-reset-btn');
    this.cancelBtn = this.req('hud-cust-cancel-btn');

    this.buildEditorTokens();
    this.bindEditorEvents();
    this.applyLayoutToLiveDom(this.savedLayout);
  }

  private req(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing HUD customizer element #${id}`);
    return el;
  }

  private cloneLayout(src: HudLayoutMap): HudLayoutMap {
    const out = {} as HudLayoutMap;
    for (const spec of CONTROL_SPECS) {
      out[spec.id] = { ...src[spec.id] };
    }
    return out;
  }

  private loadFromStorage(): HudLayoutMap {
    const defaults = createDefaultLayout();
    try {
      const raw = localStorage.getItem(HUD_LAYOUT_STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<Record<HudControlId, Partial<HudControlPlacement>>>;
      for (const spec of CONTROL_SPECS) {
        const entry = parsed[spec.id];
        if (!entry) continue;
        defaults[spec.id] = {
          xPct:
            typeof entry.xPct === 'number' && Number.isFinite(entry.xPct)
              ? clamp(entry.xPct, 0.03, 0.97)
              : null,
          yPct:
            typeof entry.yPct === 'number' && Number.isFinite(entry.yPct)
              ? clamp(entry.yPct, 0.04, 0.96)
              : null,
          scale:
            typeof entry.scale === 'number' && Number.isFinite(entry.scale)
              ? clamp(entry.scale, 0.6, 1.6)
              : spec.defaultScale,
          opacity:
            typeof entry.opacity === 'number' && Number.isFinite(entry.opacity)
              ? clamp(entry.opacity, 0.2, 1.0)
              : spec.defaultOpacity,
        };
      }
    } catch {
      // Ignore malformed storage entries
    }
    return defaults;
  }

  private saveToStorage(layout: HudLayoutMap): void {
    try {
      localStorage.setItem(HUD_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // Ignore storage quota / private mode failures
    }
  }

  private buildEditorTokens(): void {
    this.canvasEl.innerHTML = '';
    this.ghostEls.clear();

    for (const spec of CONTROL_SPECS) {
      const token = document.createElement('div');
      token.className = `hud-cust-token ${spec.circular ? 'circle' : 'box'}`;
      token.dataset.controlId = spec.id;
      token.style.width = `${spec.previewW}px`;
      token.style.height = `${spec.previewH}px`;

      const title = document.createElement('span');
      title.className = 'hud-cust-token-label';
      title.textContent = spec.label;
      token.appendChild(title);

      token.addEventListener('pointerdown', (e: PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.dragPointerId !== null) return;
        this.dragPointerId = e.pointerId;
        this.dragControlId = spec.id;
        this.selectControl(spec.id);

        const rect = token.getBoundingClientRect();
        const centerX = rect.left + rect.width * 0.5;
        const centerY = rect.top + rect.height * 0.5;
        this.dragOffsetX = e.clientX - centerX;
        this.dragOffsetY = e.clientY - centerY;
        try {
          token.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer events
        }
      });

      this.canvasEl.appendChild(token);
      this.ghostEls.set(spec.id, token);
    }
  }

  private bindEditorEvents(): void {
    const onDragMove = (e: PointerEvent): void => {
      if (e.pointerId !== this.dragPointerId || !this.dragControlId) return;
      e.preventDefault();
      const vw = Math.max(320, window.innerWidth);
      const vh = Math.max(240, window.innerHeight);
      const spec = CONTROL_SPECS.find((s) => s.id === this.dragControlId)!;
      const item = this.draftLayout[spec.id];

      const halfW = (spec.previewW * item.scale) * 0.5 + 6;
      const halfH = (spec.previewH * item.scale) * 0.5 + 6;
      const cx = clamp(e.clientX - this.dragOffsetX, halfW, vw - halfW);
      const cy = clamp(e.clientY - this.dragOffsetY, halfH, vh - halfH);

      item.xPct = cx / vw;
      item.yPct = cy / vh;
      this.renderDraftToken(spec);
    };

    const endDrag = (e: PointerEvent): void => {
      if (e.pointerId !== this.dragPointerId) return;
      this.dragPointerId = null;
      this.dragControlId = null;
    };

    window.addEventListener('pointermove', onDragMove, { passive: false });
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);

    window.addEventListener('resize', () => {
      this.applyLayoutToLiveDom(this.savedLayout);
      if (!this.overlayEl.classList.contains('hidden')) {
        this.renderAllDraftTokens();
      }
    });

    this.scaleSlider.addEventListener('input', () => {
      const val = clamp(Number(this.scaleSlider.value), 0.6, 1.6);
      this.draftLayout[this.selectedId].scale = val;
      this.scaleValueEl.textContent = `${Math.round(val * 100)}%`;
      const spec = CONTROL_SPECS.find((s) => s.id === this.selectedId)!;
      this.renderDraftToken(spec);
    });

    this.opacitySlider.addEventListener('input', () => {
      const val = clamp(Number(this.opacitySlider.value), 0.2, 1.0);
      this.draftLayout[this.selectedId].opacity = val;
      this.opacityValueEl.textContent = `${Math.round(val * 100)}%`;
      const spec = CONTROL_SPECS.find((s) => s.id === this.selectedId)!;
      this.renderDraftToken(spec);
    });

    this.saveBtn.addEventListener('click', () => {
      this.savedLayout = this.cloneLayout(this.draftLayout);
      this.saveToStorage(this.savedLayout);
      this.applyLayoutToLiveDom(this.savedLayout);
      this.close();
    });

    this.resetBtn.addEventListener('click', () => {
      this.draftLayout = createDefaultLayout();
      this.selectControl(this.selectedId);
      this.renderAllDraftTokens();
    });

    this.cancelBtn.addEventListener('click', () => {
      this.draftLayout = this.cloneLayout(this.savedLayout);
      this.close();
    });
  }

  public open(): void {
    this.draftLayout = this.cloneLayout(this.savedLayout);
    this.overlayEl.classList.remove('hidden');
    this.selectControl(this.selectedId);
    this.renderAllDraftTokens();
  }

  public close(): void {
    this.dragPointerId = null;
    this.dragControlId = null;
    this.overlayEl.classList.add('hidden');
  }

  private selectControl(id: HudControlId): void {
    this.selectedId = id;
    const spec = CONTROL_SPECS.find((s) => s.id === id)!;
    const item = this.draftLayout[id];

    for (const [tokenId, token] of this.ghostEls.entries()) {
      token.classList.toggle('selected', tokenId === id);
    }

    this.selectedLabelEl.textContent = spec.label;
    this.scaleSlider.value = item.scale.toFixed(2);
    this.scaleValueEl.textContent = `${Math.round(item.scale * 100)}%`;
    this.opacitySlider.value = item.opacity.toFixed(2);
    this.opacityValueEl.textContent = `${Math.round(item.opacity * 100)}%`;
  }

  private getCurrentElementCenterPct(spec: ControlSpec): { xPct: number; yPct: number } {
    const item = this.draftLayout[spec.id];
    if (item.xPct !== null && item.yPct !== null) {
      return { xPct: item.xPct, yPct: item.yPct };
    }
    const el = document.getElementById(spec.elementId);
    if (el) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 4 && rect.height > 4) {
        return {
          xPct: (rect.left + rect.width * 0.5) / Math.max(1, window.innerWidth),
          yPct: (rect.top + rect.height * 0.5) / Math.max(1, window.innerHeight),
        };
      }
    }
    return { xPct: spec.defaultXPct, yPct: spec.defaultYPct };
  }

  private renderAllDraftTokens(): void {
    for (const spec of CONTROL_SPECS) {
      this.renderDraftToken(spec);
    }
  }

  private renderDraftToken(spec: ControlSpec): void {
    const token = this.ghostEls.get(spec.id);
    if (!token) return;
    const item = this.draftLayout[spec.id];
    const vw = Math.max(320, window.innerWidth);
    const vh = Math.max(240, window.innerHeight);
    const pos = this.getCurrentElementCenterPct(spec);

    const halfW = (spec.previewW * item.scale) * 0.5 + 6;
    const halfH = (spec.previewH * item.scale) * 0.5 + 6;
    const cx = clamp(pos.xPct * vw, halfW, vw - halfW);
    const cy = clamp(pos.yPct * vh, halfH, vh - halfH);

    token.style.left = `${cx}px`;
    token.style.top = `${cy}px`;
    token.style.opacity = String(item.opacity);
    token.style.transform = `translate(-50%, -50%) scale(${item.scale.toFixed(2)})`;
  }

  public getJoystickAnchor(): { xPct: number | null; yPct: number | null } {
    const j = this.savedLayout.joystick;
    return { xPct: j.xPct, yPct: j.yPct };
  }

  public getJoystickScale(): number {
    return this.savedLayout.joystick.scale;
  }

  public applyLayoutToLiveDom(layout: HudLayoutMap = this.savedLayout): void {
    const vw = Math.max(320, window.innerWidth);
    const vh = Math.max(240, window.innerHeight);

    for (const spec of CONTROL_SPECS) {
      const el = document.getElementById(spec.elementId);
      if (!el) continue;
      const item = layout[spec.id];

      el.style.setProperty('--item-opacity', item.opacity.toFixed(2));
      if (item.xPct !== null && item.yPct !== null) {
        const w = (el.offsetWidth || spec.previewW) * item.scale;
        const h = (el.offsetHeight || spec.previewH) * item.scale;
        const halfW = Math.min(vw * 0.42, w * 0.5 + 6);
        const halfH = Math.min(vh * 0.42, h * 0.5 + 6);
        const cx = clamp(item.xPct * vw, halfW, vw - halfW);
        const cy = clamp(item.yPct * vh, halfH, vh - halfH);

        el.dataset.customPos = '1';
        el.style.left = `${cx.toFixed(1)}px`;
        el.style.top = `${cy.toFixed(1)}px`;
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        el.style.transform = `translate(-50%, -50%) scale(${item.scale.toFixed(2)})`;
      } else {
        delete el.dataset.customPos;
        el.style.left = '';
        el.style.top = '';
        el.style.right = '';
        el.style.bottom = '';
        if (Math.abs(item.scale - 1) > 0.01) {
          if (spec.id === 'weaponBar') {
            el.style.transform = `translateX(-50%) scale(${item.scale.toFixed(2)})`;
          } else {
            el.style.transform = `scale(${item.scale.toFixed(2)})`;
          }
        } else {
          el.style.transform = '';
        }
      }

      if (spec.id === 'minimap' || spec.id === 'weaponBar') {
        el.style.opacity = String(item.opacity);
      }
    }

    this.onJoystickIdleChanged?.(this.getJoystickAnchor(), this.getJoystickScale());
  }
}
