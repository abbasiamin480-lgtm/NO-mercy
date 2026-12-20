import * as THREE from 'three';
import { AllyNameplateInfo } from './AlliedSquadManager';
import {
  DifficultyLevel,
  GameMode,
  LOADOUTS,
  LoadoutId,
  MapId,
  MatchConfig,
  SurvivalType,
  TopCategory,
  WeatherMode,
} from './Loadouts';
import { TeamColor } from './SoldierModel';
import { LanIpEntry } from './LanHostBridge';
import { ConnectionPhase, LanLobbyConfig, LanLobbyState } from './NetworkManager';
import { isLikelyTouchDevice } from './TouchControls';
import { WeaponType } from './WeaponModel';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GameSettings {
  sensitivity: number;
  volume: number;
  musicVolume: number;
  musicMuted: boolean;
  quality: GraphicsQuality;
  showFps: boolean;
  autoFire: boolean;
  aimAssist: boolean;
  touchSensitivity: number;
  touchOpacity: number;
  touchScale: number;
}

export type ScreenMode = 'menu' | 'playing' | 'paused' | 'respawning' | 'gameover';

export interface MatchEndStats {
  title: string;
  eyebrow: string;
  stamp: string;
  isVictory: boolean;
  label1: string;
  val1: string;
  label2: string;
  val2: string;
  kills: number;
  headshots: number;
}

export interface KillFeedItem {
  killer: string;
  killerTeam: TeamColor;
  weapon: string;
  isHeadshot: boolean;
  isWallbang?: boolean;
  victim: string;
  victimTeam: TeamColor;
}

const SETTINGS_STORAGE_KEY = 'no_mercy_settings_v1';
const BEST_WAVE_STORAGE_KEY = 'no_mercy_best_wave_v1';

export class HUD {
  private readonly hudEl: HTMLElement;
  private readonly menuOverlayEl: HTMLElement;
  private readonly pauseOverlayEl: HTMLElement;
  private readonly respawnOverlayEl: HTMLElement;
  private readonly gameoverOverlayEl: HTMLElement;
  private readonly damageVignetteEl: HTMLElement;
  private readonly nvgOverlayEl: HTMLElement;
  private readonly nvgFlashOverlayEl: HTMLElement;
  private readonly nvgBadgeEl: HTMLElement;
  private readonly nvgBarFillEl: HTMLElement;
  private readonly nvgPctEl: HTMLElement;

  // Splash & Play Modal
  private readonly splashScreenEl: HTMLElement;
  private readonly playModalEl: HTMLElement;
  private readonly playModalFooterEl: HTMLElement;

  // Pre-match setup UI
  private readonly tabMpBtn: HTMLElement;
  private readonly tabBrBtn: HTMLElement;
  private readonly tabLanBtn: HTMLElement;
  private readonly mpModeRow: HTMLElement;
  private readonly mpMapRow: HTMLElement;
  private readonly mpWeatherRow: HTMLElement;
  private readonly mpDifficultyRow: HTMLElement;
  private readonly diffEasyBtn: HTMLElement;
  private readonly diffNormalBtn: HTMLElement;
  private readonly diffHardBtn: HTMLElement;
  private readonly mpLoadoutRow: HTMLElement;
  private readonly playBtnEl: HTMLElement;
  private readonly lanNoteEl: HTMLElement;
  private readonly lanPanelEl: HTMLElement;
  private readonly lanConnectViewEl: HTMLElement;
  private readonly lanLobbyViewEl: HTMLElement;
  private readonly lanHostInput: HTMLInputElement;
  private readonly lanNameInput: HTMLInputElement;
  private readonly lanConnMsgEl: HTMLElement;
  private readonly lanHostRoomBtn: HTMLElement;
  private readonly lanConnectBtn: HTMLElement;
  private readonly lanHostIpBannerEl: HTMLElement;
  private readonly lanHostedIpTextEl: HTMLElement;
  private readonly lanExtraIpsEl: HTMLElement;
  private readonly lanCopyIpBtn: HTMLElement;
  private readonly lanDisconnectBtn: HTMLElement;
  private readonly lanRoleBadgeEl: HTMLElement;
  private readonly lanBalanceBadgeEl: HTMLElement;
  private readonly lanPlayerListEl: HTMLElement;
  private readonly lanHostControlsEl: HTMLElement;
  private readonly lanClientWaitMsgEl: HTMLElement;
  private readonly lanModeTbBtn: HTMLElement;
  private readonly lanModeSdBtn: HTMLElement;
  private readonly lanMapRuinedBtn: HTMLElement;
  private readonly lanMapD2Btn: HTMLElement;
  private readonly lanWeatherDayBtn: HTMLElement;
  private readonly lanWeatherNightBtn: HTMLElement;
  private readonly lanFillBotsToggle: HTMLInputElement;
  private readonly lanStartBtn: HTMLElement;
  private lanTabSelected = false;
  private lanConnected = false;
  private readonly mapRuinedBtn: HTMLElement;
  private readonly mapD2Btn: HTMLElement;
  private readonly weatherDayBtn: HTMLElement;
  private readonly weatherNightBtn: HTMLElement;
  private readonly minimapLabelEl: HTMLElement;
  private readonly killFeedEl: HTMLElement;
  private readonly killFeedEntries: { el: HTMLElement; age: number }[] = [];
  private readonly modeTeamBattleBtn: HTMLElement;
  private readonly modeSdBtn: HTMLElement;
  private readonly modeSurvivalBtn: HTMLElement;
  private readonly survivalSubRow: HTMLElement;
  private readonly survSquadBtn: HTMLElement;
  private readonly survSoloBtn: HTMLElement;
  private readonly teamRedBtn: HTMLElement;
  private readonly teamGreenBtn: HTMLElement;
  private readonly menuLoadoutBtns: HTMLElement[];
  private readonly menuLoadoutDesc: HTMLElement;

  // Respawn UI
  private readonly respawnCountdownEl: HTMLElement;
  private readonly respawnLoadoutBtns: HTMLElement[];

