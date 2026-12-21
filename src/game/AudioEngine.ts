import { SfxManager } from './SfxManager';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private ambientGain: GainNode | null = null;
  private nvgHumGain: GainNode | null = null;
  private readonly sfx = new SfxManager();
  private masterVolume = 0.75;
  private backgroundMuted = false;
  private ambientStarted = false;
  private heartbeatTimer = 0;

  public setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx && !this.backgroundMuted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume * 0.65, this.ctx.currentTime, 0.03);
    }
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setBackgroundPaused(paused: boolean): void {
    this.backgroundMuted = paused;
    if (!this.ctx) return;
    if (paused) {
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
      }
      if (this.ctx.state === 'running') {
        void this.ctx.suspend();
      }
    } else {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(this.masterVolume * 0.65, this.ctx.currentTime, 0.04);
      }
    }
  }

  public isUnlocked(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  public playUiHover(): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.masterFilter || this.backgroundMuted) return;
    const now = this.ctx.currentTime;
    this.scheduleClick(this.ctx, this.masterFilter, now, 1280, 920, 0.04, 0.018);
  }

  public playUiClick(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    if (this.sfx.play(ctx, out, 'ui_click', 0.9)) return;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 980, 520, 0.11, 0.032);
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume * 0.65;

      this.masterFilter = this.ctx.createBiquadFilter();
      this.masterFilter.type = 'lowpass';
      this.masterFilter.frequency.value = 18000;
      this.masterFilter.Q.value = 0.7;

      this.masterFilter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    this.sfx.preload(this.ctx);
    if (this.ctx.state === 'suspended' && !this.backgroundMuted) {
      void this.ctx.resume();
    }
    if (!this.ambientStarted) {
      this.startAmbientBeds();
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 2.0;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private ready(): { ctx: AudioContext; out: AudioNode; noise: AudioBuffer } | null {
    if (this.backgroundMuted) return null;
    this.unlock();
    if (!this.ctx || !this.masterFilter || !this.noiseBuffer) return null;
    return { ctx: this.ctx, out: this.masterFilter, noise: this.noiseBuffer };
  }

  /** Starts continuous warzone wind rumble + faint distant helicopter rotor loop */
  private startAmbientBeds(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    this.ambientStarted = true;
    const ctx = this.ctx;

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.36;
    this.ambientGain.connect(this.masterGain);

    // 1. Low wind / warzone rumble bed
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 185;
    windFilter.Q.value = 0.7;

    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.14;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 65;
    windLfo.connect(windLfoGain).connect(windFilter.frequency);

    const windGain = ctx.createGain();
    windGain.gain.value = 0.32;

    windSrc.connect(windFilter).connect(windGain).connect(this.ambientGain);
    windSrc.start();
    windLfo.start();

    // 2. Faint distant helicopter rotor loop (~13.5 Hz choppy thump)
    const heliSrc = ctx.createBufferSource();
    heliSrc.buffer = this.noiseBuffer;
    heliSrc.loop = true;

    const heliFilter = ctx.createBiquadFilter();
    heliFilter.type = 'lowpass';
    heliFilter.frequency.value = 135;
    heliFilter.Q.value = 1.6;

    const heliChopGain = ctx.createGain();
    heliChopGain.gain.value = 0.12;

    const rotorLfo = ctx.createOscillator();
    rotorLfo.type = 'sine';
    rotorLfo.frequency.value = 13.5;
    const rotorDepth = ctx.createGain();
    rotorDepth.gain.value = 0.1;
    rotorLfo.connect(rotorDepth).connect(heliChopGain.gain);

    heliSrc.connect(heliFilter).connect(heliChopGain).connect(this.ambientGain);
    heliSrc.start();
    rotorLfo.start();

    // 3. Subtle continuous NVG phosphor capacitor hum (muted until NVG ON)
    const humOsc = ctx.createOscillator();
    humOsc.type = 'sine';
    humOsc.frequency.value = 3400;
    const humLow = ctx.createOscillator();
    humLow.type = 'sine';
    humLow.frequency.value = 110;

    this.nvgHumGain = ctx.createGain();
    this.nvgHumGain.gain.value = 0;

    const highHumScale = ctx.createGain();
    highHumScale.gain.value = 0.014;
    const lowHumScale = ctx.createGain();
    lowHumScale.gain.value = 0.032;

    humOsc.connect(highHumScale).connect(this.nvgHumGain);
    humLow.connect(lowHumScale).connect(this.nvgHumGain);
    this.nvgHumGain.connect(this.masterGain);
    humOsc.start();
    humLow.start();
  }

  /** Punchy 5.56 M4 shot with real CC0 gunshot + shell casing clink */
  public playShoot(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    if (this.sfx.play(ctx, out, 'rifle', 1.0)) {
      this.sfx.play(ctx, out, 'shell', 0.85, 0.22);
      return;
    }
    const now = ctx.currentTime;
    const pitchJitter = 0.95 + Math.random() * 0.1;

    // 1. Sharp chest punch
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(185 * pitchJitter, now);
    osc.frequency.exponentialRampToValueAtTime(40, now + 0.085);
    oscGain.gain.setValueAtTime(0.72, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(oscGain).connect(out);
    osc.start(now);
    osc.stop(now + 0.1);

    // 2. Supersonic crack
    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = noise;
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    crackFilter.frequency.setValueAtTime(2200 * pitchJitter, now);
    crackFilter.frequency.exponentialRampToValueAtTime(480, now + 0.14);
    crackFilter.Q.value = 0.85;
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.9, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    crackSrc.connect(crackFilter).connect(crackGain).connect(out);
    crackSrc.start(now);
    crackSrc.stop(now + 0.16);

    // 3. Urban concrete slapback echo tail (2 reflections)
    this.scheduleEchoTail(ctx, out, noise, now + 0.09, 850, 0.22, 0.22);
    this.scheduleEchoTail(ctx, out, noise, now + 0.22, 520, 0.12, 0.34);
  }

  /** High-caliber .338 Sniper shot + delayed bolt cycle + shell clink */
  public playSniper(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    if (this.sfx.play(ctx, out, 'sniper', 1.0)) {
      this.sfx.play(ctx, out, 'bolt', 0.9, 0.36);
      this.sfx.play(ctx, out, 'shell', 0.8, 0.72);
      return;
    }
    const now = ctx.currentTime;

    this.scheduleClick(ctx, out, now, 165, 32, 0.85, 0.18);
    this.scheduleFilteredNoise(ctx, out, noise, now, 1450, 0.65, 0.16);
    this.scheduleEchoTail(ctx, out, noise, now + 0.1, 720, 0.3, 0.38);

    // Bolt cycle (up-back-forward-down)
    this.scheduleClick(ctx, out, now + 0.26, 1300, 720, 0.16, 0.04);
    this.scheduleFilteredNoise(ctx, out, noise, now + 0.34, 2400, 0.14, 0.07);
    this.scheduleClick(ctx, out, now + 0.56, 1100, 480, 0.18, 0.045);
  }

  /** Snappy 9mm tactical sidearm shot + shell clink */
  public playPistol(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    if (this.sfx.play(ctx, out, 'pistol', 1.0)) {
      this.sfx.play(ctx, out, 'shell', 0.75, 0.18);
      return;
    }
    const now = ctx.currentTime;
    const j = 0.96 + Math.random() * 0.08;

    this.scheduleClick(ctx, out, now, 260 * j, 65, 0.45, 0.07);
    this.scheduleFilteredNoise(ctx, out, noise, now, 2600 * j, 0.55, 0.09);
    this.scheduleEchoTail(ctx, out, noise, now + 0.07, 920, 0.12, 0.14);
  }

  private scheduleEchoTail(
    ctx: AudioContext,
    out: AudioNode,
    noise: AudioBuffer,
    startTime: number,
    cutoff: number,
    peakGain: number,
    duration: number
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, startTime);
    filter.frequency.exponentialRampToValueAtTime(180, startTime + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    src.connect(filter).connect(gain).connect(out);
    src.start(startTime);
    src.stop(startTime + duration + 0.02);
  }

  public playEmptyClick(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    if (this.sfx.play(ctx, out, 'empty_click', 0.95)) return;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 1100, 360, 0.24, 0.028);
  }

  /** Metallic reload sequence synced to weapon class */
  public playReload(isPistol = false): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    if (this.sfx.play(ctx, out, isPistol ? 'reload_pistol' : 'reload_rifle', 0.95)) return;
    const now = ctx.currentTime;

    // Mag release & slide out
    this.scheduleClick(ctx, out, now + 0.07, 960, 380, 0.24, 0.04);
    this.scheduleFilteredNoise(ctx, out, noise, now + 0.1, 1600, 0.15, 0.11);

    // Steel mag seated into magwell
    this.scheduleClick(ctx, out, now + 0.72, 260, 90, 0.42, 0.07);
    this.scheduleClick(ctx, out, now + 0.74, 1400, 720, 0.22, 0.035);

    // Bolt catch / charging handle snap
    this.scheduleFilteredNoise(ctx, out, noise, now + 1.1, 2600, 0.2, 0.085);
    this.scheduleClick(ctx, out, now + 1.17, 1650, 520, 0.26, 0.045);
  }

  /** Gritty concrete/dirt footstep */
  public playFootstep(
    sprinting: boolean,
    crouching: boolean,
    surface: 'concrete' | 'dirt' = 'concrete'
  ): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const volScale = crouching ? 0.52 : sprinting ? 1.15 : 0.85;
    const pitchScale = sprinting ? 1.08 : crouching ? 0.92 : 1.0;
    if (
      this.sfx.play(
        ctx,
        out,
        surface === 'dirt' ? 'step_dirt' : 'step_concrete',
        volScale,
        0,
        pitchScale
      )
    ) {
      return;
    }
    const now = ctx.currentTime;

    const vol = crouching ? 0.09 : sprinting ? 0.24 : 0.16;
    const pitch = 0.88 + Math.random() * 0.24;

    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.055);
    oscGain.gain.setValueAtTime(vol * 0.8, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(oscGain).connect(out);
    osc.start(now);
    osc.stop(now + 0.065);

    this.scheduleFilteredNoise(ctx, out, noise, now, 1150 * pitch, vol * 0.65, 0.065);
  }

  public playJump(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.1);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain).connect(out);
    osc.start(now);
    osc.stop(now + 0.13);

    this.scheduleFilteredNoise(ctx, out, noise, now, 580, 0.14, 0.1);
  }

  /** Lightweight cloth + gravel scrape SFX for tactical slide */
  public playSlide(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1050, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + 0.42);
    filter.Q.value = 1.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(filter).connect(gain).connect(out);
    src.start(now);
    src.stop(now + 0.47);

    // Subtle low knee/boot thud on contact
    this.scheduleClick(ctx, out, now + 0.02, 118, 44, 0.22, 0.09);
  }

  public playLand(intensity = 1): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const vol = Math.min(1, Math.max(0.2, intensity));
    if (this.sfx.play(ctx, out, 'jump_land', vol)) return;
    const now = ctx.currentTime;

    this.scheduleClick(ctx, out, now, 120, 38, 0.34 * vol, 0.09);
    this.scheduleFilteredNoise(ctx, out, noise, now, 500, 0.22 * vol, 0.09);
  }

  /** Heavy 12-gauge Tactical Shotgun blast + pump-action rack */
  public playShotgun(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    if (this.sfx.play(ctx, out, 'shotgun', 1.0)) {
      this.sfx.play(ctx, out, 'pump', 0.95, 0.32);
      this.sfx.play(ctx, out, 'shell', 0.85, 0.54);
      return;
    }
    const now = ctx.currentTime;

    // Deep chest boom
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.19);
    oscGain.gain.setValueAtTime(1.0, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(oscGain).connect(out);
    osc.start(now);
    osc.stop(now + 0.23);

    // Wide explosive blast
    const blastSrc = ctx.createBufferSource();
    blastSrc.buffer = noise;
    const blastFilter = ctx.createBiquadFilter();
    blastFilter.type = 'lowpass';
    blastFilter.frequency.setValueAtTime(3200, now);
    blastFilter.frequency.exponentialRampToValueAtTime(340, now + 0.26);
    const blastGain = ctx.createGain();
    blastGain.gain.setValueAtTime(1.05, now);
    blastGain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
    blastSrc.connect(blastFilter).connect(blastGain).connect(out);
    blastSrc.start(now);
    blastSrc.stop(now + 0.28);

    // Heavy urban slapback tail
    this.scheduleEchoTail(ctx, out, noise, now + 0.11, 780, 0.32, 0.32);
    this.scheduleEchoTail(ctx, out, noise, now + 0.28, 440, 0.16, 0.42);

    // Pump-action rack (chk-chk)
    this.scheduleFilteredNoise(ctx, out, noise, now + 0.32, 2100, 0.24, 0.06);
    this.scheduleClick(ctx, out, now + 0.33, 1250, 560, 0.2, 0.035);
    this.scheduleFilteredNoise(ctx, out, noise, now + 0.44, 2400, 0.24, 0.06);
    this.scheduleClick(ctx, out, now + 0.45, 1450, 620, 0.22, 0.035);
  }

  public playWeaponSwitch(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    if (this.sfx.play(ctx, out, 'weapon_switch', 0.9)) return;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 840, 320, 0.18, 0.04);
    this.scheduleFilteredNoise(ctx, out, noise, now + 0.02, 1800, 0.1, 0.06);
  }

  /** Crisp hitmarker tick + optional metallic headshot chime */
  public playHitmarker(isHeadshot: boolean): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    if (this.sfx.play(ctx, out, isHeadshot ? 'headshot' : 'hitmarker', 1.0)) return;
    const now = ctx.currentTime;

    // Tight percussive tick
    this.scheduleClick(ctx, out, now, 1550, 650, 0.28, 0.032);

    if (isHeadshot) {
      const ping1 = ctx.createOscillator();
      const ping2 = ctx.createOscillator();
      const gain = ctx.createGain();
      ping1.type = 'sine';
      ping2.type = 'sine';
      ping1.frequency.setValueAtTime(1920, now);
      ping2.frequency.setValueAtTime(2880, now);
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      ping1.connect(gain);
      ping2.connect(gain);
      gain.connect(out);
      ping1.start(now);
      ping2.start(now);
      ping1.stop(now + 0.15);
      ping2.stop(now + 0.15);
    }
  }

  public playEnemyShoot(distanceAttenuation = 1): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const atten = Math.max(0.14, Math.min(1.0, distanceAttenuation));
    if (this.sfx.play(ctx, out, 'suppressed', atten, 0, 1.0, 'enemy_shoot')) return;
    const now = ctx.currentTime;
    const j = 0.92 + Math.random() * 0.16;

    this.scheduleClick(ctx, out, now, 220 * j, 65, 0.22, 0.06);
    this.scheduleFilteredNoise(ctx, out, noise, now, 1750 * j, 0.26, 0.095);
  }

  public playEnemyDown(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 130, 42, 0.3, 0.11);
    this.scheduleFilteredNoise(ctx, out, noise, now + 0.03, 620, 0.18, 0.14);
  }

  public playPlayerDamage(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    if (this.sfx.play(ctx, out, 'player_hit', 0.95)) return;
    const now = ctx.currentTime;

    this.scheduleClick(ctx, out, now, 110, 34, 0.55, 0.14);
    this.scheduleFilteredNoise(ctx, out, noise, now, 420, 0.35, 0.12);
  }

  public playPickup(kind: 'medkit' | 'ammo'): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const now = ctx.currentTime;

    if (kind === 'medkit') {
      this.scheduleClick(ctx, out, now, 540, 540, 0.18, 0.08);
      this.scheduleClick(ctx, out, now + 0.08, 810, 810, 0.2, 0.12);
    } else {
      this.scheduleClick(ctx, out, now, 420, 180, 0.26, 0.05);
      this.scheduleFilteredNoise(ctx, out, noise, now + 0.04, 2200, 0.16, 0.08);
      this.scheduleClick(ctx, out, now + 0.1, 980, 480, 0.2, 0.05);
    }
  }

  /** Low-HP muffled lowpass + rhythmic heartbeat thump */
  public updateLowHpHeartbeat(dt: number, hp: number, active: boolean): void {
    if (!this.ctx || !this.masterFilter || !this.masterGain) return;

    const lowHp = active && hp > 0 && hp <= 35;
    const targetCutoff = lowHp ? 950 + (hp / 35) * 1400 : 18000;
    this.masterFilter.frequency.setTargetAtTime(targetCutoff, this.ctx.currentTime, 0.08);

    if (!lowHp) {
      this.heartbeatTimer = 0;
      return;
    }

    const interval = 0.52 + (hp / 35) * 0.36;
    this.heartbeatTimer -= dt;
    if (this.heartbeatTimer <= 0) {
      this.heartbeatTimer = interval;
      const now = this.ctx.currentTime;
      // Bypass masterFilter slightly or route directly to masterGain for crisp sub heartbeat
      this.scheduleClick(this.ctx, this.masterGain, now, 62, 32, 0.42, 0.1);
      this.scheduleClick(this.ctx, this.masterGain, now + 0.17, 52, 28, 0.32, 0.1);
    }
  }

  /** Tactical Night Vision Goggles toggle click + phosphor tube whine */
  public playNvgToggle(on: boolean): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    // Mechanical goggle switch click
    this.scheduleClick(ctx, out, now, 1350, 480, 0.25, 0.035);

    // Capacitor charge / discharge whine
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    if (on) {
      osc.frequency.setValueAtTime(720, now + 0.02);
      osc.frequency.exponentialRampToValueAtTime(2450, now + 0.24);
      gain.gain.setValueAtTime(0.001, now + 0.02);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    } else {
      osc.frequency.setValueAtTime(1700, now + 0.01);
      osc.frequency.exponentialRampToValueAtTime(380, now + 0.16);
      gain.gain.setValueAtTime(0.075, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    }
    osc.connect(gain).connect(out);
    osc.start(now + 0.01);
    osc.stop(now + 0.3);
  }

  public setNvgHumActive(active: boolean): void {
    if (!this.ctx || !this.nvgHumGain) return;
    this.nvgHumGain.gain.setTargetAtTime(active ? 1.0 : 0.0, this.ctx.currentTime, 0.06);
  }

  /** Faint distant aerial flare launch thump + rising pyrotechnic whistle */
  public playFlareLaunch(): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.masterFilter || !this.noiseBuffer) {
      return;
    }
    const ctx = this.ctx;
    const out = this.masterFilter;
    const now = ctx.currentTime;

    // Distant mortar pop
    this.scheduleClick(ctx, out, now, 115, 42, 0.18, 0.12);

    // Rising faint whistle
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, now + 0.05);
    osc.frequency.exponentialRampToValueAtTime(1480, now + 0.92);
    gain.gain.setValueAtTime(0.001, now + 0.05);
    gain.gain.linearRampToValueAtTime(0.048, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.96);
    osc.connect(gain).connect(out);
    osc.start(now + 0.05);
    osc.stop(now + 0.98);

    // Soft pyrotechnic hiss
    this.scheduleFilteredNoise(ctx, out, this.noiseBuffer, now + 0.1, 2200, 0.065, 0.75);
  }

  public playThrow(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 1100, 620, 0.16, 0.03); // Pin pull
    this.scheduleFilteredNoise(ctx, out, noise, now + 0.04, 650, 0.22, 0.12); // Arm whoosh
  }

  public playGrenadeBounce(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    if (this.sfx.play(ctx, out, 'grenade_bounce', 0.9)) return;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 1450 + Math.random() * 220, 480, 0.16, 0.035);
  }

  public playExplosion(distanceAttenuation = 1): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const vol = Math.max(0.18, Math.min(1.0, distanceAttenuation));
    if (this.sfx.play(ctx, out, 'explosion', vol)) return;
    const now = ctx.currentTime;

    // Massive sub-bass shockwave
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 0.52);
    subGain.gain.setValueAtTime(1.0 * vol, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    sub.connect(subGain).connect(out);
    sub.start(now);
    sub.stop(now + 0.6);

    // Debris roar + urban courtyard rumble tail
    const blastSrc = ctx.createBufferSource();
    blastSrc.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, now);
    filter.frequency.exponentialRampToValueAtTime(160, now + 0.85);
    const blastGain = ctx.createGain();
    blastGain.gain.setValueAtTime(1.0 * vol, now);
    blastGain.gain.exponentialRampToValueAtTime(0.001, now + 0.88);
    blastSrc.connect(filter).connect(blastGain).connect(out);
    blastSrc.start(now);
    blastSrc.stop(now + 0.9);
  }

  public playSmokeDeploy(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    if (this.sfx.play(ctx, out, 'smoke_hiss', 1.0)) return;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 880, 320, 0.22, 0.05);
    this.scheduleFilteredNoise(ctx, out, noise, now + 0.03, 2100, 0.34, 0.75);
  }

  public playFlareIgnite(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    if (this.sfx.play(ctx, out, 'flare_sizzle', 0.95)) return;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 620, 260, 0.2, 0.05);
    this.scheduleFilteredNoise(ctx, out, noise, now + 0.02, 1650, 0.24, 0.55);
  }

  public playC4Beep(urgent = false): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    const freq = urgent ? 2450 : 1950;
    this.scheduleClick(ctx, out, now, freq, freq, 0.16, 0.065);
  }

  public playC4Planted(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 1200, 1200, 0.22, 0.07);
    this.scheduleClick(ctx, out, now + 0.1, 1600, 1600, 0.24, 0.09);
  }

  public playC4Defused(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 880, 880, 0.2, 0.08);
    this.scheduleClick(ctx, out, now + 0.09, 1320, 1320, 0.24, 0.14);
  }

  public playCough(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 165, 95, 0.22, 0.08);
    this.scheduleFilteredNoise(ctx, out, noise, now, 650, 0.26, 0.13);
    this.scheduleFilteredNoise(ctx, out, noise, now + 0.16, 580, 0.2, 0.12);
  }

  public playArmorEquip(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    if (this.sfx.play(ctx, out, 'armor_plate', 1.0)) return;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 520, 240, 0.26, 0.05);
    this.scheduleClick(ctx, out, now + 0.07, 940, 640, 0.22, 0.06);
  }

  public playRevive(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;
    this.scheduleClick(ctx, out, now, 660, 660, 0.18, 0.08);
    this.scheduleClick(ctx, out, now + 0.1, 990, 990, 0.22, 0.15);
  }

  public playChopperTransition(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const now = ctx.currentTime;
    // Deep tactical deployment horn + chopper turbine swell
    this.scheduleClick(ctx, out, now, 220, 185, 0.28, 0.42);
    this.scheduleClick(ctx, out, now + 0.14, 330, 290, 0.22, 0.45);
    this.scheduleFilteredNoise(ctx, out, noise, now, 320, 0.26, 0.65);
  }

  public playAirdropPass(): void {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, out, noise } = audio;
    const now = ctx.currentTime;
    // Cargo aircraft low pass rumble + radio chime
    this.scheduleFilteredNoise(ctx, out, noise, now, 180, 0.34, 1.35);
    this.scheduleClick(ctx, out, now + 0.05, 880, 660, 0.16, 0.14);
  }

  private scheduleClick(
    ctx: AudioContext,
    out: AudioNode,
    time: number,
    freqStart: number,
    freqEnd: number,
    peakGain: number,
    duration: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freqStart, time);
    osc.frequency.exponentialRampToValueAtTime(freqEnd, time + duration);
    gain.gain.setValueAtTime(peakGain, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    osc.connect(gain).connect(out);
    osc.start(time);
    osc.stop(time + duration + 0.01);
  }

  private scheduleFilteredNoise(
    ctx: AudioContext,
    out: AudioNode,
    noise: AudioBuffer,
    time: number,
    freq: number,
    peakGain: number,
    duration: number
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, time);
    filter.Q.value = 1.25;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peakGain, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    src.connect(filter).connect(gain).connect(out);
    src.start(time);
    src.stop(time + duration + 0.01);
  }
}
