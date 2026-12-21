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
import { HudLayoutManager } from './HudLayoutManager';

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
const MATCH_PREFS_STORAGE_KEY = 'no_mercy_match_prefs_v1';

type WizardStep =
  | 'root'
  | 'category'
  | 'solo_mp_1'
  | 'solo_mp_2'
  | 'solo_br_1'
  | 'solo_br_2'
  | 'lan_connect'
  | 'lan_lobby';

interface SavedMatchPrefs {
  mpSubMode: 'team_battle' | 'search_destroy' | 'survival';
  mapId: MapId;
  weather: WeatherMode;
  difficulty: DifficultyLevel;
  playerTeam: TeamColor;
  loadoutId: LoadoutId;
  survivalType: SurvivalType;
}

export class HUD {
  private readonly hudEl: HTMLElement;
  private readonly menuOverlayEl: HTMLElement;
  private readonly pauseOverlayEl: HTMLElement;
  private readonly respawnOverlayEl: HTMLElement;
  private readonly gameoverOverlayEl: HTMLElement;
  private readonly damageVignetteEl: HTMLElement;
  private readonly nvgOverlayEl: HTMLElement;
  private readonly nvgFlashOverlayEl: HTMLElement;

  // Splash & Play Modal
  private readonly splashScreenEl: HTMLElement;
  private readonly playModalEl: HTMLElement;
  private readonly playModalFooterEl: HTMLElement;

  // Pre-match Deployment Wizard UI
  private readonly wizardBackBtn: HTMLElement;
  private readonly wizardBreadcrumbEl: HTMLElement;
  private readonly wizardHeadingEl: HTMLElement;
  private readonly wizSteps: Record<WizardStep, HTMLElement>;
  private readonly wizPickMpBtn: HTMLElement;
  private readonly wizPickBrBtn: HTMLElement;
  private readonly wizMpBadgeEl: HTMLElement;
  private readonly wizMpDescEl: HTMLElement;

  // Solo -> Multiplayer
  private readonly modeTeamBattleBtn: HTMLElement;
  private readonly modeSdBtn: HTMLElement;
  private readonly modeSurvivalBtn: HTMLElement;
  private readonly mapRuinedBtn: HTMLElement;
  private readonly mapD2Btn: HTMLElement;
  private readonly weatherDayBtn: HTMLElement;
  private readonly weatherNightBtn: HTMLElement;
  private readonly wizMp1HintEl: HTMLElement;
  private readonly diffEasyBtn: HTMLElement;
  private readonly diffNormalBtn: HTMLElement;
  private readonly diffHardBtn: HTMLElement;
  private readonly mpSquadSubRow: HTMLElement;
  private readonly mpSurvSquadBtn: HTMLElement;
  private readonly mpSurvSoloBtn: HTMLElement;
  private readonly teamRedBtn: HTMLElement;
  private readonly teamGreenBtn: HTMLElement;
  private readonly menuLoadoutBtns: HTMLElement[];
  private readonly menuLoadoutDesc: HTMLElement;

  // Solo -> Battle Royale
  private readonly brMapD2Btn: HTMLElement;
  private readonly brMapRuinedBtn: HTMLElement;
  private readonly brWeatherDayBtn: HTMLElement;
  private readonly brWeatherNightBtn: HTMLElement;
  private readonly brSoloBtn: HTMLElement;
  private readonly brSquadBtn: HTMLElement;
  private readonly brTeamRedBtn: HTMLElement;
  private readonly brTeamGreenBtn: HTMLElement;
  private readonly brDiffEasyBtn: HTMLElement;
  private readonly brDiffNormalBtn: HTMLElement;
  private readonly brDiffHardBtn: HTMLElement;

  // LAN Party
  private readonly playBtnEl: HTMLElement;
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
  private readonly lanConfigOwnerTagEl: HTMLElement;
  private readonly lanModeRow: HTMLElement;
  private readonly lanClientWaitMsgEl: HTMLElement;
  private readonly lanModeTbBtn: HTMLElement;
  private readonly lanModeSdBtn: HTMLElement;
  private readonly lanMapRuinedBtn: HTMLElement;
  private readonly lanMapD2Btn: HTMLElement;
  private readonly lanWeatherDayBtn: HTMLElement;
  private readonly lanWeatherNightBtn: HTMLElement;
  private readonly lanFillBotsToggle: HTMLInputElement;
  private readonly lanTeamRedBtn: HTMLElement;
  private readonly lanTeamGreenBtn: HTMLElement;
  private readonly lanLoadoutBtns: HTMLElement[];
  private readonly lanPlayerLoadoutRow: HTMLElement;
  private readonly lanPlayerSquadRow: HTMLElement;
  private readonly lanBrSoloBtn: HTMLElement;
  private readonly lanBrSquadBtn: HTMLElement;
  private readonly lanLocalCallsignBadgeEl: HTMLElement;
  private readonly lanPlayerChoiceDescEl: HTMLElement;
  private readonly lanStartBtn: HTMLElement;

