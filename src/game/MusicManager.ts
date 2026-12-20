export class MusicManager {
  private readonly audio: HTMLAudioElement;
  private readonly defaultUrl = './audio/game.mp3';

  private defaultAvailable: boolean | null = null;
  private defaultProbeStarted = false;
  private customObjectUrl: string | null = null;
  private trackLabel = 'DEFAULT (game.mp3)';

  private targetActive = true;
  private desiredVolume = 0.45;
  private muted = false;
  private backgroundPaused = false;
  private unlocked = false;
  private currentFade = 0;

  constructor() {
    this.audio = new Audio();
    this.audio.loop = true;
    this.audio.preload = 'auto';
    this.audio.volume = 0;
    // Pre-assign default source synchronously so the very first user gesture in Android WebView
    // can invoke audio.play() directly inside the event handler without awaiting fetch().
    this.audio.src = this.defaultUrl;
    this.audio.addEventListener('error', () => {
      if (!this.customObjectUrl && this.defaultAvailable === null) {
        this.defaultAvailable = false;
      }
    });
  }

  public async probeDefaultTrack(): Promise<void> {
    if (this.defaultProbeStarted) return;
    this.defaultProbeStarted = true;
    try {
      const res = await fetch(this.defaultUrl, { method: 'HEAD', cache: 'no-store' });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      // Ignore Vite SPA fallback HTML responses if file doesn't exist
      if (res.ok && !ct.includes('text/html')) {
        this.defaultAvailable = true;
        if (!this.customObjectUrl) {
          if (!this.audio.src || !this.audio.src.endsWith('game.mp3')) {
            this.audio.src = this.defaultUrl;
          }
          this.tryStartPlayback();
        }
      } else {
        this.defaultAvailable = false;
        if (!this.customObjectUrl) {
          this.audio.pause();
          this.audio.removeAttribute('src');
        }
      }
    } catch {
      // Some local Android WebView schemes block HEAD fetch; allow <audio> tag to load directly
      this.defaultAvailable = true;
      if (!this.customObjectUrl) {
        this.tryStartPlayback();
      }
    }
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public getTrackLabel(): string {
    return this.trackLabel;
  }

  public isCustomTrack(): boolean {
    return this.customObjectUrl !== null;
  }

  public unlockFromGesture(): void {
    this.unlocked = true;
    if (!this.customObjectUrl && this.defaultAvailable !== false && !this.audio.src) {
      this.audio.src = this.defaultUrl;
    }
    if (!this.defaultProbeStarted) {
      void this.probeDefaultTrack();
    }
    this.tryStartPlayback();
  }

  public setTargetActive(active: boolean): void {
    this.targetActive = active;
    if (active) {
      this.tryStartPlayback();
    }
  }

  public setVolume(volume: number): void {
    this.desiredVolume = Math.max(0, Math.min(1, volume));
    this.applyVolumeImmediateIfPlaying();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.muted) {
      this.audio.volume = 0;
    } else {
      this.applyVolumeImmediateIfPlaying();
      this.tryStartPlayback();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setBackgroundPaused(paused: boolean): void {
    this.backgroundPaused = paused;
    if (paused) {
      this.audio.pause();
    } else if (this.targetActive && !this.muted && this.unlocked) {
      this.tryStartPlayback();
    }
  }

  public setCustomTrack(file: File): string {
    if (this.customObjectUrl) {
      URL.revokeObjectURL(this.customObjectUrl);
    }
    this.customObjectUrl = URL.createObjectURL(file);
    this.trackLabel = file.name.slice(0, 32);
    this.unlocked = true;
    this.audio.src = this.customObjectUrl;
    this.audio.currentTime = 0;
    this.targetActive = true;
    this.muted = false;
    this.tryStartPlayback();
    return this.trackLabel;
  }

  public resetToDefaultTrack(): void {
    if (this.customObjectUrl) {
      URL.revokeObjectURL(this.customObjectUrl);
      this.customObjectUrl = null;
    }
    this.trackLabel = 'DEFAULT (game.mp3)';
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.currentFade = 0;
    if (this.defaultAvailable !== false) {
      this.audio.src = this.defaultUrl;
      this.tryStartPlayback();
    }
  }

  public update(dt: number): void {
    const hasSrc = Boolean(this.customObjectUrl || this.defaultAvailable !== false);
    if (!hasSrc || !this.audio.src) return;

    const wantsSound = this.targetActive && !this.muted && !this.backgroundPaused && this.unlocked;
    const targetFade = wantsSound ? 1.0 : 0.0;
    const fadeSpeed = wantsSound ? 0.85 : 3.0; // Smooth fade-in, crisp fade-out on mute

    if (Math.abs(this.currentFade - targetFade) > 0.002) {
      if (this.currentFade < targetFade) {
        this.currentFade = Math.min(targetFade, this.currentFade + dt * fadeSpeed);
      } else {
        this.currentFade = Math.max(targetFade, this.currentFade - dt * fadeSpeed);
      }
      this.audio.volume = Math.max(0, Math.min(1, this.currentFade * this.desiredVolume));
    }

    if (!wantsSound && this.currentFade <= 0.01 && !this.audio.paused) {
      this.audio.pause();
    }
  }

  private applyVolumeImmediateIfPlaying(): void {
    if (!this.muted && !this.backgroundPaused && this.targetActive) {
      this.audio.volume = Math.max(0, Math.min(1, this.currentFade * this.desiredVolume));
    }
  }

  private tryStartPlayback(): void {
    if (!this.unlocked || this.backgroundPaused || !this.targetActive || this.muted) return;
    if (!this.customObjectUrl && this.defaultAvailable === false) return;
    if (!this.audio.src) return;

    if (this.audio.paused) {
      void this.audio.play().catch(() => {
        // WebView/browser blocked until user gesture; will retry on unlockFromGesture()
      });
    }
  }
}
