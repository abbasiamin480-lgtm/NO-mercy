export type SfxCue =
  | 'rifle'
  | 'pistol'
  | 'sniper'
  | 'shotgun'
  | 'suppressed'
  | 'reload_rifle'
  | 'reload_pistol'
  | 'bolt'
  | 'pump'
  | 'empty_click'
  | 'weapon_switch'
  | 'hitmarker'
  | 'headshot'
  | 'shell'
  | 'armor_plate'
  | 'player_hit'
  | 'grenade_bounce'
  | 'ui_click'
  | 'explosion'
  | 'smoke_hiss'
  | 'flare_sizzle'
  | 'step_concrete'
  | 'step_dirt'
  | 'jump_land';

interface CueDef {
  files: string[];
  cooldownMs: number;
  baseGain: number;
  pitchJitter: number;
  lowPriority?: boolean;
}

const SFX_BASE_PATH = './audio/sfx/';
const MAX_CONCURRENT_VOICES = 14;

const CUE_DEFS: Record<SfxCue, CueDef> = {
  rifle: { files: ['rifle_1.mp3', 'rifle_2.mp3'], cooldownMs: 45, baseGain: 0.72, pitchJitter: 0.06 },
  pistol: { files: ['pistol_1.mp3', 'pistol_2.mp3'], cooldownMs: 50, baseGain: 0.68, pitchJitter: 0.07 },
  sniper: { files: ['sniper.mp3'], cooldownMs: 120, baseGain: 0.85, pitchJitter: 0.03 },
  shotgun: { files: ['shotgun.mp3'], cooldownMs: 110, baseGain: 0.85, pitchJitter: 0.04 },
  suppressed: {
    files: ['suppressed_1.mp3', 'suppressed_2.mp3'],
    cooldownMs: 55,
    baseGain: 0.42,
    pitchJitter: 0.08,
    lowPriority: true,
  },
  reload_rifle: { files: ['reload_rifle.mp3'], cooldownMs: 250, baseGain: 0.75, pitchJitter: 0.02 },
  reload_pistol: { files: ['reload_pistol.mp3'], cooldownMs: 250, baseGain: 0.72, pitchJitter: 0.02 },
  bolt: { files: ['bolt.mp3'], cooldownMs: 180, baseGain: 0.56, pitchJitter: 0.04 },
  pump: { files: ['pump.mp3'], cooldownMs: 180, baseGain: 0.62, pitchJitter: 0.04 },
  empty_click: { files: ['empty_click.mp3'], cooldownMs: 80, baseGain: 0.55, pitchJitter: 0.04 },
  weapon_switch: { files: ['weapon_switch.mp3'], cooldownMs: 80, baseGain: 0.5, pitchJitter: 0.05 },
  hitmarker: { files: ['hitmarker.mp3'], cooldownMs: 40, baseGain: 0.6, pitchJitter: 0.06 },
  headshot: { files: ['headshot.mp3'], cooldownMs: 45, baseGain: 0.75, pitchJitter: 0.04 },
  shell: {
    files: ['shell_1.mp3', 'shell_2.mp3'],
    cooldownMs: 75,
    baseGain: 0.22,
    pitchJitter: 0.14,
    lowPriority: true,
  },
  armor_plate: { files: ['armor_plate.mp3'], cooldownMs: 120, baseGain: 0.65, pitchJitter: 0.03 },
  player_hit: { files: ['player_hit.mp3'], cooldownMs: 90, baseGain: 0.7, pitchJitter: 0.06 },
  grenade_bounce: {
    files: ['grenade_bounce.mp3'],
    cooldownMs: 70,
    baseGain: 0.48,
    pitchJitter: 0.1,
    lowPriority: true,
  },
  ui_click: { files: ['ui_click.mp3'], cooldownMs: 35, baseGain: 0.42, pitchJitter: 0.04 },
  explosion: { files: ['explosion_1.mp3', 'explosion_2.mp3'], cooldownMs: 90, baseGain: 0.92, pitchJitter: 0.06 },
  smoke_hiss: { files: ['smoke_hiss.mp3'], cooldownMs: 180, baseGain: 0.58, pitchJitter: 0.05 },
  flare_sizzle: { files: ['flare_sizzle.mp3'], cooldownMs: 180, baseGain: 0.52, pitchJitter: 0.05 },
  step_concrete: {
    files: ['step_concrete_1.mp3', 'step_concrete_2.mp3', 'step_concrete_3.mp3'],
    cooldownMs: 130,
    baseGain: 0.34,
    pitchJitter: 0.12,
    lowPriority: true,
  },
  step_dirt: {
    files: ['step_dirt_1.mp3', 'step_dirt_2.mp3', 'step_dirt_3.mp3'],
    cooldownMs: 130,
    baseGain: 0.36,
    pitchJitter: 0.12,
    lowPriority: true,
  },
  jump_land: { files: ['jump_land.mp3'], cooldownMs: 120, baseGain: 0.48, pitchJitter: 0.08 },
};