  private wizardStep: WizardStep = 'root';
  private wizardBranch: 'solo' | 'lan' = 'solo';
  private wizardCategory: TopCategory = 'multiplayer';
  private mpSubMode: 'team_battle' | 'search_destroy' | 'survival' = 'team_battle';
  private lanConnected = false;
  private lanLobbyMode: 'team_battle' | 'search_destroy' | 'battle_royale' = 'team_battle';
  private readonly minimapLabelEl: HTMLElement;
  private readonly killFeedEl: HTMLElement;
  private readonly killFeedEntries: { el: HTMLElement; age: number }[] = [];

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
  public readonly hudLayout: HudLayoutManager;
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
  private readonly splashLoaderLabelEl: HTMLElement | null;
  private mapLoadPct = 0;
  private mapLoadDone = false;
  private mapLoadLabel = 'LOADING SECTOR D2';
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
  private readonly armorBarFillEl: HTMLElement;
  private readonly hpBarFillEl: HTMLElement;

  private readonly slotPrimaryEl: HTMLElement;
  private readonly slotPistolEl: HTMLElement;
  private readonly ammoMagEl: HTMLElement;
  private readonly ammoReserveEl: HTMLElement;
  private readonly reloadIndicatorEl: HTMLElement;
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

  private readonly onPreviewChange: (config: MatchConfig) => void;
  private readonly onLanDisconnectCb: () => void;
  private readonly onLanConfigChangeCb: (config: Partial<LanLobbyConfig>) => void;
  private readonly onPlayCb: (config: MatchConfig) => void;
  private onSettingsEmit?: (settings: GameSettings) => void;

  private currentSpread = 8;
  private hitmarkerTimer = 0;
  private damageFlashAlpha = 0;
  private bannerTimer = 0;
  private toastTimer = 0;
  private lastWeaponHudKey = '';
  private lastNvgKey = '';