  private readonly settingsModalEl: HTMLElement;
  private readonly creditsModalEl: HTMLElement;
  private readonly sensitivitySlider: HTMLInputElement;
  private readonly sensitivityValueEl: HTMLElement;
  private readonly volumeSlider: HTMLInputElement;
  private readonly volumeValueEl: HTMLElement;
  private readonly touchSensSlider: HTMLInputElement;
  private readonly touchSensValueEl: HTMLElement;
  private readonly touchOpacitySlider: HTMLInputElement;
  private readonly touchOpacityValueEl: HTMLElement;
  private readonly touchScaleSlider: HTMLInputElement;
  private readonly touchScaleValueEl: HTMLElement;
  private readonly autoFireToggle: HTMLInputElement;
  private readonly aimAssistToggle: HTMLInputElement;
  private readonly fpsToggle: HTMLInputElement;
  private readonly qualityValueEl: HTMLElement;
  private readonly qualityLowBtn: HTMLElement;
  private readonly qualityMedBtn: HTMLElement;
  private readonly qualityHighBtn: HTMLElement;
  private readonly fpsCounterEl: HTMLElement;
  private readonly musicVolumeSlider: HTMLInputElement;
  private readonly musicVolumeValueEl: HTMLElement;
  private readonly musicMuteToggle: HTMLInputElement;
  private readonly musicTrackNameEl: HTMLElement;
  private readonly customMusicInput: HTMLInputElement;
  private readonly hudMuteBtn: HTMLElement;
  private readonly hudMuteIconOnEl: HTMLElement;
  private readonly hudMuteIconOffEl: HTMLElement;
  private readonly menuKenburnsEl: HTMLElement;
  private readonly menuEmbersCanvas: HTMLCanvasElement;
  private readonly menuEmbersCtx: CanvasRenderingContext2D | null;
  private readonly splashEmbersCanvas: HTMLCanvasElement;
  private readonly splashEmbersCtx: CanvasRenderingContext2D | null;
  private readonly logoSparksCanvas: HTMLCanvasElement;
  private readonly logoSparksCtx: CanvasRenderingContext2D | null;
  private readonly splashLoaderWrapEl: HTMLElement;
  private readonly splashLoaderFillEl: HTMLElement;
  private readonly splashLoaderPctEl: HTMLElement;
  private readonly logoSparks: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    size: number;
    alpha: number;
    phase: number;
  }[] = [];
  private readonly menuEmbers: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    size: number;
    alpha: number;
    ember: boolean;
    phase: number;
  }[] = [];
  private currentSettings!: GameSettings;

  private readonly armorRowEl: HTMLElement;
  private readonly armorValueEl: HTMLElement;
  private readonly armorBarFillEl: HTMLElement;
  private readonly hpValueEl: HTMLElement;
  private readonly hpBarFillEl: HTMLElement;
  private readonly stanceBadgeEl: HTMLElement;

  private readonly slotPrimaryEl: HTMLElement;
  private readonly slotPistolEl: HTMLElement;
  private readonly weaponNameEl: HTMLElement;
  private readonly ammoMagEl: HTMLElement;
  private readonly ammoReserveEl: HTMLElement;
  private readonly gearFragEl: HTMLElement;
  private readonly gearUtilEl: HTMLElement;
  private readonly reloadIndicatorEl: HTMLElement;
  private readonly reloadTextEl: HTMLElement;
  private readonly reloadBarFillEl: HTMLElement;
  private readonly crosshairEl: HTMLElement;
  private readonly crosshairReticleParts: HTMLElement[];
  private readonly hitmarkerEl: HTMLElement;
  private readonly sniperScopeEl: HTMLElement;
  private readonly steadyAimBadgeEl: HTMLElement;
  private readonly allyMarkersEl: HTMLElement;
  private readonly allyTagPool = new Map<
    number,
    { root: HTMLElement; nameEl: HTMLElement; trackEl: HTMLElement; hpFillEl: HTMLElement }
  >();
  private readonly projVec = new THREE.Vector3();

  private readonly survivalPillEl: HTMLElement;
  private readonly teamBattlePillEl: HTMLElement;
  private readonly sdPillEl: HTMLElement;
  private readonly sdRedRoundsEl: HTMLElement;
  private readonly sdGreenRoundsEl: HTMLElement;
  private readonly sdRoundLabelEl: HTMLElement;
  private readonly sdBombStatusEl: HTMLElement;
  private readonly brPillEl: HTMLElement;
  private readonly brAliveEl: HTMLElement;
  private readonly brZoneLabelEl: HTMLElement;
  private readonly brKillsEl: HTMLElement;
  private readonly brWarmupPillEl: HTMLElement;
  private readonly brWarmupTimeEl: HTMLElement;
  private readonly brSkipWarmupBtn: HTMLElement;
  private readonly actionPromptEl: HTMLElement;
  private readonly actionPromptTextEl: HTMLElement;
  private readonly actionBarTrackEl: HTMLElement;
  private readonly actionBarFillEl: HTMLElement;
  private readonly spectateBarEl: HTMLElement;
  private readonly spectateTargetNameEl: HTMLElement;
  private readonly tbRedScoreEl: HTMLElement;
  private readonly tbGreenScoreEl: HTMLElement;
  private readonly waveNumEl: HTMLElement;
  private readonly hostileCountEl: HTMLElement;
  private readonly waveBannerEl: HTMLElement;
  private readonly pickupToastEl: HTMLElement;

  private readonly gameoverEyebrowEl: HTMLElement;
  private readonly gameoverTitleEl: HTMLElement;
  private readonly gameoverStampEl: HTMLElement;
  private readonly statLabel1El: HTMLElement;
  private readonly statLabel2El: HTMLElement;
  private readonly statWaveEl: HTMLElement;
  private readonly statBestWaveEl: HTMLElement;
  private readonly statKillsEl: HTMLElement;
  private readonly statHeadshotsEl: HTMLElement;

  private matchConfig: MatchConfig = {
    category: 'multiplayer',
    mapId: 'sector_d2',
    weather: 'night_sandstorm',
    mode: 'team_battle',
    survivalType: 'squad',
    playerTeam: 'green',
    loadoutId: 1,
    difficulty: 'normal',
  };

  private onPreviewChange?: (config: MatchConfig) => void;
  private onSettingsEmit?: (settings: GameSettings) => void;

  private currentSpread = 8;
  private hitmarkerTimer = 0;
  private damageFlashAlpha = 0;
  private bannerTimer = 0;
  private toastTimer = 0;
  private lastStanceText = '';
  private lastWeaponHudKey = '';
  private lastNvgKey = '';

  constructor(callbacks: {
    onPlay: (config: MatchConfig) => void;
    onPreviewChange: (config: MatchConfig) => void;
    onResume: () => void;
    onRestart: () => void;
    onMainMenu: () => void;
    onSelectRespawnLoadout: (loadoutId: LoadoutId) => void;
    onSettingsChange: (settings: GameSettings) => void;
    onAudioUnlockGesture: () => void;
    onCustomMusicSelected: (file: File) => void;
    onResetCustomMusic: () => void;
    onUiHover: () => void;
    onUiClick: () => void;
    onSkipWarmup: () => void;
    onLanHostRoom: (name: string, team: TeamColor) => void;
    onLanConnect: (host: string, name: string, team: TeamColor) => void;
    onLanDisconnect: () => void;
    onLanSwitchTeam: (team: TeamColor) => void;
    onLanConfigChange: (config: Partial<LanLobbyConfig>) => void;
    onLanStartMatch: () => void;
  }) {
    this.onPreviewChange = callbacks.onPreviewChange;
    this.onSettingsEmit = callbacks.onSettingsChange;
    this.hudEl = this.requireEl('hud');
    this.splashScreenEl = this.requireEl('splash-screen');
    this.playModalEl = this.requireEl('play-modal');
    this.playModalFooterEl = this.playModalEl.querySelector('.play-modal-footer') as HTMLElement;
    this.menuOverlayEl = this.requireEl('menu-overlay');
    this.pauseOverlayEl = this.requireEl('pause-overlay');
    this.respawnOverlayEl = this.requireEl('respawn-overlay');
    this.gameoverOverlayEl = this.requireEl('gameover-overlay');
    this.damageVignetteEl = this.requireEl('damage-vignette');
    this.nvgOverlayEl = this.requireEl('nvg-overlay');
    this.nvgFlashOverlayEl = this.requireEl('nvg-flash-overlay');
    this.nvgBadgeEl = this.requireEl('nvg-badge');
    this.nvgBarFillEl = this.requireEl('nvg-bar-fill');
    this.nvgPctEl = this.requireEl('nvg-pct');

    // Setup controls
    this.tabMpBtn = this.requireEl('tab-mp-btn');
    this.tabBrBtn = this.requireEl('tab-br-btn');
    this.tabLanBtn = this.requireEl('tab-lan-btn');
    this.mpModeRow = this.requireEl('mp-mode-row');
    this.mpMapRow = this.requireEl('mp-map-row');
    this.mpWeatherRow = this.requireEl('mp-weather-row');
    this.mpDifficultyRow = this.requireEl('mp-difficulty-row');
    this.diffEasyBtn = this.requireEl('diff-easy-btn');
    this.diffNormalBtn = this.requireEl('diff-normal-btn');
    this.diffHardBtn = this.requireEl('diff-hard-btn');
    this.mpLoadoutRow = this.requireEl('mp-loadout-row');
    this.playBtnEl = this.requireEl('play-btn');
    this.lanNoteEl = this.requireEl('lan-status-note');
    this.lanPanelEl = this.requireEl('lan-panel');
    this.lanConnectViewEl = this.requireEl('lan-connect-view');
    this.lanLobbyViewEl = this.requireEl('lan-lobby-view');
    this.lanHostInput = this.requireEl('lan-host-input') as HTMLInputElement;
    this.lanNameInput = this.requireEl('lan-name-input') as HTMLInputElement;
    this.lanConnMsgEl = this.requireEl('lan-conn-msg');
    this.lanHostRoomBtn = this.requireEl('lan-host-room-btn');
    this.lanConnectBtn = this.requireEl('lan-connect-btn');
    this.lanHostIpBannerEl = this.requireEl('lan-host-ip-banner');
    this.lanHostedIpTextEl = this.requireEl('lan-hosted-ip-text');
    this.lanExtraIpsEl = this.requireEl('lan-extra-ips-text');
    this.lanCopyIpBtn = this.requireEl('lan-copy-ip-btn');
    this.lanDisconnectBtn = this.requireEl('lan-disconnect-btn');
    this.lanRoleBadgeEl = this.requireEl('lan-role-badge');
    this.lanBalanceBadgeEl = this.requireEl('lan-balance-badge');
    this.lanPlayerListEl = this.requireEl('lan-player-list');
    this.lanHostControlsEl = this.requireEl('lan-host-controls');
    this.lanClientWaitMsgEl = this.requireEl('lan-client-wait-msg');
    this.lanModeTbBtn = this.requireEl('lan-mode-tb');
    this.lanModeSdBtn = this.requireEl('lan-mode-sd');
    this.lanMapRuinedBtn = this.requireEl('lan-map-ruined');
    this.lanMapD2Btn = this.requireEl('lan-map-d2');
    this.lanWeatherDayBtn = this.requireEl('lan-weather-day');
    this.lanWeatherNightBtn = this.requireEl('lan-weather-night');
    this.lanFillBotsToggle = this.requireEl('lan-fill-bots-toggle') as HTMLInputElement;
    this.lanStartBtn = this.requireEl('lan-start-btn');
    this.mapRuinedBtn = this.requireEl('map-ruined-btn');
    this.mapD2Btn = this.requireEl('map-d2-btn');
    this.weatherDayBtn = this.requireEl('weather-day-btn');
    this.weatherNightBtn = this.requireEl('weather-night-btn');
    this.minimapLabelEl = this.requireEl('minimap-label');
    this.killFeedEl = this.requireEl('kill-feed');
    this.modeTeamBattleBtn = this.requireEl('mode-teambattle-btn');
    this.modeSdBtn = this.requireEl('mode-sd-btn');
    this.modeSurvivalBtn = this.requireEl('mode-survival-btn');
    this.survivalSubRow = this.requireEl('squad-sub-row');
    this.survSquadBtn = this.requireEl('surv-squad-btn');
    this.survSoloBtn = this.requireEl('surv-solo-btn');
    this.teamRedBtn = this.requireEl('team-red-btn');
    this.teamGreenBtn = this.requireEl('team-green-btn');
    this.menuLoadoutBtns = [
      this.requireEl('menu-loadout-1'),
      this.requireEl('menu-loadout-2'),
      this.requireEl('menu-loadout-3'),
    ];
    this.menuLoadoutDesc = this.requireEl('menu-loadout-desc');

    this.respawnCountdownEl = this.requireEl('respawn-countdown');
    this.respawnLoadoutBtns = [
      this.requireEl('respawn-loadout-1'),
      this.requireEl('respawn-loadout-2'),
      this.requireEl('respawn-loadout-3'),
    ];

    this.settingsModalEl = this.requireEl('settings-modal');
    this.creditsModalEl = this.requireEl('credits-modal');
    this.sensitivitySlider = this.requireEl('sensitivity-slider') as HTMLInputElement;
    this.sensitivityValueEl = this.requireEl('sensitivity-value');
    this.volumeSlider = this.requireEl('volume-slider') as HTMLInputElement;
    this.volumeValueEl = this.requireEl('volume-value');
    this.touchSensSlider = this.requireEl('touch-sens-slider') as HTMLInputElement;
    this.touchSensValueEl = this.requireEl('touch-sens-value');
    this.touchOpacitySlider = this.requireEl('touch-opacity-slider') as HTMLInputElement;
    this.touchOpacityValueEl = this.requireEl('touch-opacity-value');
    this.touchScaleSlider = this.requireEl('touch-scale-slider') as HTMLInputElement;
    this.touchScaleValueEl = this.requireEl('touch-scale-value');
    this.autoFireToggle = this.requireEl('autofire-toggle') as HTMLInputElement;
    this.aimAssistToggle = this.requireEl('aimassist-toggle') as HTMLInputElement;
    this.fpsToggle = this.requireEl('fps-toggle') as HTMLInputElement;
    this.qualityValueEl = this.requireEl('quality-value');
    this.qualityLowBtn = this.requireEl('quality-low-btn');
    this.qualityMedBtn = this.requireEl('quality-med-btn');
    this.qualityHighBtn = this.requireEl('quality-high-btn');
    this.fpsCounterEl = this.requireEl('fps-counter');
    this.musicVolumeSlider = this.requireEl('music-volume-slider') as HTMLInputElement;
    this.musicVolumeValueEl = this.requireEl('music-volume-value');
    this.musicMuteToggle = this.requireEl('music-mute-toggle') as HTMLInputElement;
    this.musicTrackNameEl = this.requireEl('music-track-name');
    this.customMusicInput = this.requireEl('custom-music-input') as HTMLInputElement;
    this.hudMuteBtn = this.requireEl('hud-music-mute-btn');
    this.hudMuteIconOnEl = this.requireEl('hud-mute-icon-on');
    this.hudMuteIconOffEl = this.requireEl('hud-mute-icon-off');
    this.menuKenburnsEl = this.requireEl('menu-kenburns-bg');
    this.menuEmbersCanvas = this.requireEl('menu-embers-canvas') as HTMLCanvasElement;
    this.menuEmbersCtx = this.menuEmbersCanvas.getContext('2d');
    this.splashEmbersCanvas = this.requireEl('splash-embers-canvas') as HTMLCanvasElement;
    this.splashEmbersCtx = this.splashEmbersCanvas.getContext('2d');
    this.logoSparksCanvas = this.requireEl('logo-sparks-canvas') as HTMLCanvasElement;
    this.logoSparksCtx = this.logoSparksCanvas.getContext('2d');
    this.splashLoaderWrapEl = this.requireEl('splash-loader-wrap');
    this.splashLoaderFillEl = this.requireEl('splash-loader-fill');
    this.splashLoaderPctEl = this.requireEl('splash-loader-pct');
    this.initMenuEmbers();
    this.initMenuBackgroundAndSplash(callbacks.onAudioUnlockGesture);

    this.armorRowEl = this.requireEl('armor-row');
    this.armorValueEl = this.requireEl('armor-value');
    this.armorBarFillEl = this.requireEl('armor-bar-fill');
    this.hpValueEl = this.requireEl('hp-value');
    this.hpBarFillEl = this.requireEl('hp-bar-fill');
    this.stanceBadgeEl = this.requireEl('stance-badge');

    this.slotPrimaryEl = this.requireEl('slot-primary');
    this.slotPistolEl = this.requireEl('slot-pistol');
    this.weaponNameEl = this.requireEl('weapon-name-label');
    this.ammoMagEl = this.requireEl('ammo-mag');
    this.ammoReserveEl = this.requireEl('ammo-reserve');
    this.gearFragEl = this.requireEl('gear-frag');
    this.gearUtilEl = this.requireEl('gear-util');
    this.reloadIndicatorEl = this.requireEl('reload-indicator');
    this.reloadTextEl = this.requireEl('reload-text');
    this.reloadBarFillEl = this.requireEl('reload-bar-fill');
    this.crosshairEl = this.requireEl('crosshair');
    this.crosshairReticleParts = Array.from(
      this.crosshairEl.querySelectorAll('.ch-line, .ch-center-v, .ch-center-h')
    ) as HTMLElement[];
    this.hitmarkerEl = this.requireEl('hitmarker');
    this.sniperScopeEl = this.requireEl('sniper-scope-overlay');
    this.steadyAimBadgeEl = this.requireEl('steady-aim-badge');
    this.allyMarkersEl = this.requireEl('ally-markers');

    this.survivalPillEl = this.requireEl('survival-pill');
    this.teamBattlePillEl = this.requireEl('teambattle-pill');
    this.sdPillEl = this.requireEl('sd-pill');
    this.sdRedRoundsEl = this.requireEl('sd-red-rounds');
    this.sdGreenRoundsEl = this.requireEl('sd-green-rounds');
    this.sdRoundLabelEl = this.requireEl('sd-round-label');
    this.sdBombStatusEl = this.requireEl('sd-bomb-status');
    this.brPillEl = this.requireEl('br-pill');
    this.brAliveEl = this.requireEl('br-alive');
    this.brZoneLabelEl = this.requireEl('br-zone-label');
    this.brKillsEl = this.requireEl('br-kills');
    this.brWarmupPillEl = this.requireEl('br-warmup-pill');
    this.brWarmupTimeEl = this.requireEl('br-warmup-time');
    this.brSkipWarmupBtn = this.requireEl('br-skip-warmup-btn');
    this.brSkipWarmupBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onSkipWarmup();
    });
    this.brSkipWarmupBtn.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onSkipWarmup();
      },
      { passive: false }
    );
    this.actionPromptEl = this.requireEl('action-prompt');
    this.actionPromptTextEl = this.requireEl('action-prompt-text');
    this.actionBarTrackEl = this.requireEl('action-bar-track');
    this.actionBarFillEl = this.requireEl('action-bar-fill');
    this.spectateBarEl = this.requireEl('spectate-bar');
    this.spectateTargetNameEl = this.requireEl('spectate-target-name');
    this.tbRedScoreEl = this.requireEl('tb-red-score');
    this.tbGreenScoreEl = this.requireEl('tb-green-score');
    this.waveNumEl = this.requireEl('wave-num');
    this.hostileCountEl = this.requireEl('hostile-count');
    this.waveBannerEl = this.requireEl('wave-banner');
    this.pickupToastEl = this.requireEl('pickup-toast');

    this.gameoverEyebrowEl = this.requireEl('gameover-eyebrow');
    this.gameoverTitleEl = this.requireEl('gameover-title');
    this.gameoverStampEl = this.requireEl('gameover-stamp');
    this.statLabel1El = this.requireEl('stat-label-1');
    this.statLabel2El = this.requireEl('stat-label-2');
    this.statWaveEl = this.requireEl('stat-wave');
    this.statBestWaveEl = this.requireEl('stat-best-wave');
    this.statKillsEl = this.requireEl('stat-kills');
    this.statHeadshotsEl = this.requireEl('stat-headshots');

    const saved = this.loadSettings();
    this.currentSettings = saved;
    this.sensitivitySlider.value = String(saved.sensitivity);
    this.volumeSlider.value = String(saved.volume);
    this.musicVolumeSlider.value = String(saved.musicVolume);
    this.musicMuteToggle.checked = saved.musicMuted;
    this.touchSensSlider.value = String(saved.touchSensitivity);
    this.touchOpacitySlider.value = String(saved.touchOpacity);
    this.touchScaleSlider.value = String(saved.touchScale);
    this.autoFireToggle.checked = saved.autoFire;
    this.aimAssistToggle.checked = saved.aimAssist;
    this.fpsToggle.checked = saved.showFps;
    this.syncSettingsLabels(saved);
    callbacks.onSettingsChange(saved);

    // Subtle UI Hover / Tap SFX + Silent First-gesture Audio Unlock on Menu
    const onMenuGesture = (): void => {
      callbacks.onAudioUnlockGesture();
    };
    this.menuOverlayEl.addEventListener('pointerdown', onMenuGesture, { passive: true });

    const attachUiSfx = (container: HTMLElement): void => {
      container.addEventListener('pointerover', (e) => {
        const target = e.target as HTMLElement | null;
        if (target && target.closest('button')) {
          callbacks.onUiHover();
        }
      });
      container.addEventListener('click', (e) => {
        const target = e.target as HTMLElement | null;
        if (target && target.closest('button')) {
          onMenuGesture();
          callbacks.onUiClick();
        }
      });
    };
    attachUiSfx(this.menuOverlayEl);
    attachUiSfx(this.playModalEl);
    attachUiSfx(this.settingsModalEl);
    attachUiSfx(this.creditsModalEl);
    attachUiSfx(this.pauseOverlayEl);

    const onHudMuteTap = (e: Event): void => {
      e.preventDefault();
      e.stopPropagation();
      callbacks.onAudioUnlockGesture();
      this.toggleMusicMute();
      callbacks.onUiClick();
    };
    this.hudMuteBtn.addEventListener('touchstart', onHudMuteTap, { passive: false });
    this.hudMuteBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    this.hudMuteBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Ignore synthetic click immediately after touchstart
      if ((e as PointerEvent).pointerType === 'touch') return;
      callbacks.onAudioUnlockGesture();
      this.toggleMusicMute();
      callbacks.onUiClick();
    });

    this.requireEl('choose-music-btn').addEventListener('click', () => {
      this.customMusicInput.click();
    });
    this.customMusicInput.addEventListener('change', () => {
      const file = this.customMusicInput.files?.[0];
      if (!file) return;
      onMenuGesture();
      callbacks.onCustomMusicSelected(file);
      this.customMusicInput.value = '';
    });
    this.requireEl('reset-music-btn').addEventListener('click', () => {
      callbacks.onResetCustomMusic();
    });

    // Pre-match setup listeners
    this.tabMpBtn.addEventListener('click', () => {
      this.lanTabSelected = false;
      this.setCategory('multiplayer');
    });
    this.tabBrBtn.addEventListener('click', () => {
      this.lanTabSelected = false;
      this.setCategory('battle_royale');
    });
    this.tabLanBtn.addEventListener('click', () => {
      this.matchConfig.category = 'multiplayer';
      if (this.matchConfig.mode === 'battle_royale') {
        this.matchConfig.mode = 'team_battle';
      }
      this.lanTabSelected = true;
      this.syncSetupUI();
      this.onPreviewChange?.({ ...this.matchConfig });
    });

    try {
      const savedHost = localStorage.getItem('no_mercy_lan_host');
      const savedName = localStorage.getItem('no_mercy_lan_name');
      if (savedHost) this.lanHostInput.value = savedHost;
      if (savedName) this.lanNameInput.value = savedName;
      else this.lanNameInput.value = `OP-${Math.floor(10 + Math.random() * 89)}`;
    } catch {
      // ignore
    }

    this.lanHostRoomBtn.addEventListener('click', () => {
      const name = (this.lanNameInput.value.trim() || 'HOST').toUpperCase();
      try {
        localStorage.setItem('no_mercy_lan_name', name);
      } catch {
        // ignore
      }
      callbacks.onLanHostRoom(name, this.matchConfig.playerTeam);
    });

    this.lanCopyIpBtn.addEventListener('click', () => {
      const ipText = this.lanHostedIpTextEl.textContent || '';
      if (!ipText) return;
      try {
        void navigator.clipboard?.writeText(ipText);
      } catch {
        // ignore
      }
      this.lanCopyIpBtn.textContent = 'COPIED!';
      window.setTimeout(() => {
        this.lanCopyIpBtn.textContent = 'COPY';
      }, 1400);
    });

    this.lanConnectBtn.addEventListener('click', () => {
      const rawHost = this.lanHostInput.value.trim();
      const host = rawHost.includes(':') || !rawHost ? rawHost : `${rawHost}:8080`;
      if (host && host !== rawHost) this.lanHostInput.value = host;
      const name = (this.lanNameInput.value.trim() || 'OPERATOR').toUpperCase();
      try {
        localStorage.setItem('no_mercy_lan_host', host);
        localStorage.setItem('no_mercy_lan_name', name);
      } catch {
        // ignore
      }
      callbacks.onLanConnect(host, name, this.matchConfig.playerTeam);
    });
    this.lanDisconnectBtn.addEventListener('click', () => callbacks.onLanDisconnect());
    this.lanModeTbBtn.addEventListener('click', () =>
      callbacks.onLanConfigChange({ mode: 'team_battle' })
    );
    this.lanModeSdBtn.addEventListener('click', () =>
      callbacks.onLanConfigChange({ mode: 'search_destroy', mapId: 'sector_d2' })
    );
    this.lanMapRuinedBtn.addEventListener('click', () =>
      callbacks.onLanConfigChange({ mapId: 'ruined_city' })
    );
    this.lanMapD2Btn.addEventListener('click', () =>
      callbacks.onLanConfigChange({ mapId: 'sector_d2' })
    );
    this.lanWeatherDayBtn.addEventListener('click', () =>
      callbacks.onLanConfigChange({ weather: 'dust_day' })
    );
    this.lanWeatherNightBtn.addEventListener('click', () =>
      callbacks.onLanConfigChange({ weather: 'night_sandstorm' })
    );
    this.lanFillBotsToggle.addEventListener('change', () =>
      callbacks.onLanConfigChange({ fillBots: this.lanFillBotsToggle.checked })
    );
    this.lanStartBtn.addEventListener('click', () => callbacks.onLanStartMatch());

    this.mapRuinedBtn.addEventListener('click', () => this.setMap('ruined_city'));
    this.mapD2Btn.addEventListener('click', () => this.setMap('sector_d2'));
    this.weatherDayBtn.addEventListener('click', () => this.setWeather('dust_day'));
    this.weatherNightBtn.addEventListener('click', () => this.setWeather('night_sandstorm'));
    this.diffEasyBtn.addEventListener('click', () => this.setDifficulty('easy'));
    this.diffNormalBtn.addEventListener('click', () => this.setDifficulty('normal'));
    this.diffHardBtn.addEventListener('click', () => this.setDifficulty('hard'));
    this.modeTeamBattleBtn.addEventListener('click', () => this.setMode('team_battle'));
    this.modeSdBtn.addEventListener('click', () => this.setMode('search_destroy'));
    this.modeSurvivalBtn.addEventListener('click', () => this.setMode('survival'));
    this.survSquadBtn.addEventListener('click', () => this.setSurvivalType('squad'));
    this.survSoloBtn.addEventListener('click', () => this.setSurvivalType('solo'));
    this.teamRedBtn.addEventListener('click', () => {
      this.setPlayerTeam('red');
      if (this.lanConnected) callbacks.onLanSwitchTeam('red');
    });
    this.teamGreenBtn.addEventListener('click', () => {
      this.setPlayerTeam('green');
      if (this.lanConnected) callbacks.onLanSwitchTeam('green');
    });

    ([1, 2, 3] as LoadoutId[]).forEach((id, idx) => {
      this.menuLoadoutBtns[idx].addEventListener('click', () => this.setMenuLoadout(id));
      this.respawnLoadoutBtns[idx].addEventListener('click', () => {
        this.setRespawnLoadoutHighlight(id);
        callbacks.onSelectRespawnLoadout(id);
      });
    });

    this.syncSetupUI();

    // Main Menu action buttons
    this.requireEl('home-play-open-btn').addEventListener('click', () => this.openPlayModal());
    this.requireEl('play-modal-close-btn').addEventListener('click', () => this.closeModals());
    this.playModalEl.addEventListener('click', (e) => {
      if (e.target === this.playModalEl) this.closeModals();
    });
    this.requireEl('play-btn').addEventListener('click', () => {
      this.closeModals();
      callbacks.onPlay({ ...this.matchConfig });
    });
    this.requireEl('settings-btn').addEventListener('click', () => this.openSettings());
    this.requireEl('credits-btn').addEventListener('click', () => this.openCredits());

    // Pause Menu buttons
    this.requireEl('resume-btn').addEventListener('click', () => {
      this.closeModals();
      callbacks.onResume();
    });
    this.requireEl('pause-restart-btn').addEventListener('click', () => {
      this.closeModals();
      callbacks.onRestart();
    });
    this.requireEl('pause-settings-btn').addEventListener('click', () => this.openSettings());
    this.requireEl('pause-mainmenu-btn').addEventListener('click', () => {
      this.closeModals();
      callbacks.onMainMenu();
    });

    // Game Over buttons
    this.requireEl('kia-restart-btn').addEventListener('click', () => {
      this.closeModals();
      callbacks.onRestart();
    });
    this.requireEl('kia-mainmenu-btn').addEventListener('click', () => {
      this.closeModals();
      callbacks.onMainMenu();
    });

    // Modal closes
    this.requireEl('settings-close-btn').addEventListener('click', () => this.closeModals());
    this.requireEl('settings-done-btn').addEventListener('click', () => this.closeModals());
    this.requireEl('credits-close-btn').addEventListener('click', () => this.closeModals());
    this.requireEl('credits-done-btn').addEventListener('click', () => this.closeModals());

    const emitSettings = (): void => {
      const next: GameSettings = {
        ...this.currentSettings,
        sensitivity: Number(this.sensitivitySlider.value),
        volume: Number(this.volumeSlider.value),
        musicVolume: Number(this.musicVolumeSlider.value),
        musicMuted: this.musicMuteToggle.checked,
        touchSensitivity: Number(this.touchSensSlider.value),
        touchOpacity: Number(this.touchOpacitySlider.value),
        touchScale: Number(this.touchScaleSlider.value),
        autoFire: this.autoFireToggle.checked,
        aimAssist: this.aimAssistToggle.checked,
        showFps: this.fpsToggle.checked,
      };
      this.currentSettings = next;
      this.syncSettingsLabels(next);
      this.saveSettings(next);
      callbacks.onSettingsChange(next);
    };

    const setQuality = (quality: GraphicsQuality): void => {
      this.currentSettings = { ...this.currentSettings, quality };
      this.syncSettingsLabels(this.currentSettings);
      this.saveSettings(this.currentSettings);
      callbacks.onSettingsChange(this.currentSettings);
    };

    this.qualityLowBtn.addEventListener('click', () => setQuality('low'));
    this.qualityMedBtn.addEventListener('click', () => setQuality('medium'));
    this.qualityHighBtn.addEventListener('click', () => setQuality('high'));

    this.sensitivitySlider.addEventListener('input', emitSettings);
    this.volumeSlider.addEventListener('input', emitSettings);
    this.musicVolumeSlider.addEventListener('input', emitSettings);
    this.musicMuteToggle.addEventListener('change', emitSettings);
    this.touchSensSlider.addEventListener('input', emitSettings);
    this.touchOpacitySlider.addEventListener('input', emitSettings);
    this.touchScaleSlider.addEventListener('input', emitSettings);
    this.autoFireToggle.addEventListener('change', emitSettings);
    this.aimAssistToggle.addEventListener('change', emitSettings);
    this.fpsToggle.addEventListener('change', emitSettings);
  }

  private setCategory(category: TopCategory): void {
    this.matchConfig.category = category;
    if (category === 'battle_royale') {
      this.matchConfig.mode = 'battle_royale';
    } else if (this.matchConfig.mode === 'battle_royale') {
      this.matchConfig.mode = 'team_battle';
    }
    this.syncSetupUI();
    this.onPreviewChange?.({ ...this.matchConfig });
  }

  private setMap(mapId: MapId): void {
    this.matchConfig.mapId = mapId;
    this.syncSetupUI();
    this.onPreviewChange?.({ ...this.matchConfig });
  }

  private setWeather(weather: WeatherMode): void {
    this.matchConfig.weather = weather;
    this.syncSetupUI();
    this.onPreviewChange?.({ ...this.matchConfig });
  }

  private setDifficulty(difficulty: DifficultyLevel): void {
    this.matchConfig.difficulty = difficulty;
    this.syncSetupUI();
  }

  private setMode(mode: GameMode): void {
    this.matchConfig.mode = mode;
    if (mode === 'search_destroy') {
      this.matchConfig.mapId = 'sector_d2';
    }
    this.syncSetupUI();
    this.onPreviewChange?.({ ...this.matchConfig });
  }

  private setSurvivalType(type: SurvivalType): void {
    this.matchConfig.survivalType = type;
    this.syncSetupUI();
  }

  private setPlayerTeam(team: TeamColor): void {
    this.matchConfig.playerTeam = team;
    this.syncSetupUI();
  }

  private setMenuLoadout(id: LoadoutId): void {
    this.matchConfig.loadoutId = id;
    this.syncSetupUI();
  }

  public setRespawnLoadoutHighlight(id: LoadoutId): void {
    this.respawnLoadoutBtns.forEach((btn, idx) => {
      btn.classList.toggle('active', idx + 1 === id);
    });
  }

  public updateRespawnCountdown(seconds: number): void {
    this.respawnCountdownEl.textContent = String(Math.max(1, Math.ceil(seconds)));
  }

  public getSelectedLoadoutId(): LoadoutId {
    return this.matchConfig.loadoutId;
  }

  public setHostedIpDisplay(hostAddr: string | null, allIps: LanIpEntry[] = []): void {
    if (!hostAddr) {
      this.lanHostIpBannerEl.classList.add('hidden');
      this.lanHostedIpTextEl.textContent = '';
      this.lanExtraIpsEl.textContent = '';
      return;
    }
    this.lanHostIpBannerEl.classList.remove('hidden');
    this.lanHostedIpTextEl.textContent = hostAddr;
    if (allIps.length > 1) {
      this.lanExtraIpsEl.textContent = allIps
        .map((e) => `${e.iface}: ${e.address}`)
        .join(' · ');
    } else {
      this.lanExtraIpsEl.textContent =
        allIps.length === 1 ? `INTERFACE: ${allIps[0].iface}` : 'HOTSPOT / WI-FI READY';
    }
  }

  public prefillHostInput(addr: string): void {
    this.lanHostInput.value = addr;
  }

  public setLanConnectionState(phase: ConnectionPhase, message: string): void {
    this.lanConnected = phase === 'connected';
    this.lanConnectViewEl.classList.toggle('hidden', this.lanConnected);
    this.lanLobbyViewEl.classList.toggle('hidden', !this.lanConnected);

    if (!this.lanConnected && phase !== 'connecting') {
      this.setHostedIpDisplay(null);
    }

    if (phase === 'error' || phase === 'connecting') {
      this.lanConnMsgEl.classList.remove('hidden');
      this.lanConnMsgEl.classList.toggle('info', phase === 'connecting');
      this.lanConnMsgEl.textContent = message;
      this.lanConnectBtn.textContent =
        phase === 'error' ? 'REJOIN ROOM' : 'CONNECTING...';
    } else if (phase === 'disconnected') {
      this.lanConnMsgEl.classList.toggle('hidden', message === 'OFFLINE');
      this.lanConnMsgEl.classList.remove('info');
      this.lanConnMsgEl.textContent = message;
      this.lanConnectBtn.textContent = 'JOIN ROOM';
    } else {
      this.lanConnMsgEl.classList.add('hidden');
    }
    this.syncSetupUI();
  }

  public setLanLobbyState(lobby: LanLobbyState, localPlayerId: number | null): void {
    const isHost = lobby.hostId !== null && lobby.hostId === localPlayerId;
    let redCount = 0;
    let greenCount = 0;

    this.lanPlayerListEl.innerHTML = '';
    for (const p of lobby.players) {
      if (p.team === 'red') redCount++;
      else greenCount++;

      const chip = document.createElement('div');
      chip.className = `lan-player-chip ${p.team}`;
      const tags: string[] = [];
      if (p.isHost) tags.push('HOST');
      if (p.id === localPlayerId) tags.push('YOU');
      chip.textContent = `${p.name}${tags.length > 0 ? ` (${tags.join('/')})` : ''}`;
      this.lanPlayerListEl.appendChild(chip);

      if (p.id === localPlayerId) {
        this.matchConfig.playerTeam = p.team;
      }
    }

    this.lanRoleBadgeEl.textContent = isHost ? 'HOST // LOBBY CONTROL' : 'CLIENT // CONNECTED';
    this.lanBalanceBadgeEl.textContent = `RED ${redCount} · GREEN ${greenCount}`;

    this.lanHostControlsEl.classList.toggle('locked', !isHost);
    this.lanClientWaitMsgEl.classList.toggle('hidden', isHost);
    this.lanStartBtn.classList.toggle('hidden', !isHost);

    this.lanModeTbBtn.classList.toggle('active', lobby.config.mode === 'team_battle');
    this.lanModeSdBtn.classList.toggle('active', lobby.config.mode === 'search_destroy');
    this.lanMapRuinedBtn.classList.toggle('active', lobby.config.mapId === 'ruined_city');
    this.lanMapD2Btn.classList.toggle('active', lobby.config.mapId === 'sector_d2');
    this.lanWeatherDayBtn.classList.toggle('active', lobby.config.weather === 'dust_day');
    this.lanWeatherNightBtn.classList.toggle('active', lobby.config.weather === 'night_sandstorm');
    this.lanFillBotsToggle.checked = lobby.config.fillBots;
    this.syncSetupUI();
  }

  private syncSetupUI(): void {
    const isLan = this.lanTabSelected;
    const isBR = !isLan && this.matchConfig.category === 'battle_royale';
    const isMP = !isLan && !isBR;

    this.tabMpBtn.classList.toggle('active', isMP);
    this.tabBrBtn.classList.toggle('active', isBR);
    this.tabLanBtn.classList.toggle('active', isLan);

    this.lanPanelEl.classList.toggle('hidden', !isLan);
    this.playBtnEl.classList.toggle('hidden', isLan);
    this.playModalFooterEl.classList.toggle('hidden', isLan);

    this.mpModeRow.classList.toggle('hidden', !isMP);
    this.mpMapRow.classList.toggle('hidden', !isMP);
    this.mpWeatherRow.classList.toggle('hidden', isLan);
    this.mpDifficultyRow.classList.toggle('hidden', isLan);
    this.mpLoadoutRow.classList.toggle('hidden', isBR);

    this.mapRuinedBtn.classList.toggle('active', this.matchConfig.mapId === 'ruined_city');
    this.mapD2Btn.classList.toggle('active', this.matchConfig.mapId === 'sector_d2');
    this.weatherDayBtn.classList.toggle('active', this.matchConfig.weather === 'dust_day');
    this.weatherNightBtn.classList.toggle('active', this.matchConfig.weather === 'night_sandstorm');
    this.diffEasyBtn.classList.toggle('active', this.matchConfig.difficulty === 'easy');
    this.diffNormalBtn.classList.toggle('active', this.matchConfig.difficulty === 'normal');
    this.diffHardBtn.classList.toggle('active', this.matchConfig.difficulty === 'hard');
    this.minimapLabelEl.textContent = isBR
      ? 'DESERT BR'
      : this.matchConfig.mapId === 'sector_d2'
        ? 'SECTOR D2'
        : 'RUINED CITY';

    this.modeTeamBattleBtn.classList.toggle('active', this.matchConfig.mode === 'team_battle');
    this.modeSdBtn.classList.toggle('active', this.matchConfig.mode === 'search_destroy');
    this.modeSurvivalBtn.classList.toggle('active', this.matchConfig.mode === 'survival');

    const showSquadRow = !isLan && (isBR || this.matchConfig.mode === 'survival');
    this.survivalSubRow.classList.toggle('hidden', !showSquadRow);
    this.survSquadBtn.textContent = isBR ? 'SQUAD (4)' : 'SQUAD (3)';
    this.survSquadBtn.classList.toggle('active', this.matchConfig.survivalType === 'squad');
    this.survSoloBtn.classList.toggle('active', this.matchConfig.survivalType === 'solo');
    this.teamRedBtn.classList.toggle('active', this.matchConfig.playerTeam === 'red');
    this.teamGreenBtn.classList.toggle('active', this.matchConfig.playerTeam === 'green');

    this.menuLoadoutBtns.forEach((btn, idx) => {
      btn.classList.toggle('active', idx + 1 === this.matchConfig.loadoutId);
    });

    if (isBR) {
      this.menuLoadoutDesc.textContent =
        'START WITH PISTOL · SCAVENGE RIFLES / ARMOR / LOOT · SURVIVE RED SMOKE ZONE';
      this.lanNoteEl.textContent = '16 COMBATANTS (15 AI BOTS) · HELICOPTER DROP · NO INTERNET REQUIRED';
    } else if (isLan) {
      const spec = LOADOUTS[this.matchConfig.loadoutId];
      this.menuLoadoutDesc.textContent = `${spec.primaryLabel} · P226 PISTOL · ${spec.fragCount} FRAG`;
      this.lanNoteEl.textContent = this.lanConnected
        ? 'LAN SESSION READY · 20HZ LOCAL WI-FI / HOTSPOT SYNC'
        : 'HOST ON PHONE HOTSPOT OR JOIN LOCAL SERVER · ZERO INTERNET';
    } else {
      const spec = LOADOUTS[this.matchConfig.loadoutId];
      const utilText = spec.utilityCount > 0 ? `${spec.utilityCount} ${spec.utilityLabel}` : 'NO UTILITY';
      this.menuLoadoutDesc.textContent = `${spec.primaryLabel} · P226 PISTOL · ${spec.fragCount} FRAG · ${utilText}`;
      this.lanNoteEl.textContent =
        this.matchConfig.mode === 'search_destroy'
          ? 'SEARCH & DESTROY (FIRST TO 5 ROUNDS) · BOT MATCH + LOCAL LAN READY'
          : 'BOT MATCH + LOCAL LAN READY · NO INTERNET REQUIRED';
    }
  }

  private openPlayModal(): void {
    this.settingsModalEl.classList.add('hidden');
    this.creditsModalEl.classList.add('hidden');
    this.playModalEl.classList.remove('hidden');
  }

  private openSettings(): void {
    this.playModalEl.classList.add('hidden');
    this.creditsModalEl.classList.add('hidden');
    this.settingsModalEl.classList.remove('hidden');
  }

  private openCredits(): void {
    this.playModalEl.classList.add('hidden');
    this.settingsModalEl.classList.add('hidden');
    this.creditsModalEl.classList.remove('hidden');
  }

  public toggleMusicMute(): void {
    const next: GameSettings = {
      ...this.currentSettings,
      musicMuted: !this.currentSettings.musicMuted,
    };
    this.currentSettings = next;
    this.musicMuteToggle.checked = next.musicMuted;
    this.syncSettingsLabels(next);
    this.saveSettings(next);
    this.onSettingsEmit?.(next);
  }

  public setTouchMode(active: boolean): void {
    this.hudEl.classList.toggle('touch-mode', active);
  }

  private requireEl(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing required HUD element #${id}`);
    return el;
  }

  private loadSettings(): GameSettings {
    const isTouch = isLikelyTouchDevice();
    const defaults: GameSettings = {
      sensitivity: 1.0,
      volume: 0.75,
      musicVolume: 0.45,
      musicMuted: false,
      quality: isTouch ? 'medium' : 'high',
      showFps: false,
      autoFire: false,
      aimAssist: isTouch,
      touchSensitivity: 1.0,
      touchOpacity: 0.78,
      touchScale: 1.0,
    };
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GameSettings>;
        const quality: GraphicsQuality =
          parsed.quality === 'low' || parsed.quality === 'medium' || parsed.quality === 'high'
            ? parsed.quality
            : defaults.quality;
        return {
          sensitivity:
            typeof parsed.sensitivity === 'number'
              ? Math.max(0.25, Math.min(2.5, parsed.sensitivity))
              : defaults.sensitivity,
          volume:
            typeof parsed.volume === 'number'
              ? Math.max(0, Math.min(1, parsed.volume))
              : defaults.volume,
          musicVolume:
            typeof parsed.musicVolume === 'number'
              ? Math.max(0, Math.min(1, parsed.musicVolume))
              : defaults.musicVolume,
          musicMuted:
            typeof parsed.musicMuted === 'boolean' ? parsed.musicMuted : defaults.musicMuted,
          quality,
          showFps: typeof parsed.showFps === 'boolean' ? parsed.showFps : defaults.showFps,
          autoFire: typeof parsed.autoFire === 'boolean' ? parsed.autoFire : defaults.autoFire,
          aimAssist: typeof parsed.aimAssist === 'boolean' ? parsed.aimAssist : defaults.aimAssist,
          touchSensitivity:
            typeof parsed.touchSensitivity === 'number'
              ? Math.max(0.3, Math.min(2.5, parsed.touchSensitivity))
              : defaults.touchSensitivity,
          touchOpacity:
            typeof parsed.touchOpacity === 'number'
              ? Math.max(0.35, Math.min(1, parsed.touchOpacity))
              : defaults.touchOpacity,
          touchScale:
            typeof parsed.touchScale === 'number'
              ? Math.max(0.75, Math.min(1.35, parsed.touchScale))
              : defaults.touchScale,
        };
      }
    } catch {
      // Ignore storage errors
    }
    return defaults;
  }

  private saveSettings(settings: GameSettings): void {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors
    }
  }

  public getBestWave(): number {
    try {
      const val = Number(localStorage.getItem(BEST_WAVE_STORAGE_KEY) || '1');
      return Number.isFinite(val) && val >= 1 ? Math.floor(val) : 1;
    } catch {
      return 1;
    }
  }

  public recordBestWave(wave: number): number {
    const prev = this.getBestWave();
    const best = Math.max(prev, wave);
    try {
      localStorage.setItem(BEST_WAVE_STORAGE_KEY, String(best));
    } catch {
      // Ignore storage errors
    }
    return best;
  }

  private syncSettingsLabels(settings: GameSettings): void {
    this.sensitivityValueEl.textContent = `${settings.sensitivity.toFixed(2)}x`;
    this.volumeValueEl.textContent = `${Math.round(settings.volume * 100)}%`;
    this.musicVolumeValueEl.textContent = `${Math.round(settings.musicVolume * 100)}%`;
    this.touchSensValueEl.textContent = `${settings.touchSensitivity.toFixed(2)}x`;
    this.touchOpacityValueEl.textContent = `${Math.round(settings.touchOpacity * 100)}%`;
    this.touchScaleValueEl.textContent = `${settings.touchScale.toFixed(2)}x`;
    this.qualityValueEl.textContent = settings.quality.toUpperCase();
    this.qualityLowBtn.classList.toggle('active', settings.quality === 'low');
    this.qualityMedBtn.classList.toggle('active', settings.quality === 'medium');
    this.qualityHighBtn.classList.toggle('active', settings.quality === 'high');
    this.fpsCounterEl.classList.toggle('hidden', !settings.showFps);

    this.hudMuteBtn.classList.toggle('muted', settings.musicMuted);
    this.hudMuteIconOnEl.classList.toggle('hidden', settings.musicMuted);
    this.hudMuteIconOffEl.classList.toggle('hidden', !settings.musicMuted);
  }

  public setMusicTrackLabel(label: string): void {
    this.musicTrackNameEl.textContent = label;
  }

  private initMenuBackgroundAndSplash(onAudioUnlock: () => void): void {
    const splashBg = this.splashScreenEl.querySelector('.splash-bg') as HTMLElement | null;
    if (splashBg) {
      splashBg.style.backgroundImage = "url('./images/home.png')";
    }
    this.menuKenburnsEl.style.backgroundImage = "url('./images/home.png')";
    this.menuKenburnsEl.classList.remove('hidden');

    // Silent audio unlock on very first tap anywhere during splash
    this.splashScreenEl.addEventListener(
      'pointerdown',
      () => onAudioUnlock(),
      { passive: true }
    );

    // Step A (0-5s): pure fullscreen home.png + subtle zoom + embers
    // Step B (at 5s): reveal sleek crimson/metallic loader filling 0% -> 100%
    // Step C (at 100%): fade out loader & splash, reveal Home screen with animated logo + START button
    const SPLASH_ART_MS = 5000;
    const LOADER_DURATION_MS = 1600;

    window.setTimeout(() => {
      this.splashLoaderWrapEl.classList.add('active');
      const loadStart = performance.now();

      const stepLoader = (now: number): void => {
        const t = Math.min(1, (now - loadStart) / LOADER_DURATION_MS);
        const eased = 1 - Math.pow(1 - t, 2.1);
        const pct = Math.min(100, Math.round(eased * 100));
        this.splashLoaderFillEl.style.width = `${pct}%`;
        this.splashLoaderPctEl.textContent = `${pct}%`;

        if (t < 1) {
          requestAnimationFrame(stepLoader);
          return;
        }

        window.setTimeout(() => {
          this.splashLoaderWrapEl.classList.add('complete');
          this.menuOverlayEl.classList.add('home-revealed');
          this.splashScreenEl.classList.add('fade-out');
          window.setTimeout(() => {
            this.splashScreenEl.classList.add('hidden');
          }, 650);
        }, 200);
      };

      requestAnimationFrame(stepLoader);
    }, SPLASH_ART_MS);
  }

  private initMenuEmbers(): void {
    for (let i = 0; i < 42; i++) {
      const ember = i % 3 !== 0;
      this.menuEmbers.push({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.35) * 0.018,
        vy: ember ? -(0.025 + Math.random() * 0.055) : 0.01 + Math.random() * 0.022,
        size: ember ? 1.5 + Math.random() * 2.4 : 1.2 + Math.random() * 1.8,
        alpha: ember ? 0.35 + Math.random() * 0.55 : 0.16 + Math.random() * 0.24,
        ember,
        phase: Math.random() * Math.PI * 2,
      });
    }

    for (let i = 0; i < 26; i++) {
      this.logoSparks.push({
        x: 0.08 + Math.random() * 0.84,
        y: 0.2 + Math.random() * 0.72,
        vx: (Math.random() - 0.28) * 0.08,
        vy: -(0.08 + Math.random() * 0.14),
        size: 1.1 + Math.random() * 2.2,
        alpha: 0.45 + Math.random() * 0.52,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private drawEmberField(ctx: CanvasRenderingContext2D, w: number, h: number, elapsed: number): void {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < this.menuEmbers.length; i++) {
      const p = this.menuEmbers[i];
      const px = p.x * w;
      const py = p.y * h;
      const flicker = p.ember ? 0.65 + 0.35 * Math.sin(elapsed * 7 + p.phase) : 1;
      const a = p.alpha * flicker;

      if (p.ember) {
        ctx.fillStyle = `rgba(255, 58, 46, ${a.toFixed(2)})`;
        ctx.shadowColor = 'rgba(255, 38, 38, 0.85)';
        ctx.shadowBlur = 7;
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.shadowBlur = 0;
        ctx.fillStyle = `rgba(170, 176, 185, ${a.toFixed(2)})`;
        ctx.fillRect(px, py, p.size, p.size);
      }
    }
    ctx.shadowBlur = 0;
  }

  public updateMenuEmbers(dt: number, elapsed: number): void {
    const w = window.innerWidth;
    const h = window.innerHeight;

    for (let i = 0; i < this.menuEmbers.length; i++) {
      const p = this.menuEmbers[i];
      p.x += (p.vx + Math.sin(elapsed * 0.8 + p.phase) * 0.008) * dt;
      p.y += p.vy * dt;

      if (p.y < -0.04) p.y = 1.04;
      if (p.y > 1.04) p.y = -0.04;
      if (p.x < -0.04) p.x = 1.04;
      if (p.x > 1.04) p.x = -0.04;
    }

    if (this.splashEmbersCtx && !this.splashScreenEl.classList.contains('hidden')) {
      if (this.splashEmbersCanvas.width !== w || this.splashEmbersCanvas.height !== h) {
        this.splashEmbersCanvas.width = w;
        this.splashEmbersCanvas.height = h;
      }
      this.drawEmberField(this.splashEmbersCtx, w, h, elapsed);
    }

    if (this.menuEmbersCtx) {
      if (this.menuEmbersCanvas.width !== w || this.menuEmbersCanvas.height !== h) {
        this.menuEmbersCanvas.width = w;
        this.menuEmbersCanvas.height = h;
      }
      this.drawEmberField(this.menuEmbersCtx, w, h, elapsed);
    }

    if (this.logoSparksCtx && this.menuOverlayEl.classList.contains('home-revealed')) {
      const lw = Math.max(240, Math.round(this.logoSparksCanvas.clientWidth || 560));
      const lh = Math.max(100, Math.round(this.logoSparksCanvas.clientHeight || 190));
      if (this.logoSparksCanvas.width !== lw || this.logoSparksCanvas.height !== lh) {
        this.logoSparksCanvas.width = lw;
        this.logoSparksCanvas.height = lh;
      }

      const lctx = this.logoSparksCtx;
      lctx.clearRect(0, 0, lw, lh);
      for (let i = 0; i < this.logoSparks.length; i++) {
        const s = this.logoSparks[i];
        s.x += (s.vx + Math.sin(elapsed * 1.4 + s.phase) * 0.025) * dt;
        s.y += s.vy * dt;
        if (s.y < -0.08) {
          s.y = 0.96;
          s.x = 0.08 + Math.random() * 0.84;
        }
        if (s.x < -0.05) s.x = 1.05;
        if (s.x > 1.05) s.x = -0.05;

        const sx = s.x * lw;
        const sy = s.y * lh;
        const edgeFade = Math.sin(Math.max(0, Math.min(1, 1 - s.y)) * Math.PI);
        const pulse = 0.55 + 0.45 * Math.sin(elapsed * 9 + s.phase);
        const alpha = Math.max(0.05, s.alpha * pulse * Math.max(0.25, edgeFade));

        lctx.fillStyle = i % 4 === 0 ? `rgba(255, 196, 170, ${alpha.toFixed(2)})` : `rgba(255, 48, 58, ${alpha.toFixed(2)})`;
        lctx.shadowColor = 'rgba(255, 36, 48, 0.95)';
        lctx.shadowBlur = 9;
        lctx.beginPath();
        lctx.arc(sx, sy, s.size, 0, Math.PI * 2);
        lctx.fill();
      }
      lctx.shadowBlur = 0;
    }
  }

  public updateFps(fps: number): void {
    if (!this.currentSettings?.showFps) return;
    this.fpsCounterEl.textContent = `${Math.round(fps)} FPS`;
  }

  public closeModals(): void {
    this.playModalEl.classList.add('hidden');
    this.settingsModalEl.classList.add('hidden');
    this.creditsModalEl.classList.add('hidden');
  }

  public setScreenMode(mode: ScreenMode, stats?: MatchEndStats): void {
    this.menuOverlayEl.classList.toggle('hidden', mode !== 'menu');
    this.pauseOverlayEl.classList.toggle('hidden', mode !== 'paused');
    this.respawnOverlayEl.classList.toggle('hidden', mode !== 'respawning');
    this.gameoverOverlayEl.classList.toggle('hidden', mode !== 'gameover');
    this.hudEl.classList.toggle('hidden', mode !== 'playing');
    document.body.classList.toggle('in-match', mode === 'playing' || mode === 'respawning');

    if (mode === 'playing') {
      this.closeModals();
    } else if (mode === 'gameover' && stats) {
      this.gameoverEyebrowEl.textContent = stats.eyebrow;
      this.gameoverTitleEl.textContent = stats.title;
      this.gameoverTitleEl.classList.toggle('victory', stats.isVictory);
      this.gameoverStampEl.textContent = stats.stamp;
      this.statLabel1El.textContent = stats.label1;
      this.statWaveEl.textContent = stats.val1;
      this.statLabel2El.textContent = stats.label2;
      this.statBestWaveEl.textContent = stats.val2;
      this.statKillsEl.textContent = String(stats.kills);
      this.statHeadshotsEl.textContent = String(stats.headshots);
    }
  }

  public setModeHeader(mode: GameMode): void {
    this.survivalPillEl.classList.toggle('hidden', mode !== 'survival');
    this.teamBattlePillEl.classList.toggle('hidden', mode !== 'team_battle');
    this.sdPillEl.classList.toggle('hidden', mode !== 'search_destroy');
    this.sdBombStatusEl.classList.toggle('hidden', mode !== 'search_destroy');
    this.brPillEl.classList.toggle('hidden', mode !== 'battle_royale');
    if (mode !== 'battle_royale') {
      this.brWarmupPillEl.classList.add('hidden');
    }
  }

  public setArmor(armor: number, showBar: boolean): void {
    this.armorRowEl.classList.toggle('hidden', !showBar);
    const clamped = Math.max(0, Math.min(100, Math.round(armor)));
    this.armorValueEl.textContent = `ARM ${clamped}`;
    this.armorBarFillEl.style.width = `${clamped}%`;
  }

  public setSearchDestroyStatus(
    redRounds: number,
    greenRounds: number,
    roundNum: number,
    planted: boolean,
    fuseSeconds: number,
    siteLabel: string,
    isAttacker: boolean
  ): void {
    this.sdRedRoundsEl.textContent = String(redRounds);
    this.sdGreenRoundsEl.textContent = String(greenRounds);
    this.sdRoundLabelEl.textContent = `RND ${roundNum} · FIRST TO 5`;
    this.sdBombStatusEl.classList.toggle('armed', planted);
    if (planted) {
      this.sdBombStatusEl.textContent = `C4 ARMED AT SITE ${siteLabel} // ${Math.ceil(fuseSeconds)}s`;
    } else {
      this.sdBombStatusEl.textContent = isAttacker
        ? 'ATTACKERS: PLANT C4 AT SITE A OR B'
        : 'DEFENDERS: PROTECT SITE A & B';
    }
  }

  public setBRStatus(alive: number, zonePhase: number, kills: number): void {
    this.brAliveEl.textContent = String(alive);
    this.brZoneLabelEl.textContent = `RED ZONE P${zonePhase}`;
    this.brKillsEl.textContent = String(kills);
  }

  public setBRWarmup(active: boolean, secondsLeft: number): void {
    this.brWarmupPillEl.classList.toggle('hidden', !active);
    if (active) {
      const secs = Math.max(0, Math.ceil(secondsLeft));
      this.brWarmupTimeEl.textContent = `00:${String(secs).padStart(2, '0')}`;
    }
  }

  public setActionPrompt(text: string | null, progress01 = 0): void {
    if (!text) {
      this.actionPromptEl.classList.add('hidden');
      return;
    }
    this.actionPromptEl.classList.remove('hidden');
    this.actionPromptTextEl.textContent = text;
    const showBar = progress01 > 0.01;
    this.actionBarTrackEl.classList.toggle('hidden', !showBar);
    this.actionBarFillEl.style.width = `${Math.min(100, Math.round(progress01 * 100))}%`;
  }

  public setSpectateTarget(name: string | null): void {
    if (!name) {
      this.spectateBarEl.classList.add('hidden');
      return;
    }
    this.spectateBarEl.classList.remove('hidden');
    this.spectateTargetNameEl.textContent = name;
  }

  public setTeamBattleScores(redKills: number, greenKills: number): void {
    this.tbRedScoreEl.textContent = String(redKills);
    this.tbGreenScoreEl.textContent = String(greenKills);
  }

  public setHP(hp: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(hp)));
    this.hpValueEl.textContent = String(clamped);
    this.hpBarFillEl.style.width = `${clamped}%`;
  }

  public setStance(crouching: boolean, sprinting: boolean): void {
    const next = crouching ? 'CROUCH' : sprinting ? 'SPRINT' : 'STAND';
    if (next !== this.lastStanceText) {
      this.lastStanceText = next;
      this.stanceBadgeEl.textContent = next;
    }
  }

  public setWeaponUI(
    primaryType: WeaponType,
    activeWeapon: WeaponType,
    mag: number,
    maxMag: number,
    reserve: number,
    reloading: boolean,
    reloadProgress: number,
    fragCount: number,
    utilLabel: string,
    utilCount: number
  ): void {
    const reloadBucket = reloading ? Math.round(reloadProgress * 50) : -1;
    const key = `${primaryType}|${activeWeapon}|${mag}|${maxMag}|${reserve}|${reloadBucket}|${fragCount}|${utilLabel}|${utilCount}`;
    if (key === this.lastWeaponHudKey) return;
    this.lastWeaponHudKey = key;
    const primaryShort: Record<WeaponType, string> = {
      rifle: '[1] M4A1',
      shotgun: '[1] M870',
      sniper: '[1] M24-X',
      pistol: '[1] PRIMARY',
    };
    this.slotPrimaryEl.textContent = primaryShort[primaryType];
    this.slotPrimaryEl.classList.toggle('active', activeWeapon !== 'pistol');
    this.slotPistolEl.classList.toggle('active', activeWeapon === 'pistol');

    const labels: Record<WeaponType, string> = {
      rifle: 'M4A1 TACTICAL // 5.56',
      shotgun: 'M870 BREACHER // 12G',
      sniper: 'M24-X LONGBOW // .338',
      pistol: 'P226-TAC // 9MM',
    };
    this.weaponNameEl.textContent = labels[activeWeapon];

    this.ammoMagEl.textContent = String(mag);
    this.ammoReserveEl.textContent = String(reserve);
    this.ammoMagEl.classList.toggle('low', mag <= Math.ceil(maxMag * 0.25));

    this.gearFragEl.textContent = `[G] FRAG: ${fragCount}`;
    this.gearFragEl.classList.toggle('empty', fragCount <= 0);
    if (utilLabel === 'NONE') {
      this.gearUtilEl.textContent = '[Q] NONE';
      this.gearUtilEl.classList.add('empty');
    } else {
      const shortUtil = utilLabel.includes('SMOKE') ? 'SMOKE' : 'FLARE';
      this.gearUtilEl.textContent = `[Q] ${shortUtil}: ${utilCount}`;
      this.gearUtilEl.classList.toggle('empty', utilCount <= 0);
    }

    if (reloading) {
      this.reloadIndicatorEl.classList.remove('hidden', 'prompt');
      this.reloadTextEl.textContent = 'RELOADING';
      this.reloadBarFillEl.style.width = `${Math.round(reloadProgress * 100)}%`;
    } else if (mag === 0 && reserve > 0) {
      this.reloadIndicatorEl.classList.remove('hidden');
      this.reloadIndicatorEl.classList.add('prompt');
      this.reloadTextEl.textContent = 'PRESS [R] TO RELOAD';
      this.reloadBarFillEl.style.width = '0%';
    } else if (mag === 0 && reserve === 0) {
      this.reloadIndicatorEl.classList.remove('hidden');
      this.reloadIndicatorEl.classList.add('prompt');
      this.reloadTextEl.textContent = 'OUT OF AMMO';
      this.reloadBarFillEl.style.width = '0%';
    } else {
      this.reloadIndicatorEl.classList.add('hidden');
      this.reloadIndicatorEl.classList.remove('prompt');
    }
  }

  public setNvgUI(active: boolean, battery01: number, blinding01: number): void {
    const pct = Math.max(0, Math.min(100, Math.round(battery01 * 100)));
    const flashStr = active ? Math.min(0.95, blinding01).toFixed(2) : '0';
    const key = `${active}|${pct}|${flashStr}`;
    if (key === this.lastNvgKey) return;
    this.lastNvgKey = key;

    this.nvgOverlayEl.classList.toggle('hidden', !active);
    this.nvgFlashOverlayEl.style.opacity = flashStr;

    this.nvgBadgeEl.textContent = active ? '[N] NVG ON' : '[N] NVG OFF';
    this.nvgBadgeEl.classList.toggle('active', active);
    this.nvgBarFillEl.style.width = `${pct}%`;
    this.nvgBarFillEl.classList.toggle('active', active && pct > 20);
    this.nvgBarFillEl.classList.toggle('low', pct <= 20);
    this.nvgPctEl.textContent = `${pct}%`;
  }

  public setSniperScope(scoped: boolean, steadyHeld: boolean, adsProgress: number): void {
    this.sniperScopeEl.classList.toggle('hidden', !scoped);
    this.steadyAimBadgeEl.classList.toggle('held', steadyHeld);
    this.steadyAimBadgeEl.textContent = steadyHeld ? 'BREATH HELD // STEADY' : '[SHIFT] STEADY AIM';

    const reticleOpacity = scoped ? 0 : Math.max(0, 1 - adsProgress * 1.45);
    for (const part of this.crosshairReticleParts) {
      part.style.opacity = reticleOpacity.toFixed(2);
    }
  }

  public updateAllyNameplates(camera: THREE.Camera, plates: AllyNameplateInfo[]): void {
    const activeIds = new Set<number>();
    const w = window.innerWidth;
    const h = window.innerHeight;

    for (const plate of plates) {
      activeIds.add(plate.id);
      let tag = this.allyTagPool.get(plate.id);
      if (!tag) {
        const root = document.createElement('div');
        root.className = 'ally-tag';

        const nameEl = document.createElement('div');
        nameEl.className = 'ally-tag-name';

        const trackEl = document.createElement('div');
        trackEl.className = 'ally-tag-hp-track';
        const hpFillEl = document.createElement('div');
        hpFillEl.className = 'ally-tag-hp-fill';
        trackEl.appendChild(hpFillEl);

        root.append(nameEl, trackEl);
        this.allyMarkersEl.appendChild(root);
        tag = { root, nameEl, trackEl, hpFillEl };
        this.allyTagPool.set(plate.id, tag);
      }

      this.projVec.copy(plate.worldHeadPos).project(camera);
      if (this.projVec.z > 1) {
        tag.root.style.display = 'none';
        continue;
      }

      const sx = (this.projVec.x * 0.5 + 0.5) * w;
      const sy = (-this.projVec.y * 0.5 + 0.5) * h;
      const dist = camera.position.distanceTo(plate.worldHeadPos);

      if (sx < -60 || sx > w + 60 || sy < -40 || sy > h + 40) {
        tag.root.style.display = 'none';
        continue;
      }

      const scale = Math.max(0.55, Math.min(1.05, 11 / Math.max(4, dist)));
      const opacity = Math.max(0.25, Math.min(1.0, 1 - (dist - 16) / 32));

      const isRed = plate.team === 'red';
      tag.nameEl.style.color = isRed ? '#fecaca' : '#bbf7d0';
      tag.trackEl.style.borderColor = isRed ? 'rgba(239, 68, 68, 0.55)' : 'rgba(74, 222, 128, 0.45)';
      tag.hpFillEl.style.background = isRed ? '#ef4444' : '#22c55e';

      tag.root.style.display = 'flex';
      tag.root.style.opacity = opacity.toFixed(2);
      tag.root.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%) scale(${scale.toFixed(3)})`;
      tag.nameEl.textContent = plate.name;
      tag.hpFillEl.style.width = `${Math.max(0, Math.min(100, (plate.hp / plate.maxHp) * 100))}%`;
    }

    for (const [id, tag] of this.allyTagPool.entries()) {
      if (!activeIds.has(id)) {
        tag.root.remove();
        this.allyTagPool.delete(id);
      }
    }
  }

  public setWaveStatus(wave: number, hostiles: number): void {
    this.waveNumEl.textContent = String(wave).padStart(2, '0');
    this.hostileCountEl.textContent = String(hostiles);
  }

  public showWaveBanner(text: string, duration = 2.6): void {
    this.waveBannerEl.textContent = text;
    this.waveBannerEl.classList.remove('hidden');
    this.bannerTimer = duration;
  }

  public showPickupToast(text: string): void {
    this.pickupToastEl.textContent = text;
    this.pickupToastEl.classList.remove('hidden');
    this.toastTimer = 1.9;
  }

  public triggerHitmarker(isHeadshot: boolean): void {
    this.hitmarkerEl.classList.remove('hidden');
    this.hitmarkerEl.classList.toggle('headshot', isHeadshot);
    this.hitmarkerTimer = isHeadshot ? 0.19 : 0.12;
  }

  public clearKillFeed(): void {
    this.killFeedEl.innerHTML = '';
    this.killFeedEntries.length = 0;
  }

  public addKillFeedEntry(item: KillFeedItem): void {
    const el = document.createElement('div');
    el.className = 'kf-entry';

    const killerSpan = document.createElement('span');
    killerSpan.className = `kf-name ${item.killerTeam}`;
    killerSpan.textContent = item.killer;

    const weaponSpan = document.createElement('span');
    weaponSpan.className = 'kf-weapon';
    weaponSpan.textContent = item.weapon;

    el.append(killerSpan, weaponSpan);

    if (item.isWallbang) {
      const wb = document.createElement('span');
      wb.className = 'kf-wb';
      wb.textContent = '[WB]';
      el.appendChild(wb);
    }

    if (item.isHeadshot) {
      const hs = document.createElement('span');
      hs.className = 'kf-hs';
      hs.textContent = '⌖ HS';
      el.appendChild(hs);
    }

    const victimSpan = document.createElement('span');
    victimSpan.className = `kf-name ${item.victimTeam}`;
    victimSpan.textContent = item.victim;
    el.appendChild(victimSpan);

    this.killFeedEl.prepend(el);
    this.killFeedEntries.unshift({ el, age: 0 });

    while (this.killFeedEntries.length > 5) {
      const removed = this.killFeedEntries.pop();
      removed?.el.remove();
    }
  }

  public triggerDamageFlash(): void {
    this.damageFlashAlpha = 0.85;
  }

  public updateEffects(dt: number, hp: number, targetSpreadPx: number, elapsed: number): void {
    this.currentSpread += (targetSpreadPx - this.currentSpread) * Math.min(1, dt * 18);
    this.crosshairEl.style.setProperty('--spread', `${this.currentSpread.toFixed(1)}px`);

    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) {
        this.hitmarkerEl.classList.add('hidden');
      }
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.waveBannerEl.classList.add('hidden');
      }
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.pickupToastEl.classList.add('hidden');
      }
    }

    for (let i = this.killFeedEntries.length - 1; i >= 0; i--) {
      const kf = this.killFeedEntries[i];
      kf.age += dt;
      if (kf.age >= 5.5) {
        kf.el.remove();
        this.killFeedEntries.splice(i, 1);
      } else if (kf.age > 4.2) {
        kf.el.style.opacity = ((5.5 - kf.age) / 1.3).toFixed(2);
      }
    }

    this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - dt * 2.4);
    const lowHpFloor =
      hp > 0 && hp <= 35 ? 0.25 + Math.abs(Math.sin(elapsed * 4.8)) * 0.35 : 0;
    const finalVignette = Math.min(0.95, Math.max(this.damageFlashAlpha, lowHpFloor));
    this.damageVignetteEl.style.opacity = finalVignette.toFixed(3);
  }
}