export class SfxManager {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly lastPlayedAt = new Map<string, number>();
  private preloadStarted = false;
  private activeVoices = 0;

  public preload(ctx: AudioContext): void {
    if (this.preloadStarted) return;
    this.preloadStarted = true;
    void this.loadAllBatched(ctx);
  }

  private async loadAllBatched(ctx: AudioContext): Promise<void> {
    const uniqueFiles = new Set<string>();
    for (const cue of Object.values(CUE_DEFS)) {
      for (const file of cue.files) {
        uniqueFiles.add(file);
      }
    }

    const list = Array.from(uniqueFiles);
    const BATCH_SIZE = 4;
    for (let i = 0; i < list.length; i += BATCH_SIZE) {
      const batch = list.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (file) => {
          try {
            const res = await fetch(`${SFX_BASE_PATH}${file}`, { cache: 'force-cache' });
            if (!res.ok) return;
            const arr = await res.arrayBuffer();
            const decoded = await ctx.decodeAudioData(arr);
            this.buffers.set(file, decoded);
          } catch {
            // Leave missing so procedural fallback covers this cue seamlessly
          }
        })
      );
    }
  }

  public hasBuffer(cue: SfxCue): boolean {
    const def = CUE_DEFS[cue];
    for (let i = 0; i < def.files.length; i++) {
      if (this.buffers.has(def.files[i])) return true;
    }
    return false;
  }

  public play(
    ctx: AudioContext,
    out: AudioNode,
    cue: SfxCue,
    volumeMult = 1.0,
    delaySec = 0,
    pitchMult = 1.0,
    cooldownKey?: string
  ): boolean {
    const def = CUE_DEFS[cue];
    const readyBuffers: AudioBuffer[] = [];
    for (let i = 0; i < def.files.length; i++) {
      const b = this.buffers.get(def.files[i]);
      if (b) readyBuffers.push(b);
    }
    if (readyBuffers.length === 0) return false;

    const nowMs = performance.now();
    const key = cooldownKey ?? cue;
    const prevMs = this.lastPlayedAt.get(key) ?? 0;
    if (nowMs - prevMs < def.cooldownMs) {
      // Throttled by cooldown — return true so procedural fallback doesn't stack on top
      return true;
    }

    if (this.activeVoices >= (def.lowPriority ? MAX_CONCURRENT_VOICES - 4 : MAX_CONCURRENT_VOICES)) {
      return true;
    }

    this.lastPlayedAt.set(key, nowMs);

    const buffer = readyBuffers[Math.floor(Math.random() * readyBuffers.length)];
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const jitter = 1 + (Math.random() * 2 - 1) * def.pitchJitter;
    src.playbackRate.value = Math.max(0.6, Math.min(1.6, pitchMult * jitter));

    const gain = ctx.createGain();
    const finalGain = Math.max(0.01, Math.min(1.25, def.baseGain * volumeMult));
    const startAt = ctx.currentTime + Math.max(0, delaySec);
    gain.gain.setValueAtTime(finalGain, startAt);

    src.connect(gain).connect(out);
    this.activeVoices++;
    src.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    src.start(startAt);
    return true;
  }
}