  constructor(callbacks: {
    onPlay: (config: MatchConfig) => void;
    onPreviewChange: (config: MatchConfig) => void;
    onResume: () => void;
    onRestart: () => void;
    onMainMenu: () => void;
    onSelectRespawnLoadout: (loadoutId: LoadoutId) => void;
    onSelectWeaponSlot: (slot: 'primary' | 'pistol') => void;
    onHudLayoutChanged: (
      joystickAnchor: { xPct: number | null; yPct: number | null },
      joystickScale: number
    ) => void;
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
    this.onLanDisconnectCb = callbacks.onLanDisconnect;
    this.onLanConfigChangeCb = callbacks.onLanConfigChange;
    this.onPlayCb = callbacks.onPlay;
    this.hudEl = this.requireEl('hud');
    this.splashScreenEl = this.requireEl('splash-screen');
    this.playModalEl = this.requireEl('play-modal');
    this.playModalFooterEl = this.requireEl('play-modal-footer');
    this.menuOverlayEl = this.requireEl('menu-overlay');
    this.pauseOverlayEl = this.requireEl('pause-overlay');
    this.respawnOverlayEl = this.requireEl('respawn-overlay');
    this.gameoverOverlayEl = this.requireEl('gameover-overlay');
    this.damageVignetteEl = this.requireEl('damage-vignette');
    this.nvgOverlayEl = this.requireEl('nvg-overlay');
    this.nvgFlashOverlayEl = this.requireEl('nvg-flash-overlay');

    // Load saved player preferences
    const savedPrefs = this.loadMatchPrefs();
    this.mpSubMode = savedPrefs.mpSubMode;
    this.matchConfig = {
      category: 'multiplayer',
      mapId: savedPrefs.mapId,
      weather: savedPrefs.weather,
      mode: savedPrefs.mpSubMode,
      survivalType: savedPrefs.survivalType,
      playerTeam: savedPrefs.playerTeam,
      loadoutId: savedPrefs.loadoutId,
      difficulty: savedPrefs.difficulty,
    };

    // Wizard navigation controls
    this.wizardBackBtn = this.requireEl('wizard-back-btn');
    this.wizardBreadcrumbEl = this.requireEl('wizard-breadcrumb');
    this.wizardHeadingEl = this.requireEl('wizard-heading');
    this.wizSteps = {
      root: this.requireEl('wiz-step-root'),
      category: this.requireEl('wiz-step-category'),
      solo_mp_1: this.requireEl('wiz-step-solo-mp-1'),
      solo_mp_2: this.requireEl('wiz-step-solo-mp-2'),
      solo_br_1: this.requireEl('wiz-step-solo-br-1'),
      solo_br_2: this.requireEl('wiz-step-solo-br-2'),
      lan_connect: this.requireEl('wiz-step-lan-connect'),
      lan_lobby: this.requireEl('wiz-step-lan-lobby'),
    };
    this.wizPickMpBtn = this.requireEl('wiz-pick-mp');
    this.wizPickBrBtn = this.requireEl('wiz-pick-br');
    this.wizMpBadgeEl = this.requireEl('wiz-mp-badge');
    this.wizMpDescEl = this.requireEl('wiz-mp-desc');

    // Solo -> MP
    this.modeTeamBattleBtn = this.requireEl('mode-teambattle-btn');
    this.modeSdBtn = this.requireEl('mode-sd-btn');
    this.modeSurvivalBtn = this.requireEl('mode-survival-btn');
    this.mapRuinedBtn = this.requireEl('map-ruined-btn');
    this.mapD2Btn = this.requireEl('map-d2-btn');
    this.weatherDayBtn = this.requireEl('weather-day-btn');
    this.weatherNightBtn = this.requireEl('weather-night-btn');
    this.wizMp1HintEl = this.requireEl('wiz-mp1-hint');
    this.diffEasyBtn = this.requireEl('diff-easy-btn');
    this.diffNormalBtn = this.requireEl('diff-normal-btn');
    this.diffHardBtn = this.requireEl('diff-hard-btn');
    this.mpSquadSubRow = this.requireEl('mp-squad-sub-row');
    this.mpSurvSquadBtn = this.requireEl('mp-surv-squad-btn');
    this.mpSurvSoloBtn = this.requireEl('mp-surv-solo-btn');
    this.teamRedBtn = this.requireEl('team-red-btn');
    this.teamGreenBtn = this.requireEl('team-green-btn');
    this.menuLoadoutBtns = [
      this.requireEl('menu-loadout-1'),
      this.requireEl('menu-loadout-2'),
      this.requireEl('menu-loadout-3'),
    ];
    this.menuLoadoutDesc = this.requireEl('menu-loadout-desc');

    // Solo -> BR
    this.brMapD2Btn = this.requireEl('br-map-d2-btn');
    this.brMapRuinedBtn = this.requireEl('br-map-ruined-btn');
    this.brWeatherDayBtn = this.requireEl('br-weather-day-btn');
    this.brWeatherNightBtn = this.requireEl('br-weather-night-btn');
    this.brSoloBtn = this.requireEl('br-solo-btn');
    this.brSquadBtn = this.requireEl('br-squad-btn');
    this.brTeamRedBtn = this.requireEl('br-team-red-btn');
    this.brTeamGreenBtn = this.requireEl('br-team-green-btn');
    this.brDiffEasyBtn = this.requireEl('br-diff-easy-btn');
    this.brDiffNormalBtn = this.requireEl('br-diff-normal-btn');
    this.brDiffHardBtn = this.requireEl('br-diff-hard-btn');

    // LAN
    this.playBtnEl = this.requireEl('play-btn');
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
    this.lanConfigOwnerTagEl = this.requireEl('lan-config-owner-tag');
    this.lanModeRow = this.requireEl('lan-mode-row');
    this.lanClientWaitMsgEl = this.requireEl('lan-client-wait-msg');
    this.lanModeTbBtn = this.requireEl('lan-mode-tb');
    this.lanModeSdBtn = this.requireEl('lan-mode-sd');
    this.lanMapRuinedBtn = this.requireEl('lan-map-ruined');
    this.lanMapD2Btn = this.requireEl('lan-map-d2');
    this.lanWeatherDayBtn = this.requireEl('lan-weather-day');
    this.lanWeatherNightBtn = this.requireEl('lan-weather-night');
    this.lanFillBotsToggle = this.requireEl('lan-fill-bots-toggle') as HTMLInputElement;
    this.lanTeamRedBtn = this.requireEl('lan-team-red-btn');
    this.lanTeamGreenBtn = this.requireEl('lan-team-green-btn');
    this.lanLoadoutBtns = [
      this.requireEl('lan-loadout-1'),
      this.requireEl('lan-loadout-2'),
      this.requireEl('lan-loadout-3'),
    ];
    this.lanPlayerLoadoutRow = this.requireEl('lan-player-loadout-row');
    this.lanPlayerSquadRow = this.requireEl('lan-player-squad-row');
    this.lanBrSoloBtn = this.requireEl('lan-br-solo-btn');
    this.lanBrSquadBtn = this.requireEl('lan-br-squad-btn');
    this.lanLocalCallsignBadgeEl = this.requireEl('lan-local-callsign-badge');
    this.lanPlayerChoiceDescEl = this.requireEl('lan-player-choice-desc');
    this.lanStartBtn = this.requireEl('lan-start-btn');

    this.minimapLabelEl = this.requireEl('minimap-label');
    this.killFeedEl = this.requireEl('kill-feed');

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
    this.hudLayout = new HudLayoutManager({
      onJoystickIdleChanged: (anchor, scale) => {
        callbacks.onHudLayoutChanged(anchor, scale);
      },
    });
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
    this.splashLoaderLabelEl = this.splashLoaderWrapEl.querySelector('.splash-loader-label');
    this.initMenuEmbers();
    this.initMenuBackgroundAndSplash(callbacks.onAudioUnlockGesture);

    this.armorRowEl = this.requireEl('armor-row');
    this.armorBarFillEl = this.requireEl('armor-bar-fill');
    this.hpBarFillEl = this.requireEl('hp-bar-fill');

    this.slotPrimaryEl = this.requireEl('slot-primary');
    this.slotPistolEl = this.requireEl('slot-pistol');
    this.ammoMagEl = this.requireEl('ammo-mag');
    this.ammoReserveEl = this.requireEl('ammo-reserve');
    this.reloadIndicatorEl = this.requireEl('reload-indicator');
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

    const bindSlotTap = (el: HTMLElement, slot: 'primary' | 'pistol'): void => {
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (e.pointerType !== 'mouse') {
          e.preventDefault();
          callbacks.onSelectWeaponSlot(slot);
        }
      });
      el.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        callbacks.onSelectWeaponSlot(slot);
      });
    };
    bindSlotTap(this.slotPrimaryEl, 'primary');
    bindSlotTap(this.slotPistolEl, 'pistol');

    this.requireEl('open-hud-customizer-btn').addEventListener('click', () => {
      this.hudLayout.open();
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

    // Wizard Step Navigation (instant transitions, clear BACK on every step)
    this.wizardBackBtn.addEventListener('click', () => this.handleWizardBack());

    this.requireEl('wiz-pick-solo').addEventListener('click', () => {
      this.wizardBranch = 'solo';
      this.setWizardStep('category');
    });
    this.requireEl('wiz-pick-lan').addEventListener('click', () => {
      this.wizardBranch = 'lan';
      this.setWizardStep('category');
    });

    this.wizPickMpBtn.addEventListener('click', () => {
      this.wizardCategory = 'multiplayer';
      this.matchConfig.category = 'multiplayer';
      this.matchConfig.mode = this.mpSubMode;
      if (this.wizardBranch === 'solo') {
        this.setWizardStep('solo_mp_1');
      } else if (this.lanConnected) {
        this.lanLobbyMode = this.mpSubMode === 'search_destroy' ? 'search_destroy' : 'team_battle';
        this.onLanConfigChangeCb({
          mode: this.lanLobbyMode,
          mapId: this.matchConfig.mapId,
          weather: this.matchConfig.weather,
        });
        this.setWizardStep('lan_lobby');
      } else {
        this.setWizardStep('lan_connect');
      }
      this.syncSetupUI();
    });

    this.wizPickBrBtn.addEventListener('click', () => {
      this.wizardCategory = 'battle_royale';
      this.matchConfig.category = 'battle_royale';
      this.matchConfig.mode = 'battle_royale';
      if (this.wizardBranch === 'solo') {
        this.setWizardStep('solo_br_1');
      } else if (this.lanConnected) {
        this.lanLobbyMode = 'battle_royale';
        this.onLanConfigChangeCb({
          mode: 'battle_royale',
          mapId: this.matchConfig.mapId,
          weather: this.matchConfig.weather,
        });
        this.setWizardStep('lan_lobby');
      } else {
        this.setWizardStep('lan_connect');
      }
      this.syncSetupUI();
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
    this.lanDisconnectBtn.addEventListener('click', () => {
      callbacks.onLanDisconnect();
      this.setWizardStep('lan_connect');
    });
    this.lanModeTbBtn.addEventListener('click', () =>
      callbacks.onLanConfigChange({ mode: 'team_battle' })
    );
    this.lanModeSdBtn.addEventListener('click', () =>
      callbacks.onLanConfigChange({ mode: 'search_destroy' })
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

    // Solo -> MP Step 1 & 2 listeners
    this.modeTeamBattleBtn.addEventListener('click', () => this.setMode('team_battle'));
    this.modeSdBtn.addEventListener('click', () => this.setMode('search_destroy'));
    this.modeSurvivalBtn.addEventListener('click', () => this.setMode('survival'));
    this.mapRuinedBtn.addEventListener('click', () => this.setMap('ruined_city'));
    this.mapD2Btn.addEventListener('click', () => this.setMap('sector_d2'));
    this.weatherDayBtn.addEventListener('click', () => this.setWeather('dust_day'));
    this.weatherNightBtn.addEventListener('click', () => this.setWeather('night_sandstorm'));
    this.diffEasyBtn.addEventListener('click', () => this.setDifficulty('easy'));
    this.diffNormalBtn.addEventListener('click', () => this.setDifficulty('normal'));
    this.diffHardBtn.addEventListener('click', () => this.setDifficulty('hard'));
    this.mpSurvSquadBtn.addEventListener('click', () => this.setSurvivalType('squad'));
    this.mpSurvSoloBtn.addEventListener('click', () => this.setSurvivalType('solo'));
    this.teamRedBtn.addEventListener('click', () => this.setPlayerTeam('red'));
    this.teamGreenBtn.addEventListener('click', () => this.setPlayerTeam('green'));

    // Solo -> BR Step 1 & 2 listeners
    this.brMapD2Btn.addEventListener('click', () => this.setMap('sector_d2'));
    this.brMapRuinedBtn.addEventListener('click', () => this.setMap('ruined_city'));
    this.brWeatherDayBtn.addEventListener('click', () => this.setWeather('dust_day'));
    this.brWeatherNightBtn.addEventListener('click', () => this.setWeather('night_sandstorm'));
    this.brSoloBtn.addEventListener('click', () => this.setSurvivalType('solo'));
    this.brSquadBtn.addEventListener('click', () => this.setSurvivalType('squad'));
    this.brTeamRedBtn.addEventListener('click', () => this.setPlayerTeam('red'));
    this.brTeamGreenBtn.addEventListener('click', () => this.setPlayerTeam('green'));
    this.brDiffEasyBtn.addEventListener('click', () => this.setDifficulty('easy'));
    this.brDiffNormalBtn.addEventListener('click', () => this.setDifficulty('normal'));
    this.brDiffHardBtn.addEventListener('click', () => this.setDifficulty('hard'));

    // LAN personal choices
    this.lanTeamRedBtn.addEventListener('click', () => {
      this.setPlayerTeam('red');
      if (this.lanConnected) callbacks.onLanSwitchTeam('red');
    });
    this.lanTeamGreenBtn.addEventListener('click', () => {
      this.setPlayerTeam('green');
      if (this.lanConnected) callbacks.onLanSwitchTeam('green');
    });
    this.lanBrSoloBtn.addEventListener('click', () => this.setSurvivalType('solo'));
    this.lanBrSquadBtn.addEventListener('click', () => this.setSurvivalType('squad'));

    ([1, 2, 3] as LoadoutId[]).forEach((id, idx) => {
      this.menuLoadoutBtns[idx].addEventListener('click', () => this.setMenuLoadout(id));
      this.lanLoadoutBtns[idx].addEventListener('click', () => this.setMenuLoadout(id));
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
    this.playBtnEl.addEventListener('click', () => this.handleWizardFooterAction());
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

  private loadMatchPrefs(): SavedMatchPrefs {
    const defaults: SavedMatchPrefs = {
      mpSubMode: 'team_battle',
      mapId: 'sector_d2',
      weather: 'night_sandstorm',
      difficulty: 'normal',
      playerTeam: 'green',
      loadoutId: 1,
      survivalType: 'squad',
    };
    try {
      const raw = localStorage.getItem(MATCH_PREFS_STORAGE_KEY);
      if (!raw) return defaults;
      const p = JSON.parse(raw) as Partial<SavedMatchPrefs>;
      return {
        mpSubMode:
          p.mpSubMode === 'team_battle' || p.mpSubMode === 'search_destroy' || p.mpSubMode === 'survival'
            ? p.mpSubMode
            : defaults.mpSubMode,
        mapId: p.mapId === 'ruined_city' || p.mapId === 'sector_d2' ? p.mapId : defaults.mapId,
        weather:
          p.weather === 'dust_day' || p.weather === 'night_sandstorm'
            ? p.weather
            : defaults.weather,
        difficulty:
          p.difficulty === 'easy' || p.difficulty === 'normal' || p.difficulty === 'hard'
            ? p.difficulty
            : defaults.difficulty,
        playerTeam: p.playerTeam === 'red' || p.playerTeam === 'green' ? p.playerTeam : defaults.playerTeam,
        loadoutId: p.loadoutId === 1 || p.loadoutId === 2 || p.loadoutId === 3 ? p.loadoutId : defaults.loadoutId,
        survivalType:
          p.survivalType === 'solo' || p.survivalType === 'squad'
            ? p.survivalType
            : defaults.survivalType,
      };
    } catch {
      return defaults;
    }
  }

  private saveMatchPrefs(): void {
    try {
      const prefs: SavedMatchPrefs = {
        mpSubMode: this.mpSubMode,
        mapId: this.matchConfig.mapId,
        weather: this.matchConfig.weather,
        difficulty: this.matchConfig.difficulty,
        playerTeam: this.matchConfig.playerTeam,
        loadoutId: this.matchConfig.loadoutId,
        survivalType: this.matchConfig.survivalType,
      };
      localStorage.setItem(MATCH_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage errors
    }
  }

  private setWizardStep(step: WizardStep): void {
    this.wizardStep = step;
    (Object.keys(this.wizSteps) as WizardStep[]).forEach((k) => {
      this.wizSteps[k].classList.toggle('hidden', k !== step);
    });
    this.syncSetupUI();
  }

  private handleWizardBack(): void {
    switch (this.wizardStep) {
      case 'root':
        this.closeModals();
        break;
      case 'category':
        this.setWizardStep('root');
        break;
      case 'solo_mp_1':
      case 'solo_br_1':
      case 'lan_connect':
        this.setWizardStep('category');
        break;
      case 'solo_mp_2':
        this.setWizardStep('solo_mp_1');
        break;
      case 'solo_br_2':
        this.setWizardStep('solo_br_1');
        break;
      case 'lan_lobby':
        this.onLanDisconnectCb();
        this.setWizardStep('lan_connect');
        break;
    }
  }

  private handleWizardFooterAction(): void {
    if (this.wizardStep === 'solo_mp_1') {
      this.setWizardStep('solo_mp_2');
      return;
    }
    if (this.wizardStep === 'solo_br_1') {
      this.setWizardStep('solo_br_2');
      return;
    }
    if (this.wizardStep === 'solo_mp_2' || this.wizardStep === 'solo_br_2') {
      this.closeModals();
      this.onPlayCb({ ...this.matchConfig });
    }
  }

  public getSelectedSurvivalType(): SurvivalType {
    return this.matchConfig.survivalType;
  }

  private setMap(mapId: MapId): void {
    this.matchConfig.mapId = mapId;
    this.saveMatchPrefs();
    this.syncSetupUI();
    this.onPreviewChange?.({ ...this.matchConfig });
  }

  private setWeather(weather: WeatherMode): void {
    this.matchConfig.weather = weather;
    this.saveMatchPrefs();
    this.syncSetupUI();
    this.onPreviewChange?.({ ...this.matchConfig });
  }

  private setDifficulty(difficulty: DifficultyLevel): void {
    this.matchConfig.difficulty = difficulty;
    this.saveMatchPrefs();
    this.syncSetupUI();
  }

  private setMode(mode: 'team_battle' | 'search_destroy' | 'survival'): void {
    this.mpSubMode = mode;
    this.matchConfig.mode = mode;
    this.saveMatchPrefs();
    this.syncSetupUI();
    this.onPreviewChange?.({ ...this.matchConfig });
  }

  private setSurvivalType(type: SurvivalType): void {
    this.matchConfig.survivalType = type;
    this.saveMatchPrefs();
    this.syncSetupUI();
  }

  private setPlayerTeam(team: TeamColor): void {
    this.matchConfig.playerTeam = team;
    this.saveMatchPrefs();
    this.syncSetupUI();
  }

  private setMenuLoadout(id: LoadoutId): void {
    this.matchConfig.loadoutId = id;
    this.saveMatchPrefs();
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
    const wasConnected = this.lanConnected;
    this.lanConnected = phase === 'connected';

    if (!this.lanConnected && phase !== 'connecting') {
      this.setHostedIpDisplay(null);
    }

    if (this.lanConnected && !wasConnected) {
      this.lanLobbyMode =
        this.wizardCategory === 'battle_royale'
          ? 'battle_royale'
          : this.mpSubMode === 'search_destroy'
            ? 'search_destroy'
            : 'team_battle';
      this.onLanConfigChangeCb({
        mode: this.lanLobbyMode,
        mapId: this.matchConfig.mapId,
        weather: this.matchConfig.weather,
      });
      if (this.wizardStep === 'lan_connect') {
        this.setWizardStep('lan_lobby');
      }
    } else if (!this.lanConnected && wasConnected && this.wizardStep === 'lan_lobby') {
      this.setWizardStep('lan_connect');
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
        this.lanLocalCallsignBadgeEl.textContent = p.name;
      }
    }

    this.lanLobbyMode = lobby.config.mode;
    this.wizardCategory = lobby.config.mode === 'battle_royale' ? 'battle_royale' : 'multiplayer';
    this.lanRoleBadgeEl.textContent = isHost ? 'HOST // CONNECTED' : 'CLIENT // CONNECTED';
    this.lanBalanceBadgeEl.textContent = `RED ${redCount} · GREEN ${greenCount}`;

    this.lanHostControlsEl.classList.toggle('locked', !isHost);
    this.lanConfigOwnerTagEl.textContent = isHost ? 'HOST CONTROL' : 'READ-ONLY · HOST';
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
    const branchLabel = this.wizardBranch === 'lan' ? 'LAN PARTY' : 'SOLO';
    const catLabel = this.wizardCategory === 'battle_royale' ? 'BATTLE ROYALE' : 'MULTIPLAYER';

    const meta: Record<WizardStep, { crumb: string; heading: string }> = {
      root: { crumb: 'DEPLOY', heading: 'SELECT CONNECTION' },
      category: { crumb: `${branchLabel} / MODE`, heading: 'CHOOSE GAME MODE' },
      solo_mp_1: { crumb: 'SOLO / MULTIPLAYER / STEP 1 OF 2', heading: 'MODE, MAP & TIME' },
      solo_mp_2: { crumb: 'SOLO / MULTIPLAYER / STEP 2 OF 2', heading: 'DIFFICULTY, TEAM & LOADOUT' },
      solo_br_1: { crumb: 'SOLO / BATTLE ROYALE / STEP 1 OF 2', heading: 'MAP & TIME' },
      solo_br_2: { crumb: 'SOLO / BATTLE ROYALE / STEP 2 OF 2', heading: 'SQUAD, TEAM & DIFFICULTY' },
      lan_connect: { crumb: `LAN PARTY / ${catLabel} / HOST OR JOIN`, heading: 'LOCAL WI-FI / HOTSPOT' },
      lan_lobby: { crumb: `LAN PARTY / ${catLabel} / LOBBY`, heading: 'LAN SQUAD LOBBY' },
    };
    const m = meta[this.wizardStep];
    this.wizardBreadcrumbEl.textContent = m.crumb;
    this.wizardHeadingEl.textContent = m.heading;

    if (this.wizardBranch === 'lan') {
      this.wizMpBadgeEl.textContent = 'LOCAL WI-FI PVP / BOTS';
      this.wizMpDescEl.textContent = 'Team Battle (First to 40) or Search & Destroy (C4) with friends nearby.';
    } else {
      this.wizMpBadgeEl.textContent = 'TACTICAL ARENA';
      this.wizMpDescEl.textContent = 'Team Battle (First to 40), Search & Destroy (C4), or Wave Survival.';
    }

    // Footer CTA visibility & label
    const showSoloNext = this.wizardStep === 'solo_mp_1' || this.wizardStep === 'solo_br_1';
    const showSoloPlay = this.wizardStep === 'solo_mp_2' || this.wizardStep === 'solo_br_2';
    const showLanLobbyFooter = this.wizardStep === 'lan_lobby';
    this.playModalFooterEl.classList.toggle('hidden', !(showSoloNext || showSoloPlay || showLanLobbyFooter));
    this.playBtnEl.classList.toggle('hidden', !(showSoloNext || showSoloPlay));
    if (showSoloNext) {
      this.playBtnEl.textContent = 'NEXT';
    } else if (showSoloPlay) {
      this.playBtnEl.textContent = 'PLAY';
    }

    // Solo -> MP controls
    this.modeTeamBattleBtn.classList.toggle('active', this.mpSubMode === 'team_battle');
    this.modeSdBtn.classList.toggle('active', this.mpSubMode === 'search_destroy');
    this.modeSurvivalBtn.classList.toggle('active', this.mpSubMode === 'survival');
    this.mapRuinedBtn.classList.toggle('active', this.matchConfig.mapId === 'ruined_city');
    this.mapD2Btn.classList.toggle('active', this.matchConfig.mapId === 'sector_d2');
    this.weatherDayBtn.classList.toggle('active', this.matchConfig.weather === 'dust_day');
    this.weatherNightBtn.classList.toggle('active', this.matchConfig.weather === 'night_sandstorm');
    this.wizMp1HintEl.textContent =
      this.mpSubMode === 'search_destroy'
        ? 'SEARCH & DESTROY · PLANT OR DEFUSE C4 · FIRST TO 5 ROUNDS'
        : this.mpSubMode === 'survival'
          ? 'WAVE SURVIVAL · ESCALATING HOSTILES · ZERO RESPAWN IN SOLO'
          : 'TEAM BATTLE 5V5 · FIRST TO 40 KILLS';

    this.diffEasyBtn.classList.toggle('active', this.matchConfig.difficulty === 'easy');
    this.diffNormalBtn.classList.toggle('active', this.matchConfig.difficulty === 'normal');
    this.diffHardBtn.classList.toggle('active', this.matchConfig.difficulty === 'hard');
    this.mpSquadSubRow.classList.toggle('hidden', this.mpSubMode !== 'survival');
    this.mpSurvSquadBtn.classList.toggle('active', this.matchConfig.survivalType === 'squad');
    this.mpSurvSoloBtn.classList.toggle('active', this.matchConfig.survivalType === 'solo');
    this.teamRedBtn.classList.toggle('active', this.matchConfig.playerTeam === 'red');
    this.teamGreenBtn.classList.toggle('active', this.matchConfig.playerTeam === 'green');

    // Solo -> BR controls
    this.brMapD2Btn.classList.toggle('active', this.matchConfig.mapId === 'sector_d2');
    this.brMapRuinedBtn.classList.toggle('active', this.matchConfig.mapId === 'ruined_city');
    this.brWeatherDayBtn.classList.toggle('active', this.matchConfig.weather === 'dust_day');
    this.brWeatherNightBtn.classList.toggle('active', this.matchConfig.weather === 'night_sandstorm');
    this.brSoloBtn.classList.toggle('active', this.matchConfig.survivalType === 'solo');
    this.brSquadBtn.classList.toggle('active', this.matchConfig.survivalType === 'squad');
    this.brTeamRedBtn.classList.toggle('active', this.matchConfig.playerTeam === 'red');
    this.brTeamGreenBtn.classList.toggle('active', this.matchConfig.playerTeam === 'green');
    this.brDiffEasyBtn.classList.toggle('active', this.matchConfig.difficulty === 'easy');
    this.brDiffNormalBtn.classList.toggle('active', this.matchConfig.difficulty === 'normal');
    this.brDiffHardBtn.classList.toggle('active', this.matchConfig.difficulty === 'hard');

    // Loadout buttons (Solo MP + LAN MP)
    this.menuLoadoutBtns.forEach((btn, idx) => {
      btn.classList.toggle('active', idx + 1 === this.matchConfig.loadoutId);
    });
    this.lanLoadoutBtns.forEach((btn, idx) => {
      btn.classList.toggle('active', idx + 1 === this.matchConfig.loadoutId);
    });

    const spec = LOADOUTS[this.matchConfig.loadoutId];
    const utilText = spec.utilityCount > 0 ? `${spec.utilityCount} ${spec.utilityLabel}` : 'NO UTILITY';
    this.menuLoadoutDesc.textContent = `${spec.primaryLabel} · P226 PISTOL · ${spec.fragCount} FRAG · ${utilText}`;

    // LAN personal rows (MP shows Loadout, BR shows Squad/Solo)
    const isLanBr = this.lanLobbyMode === 'battle_royale';
    this.lanModeRow.classList.toggle('hidden', isLanBr);
    this.lanPlayerLoadoutRow.classList.toggle('hidden', isLanBr);
    this.lanPlayerSquadRow.classList.toggle('hidden', !isLanBr);
    this.lanTeamRedBtn.classList.toggle('active', this.matchConfig.playerTeam === 'red');
    this.lanTeamGreenBtn.classList.toggle('active', this.matchConfig.playerTeam === 'green');
    this.lanBrSoloBtn.classList.toggle('active', this.matchConfig.survivalType === 'solo');
    this.lanBrSquadBtn.classList.toggle('active', this.matchConfig.survivalType === 'squad');
    this.lanPlayerChoiceDescEl.textContent = isLanBr
      ? `${this.matchConfig.survivalType === 'squad' ? 'SQUAD (4)' : 'SOLO'} · DROP WITH PISTOL & SCAVENGE`
      : `${spec.primaryLabel} · P226 PISTOL · ${spec.fragCount} FRAG`;

    // Minimap header label
    this.minimapLabelEl.textContent =
      this.matchConfig.mapId === 'sector_d2' ? 'SECTOR D2' : 'RUINED CITY';
  }

  private openPlayModal(): void {
    this.settingsModalEl.classList.add('hidden');
    this.creditsModalEl.classList.add('hidden');
    this.setWizardStep('root');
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
  }

  public setMusicTrackLabel(label: string): void {
    this.musicTrackNameEl.textContent = label;
  }

  public setMapLoadProgress(pct: number, done = false, label?: string): void {
    this.mapLoadPct = Math.max(this.mapLoadPct, Math.min(100, Math.round(pct)));
    if (done) this.mapLoadDone = true;
    if (label) this.mapLoadLabel = label;
    if (this.splashLoaderLabelEl) {
      this.splashLoaderLabelEl.textContent = this.mapLoadLabel;
    }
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

    // Step A (0-5s): pure fullscreen home.png + subtle zoom + embers (while GLB preloads)
    // Step B (at 5s): reveal sleek crimson/metallic loader reflecting real GLB + init progress
    // Step C (at 100%): fade out loader & splash, reveal Home screen with animated logo + START button
    const SPLASH_ART_MS = 5000;
    const LOADER_DURATION_MS = 1600;
    const MAX_WAIT_AFTER_LOADER_MS = 6000;

    window.setTimeout(() => {
      this.splashLoaderWrapEl.classList.add('active');
      if (this.splashLoaderLabelEl) {
        this.splashLoaderLabelEl.textContent = this.mapLoadDone ? 'SYSTEM INITIALIZATION' : this.mapLoadLabel;
      }
      const loadStart = performance.now();

      const stepLoader = (now: number): void => {
        const elapsed = now - loadStart;
        const t = Math.min(1, elapsed / LOADER_DURATION_MS);
        const eased = 1 - Math.pow(1 - t, 2.1);
        const timedOut = elapsed > LOADER_DURATION_MS + MAX_WAIT_AFTER_LOADER_MS;
        const ready = this.mapLoadDone || timedOut;

        let pct = Math.round(eased * 100);
        if (!ready) {
          pct = Math.min(95, Math.max(Math.round(eased * 55), Math.round(this.mapLoadPct * 0.95)));
        } else if (t < 1) {
          pct = Math.min(99, Math.max(pct, this.mapLoadPct));
        } else {
          pct = 100;
        }

        this.splashLoaderFillEl.style.width = `${pct}%`;
        this.splashLoaderPctEl.textContent = `${pct}%`;
        if (this.splashLoaderLabelEl) {
          this.splashLoaderLabelEl.textContent = ready ? 'SYSTEM INITIALIZATION' : this.mapLoadLabel;
        }

        if (t < 1 || !ready) {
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
    this.hudLayout.close();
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
      this.hudLayout.applyLayoutToLiveDom();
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
    this.hpBarFillEl.style.width = `${clamped}%`;
  }

  public setWeaponUI(
    primaryOwned: WeaponType | null,
    activeWeapon: WeaponType,
    mag: number,
    maxMag: number,
    reserve: number,
    reloading: boolean,
    reloadProgress: number
  ): void {
    const reloadBucket = reloading ? Math.round(reloadProgress * 50) : -1;
    const key = `${primaryOwned ?? 'none'}|${activeWeapon}|${mag}|${maxMag}|${reserve}|${reloadBucket}`;
    if (key === this.lastWeaponHudKey) return;
    this.lastWeaponHudKey = key;

    const primaryShort: Record<WeaponType, string> = {
      rifle: 'AK-47',
      shotgun: 'M870',
      sniper: 'M24-X',
      pistol: 'P226',
    };

    if (primaryOwned) {
      this.slotPrimaryEl.classList.remove('hidden');
      this.slotPrimaryEl.textContent = primaryShort[primaryOwned];
      this.slotPrimaryEl.classList.toggle('active', activeWeapon !== 'pistol');
    } else {
      this.slotPrimaryEl.classList.add('hidden');
    }
    this.slotPistolEl.classList.toggle('active', activeWeapon === 'pistol');

    this.ammoMagEl.textContent = String(mag);
    this.ammoReserveEl.textContent = String(reserve);
    this.ammoMagEl.classList.toggle('low', mag <= Math.ceil(maxMag * 0.25));

    if (reloading) {
      this.reloadIndicatorEl.classList.remove('hidden');
      this.reloadBarFillEl.style.width = `${Math.round(reloadProgress * 100)}%`;
    } else {
      this.reloadIndicatorEl.classList.add('hidden');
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
