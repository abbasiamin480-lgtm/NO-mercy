import * as THREE from 'three';
import { AlliedSquadManager, AllyNameplateInfo } from './AlliedSquadManager';
import { ArenaBuildResult, buildUrbanRuinsArena, FlareSource } from './ArenaMap';
import { Atmosphere } from './Atmosphere';
import { AudioEngine } from './AudioEngine';
import { BattleRoyaleManager } from './BattleRoyaleManager';
import { BRAirdropManager } from './BRAirdropManager';
import { BRLootManager } from './BRLootManager';
import { CombatEffects } from './CombatEffects';
import { sampleArenaFloorY } from './CollisionTypes';
import { buildDesertBRArena, DesertMapPOI } from './DesertBRArena';
import { EnemyManager } from './EnemyManager';
import { GameSettings, GraphicsQuality, HUD, ScreenMode } from './HUD';
import { LOADOUTS, LoadoutId, MapId, MatchConfig, WeatherMode } from './Loadouts';
import { LanHostBridge } from './LanHostBridge';
import { MusicManager } from './MusicManager';
import {
  INetworkManager,
  LanNetworkManager,
  OfflineBotNetworkManager,
} from './NetworkManager';
import { PickupManager } from './PickupManager';
import { releaseScreenWakeLock, requestKeepScreenAwake } from './Platform';
import { PlayerController } from './PlayerController';
import { RadarMinimap } from './RadarMinimap';
import { RemotePlayersManager } from './RemotePlayersManager';
import { applySectorD2Quality, buildSectorD2Arena, preloadSectorD2GLB } from './SectorD2Map';
import { SoldierModelFactory, TeamColor } from './SoldierModel';
import { pickSafeSpawnPoint } from './TacticalCover';
import { ThrowableManager } from './ThrowableManager';
import { isLikelyTouchDevice, TouchControls } from './TouchControls';
import { WeaponModel, WeaponType } from './WeaponModel';

interface WeaponAmmoState {
  mag: number;
  maxMag: number;
  reserve: number;
  fireInterval: number;
  damage: number;
  pellets: number;
  hipSpreadRad: number;
  adsSpreadRad: number;
  adsFov: number;
  auto: boolean;
}

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly audio = new AudioEngine();
  private readonly music = new MusicManager();
  private readonly hud: HUD;
  private readonly minimap: RadarMinimap;
  private readonly player: PlayerController;
  private readonly weapon: WeaponModel;
  private readonly combatEffects: CombatEffects;
  private readonly atmosphere: Atmosphere;
  private readonly enemyManager: EnemyManager;
  private readonly alliedSquad: AlliedSquadManager;
  private readonly pickupManager: PickupManager;
  private readonly throwables: ThrowableManager;
  private readonly brManager: BattleRoyaleManager;
  private readonly brLoot: BRLootManager;
  private readonly brAirdrop: BRAirdropManager;
  private readonly touchControls: TouchControls;
  private readonly remotePlayers: RemotePlayersManager;
  private readonly offlineNet = new OfflineBotNetworkManager();
  private readonly lanNet: LanNetworkManager;
  private netManager: INetworkManager;
  private lanMatchActive = false;
  private lanFillBots = true;
  private lanRedHumans = 0;
  private lanGreenHumans = 1;
  private localLanName = 'OPERATOR';

  private currentArena!: ArenaBuildResult;
  private brLootPoints: THREE.Vector3[] = [];
  private brPois: DesertMapPOI[] = [];
  private shootableMeshes: THREE.Object3D[] = [];
  private groundFlares: FlareSource[] = [];
  private spawnPoint = new THREE.Vector3(0, 0, 22);

  private readonly nvgAmbientLight: THREE.HemisphereLight;
  private normalFogColor = new THREE.Color(0x181c23);
  private normalFogDensity = 0.0175;
  private readonly nvgFogColor = new THREE.Color(0x0b1f10);
  private readonly laserRaycaster = new THREE.Raycaster();
  private readonly assistRaycaster = new THREE.Raycaster();

  private settings: GameSettings = {
    sensitivity: 1.0,
    volume: 0.75,
    musicVolume: 0.45,
    musicMuted: false,
    quality: 'medium',
    showFps: false,
    autoFire: false,
    aimAssist: true,
    touchSensitivity: 1.0,
    touchOpacity: 0.78,
    touchScale: 1.0,
  };
  private currentQuality: GraphicsQuality = 'high';
  private baseFogDensity = 0.0175;
  private touchAdsActive = false;
  private touchAdsToggle = false;
  private touchHipFireHeld = false;
  private touchAdsFireHeld = false;
  private touchAdsSemiFiredThisHold = false;
  private sniperAimHoldActive = false;
  private currentActionLabel: string | null = null;
  private appHidden = false;
  private autoFireCheckTimer = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;

  // Scratch vectors / arrays (zero GC in render loop)
  private readonly zeroVec2 = new THREE.Vector2(0, 0);
  private readonly camForwardScratch = new THREE.Vector3();
  private readonly toFlareScratch = new THREE.Vector3();
  private readonly assistDirScratch = new THREE.Vector3();
  private readonly assistTargetPos = new THREE.Vector3();
  private readonly allyPosScratch: THREE.Vector3[] = [];
  private readonly allyPlatesScratch: AllyNameplateInfo[] = [];
  private readonly spectateTargetsScratch: {
    id: number;
    name: string;
    position: THREE.Vector3;
    yaw: number;
  }[] = [];
  private readonly combinedAssistScratch: THREE.Object3D[] = [];
  private nameplateTimer = 0;
  private readonly throwOriginScratch = new THREE.Vector3();
  private readonly throwDirScratch = new THREE.Vector3();
  private readonly throwRightScratch = new THREE.Vector3();

  private screenMode: ScreenMode = 'menu';
  private missionActive = false;
  private isLocked = false;
  private hadPointerLockInSession = false;
  private pointerLockUnsupported = false;
  private mouseDragLookActive = false;
  private lastTime = performance.now();
  private elapsed = 0;

  // Match Config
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
  private loadedSceneKey: string = 'sector_d2';
  private selectedLoadoutId: LoadoutId = 1;
  private primaryWeaponOwned: WeaponType | null = 'rifle';

  // Team Battle & Stats
  private redScore = 0;
  private greenScore = 0;
  private readonly teamBattleKillLimit = 40;
  private lastEnemyDamageSource = { name: 'HOSTILE', weapon: 'CARBINE' };

  // Search & Destroy State
  private sdRedRounds = 0;
  private sdGreenRounds = 0;
  private sdRoundNum = 1;
  private sdAttackers: TeamColor = 'green';
  private sdBombPlanted = false;
  private sdBombSiteLabel = 'A';
  private sdBombPos = new THREE.Vector3();
  private sdBombFuse = 40;
  private sdBeepTimer = 0;
  private sdRoundResetTimer = 0;
  private readonly c4Group = new THREE.Group();
  private readonly c4LedMat = new THREE.MeshBasicMaterial({ color: 0xff2222 });

  // Battle Royale State
  private brPhase: 'warmup' | 'heli' | 'parachute' | 'ground' = 'ground';
  private brWarmupTimer = 20;
  private brHeliElapsed = 0;
  private readonly brHeliDuration = 16;
  private readonly brFlightStart = new THREE.Vector3(-76, 34, -36);
  private readonly brFlightEnd = new THREE.Vector3(76, 34, 36);
  private readonly brHeliLivePos = new THREE.Vector3();
  private brDropPos = new THREE.Vector3();
  private brCoughTimer = 0;
  private brPlayerPlacement = 16;
  private readonly weaponDmgMult: Record<WeaponType, number> = {
    rifle: 1,
    shotgun: 1,
    sniper: 1,
    pistol: 1,
  };
  private readonly weaponRateMult: Record<WeaponType, number> = {
    rifle: 1,
    shotgun: 1,
    sniper: 1,
    pistol: 1,
  };

  // Spectating State (S&D dead mid-round or BR spectating)
  private spectating = false;
  private spectateIndex = 0;

  // Hold [E] Interactive Action (Plant / Defuse / Revive)
  private holdEProgress = 0;
  private keyEHeld = false;

  // 4-second Respawn State
  private respawnTimer = 0;
  private deathDropProgress = 0;

  // NVG state
  private nvgActive = false;
  private nvgBattery = 1.0;
  private nvgBlinding = 0;

  // Player & Run state
  private hp = 100;
  private armor = 0;
  private kills = 0;
  private headshots = 0;
  private damageDealt = 0;
  private currentWave = 1;
  private damageRollPunch = 0;
  private fragCount = 1;
  private utilCount = 1;

  private readonly ammoState: Record<WeaponType, WeaponAmmoState> = {
    rifle: {
      mag: 30,
      maxMag: 30,
      reserve: 150,
      fireInterval: 0.105,
      damage: 32,
      pellets: 1,
      hipSpreadRad: 0.0115,
      adsSpreadRad: 0.0018,
      adsFov: 52,
      auto: true,
    },
    shotgun: {
      mag: 8,
      maxMag: 8,
      reserve: 32,
      fireInterval: 0.78,
      damage: 19,
      pellets: 8,
      hipSpreadRad: 0.062,
      adsSpreadRad: 0.036,
      adsFov: 62,
      auto: false,
    },
    sniper: {
      mag: 5,
      maxMag: 5,
      reserve: 25,
      fireInterval: 1.12,
      damage: 105,
      pellets: 1,
      hipSpreadRad: 0.024,
      adsSpreadRad: 0.0004,
      adsFov: 22,
      auto: false,
    },
    pistol: {
      mag: 12,
      maxMag: 12,
      reserve: 60,
      fireInterval: 0.145,
      damage: 25,
      pellets: 1,
      hipSpreadRad: 0.01,
      adsSpreadRad: 0.0025,
      adsFov: 50,
      auto: false,
    },
  };

  private fireCooldown = 0;
  private mouseFireHeld = false;
  private mouseAdsHeld = false;
  private shotBloom = 0;

  private readonly muzzlePos = new THREE.Vector3();
  private readonly ejectPos = new THREE.Vector3();

  constructor(container: HTMLElement) {
    void SoldierModelFactory.preloadOptionalGLB();

    const isTouch = isLikelyTouchDevice();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !isTouch,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isTouch ? 1.2 : 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = !isTouch;
    this.renderer.shadowMap.autoUpdate = !isTouch;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, isTouch ? 84 : 135);
    this.scene.add(this.camera);

    // Build C4 Mesh for S&D
    const c4Case = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.12, 0.24),
      new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.6 })
    );
    const c4Led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), this.c4LedMat);
    c4Led.position.set(0, 0.075, 0);
    this.c4Group.add(c4Case, c4Led);
    this.c4Group.visible = false;
    this.scene.add(this.c4Group);

    // Initial Arena (no heavy mobile PointLights unless desktop HIGH)
    this.currentArena = buildSectorD2Arena(this.scene, {
      dynamicPointLights: !isTouch && this.settings.quality === 'high',
    });
    this.shootableMeshes = this.currentArena.shootableMeshes;
    this.groundFlares = this.currentArena.flares;
    this.spawnPoint = this.currentArena.spawnPoint;

    this.atmosphere = new Atmosphere(
      this.scene,
      this.currentArena.flares,
      this.currentArena.entryAlleys,
      () => {
        if (this.screenMode === 'playing' && this.matchConfig.weather === 'night_sandstorm') {
          this.audio.playFlareLaunch();
        }
      }
    );

    this.nvgAmbientLight = new THREE.HemisphereLight(0x74ff94, 0x1e4a27, 0);
    this.scene.add(this.nvgAmbientLight);
    this.laserRaycaster.far = 45;

    this.player = new PlayerController(this.camera, this.currentArena.collision, this.spawnPoint, {
      onJump: () => this.audio.playJump(),
      onLand: (impact) => this.audio.playLand(impact),
      onFootstep: (sprinting, crouching) =>
        this.audio.playFootstep(
          sprinting,
          crouching,
          this.loadedSceneKey === 'br_desert' ? 'dirt' : 'concrete'
        ),
      onSlide: () => {
        this.audio.playSlide();
        this.combatEffects.spawnSlideDust(this.player.position);
      },
    });

    this.weapon = new WeaponModel(this.camera);
    this.combatEffects = new CombatEffects(this.scene);
    this.pickupManager = new PickupManager(this.scene);
    this.brLoot = new BRLootManager(this.scene);
    this.brAirdrop = new BRAirdropManager(this.scene, this.currentArena.collision, () => {
      if (this.screenMode === 'playing' && this.matchConfig.mode === 'battle_royale') {
        this.audio.playAirdropPass();
        this.hud.showWaveBanner('AIRDROP INCOMING // HIGH-TIER LOOT', 3.0);
      }
    });
    this.remotePlayers = new RemotePlayersManager(this.scene);
    this.netManager = this.offlineNet;
    this.minimap = new RadarMinimap('minimap-canvas');

    this.lanNet = new LanNetworkManager({
      onConnectionChange: (phase, msg) => {
        this.hud.setLanConnectionState(phase, msg);
        if (phase !== 'connected' && this.lanMatchActive) {
          this.lanMatchActive = false;
          this.remotePlayers.clear();
          this.returnToMainMenu();
          this.hud.showWaveBanner(msg, 3.2);
        }
      },
      onLobbyUpdate: (lobby, localId) => {
        this.hud.setLanLobbyState(lobby, localId);
      },
      onMatchStarted: (lobby, localId) => {
        this.netManager = this.lanNet;
        this.lanMatchActive = true;
        this.lanFillBots = lobby.config.fillBots;
        this.lanRedHumans = lobby.players.filter((p) => p.team === 'red').length;
        this.lanGreenHumans = lobby.players.filter((p) => p.team === 'green').length;

        const isBr = lobby.config.mode === 'battle_royale';
        const me = lobby.players.find((p) => p.id === localId);
        this.matchConfig = {
          category: isBr ? 'battle_royale' : 'multiplayer',
          mode: lobby.config.mode,
          mapId: lobby.config.mapId,
          weather: lobby.config.weather,
          survivalType: this.hud.getSelectedSurvivalType(),
          playerTeam: me ? me.team : this.matchConfig.playerTeam,
          loadoutId: this.hud.getSelectedLoadoutId(),
          difficulty: 'normal',
        };
        this.selectedLoadoutId = this.matchConfig.loadoutId;
        this.ensureMapAndWeather(this.matchConfig.mapId, this.matchConfig.weather);
        this.startNewMatch();
        this.enterGameplaySession();
      },
      onWorldTick: (tick) => {
        if (!this.lanMatchActive) return;
        this.remotePlayers.applySnapshots(tick.players, this.lanNet.localPlayerId);
        this.atmosphere.syncAerialCycleElapsed(tick.aerialCycleElapsed);
        this.redScore = tick.redScore;
        this.greenScore = tick.greenScore;
        if (this.matchConfig.mode === 'team_battle') {
          this.hud.setTeamBattleScores(tick.redScore, tick.greenScore);
        } else if (this.matchConfig.mode === 'search_destroy') {
          this.sdRedRounds = tick.sdRedRounds;
          this.sdGreenRounds = tick.sdGreenRounds;
          this.sdBombFuse = tick.sdBombFuse;
        }
      },
      onRemoteShoot: (_fromId, muzzle, end) => {
        if (!this.lanMatchActive) return;
        this.audio.playEnemyShoot();
        this.combatEffects.spawnEnemyTracer(
          this.throwOriginScratch.set(muzzle[0], muzzle[1], muzzle[2]),
          this.throwDirScratch.set(end[0], end[1], end[2])
        );
        if (this.throwOriginScratch.distanceTo(this.player.position) < 42) {
          this.minimap.addEnemyFirePing(muzzle[0], muzzle[2]);
        }
      },
      onLocalDamaged: (damage, fromName, weapon) => {
        if (!this.lanMatchActive) return;
        this.lastEnemyDamageSource = { name: fromName, weapon };
        this.applyPlayerDamage(damage);
      },
      onKillEvent: (evt) => {
        if (!this.lanMatchActive) return;
        this.redScore = evt.redScore;
        this.greenScore = evt.greenScore;
        if (this.matchConfig.mode === 'team_battle') {
          this.hud.setTeamBattleScores(evt.redScore, evt.greenScore);
        }
        if (evt.killer === this.localLanName) {
          this.kills += 1;
          if (evt.isHeadshot) this.headshots += 1;
        }
        this.hud.addKillFeedEntry({
          killer: evt.killer,
          killerTeam: evt.killerTeam,
          weapon: evt.weapon,
          isHeadshot: evt.isHeadshot,
          isWallbang: evt.isWallbang,
          victim: evt.victimName,
          victimTeam: evt.victimTeam,
        });
      },
      onThrowable: (kind, origin, dir, vel, team) => {
        if (!this.lanMatchActive) return;
        this.audio.playThrow();
        this.throwables.launch(
          kind,
          new THREE.Vector3(origin[0], origin[1], origin[2]),
          new THREE.Vector3(dir[0], dir[1], dir[2]),
          new THREE.Vector3(vel[0], vel[1], vel[2]),
          team,
          false,
          16.5
        );
      },
      onC4Plant: (siteLabel, pos) => {
        if (!this.lanMatchActive || this.sdBombPlanted) return;
        this.sdBombPlanted = true;
        this.sdBombSiteLabel = siteLabel;
        this.sdBombFuse = 40;
        this.sdBeepTimer = 0.8;
        this.sdBombPos.set(pos[0], pos[1], pos[2]);
        this.c4Group.position.copy(this.sdBombPos);
        this.c4Group.visible = true;
        this.audio.playC4Planted();
        this.hud.showWaveBanner(`C4 PLANTED AT SITE ${siteLabel} // 40s`, 3.0);
      },
      onC4Defuse: () => {
        if (!this.lanMatchActive) return;
        this.sdBombPlanted = false;
        this.c4Group.visible = false;
        this.audio.playC4Defused();
      },
      onC4Explode: () => {
        if (!this.lanMatchActive) return;
        this.sdBombPlanted = false;
        this.c4Group.visible = false;
        this.audio.playExplosion(1.0);
      },
      onSdRoundEnd: (data) => {
        if (!this.lanMatchActive) return;
        this.sdRedRounds = data.sdRedRounds;
        this.sdGreenRounds = data.sdGreenRounds;
        this.sdBombPlanted = false;
        this.c4Group.visible = false;
        if (data.matchOver) {
          this.finishMatch(data.winner === this.matchConfig.playerTeam);
          return;
        }
        this.hud.showWaveBanner(`${data.winner.toUpperCase()} WINS ROUND (${data.reason})`, 2.8);
        this.sdRoundResetTimer = 3.0;
        if (data.sdRoundNum) this.sdRoundNum = data.sdRoundNum - 1;
      },
      onMatchEnd: (winner, redScore, greenScore) => {
        if (!this.lanMatchActive) return;
        this.redScore = redScore;
        this.greenScore = greenScore;
        this.finishMatch(winner === this.matchConfig.playerTeam);
      },
    });

    const isSmokeBlocked = (a: THREE.Vector3, b: THREE.Vector3): boolean =>
      this.throwables.isLineBlockedBySmoke(a, b);

    this.throwables = new ThrowableManager(this.scene, this.currentArena.collision, {
      onBounce: () => this.audio.playGrenadeBounce(),
      onSmokePop: () => this.audio.playSmokeDeploy(),
      onFlareIgnite: () => this.audio.playFlareIgnite(),
      onFragExplode: (pos, radius, maxDamage, sourceTeam, fromPlayer) => {
        const distToPlayer = this.player.position.distanceTo(pos);
        this.audio.playExplosion(Math.max(0.15, 1 - distToPlayer / 28));

        if (distToPlayer < 14) {
          this.damageRollPunch = (Math.random() > 0.5 ? 1 : -1) * (1 - distToPlayer / 14) * 0.08;
        }

        if (this.matchConfig.mode === 'battle_royale') {
          const brKills = this.brManager.applySplashDamage(
            pos,
            radius,
            maxDamage,
            fromPlayer ? 'YOU' : 'FRAG',
            sourceTeam,
            fromPlayer ? 0 : undefined
          );
          if (brKills > 0 && fromPlayer) {
            this.kills += brKills;
            this.damageDealt += brKills * 80;
            this.hud.triggerHitmarker(false);
            this.audio.playHitmarker(false);
          }
        } else {
          const enemyTeam = this.getEnemyTeam();
          if (sourceTeam !== enemyTeam || fromPlayer) {
            const fragKills = this.enemyManager.applySplashDamage(pos, radius, maxDamage);
            if (fragKills > 0 && fromPlayer) {
              this.kills += fragKills;
              this.damageDealt += fragKills * 80;
              this.hud.triggerHitmarker(false);
              this.audio.playHitmarker(false);
              this.hud.addKillFeedEntry({
                killer: 'YOU',
                killerTeam: this.matchConfig.playerTeam,
                weapon: 'FRAG',
                isHeadshot: false,
                victim: fragKills > 1 ? `HOSTILES x${fragKills}` : 'HOSTILE',
                victimTeam: enemyTeam,
              });
            }
          }
          if (sourceTeam !== this.matchConfig.playerTeam) {
            this.alliedSquad.applySplashDamage(pos, radius, maxDamage * 0.65);
          }
        }

        if (distToPlayer <= radius && !this.spectating && this.brPhase === 'ground') {
          const falloff = 1 - distToPlayer / radius;
          const selfFactor = fromPlayer ? 0.55 : 0.8;
          this.lastEnemyDamageSource = { name: fromPlayer ? 'YOU' : 'HOSTILE', weapon: 'FRAG' };
          this.applyPlayerDamage(Math.round(maxDamage * falloff * selfFactor));
        }
      },
    });

    this.alliedSquad = new AlliedSquadManager(
      this.scene,
      this.currentArena.collision,
      this.shootableMeshes,
      {
        onAllyShoot: (muzzlePos, targetPos, allyName, hitEnemyId, isHeadshot, damage) => {
          this.combatEffects.spawnEnemyTracer(muzzlePos, targetPos);
          if (hitEnemyId !== null) {
            const res = this.enemyManager.applyDamage(hitEnemyId, damage, isHeadshot, targetPos);
            if (res?.killed) {
              this.hud.addKillFeedEntry({
                killer: allyName,
                killerTeam: this.matchConfig.playerTeam,
                weapon: 'CARBINE',
                isHeadshot,
                victim: res.enemyName,
                victimTeam: this.getEnemyTeam(),
              });
            }
          }
        },
        onAllyThrow: (kind, origin, dir, team) => {
          this.audio.playThrow();
          this.throwables.launch(kind, origin, dir, new THREE.Vector3(), team, false, 14);
        },
        onAllyDown: (allyName) => {
          if (this.matchConfig.mode === 'team_battle') {
            this.awardTeamKill(this.getEnemyTeam());
          }
          this.hud.addKillFeedEntry({
            killer: this.lastEnemyDamageSource.name,
            killerTeam: this.getEnemyTeam(),
            weapon: 'CARBINE',
            isHeadshot: false,
            victim: allyName,
            victimTeam: this.matchConfig.playerTeam,
          });
        },
        isSmokeBlocked,
      }
    );

    this.enemyManager = new EnemyManager(
      this.scene,
      this.currentArena.collision,
      this.shootableMeshes,
      this.currentArena.entryAlleys,
      {
        onEnemyShoot: (
          muzzlePos,
          targetPos,
          shooterPos,
          shooterName,
          hitPlayer,
          hitAllyId,
          damage
        ) => {
          const dist = shooterPos.distanceTo(this.player.position);
          this.audio.playEnemyShoot(Math.max(0.16, 1 - dist / 46));
          this.combatEffects.spawnEnemyTracer(muzzlePos, targetPos);
          if (dist < 38) {
            this.minimap.addEnemyFirePing(shooterPos.x, shooterPos.z);
          }
          this.lastEnemyDamageSource = { name: shooterName, weapon: 'CARBINE' };
          if (hitPlayer && !this.spectating) {
            this.applyPlayerDamage(damage);
          } else if (hitAllyId !== null) {
            this.alliedSquad.applyDamage(hitAllyId, damage);
          }
        },
        onEnemyThrow: (kind, origin, dir, team) => {
          this.audio.playThrow();
          this.throwables.launch(kind, origin, dir, new THREE.Vector3(), team, false, 14);
        },
        onEnemyDown: (pos) => {
          this.audio.playEnemyDown();
          this.combatEffects.spawnKillBurst(pos);
          if (this.matchConfig.mode !== 'search_destroy') {
            this.pickupManager.trySpawnDrop(pos, this.hp);
          }
          if (this.matchConfig.mode === 'team_battle') {
            this.awardTeamKill(this.matchConfig.playerTeam);
          }
        },
        onWaveStart: (wave) => {
          this.currentWave = wave;
          this.hud.showWaveBanner(`WAVE ${String(wave).padStart(2, '0')} // HOSTILES INBOUND`, 2.6);
        },
        onWaveCleared: (wave) => {
          this.alliedSquad.reinforceBetweenWaves(this.player.position);
          this.hud.showWaveBanner(
            `WAVE ${String(wave).padStart(2, '0')} CLEARED // REINFORCEMENTS READY`,
            3.6
          );
        },
        isSmokeBlocked,
      }
    );

    this.brManager = new BattleRoyaleManager(
      this.scene,
      this.currentArena.collision,
      this.shootableMeshes,
      this.currentArena.coverPoints,
      {
        onBotShoot: (
          muzzlePos,
          targetPos,
          shooterPos,
          shooterName,
          shooterTeam,
          hitPlayer,
          damage
        ) => {
          const dist = shooterPos.distanceTo(this.player.position);
          if (dist < 42) {
            this.audio.playEnemyShoot(Math.max(0.14, 1 - dist / 42));
            this.minimap.addEnemyFirePing(shooterPos.x, shooterPos.z);
          }
          this.combatEffects.spawnEnemyTracer(muzzlePos, targetPos);
          this.lastEnemyDamageSource = { name: shooterName, weapon: 'CARBINE' };
          if (hitPlayer && !this.spectating && this.brPhase === 'ground') {
            this.applyPlayerDamage(damage);
          }
          void shooterTeam;
        },
        onBotKilled: (killerName, killerTeam, victimName, victimTeam, pos, isHeadshot) => {
          if (pos.distanceTo(this.player.position) < 45) {
            this.audio.playEnemyDown();
          }
          this.combatEffects.spawnKillBurst(pos);
          this.brLoot.spawnDropBurst(pos);
          this.hud.addKillFeedEntry({
            killer: killerName,
            killerTeam,
            weapon: killerName === 'RED ZONE' ? 'ZONE' : 'CARBINE',
            isHeadshot,
            victim: victimName,
            victimTeam,
          });
        },
        isSmokeBlocked,
        onBotScavenge: (botPos, needsWeapon, needsArmor, needsMedkit) => {
          const kind = this.brLoot.tryBotScavenge(botPos, needsWeapon, needsArmor, needsMedkit);
          if (!kind) return null;
          if (kind === 'armor') return 'armor';
          if (kind === 'medkit') return 'medkit';
          return 'weapon';
        },
        onBotClaimAirdrop: (botPos, botName, botTeam) => {
          const crate = this.brAirdrop.getNearestLandedCrate(botPos);
          if (!crate || crate.distanceSq > 3.8 * 3.8) return false;
          const reward = this.brAirdrop.openAirdrop(crate.id);
          if (!reward) return false;
          const tag = botTeam === this.matchConfig.playerTeam ? 'ALLY' : 'HOSTILE';
          this.hud.showWaveBanner(`${tag} ${botName} CLAIMED AIRDROP`, 2.6);
          return true;
        },
      }
    );

    this.syncMapReferences();
    this.applyWeather(this.matchConfig.weather);

    this.hud = new HUD({
      onPlay: (config) => {
        this.lanMatchActive = false;
        this.netManager = this.offlineNet;
        this.remotePlayers.clear();
        void LanHostBridge.stopHostRoom();
        this.matchConfig = { ...config };
        this.selectedLoadoutId = config.loadoutId;
        this.ensureMapAndWeather(config.mapId, config.weather);
        this.startNewMatch();
        this.enterGameplaySession();
      },
      onPreviewChange: (config) => {
        this.matchConfig = { ...config };
        this.ensureMapAndWeather(config.mapId, config.weather);
      },
      onResume: () => this.enterGameplaySession(),
      onRestart: () => {
        this.startNewMatch();
        this.enterGameplaySession();
      },
      onMainMenu: () => this.returnToMainMenu(),
      onSelectRespawnLoadout: (id) => {
        this.selectedLoadoutId = id;
      },
      onSelectWeaponSlot: (slot) => {
        if (this.screenMode !== 'playing' || this.spectating || !this.isBrCombatReady()) return;
        if (slot === 'primary' && this.primaryWeaponOwned) {
          this.switchWeapon(this.primaryWeaponOwned);
        } else if (slot === 'pistol') {
          this.switchWeapon('pistol');
        }
      },
      onHudLayoutChanged: (anchor, scale) => {
        this.touchControls?.setJoystickCustomization(anchor, scale);
      },
      onSettingsChange: (settings) => this.applySettings(settings),
      onAudioUnlockGesture: () => {
        this.audio.unlock();
        this.music.unlockFromGesture();
      },
      onCustomMusicSelected: (file) => {
        this.audio.unlock();
        const label = this.music.setCustomTrack(file);
        this.hud.setMusicTrackLabel(label);
      },
      onResetCustomMusic: () => {
        this.music.resetToDefaultTrack();
        this.hud.setMusicTrackLabel(this.music.getTrackLabel());
      },
      onUiHover: () => this.audio.playUiHover(),
      onUiClick: () => this.audio.playUiClick(),
      onSkipWarmup: () => {
        if (this.matchConfig.mode === 'battle_royale' && this.brPhase === 'warmup') {
          this.beginBrHelicopterDrop();
        }
      },
      onLanHostRoom: async (name, team) => {
        this.hud.setLanConnectionState('connecting', 'STARTING LOCAL LAN SERVER ON PHONE...');
        const attempt = await LanHostBridge.startHostRoom(8080);
        if (!attempt.ok) {
          this.hud.setLanConnectionState('error', attempt.error);
          if (attempt.isDesktopFallback) {
            this.hud.prefillHostInput('127.0.0.1:8080');
          }
          return;
        }
        this.hud.setHostedIpDisplay(`${attempt.primaryIp}:${attempt.port}`, attempt.ips);
        this.localLanName = name;
        this.netManager = this.lanNet;
        this.lanNet.connect(`127.0.0.1:${attempt.port}`, name, team);
      },
      onLanConnect: (host, name, team) => {
        this.hud.setHostedIpDisplay(null);
        this.localLanName = name;
        this.netManager = this.lanNet;
        this.lanNet.connect(host, name, team);
      },
      onLanDisconnect: () => {
        this.lanMatchActive = false;
        this.remotePlayers.clear();
        this.lanNet.disconnect();
        this.netManager = this.offlineNet;
        this.hud.setHostedIpDisplay(null);
        void LanHostBridge.stopHostRoom();
      },
      onLanSwitchTeam: (team) => {
        this.lanNet.switchTeam(team);
      },
      onLanConfigChange: (cfg) => {
        this.lanNet.updateLobbyConfig(cfg);
      },
      onLanStartMatch: () => {
        this.lanNet.startMatch();
      },
    });

    this.touchControls = new TouchControls({
      onFirstTouch: () => {
        this.audio.unlock();
        this.music.unlockFromGesture();
        this.hud.setTouchMode(true);
      },
      onMove: (moveRight, moveForward, autoSprint) => {
        this.player.setTouchMove(moveRight, moveForward, autoSprint);
      },
      onLookDelta: (dx, dy) => {
        if (this.screenMode !== 'playing' || this.spectating) return;
        this.player.handleMouseMove(dx, dy);
      },
      onHipFireChange: (held) => {
        if (this.screenMode !== 'playing') {
          this.touchHipFireHeld = false;
          this.syncTouchFireFlags();
          return;
        }
        if (this.matchConfig.mode === 'battle_royale' && this.brPhase === 'heli') {
          if (held) this.deployFromHelicopter();
          return;
        }
        if (this.spectating) {
          if (held) this.spectateIndex++;
          return;
        }
        if (!this.isBrCombatReady()) return;
        this.touchHipFireHeld = held;
        const wasFiring = this.mouseFireHeld;
        this.syncTouchFireFlags();
        if (held && !wasFiring) this.tryShoot();
      },
      onAdsFireChange: (held, canceled) => {
        if (this.screenMode !== 'playing') {
          this.touchAdsFireHeld = false;
          this.sniperAimHoldActive = false;
          this.touchAdsSemiFiredThisHold = false;
          this.syncTouchFireFlags();
          return;
        }
        if (this.matchConfig.mode === 'battle_royale' && this.brPhase === 'heli') {
          if (held && !canceled) this.deployFromHelicopter();
          return;
        }
        if (this.spectating) {
          if (held && !canceled) this.spectateIndex++;
          return;
        }
        if (!this.isBrCombatReady()) {
          this.touchAdsFireHeld = false;
          this.sniperAimHoldActive = false;
          this.touchAdsSemiFiredThisHold = false;
          this.syncTouchFireFlags();
          return;
        }

        if (held) {
          this.touchAdsFireHeld = true;
          this.touchAdsSemiFiredThisHold = false;
          if (this.weapon.getActiveWeapon() === 'sniper') {
            // Sniper waits for release (no shot fired on press)
            this.sniperAimHoldActive = !this.weapon.isReloading() && !this.weapon.isSwitching();
          } else {
            // Regular weapons wait for adsProgress >= 0.90 before firing
            this.sniperAimHoldActive = false;
          }
          this.syncTouchFireFlags();
          return;
        }

        const wasSniperHold = this.sniperAimHoldActive;
        this.touchAdsFireHeld = false;
        this.sniperAimHoldActive = false;
        this.touchAdsSemiFiredThisHold = false;

        if (
          !canceled &&
          wasSniperHold &&
          this.weapon.getActiveWeapon() === 'sniper' &&
          !this.weapon.isReloading() &&
          !this.weapon.isSwitching()
        ) {
          // Release-to-Fire sniper shot, then smoothly exit scope
          this.touchAdsToggle = false;
          this.syncTouchFireFlags();
          this.tryShoot();
        } else {
          this.syncTouchFireFlags();
        }
      },
      onAdsToggle: () => {
        if (this.screenMode !== 'playing' || this.spectating || !this.isBrCombatReady()) return;
        this.touchAdsToggle = !this.touchAdsToggle;
        this.syncTouchFireFlags();
      },
      onJump: () => {
        if (this.screenMode !== 'playing') return;
        if (this.matchConfig.mode === 'battle_royale' && this.brPhase === 'heli') {
          this.deployFromHelicopter();
          return;
        }
        if (this.spectating) {
          this.spectateIndex++;
          return;
        }
        this.player.triggerJump();
      },
      onCrouchToggle: () => this.player.toggleTouchCrouch(),
      onReload: () => {
        if (this.screenMode === 'playing' && !this.spectating && this.isBrCombatReady()) {
          this.tryReload();
        }
      },
      onThrowFrag: () => {
        if (this.screenMode === 'playing' && !this.spectating && this.isBrCombatReady()) {
          this.tryThrowFrag();
        }
      },
      onThrowUtility: () => {
        if (this.screenMode === 'playing' && !this.spectating && this.isBrCombatReady()) {
          this.tryThrowUtility();
        }
      },
      onToggleNvg: () => {
        if (this.screenMode === 'playing' && !this.spectating && this.isBrCombatReady()) {
          this.toggleNvg();
        }
      },
      onInteractTap: () => {
        if (this.screenMode !== 'playing') return;
        if (this.matchConfig.mode === 'battle_royale' && this.brPhase === 'heli') {
          this.deployFromHelicopter();
        } else if (this.spectating) {
          this.spectateIndex++;
        }
      },
      onInteractHold: (held) => {
        this.keyEHeld = held;
        if (!held) this.holdEProgress = 0;
      },
      onPause: () => {
        if (this.screenMode === 'playing' && this.missionActive) {
          if (this.spectating && this.matchConfig.mode === 'battle_royale') {
            this.finishMatch(false);
            return;
          }
          this.pauseGameplay();
        }
      },
    });

    this.applySettings(this.settings);
    this.touchControls.setJoystickCustomization(
      this.hud.hudLayout.getJoystickAnchor(),
      this.hud.hudLayout.getJoystickScale()
    );
    this.hud.setTouchMode(this.touchControls.isTouchActive());
    void this.music.probeDefaultTrack();
    this.hud.setMusicTrackLabel(this.music.getTrackLabel());
    this.hud.setScreenMode('menu');
    this.bindEvents();
    void this.initSectorD2GLB();
    this.loop(performance.now());
  }

  private async initSectorD2GLB(): Promise<void> {
    const loaded = await preloadSectorD2GLB((pct) => {
      this.hud.setMapLoadProgress(pct, false, 'LOADING SECTOR D2');
    });
    this.hud.setMapLoadProgress(
      100,
      true,
      loaded ? 'SECTOR D2 READY' : 'SYSTEM INITIALIZATION'
    );
    if (loaded && this.loadedSceneKey === 'sector_d2' && !this.missionActive) {
      this.rebuildActiveArena('sector_d2', this.matchConfig.weather);
    }
  }

  private rebuildActiveArena(sceneKey: MapId | 'br_desert', weather: WeatherMode): void {
    this.scene.remove(this.currentArena.group);
    this.disposeObjectTree(this.currentArena.group);
    this.scene.remove(this.currentArena.lights.hemi);
    this.scene.remove(this.currentArena.lights.dir);
    this.scene.remove(this.currentArena.lights.rim);
    this.currentArena.lights.dir.shadow.map?.dispose();

    const dynamicPointLights = this.currentQuality === 'high' && !isLikelyTouchDevice();
    this.loadedSceneKey = sceneKey;
    if (sceneKey === 'br_desert') {
      const brRes = buildDesertBRArena(this.scene, { dynamicPointLights });
      this.currentArena = brRes;
      this.brLootPoints = brRes.lootPoints;
      this.brPois = brRes.pois;
    } else {
      if (sceneKey === 'sector_d2') {
        this.currentArena = buildSectorD2Arena(this.scene, { dynamicPointLights });
      } else {
        this.currentArena = buildUrbanRuinsArena(this.scene, { dynamicPointLights });
      }
      this.brLootPoints = this.currentArena.coverPoints.slice(0, 16).map((pt) => {
        const y = sampleArenaFloorY(this.currentArena.collision, pt.x, pt.z, pt.y + 1.5, pt.y);
        return new THREE.Vector3(pt.x, y, pt.z);
      });
      const redAnchor = this.currentArena.teamSpawns.red[0];
      const greenAnchor = this.currentArena.teamSpawns.green[0];
      this.brPois = [
        ...this.currentArena.objectives.map((o) => ({
          label: `SITE ${o.label}`,
          shortLabel: o.label,
          x: o.x,
          z: o.z,
        })),
        ...(redAnchor ? [{ label: 'RED BASE', shortLabel: 'RED', x: redAnchor.x, z: redAnchor.z }] : []),
        ...(greenAnchor
          ? [{ label: 'GREEN BASE', shortLabel: 'GRN', x: greenAnchor.x, z: greenAnchor.z }]
          : []),
      ];
    }

    this.shootableMeshes = this.currentArena.shootableMeshes;
    this.groundFlares = this.currentArena.flares;
    this.spawnPoint = this.currentArena.spawnPoint;
    this.syncMapReferences();
    this.applyWeather(weather);
    this.applyQualityPreset(this.currentQuality);
  }

  private disposeObjectTree(root: THREE.Object3D): void {
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.userData?.sharedAsset) return;
      if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
        disposedGeos.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mat = mesh.material;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          if (m && !disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose();
          }
        }
      } else if (mat && !disposedMats.has(mat)) {
        disposedMats.add(mat);
        mat.dispose();
      }
    });
  }

  private ensureMapAndWeather(sceneKey: MapId | 'br_desert', weather: WeatherMode): void {
    if (this.loadedSceneKey !== sceneKey) {
      this.rebuildActiveArena(sceneKey, weather);
      return;
    }
    this.applyWeather(weather);
    this.applyQualityPreset(this.currentQuality);
  }

  private syncMapReferences(): void {
    this.player.setCollision(this.currentArena.collision);
    this.throwables.setCollision(this.currentArena.collision);
    this.atmosphere.setMapSources(this.currentArena.flares, this.currentArena.entryAlleys);
    this.enemyManager.setMapData(
      this.currentArena.collision,
      this.currentArena.shootableMeshes,
      this.currentArena.entryAlleys,
      this.currentArena.coverPoints,
      this.currentArena.teamSpawns
    );
    this.alliedSquad.setMapData(
      this.currentArena.collision,
      this.currentArena.shootableMeshes,
      this.currentArena.coverPoints,
      this.currentArena.teamSpawns
    );
    this.brManager.setMapData(
      this.currentArena.collision,
      this.currentArena.shootableMeshes,
      this.currentArena.coverPoints,
      this.currentArena.boundsHalf
    );
    this.brAirdrop.setCollision(this.currentArena.collision, this.currentArena.boundsHalf);
    this.minimap.setMapGeometry(
      this.currentArena.minimapWalls,
      this.currentArena.objectives,
      this.currentArena.boundsHalf,
      this.brPois
    );
  }

  private applyWeather(weather: WeatherMode): void {
    const isNight = weather === 'night_sandstorm';
    const isDesert = this.loadedSceneKey === 'sector_d2' || this.loadedSceneKey === 'br_desert';
    const { hemi, dir, rim } = this.currentArena.lights;

    if (isNight) {
      const sky = isDesert ? 0x1e1a16 : 0x1b1f27;
      this.normalFogColor.setHex(isDesert ? 0x1b1713 : 0x181c23);
      this.baseFogDensity = this.loadedSceneKey === 'br_desert' ? 0.0115 : 0.0175;
      this.normalFogDensity = this.getScaledFogDensity();
      this.scene.background = new THREE.Color(sky);
      this.scene.fog = new THREE.FogExp2(this.normalFogColor.getHex(), this.normalFogDensity);
      hemi.color.setHex(0x8290a4);
      hemi.groundColor.setHex(0x242730);
      hemi.intensity = 1.08;
      dir.color.setHex(0xc8d4e4);
      dir.intensity = 1.78;
      rim.intensity = 0.62;
    } else {
      const sky = isDesert ? 0xb59c78 : 0x767c85;
      this.normalFogColor.setHex(isDesert ? 0xaa916e : 0x6f757e);
      this.baseFogDensity = this.loadedSceneKey === 'br_desert' ? 0.0085 : 0.0115;
      this.normalFogDensity = this.getScaledFogDensity();
      this.scene.background = new THREE.Color(sky);
      this.scene.fog = new THREE.FogExp2(this.normalFogColor.getHex(), this.normalFogDensity);
      hemi.color.setHex(isDesert ? 0xffe8c6 : 0xdbe2ec);
      hemi.groundColor.setHex(isDesert ? 0x63533f : 0x3b3e44);
      hemi.intensity = 1.45;
      dir.color.setHex(isDesert ? 0xfff0d2 : 0xf2f6fa);
      dir.intensity = 2.42;
      rim.intensity = 0.68;
    }

    this.atmosphere.setWeatherMode(weather);
  }

  private getScaledFogDensity(): number {
    if (this.currentQuality === 'low') return this.baseFogDensity * 1.25;
    if (this.currentQuality === 'medium') return this.baseFogDensity * 1.08;
    return this.baseFogDensity;
  }

  private getEnemyTeam(): TeamColor {
    return this.matchConfig.playerTeam === 'red' ? 'green' : 'red';
  }

  private applySettings(settings: GameSettings): void {
    this.settings = settings;
    this.player.setSensitivityMultiplier(settings.sensitivity);
    this.audio.setMasterVolume(settings.volume);
    this.music?.setVolume(settings.musicVolume);
    this.music?.setMuted(settings.musicMuted);
    this.touchControls?.setSettings(
      settings.touchSensitivity,
      settings.touchOpacity,
      settings.touchScale
    );
    this.applyQualityPreset(settings.quality);
  }

  private applyQualityPreset(quality: GraphicsQuality): void {
    this.currentQuality = quality;
    const isTouch = isLikelyTouchDevice();
    const dprCap =
      quality === 'low' ? 1.0 : quality === 'medium' ? (isTouch ? 1.2 : 1.25) : isTouch ? 1.5 : 1.75;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));

    // Disable real-time shadowMap by default on mobile (LOW & MEDIUM use baked blob shadows)
    const shadowsOn = isTouch ? quality === 'high' : quality !== 'low';
    this.renderer.shadowMap.enabled = shadowsOn;
    this.renderer.shadowMap.autoUpdate = shadowsOn;
    const dirLight = this.currentArena.lights.dir;
    dirLight.castShadow = shadowsOn;
    if (shadowsOn) {
      const shadowSize = quality === 'medium' ? 1024 : isTouch ? 1024 : 2048;
      if (dirLight.shadow.mapSize.x !== shadowSize) {
        dirLight.shadow.mapSize.set(shadowSize, shadowSize);
        dirLight.shadow.map?.dispose();
        dirLight.shadow.map = null;
      }
    }

    const isBR = this.loadedSceneKey === 'br_desert';
    const farDist =
      quality === 'low'
        ? isBR
          ? 88
          : 66
        : quality === 'medium'
          ? isBR
            ? 112
            : 84
          : isBR
            ? 148
            : 118;
    if (this.camera.far !== farDist) {
      this.camera.far = farDist;
      this.camera.updateProjectionMatrix();
    }

    this.normalFogDensity = this.getScaledFogDensity();
    if (!this.nvgActive && this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = this.normalFogDensity;
    }

    const pScale = quality === 'low' ? 0.3 : quality === 'medium' ? 0.55 : 1.0;
    this.atmosphere.setQualityMode(pScale, shadowsOn && !isTouch, quality === 'medium' ? 512 : 1024);
    this.combatEffects.setParticleScale(pScale);
    this.throwables.setParticleScale(pScale);

    const useLambert = isTouch ? quality !== 'high' : quality === 'low';
    applySectorD2Quality(this.currentArena.group, useLambert, shadowsOn);
  }

  private enterGameplaySession(): void {
    this.audio.unlock();
    this.audio.setBackgroundPaused(false);
    this.music.unlockFromGesture();
    this.music.setTargetActive(true);
    this.hud.setTouchMode(this.touchControls.isTouchActive());
    void requestKeepScreenAwake();

    // Always transition UI and scene into playing mode immediately so WebView, mobile,
    // or non-pointerlock browsers never get stuck on the Home screen.
    this.hadPointerLockInSession = false;
    this.screenMode = 'playing';
    this.weapon.setVisible(!this.spectating && this.isBrCombatReady());
    if (!this.spectating && this.isBrCombatReady()) {
      this.player.syncCameraImmediate();
    }
    this.audio.setNvgHumActive(this.nvgActive);
    this.hud.setScreenMode('playing');
    this.touchControls.setGameplayVisible(true, this.spectating);

    if (this.touchControls.isTouchActive()) {
      try {
        const ori = screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
        void ori?.lock?.('landscape')?.catch(() => {});
      } catch {
        // Ignore browsers blocking orientation lock outside fullscreen
      }
      return;
    }

    if (!this.pointerLockUnsupported) {
      this.requestCanvasPointerLock();
    }
  }

  private requestCanvasPointerLock(): void {
    try {
      const maybePromise = this.renderer.domElement.requestPointerLock() as unknown;
      if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
        (maybePromise as Promise<void>).catch(() => {
          this.pointerLockUnsupported = true;
        });
      }
    } catch {
      this.pointerLockUnsupported = true;
    }
  }

  private syncTouchFireFlags(): void {
    this.touchAdsActive = this.touchAdsToggle || this.touchAdsFireHeld;
  }

  private clearCombatInputs(): void {
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
    this.mouseDragLookActive = false;
    this.touchHipFireHeld = false;
    this.touchAdsFireHeld = false;
    this.touchAdsSemiFiredThisHold = false;
    this.sniperAimHoldActive = false;
    this.touchAdsToggle = false;
    this.touchAdsActive = false;
    this.keyEHeld = false;
  }

  private pauseGameplay(): void {
    this.clearCombatInputs();
    this.player.clearInputs();
    this.weapon.setVisible(false);
    this.screenMode = 'paused';
    this.audio.setNvgHumActive(false);
    this.touchControls.setGameplayVisible(false);
    this.hud.setScreenMode('paused');
    void releaseScreenWakeLock();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
  }

  private startNewMatch(): void {
    this.missionActive = true;
    this.hp = 100;
    this.armor = 0;
    this.kills = 0;
    this.headshots = 0;
    this.damageDealt = 0;
    this.currentWave = 1;
    this.redScore = 0;
    this.greenScore = 0;
    this.sdRedRounds = 0;
    this.sdGreenRounds = 0;
    this.sdRoundNum = 1;
    this.sdAttackers = 'green';
    this.sdBombPlanted = false;
    this.sdRoundResetTimer = 0;
    this.c4Group.visible = false;
    this.spectating = false;
    this.holdEProgress = 0;
    this.keyEHeld = false;
    this.fireCooldown = 0;
    this.shotBloom = 0;
    this.damageRollPunch = 0;
    this.clearCombatInputs();
    this.currentActionLabel = null;
    this.nvgBattery = 1.0;
    this.nvgBlinding = 0;
    this.setNvgState(false, false);

    this.combatEffects.clearScorchAndEffects();
    this.pickupManager.clear();
    this.throwables.clear();
    this.brLoot.clear();
    this.brAirdrop.reset();
    this.atmosphere.setHelicopterFlightOverride(null);
    this.brManager.reset();
    this.minimap.clearPings();
    this.hud.clearKillFeed();
    this.hud.setActionPrompt(null);
    this.hud.setSpectateTarget(null);
    this.hud.setBRWarmup(false, 0);
    this.enemyManager.reset();
    this.alliedSquad.reset();
    this.enemyManager.setDifficulty(this.matchConfig.difficulty);
    this.brManager.setDifficulty(this.matchConfig.difficulty);

    this.weaponDmgMult.rifle = 1;
    this.weaponDmgMult.shotgun = 1;
    this.weaponDmgMult.sniper = 1;
    this.weaponDmgMult.pistol = 1;
    this.weaponRateMult.rifle = 1;
    this.weaponRateMult.shotgun = 1;
    this.weaponRateMult.sniper = 1;
    this.weaponRateMult.pistol = 1;

    this.hud.setModeHeader(this.matchConfig.mode);

    if (this.matchConfig.mode === 'battle_royale') {
      // MINI-BR: 20s Warm-Up around Sector D2 before Helicopter Drop!
      this.brPhase = 'warmup';
      this.brWarmupTimer = 20.0;
      this.brPlayerPlacement = 16;
      this.applyLoadout(1);
      this.ammoState.rifle.reserve = 180;
      this.ammoState.pistol.reserve = 72;
      this.fragCount = 1;
      this.utilCount = 1;

      this.player.resetToSpawn(this.currentArena.spawnPoint.clone(), 0);
      this.weapon.setVisible(this.isLocked || this.touchControls.isTouchActive());
      this.brManager.startWarmup(this.matchConfig.survivalType === 'squad', this.matchConfig.playerTeam);
      this.hud.setArmor(0, true);
      this.hud.setBRWarmup(true, 20);
      this.hud.showWaveBanner('WARM-UP // TEST WEAPONS · PRESS [F] TO SKIP', 3.4);
    } else {
      this.brPhase = 'ground';
      this.hud.setArmor(0, false);
      this.applyLoadout(this.selectedLoadoutId);

      if (this.matchConfig.mode === 'search_destroy') {
        this.startSearchDestroyRound(1);
      } else if (this.matchConfig.mode === 'team_battle') {
        this.spawnPlayerAtTeamZone();
        if (this.lanMatchActive) {
          const myHumans =
            this.matchConfig.playerTeam === 'red' ? this.lanRedHumans : this.lanGreenHumans;
          const oppHumans =
            this.matchConfig.playerTeam === 'red' ? this.lanGreenHumans : this.lanRedHumans;
          if (this.lanFillBots && this.netManager.isHost) {
            this.alliedSquad.spawnSquad(Math.max(0, 5 - myHumans), this.matchConfig.playerTeam, 'team_battle');
            const oppBots = Math.max(0, 5 - oppHumans);
            if (oppBots > 0) this.enemyManager.startTeamBattle(this.getEnemyTeam());
          }
          this.hud.showWaveBanner(
            `LAN TEAM BATTLE // ${this.lanFillBots ? 'BOTS ENABLED' : 'PVP ONLY'}`,
            3.0
          );
        } else {
          this.alliedSquad.spawnSquad(4, this.matchConfig.playerTeam, 'team_battle');
          this.enemyManager.startTeamBattle(this.getEnemyTeam());
          this.hud.showWaveBanner('TEAM BATTLE 5v5 // FIRST TO 40 KILLS', 3.0);
        }
        this.hud.setTeamBattleScores(0, 0);
      } else {
        this.spawnPlayerAtTeamZone();
        const allyCount = this.matchConfig.survivalType === 'squad' ? 2 : 0;
        this.alliedSquad.spawnSquad(allyCount, this.matchConfig.playerTeam, 'survival');
        this.enemyManager.startSurvivalWave(1, this.getEnemyTeam());
      }
    }

    this.hud.setHP(this.hp);
    this.hud.setSniperScope(false, false, 0);
    this.syncWeaponHud();
  }

  private spawnPlayerAtTeamZone(): void {
    const teamSpawns = this.currentArena.teamSpawns[this.matchConfig.playerTeam];
    const startPos = teamSpawns.length > 0 ? teamSpawns[1] ?? teamSpawns[0] : this.spawnPoint;
    const startYaw = startPos.z < 0 ? Math.PI : 0;
    this.player.resetToSpawn(startPos, startYaw);
  }

  private startSearchDestroyRound(roundNum: number): void {
    this.sdRoundNum = roundNum;
    this.sdAttackers = roundNum % 2 === 1 ? 'green' : 'red';
    this.sdBombPlanted = false;
    this.sdBombFuse = 40;
    this.sdRoundResetTimer = 0;
    this.c4Group.visible = false;
    this.spectating = false;
    this.holdEProgress = 0;
    this.hp = 100;
    this.hud.setHP(100);
    this.hud.setSpectateTarget(null);
    this.hud.setActionPrompt(null);

    this.throwables.clear();
    this.combatEffects.clearScorchAndEffects();
    this.applyLoadout(this.selectedLoadoutId);
    this.spawnPlayerAtTeamZone();
    if (this.isLocked) {
      this.weapon.setVisible(true);
    }

    if (!this.lanMatchActive || (this.lanFillBots && this.netManager.isHost)) {
      this.alliedSquad.spawnSquad(
        this.lanMatchActive
          ? Math.max(
              0,
              5 - (this.matchConfig.playerTeam === 'red' ? this.lanRedHumans : this.lanGreenHumans)
            )
          : 4,
        this.matchConfig.playerTeam,
        'search_destroy'
      );
      if (!this.lanMatchActive || this.lanFillBots) {
        this.enemyManager.startSearchDestroyRound(this.getEnemyTeam());
      }
    }
    this.touchControls.setGameplayVisible(this.screenMode === 'playing', false);

    const isAttacker = this.matchConfig.playerTeam === this.sdAttackers;
    this.hud.showWaveBanner(
      `ROUND ${roundNum} // ${isAttacker ? 'ATTACKERS: PLANT AT A OR B' : 'DEFENDERS: GUARD SITES'}`,
      3.0
    );
  }

  private applyLoadout(loadoutId: LoadoutId): void {
    const spec = LOADOUTS[loadoutId];
    this.selectedLoadoutId = loadoutId;
    this.primaryWeaponOwned = spec.primary;

    this.ammoState[spec.primary].mag = spec.primaryMag;
    this.ammoState[spec.primary].maxMag = spec.primaryMag;
    this.ammoState[spec.primary].reserve = spec.primaryReserve;

    this.ammoState.pistol.mag = spec.pistolMag;
    this.ammoState.pistol.maxMag = spec.pistolMag;
    this.ammoState.pistol.reserve = spec.pistolReserve;

    this.fragCount = spec.fragCount;
    this.utilCount = spec.utilityCount;

    this.weapon.switchTo(spec.primary);
    this.syncWeaponHud();
  }

  private awardTeamKill(scoringTeam: TeamColor): void {
    if (this.matchConfig.mode !== 'team_battle' || !this.missionActive) return;

    if (this.lanMatchActive) {
      this.netManager.sendBotKillScore(scoringTeam);
      return;
    }

    if (scoringTeam === 'red') this.redScore += 1;
    else this.greenScore += 1;
    this.hud.setTeamBattleScores(this.redScore, this.greenScore);

    if (this.redScore >= this.teamBattleKillLimit || this.greenScore >= this.teamBattleKillLimit) {
      const winner: TeamColor = this.redScore >= this.teamBattleKillLimit ? 'red' : 'green';
      this.finishMatch(winner === this.matchConfig.playerTeam);
    }
  }

  private finishMatch(playerWon: boolean): void {
    this.missionActive = false;
    this.screenMode = 'gameover';
    this.spectating = false;
    this.clearCombatInputs();
    this.currentActionLabel = null;
    this.player.clearInputs();
    this.touchControls.setGameplayVisible(false);
    this.weapon.setVisible(false);
    this.setNvgState(false, false);
    this.hud.setSniperScope(false, false, 0);
    this.hud.setActionPrompt(null);
    this.hud.setSpectateTarget(null);
    this.audio.updateLowHpHeartbeat(0, 0, false);

    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }

    if (this.matchConfig.mode === 'battle_royale') {
      const placement = playerWon ? 1 : this.brPlayerPlacement;
      this.hud.setScreenMode('gameover', {
        eyebrow: playerWon ? 'LAST SURVIVOR STANDING // MINI-BR' : 'ELIMINATED IN SECTOR',
        title: playerWon ? 'VICTORY ROYALE' : `RANK #${placement} / 16`,
        stamp: `#${placement} OF 16`,
        isVictory: playerWon,
        label1: 'PLACEMENT',
        val1: `#${placement}/16`,
        label2: 'DAMAGE DEALT',
        val2: String(Math.round(this.damageDealt)),
        kills: this.kills,
        headshots: this.headshots,
      });
    } else if (this.matchConfig.mode === 'search_destroy') {
      const myR = this.matchConfig.playerTeam === 'red' ? this.sdRedRounds : this.sdGreenRounds;
      const oppR = this.matchConfig.playerTeam === 'red' ? this.sdGreenRounds : this.sdRedRounds;
      this.hud.setScreenMode('gameover', {
        eyebrow: playerWon ? 'OBJECTIVE COMPLETE // S&D' : 'OBJECTIVE FAILED // S&D',
        title: playerWon ? 'VICTORY' : 'DEFEAT',
        stamp: `${myR} - ${oppR}`,
        isVictory: playerWon,
        label1: 'YOUR ROUNDS',
        val1: String(myR),
        label2: 'ENEMY ROUNDS',
        val2: String(oppR),
        kills: this.kills,
        headshots: this.headshots,
      });
    } else if (this.matchConfig.mode === 'team_battle') {
      const myScore = this.matchConfig.playerTeam === 'red' ? this.redScore : this.greenScore;
      const oppScore = this.matchConfig.playerTeam === 'red' ? this.greenScore : this.redScore;
      this.hud.setScreenMode('gameover', {
        eyebrow: playerWon ? 'SECTOR SECURED // OBJECTIVE COMPLETE' : 'SECTOR LOST // HOSTILES DOMINANT',
        title: playerWon ? 'VICTORY' : 'DEFEAT',
        stamp: playerWon ? `${this.matchConfig.playerTeam.toUpperCase()} WINS` : 'MATCH LOST',
        isVictory: playerWon,
        label1: 'TEAM SCORE',
        val1: String(myScore),
        label2: 'ENEMY SCORE',
        val2: String(oppScore),
        kills: this.kills,
        headshots: this.headshots,
      });
    } else {
      const bestWave = this.hud.recordBestWave(this.currentWave);
      this.hud.setScreenMode('gameover', {
        eyebrow: 'VITALS TERMINATED // SIGNAL LOST',
        title: 'MISSION FAILED',
        stamp: 'KIA',
        isVictory: false,
        label1: 'WAVE REACHED',
        val1: String(this.currentWave),
        label2: 'BEST WAVE',
        val2: String(bestWave),
        kills: this.kills,
        headshots: this.headshots,
      });
    }
  }

  private returnToMainMenu(): void {
    this.missionActive = false;
    this.hp = 100;
    this.armor = 0;
    this.spectating = false;
    this.clearCombatInputs();
    this.currentActionLabel = null;
    this.c4Group.visible = false;
    this.setNvgState(false, false);
    this.touchControls.setGameplayVisible(false);
    this.remotePlayers.clear();
    if (this.lanMatchActive) {
      this.lanMatchActive = false;
      this.lanNet.disconnect();
      this.netManager = this.offlineNet;
      this.hud.setHostedIpDisplay(null);
      void LanHostBridge.stopHostRoom();
    }
    void releaseScreenWakeLock();
    this.enemyManager.reset();
    this.alliedSquad.reset();
    this.enemyManager.setDifficulty(this.matchConfig.difficulty);
    this.brManager.setDifficulty(this.matchConfig.difficulty);
    this.brManager.reset();
    this.brLoot.clear();
    this.brAirdrop.reset();
    this.atmosphere.setHelicopterFlightOverride(null);
    this.hud.setBRWarmup(false, 0);
    this.pickupManager.clear();
    this.throwables.clear();
    this.minimap.clearPings();
    this.hud.clearKillFeed();
    this.combatEffects.clearScorchAndEffects();
    this.weapon.setVisible(false);
    this.hud.updateAllyNameplates(this.camera, []);
    this.hud.setSniperScope(false, false, 0);
    this.hud.setActionPrompt(null);
    this.hud.setSpectateTarget(null);
    this.screenMode = 'menu';
    this.hud.setScreenMode('menu');
    this.music.setTargetActive(true);
  }

  private bindEvents(): void {
    const unlockAllAudio = (): void => {
      this.audio.unlock();
      this.music.unlockFromGesture();
    };
    window.addEventListener('pointerdown', unlockAllAudio, { capture: true, once: true, passive: true });
    window.addEventListener('touchstart', unlockAllAudio, { capture: true, once: true, passive: true });
    window.addEventListener('keydown', unlockAllAudio, { capture: true, once: true });

    window.addEventListener('resize', this.onResize);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('pagehide', this.onPageHide);
    document.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.appHidden = true;
      this.touchControls.resetAllTouches();
      this.audio.setBackgroundPaused(true);
      this.music.setBackgroundPaused(true);
      if (this.screenMode === 'playing' && this.missionActive) {
        this.pauseGameplay();
      }
    } else {
      this.appHidden = false;
      this.lastTime = performance.now();
      this.audio.setBackgroundPaused(false);
      this.music.setBackgroundPaused(false);
    }
  };

  private readonly onPageHide = (): void => {
    this.appHidden = true;
    this.touchControls.resetAllTouches();
    this.audio.setBackgroundPaused(true);
    this.music.setBackgroundPaused(true);
    if (this.screenMode === 'playing' && this.missionActive) {
      this.pauseGameplay();
    }
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    if (this.isLocked || this.missionActive || this.touchControls.isTouchActive()) {
      e.preventDefault();
    }
  };

  private readonly onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  private readonly onPointerLockChange = (): void => {
    this.isLocked = document.pointerLockElement === this.renderer.domElement;
    if (this.touchControls.isTouchActive()) return;

    if (this.isLocked) {
      this.hadPointerLockInSession = true;
      if (this.screenMode !== 'respawning' && this.screenMode !== 'gameover') {
        this.screenMode = 'playing';
        this.weapon.setVisible(!this.spectating && this.isBrCombatReady());
        if (!this.spectating && this.isBrCombatReady()) {
          this.player.syncCameraImmediate();
        }
        this.audio.setNvgHumActive(this.nvgActive);
        this.hud.setScreenMode('playing');
      }
    } else {
      this.mouseFireHeld = false;
      this.mouseAdsHeld = false;
      this.mouseDragLookActive = false;
      this.keyEHeld = false;
      this.player.clearInputs();
      this.weapon.setVisible(false);

      if (this.hadPointerLockInSession && this.screenMode === 'playing' && this.missionActive) {
        this.hadPointerLockInSession = false;
        if (this.spectating && this.matchConfig.mode === 'battle_royale') {
          // Pressing ESC while spectating BR reveals final placement screen
          this.finishMatch(false);
          return;
        }
        this.screenMode = 'paused';
        this.audio.setNvgHumActive(false);
        this.hud.setScreenMode('paused');
      }
    }
  };

  private readonly onWindowBlur = (): void => {
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
    this.mouseDragLookActive = false;
    this.keyEHeld = false;
    this.player.clearInputs();
    this.touchControls.resetAllTouches();
  };

  private isGameplayInputReady(): boolean {
    return this.screenMode === 'playing';
  }

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (this.screenMode !== 'playing') return;
    if (!this.isLocked && !this.mouseDragLookActive) return;
    if (this.brPhase !== 'ground' && this.matchConfig.mode === 'battle_royale') {
      // Allow mouse look from helicopter / parachute
      this.player.handleMouseMove(e.movementX, e.movementY);
      return;
    }
    if (!this.spectating) {
      this.player.handleMouseMove(e.movementX, e.movementY);
    }
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.screenMode === 'playing' && e.code === 'Escape' && !this.isLocked && this.missionActive) {
      if (this.spectating && this.matchConfig.mode === 'battle_royale') {
        this.finishMatch(false);
        return;
      }
      this.pauseGameplay();
      return;
    }
    if (this.screenMode === 'respawning') {
      if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
        const id = Number(e.code.replace('Digit', '')) as LoadoutId;
        this.selectedLoadoutId = id;
        this.hud.setRespawnLoadoutHighlight(id);
      }
      return;
    }

    if (!this.isGameplayInputReady()) {
      if (e.code === 'Escape') {
        this.hud.closeModals();
      }
      return;
    }

    if (e.code === 'Space' || e.code === 'ControlLeft' || e.code === 'ControlRight') {
      e.preventDefault();
    }

    if (this.matchConfig.mode === 'battle_royale' && this.brPhase === 'warmup' && e.code === 'KeyF') {
      this.beginBrHelicopterDrop();
      return;
    }

    if (this.matchConfig.mode === 'battle_royale' && this.brPhase === 'heli') {
      if (e.code === 'Space') {
        this.deployFromHelicopter();
      }
      return;
    }

    if (this.spectating) {
      if (e.code === 'Space') {
        this.spectateIndex++;
      }
      return;
    }

    this.player.handleKeyDown(e.code);

    if (e.code === 'KeyM') {
      this.hud.toggleMusicMute();
    } else if (e.code === 'KeyE') {
      this.keyEHeld = true;
    } else if (e.code === 'KeyR') {
      this.tryReload();
    } else if (e.code === 'Digit1' && this.primaryWeaponOwned) {
      this.switchWeapon(this.primaryWeaponOwned);
    } else if (e.code === 'Digit2') {
      this.switchWeapon('pistol');
    } else if (e.code === 'KeyG') {
      this.tryThrowFrag();
    } else if (e.code === 'KeyQ') {
      this.tryThrowUtility();
    } else if (e.code === 'KeyN') {
      this.toggleNvg();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'KeyE') {
      this.keyEHeld = false;
      this.holdEProgress = 0;
    }
    this.player.handleKeyUp(e.code);
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (this.screenMode !== 'playing') return;
    if (
      !this.isLocked &&
      !this.touchControls.isTouchActive() &&
      !this.pointerLockUnsupported &&
      e.target === this.renderer.domElement
    ) {
      this.requestCanvasPointerLock();
    }
    if (!this.isLocked && e.target !== this.renderer.domElement) return;
    if (!this.isLocked) {
      this.mouseDragLookActive = true;
    }

    if (this.matchConfig.mode === 'battle_royale' && this.brPhase === 'heli') {
      if (e.button === 0) {
        this.deployFromHelicopter();
      }
      return;
    }

    if (this.spectating) {
      if (e.button === 0) {
        this.spectateIndex++;
      }
      return;
    }

    if (!this.isBrCombatReady()) return;

    if (e.button === 0) {
      this.mouseFireHeld = true;
      this.tryShoot();
    } else if (e.button === 2) {
      this.mouseAdsHeld = true;
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    this.mouseDragLookActive = false;
    if (e.button === 0) {
      this.mouseFireHeld = false;
    } else if (e.button === 2) {
      this.mouseAdsHeld = false;
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (!this.isLocked || this.screenMode !== 'playing' || this.spectating || !this.isBrCombatReady()) return;
    if (Math.abs(e.deltaY) < 4 || !this.primaryWeaponOwned) return;
    const next: WeaponType = this.weapon.getActiveWeapon() === 'pistol' ? this.primaryWeaponOwned : 'pistol';
    this.switchWeapon(next);
  };

  private isBrCombatReady(): boolean {
    return this.brPhase === 'ground' || this.brPhase === 'warmup';
  }

  private beginBrHelicopterDrop(): void {
    this.brPhase = 'heli';
    this.brHeliElapsed = 0;
    this.hud.setBRWarmup(false, 0);
    this.audio.playChopperTransition();

    this.hp = 100;
    this.armor = 0;
    this.kills = 0;
    this.headshots = 0;
    this.damageDealt = 0;
    this.clearCombatInputs();
    this.holdEProgress = 0;
    this.hud.setHP(100);
    this.hud.setArmor(0, true);
    this.hud.setSniperScope(false, false, 0);

    // Reset to Pistol-only for true BR drop
    this.primaryWeaponOwned = null;
    this.ammoState.pistol.mag = 12;
    this.ammoState.pistol.maxMag = 12;
    this.ammoState.pistol.reserve = 36;
    this.fragCount = 0;
    this.utilCount = 0;
    this.weapon.switchTo('pistol');
    this.weapon.setVisible(false);

    this.throwables.clear();
    this.combatEffects.clearScorchAndEffects();
    this.brAirdrop.reset();
    this.brLoot.spawnInitialLoot(this.brLootPoints);

    // Randomize cross-map helicopter flight line scaled to active map bounds
    const angle = Math.random() * Math.PI * 2;
    const halfFlight = Math.max(24, this.currentArena.boundsHalf * 0.92);
    const flightAlt = Math.min(34, Math.max(22, this.currentArena.boundsHalf * 0.52));
    this.brFlightStart.set(Math.cos(angle) * -halfFlight, flightAlt, Math.sin(angle) * -halfFlight);
    this.brFlightEnd.set(Math.cos(angle) * halfFlight, flightAlt, Math.sin(angle) * halfFlight);
    this.brHeliLivePos.copy(this.brFlightStart);
    this.atmosphere.setHelicopterFlightOverride(this.brHeliLivePos, this.brFlightEnd);

    this.brManager.startMatch(
      this.matchConfig.survivalType === 'squad',
      this.matchConfig.playerTeam,
      this.brFlightStart,
      this.brFlightEnd,
      this.brHeliDuration,
      this.brPois
    );

    this.currentActionLabel = 'DROP';
    this.hud.setActionPrompt('NO MERCY HELICOPTER // [SPACE] OR [CLICK] TO PARACHUTE');
    this.hud.showWaveBanner('MINI-BR DEPLOYED // PICK YOUR POI DROP ZONE', 3.2);
    this.syncWeaponHud();
  }

  private deployFromHelicopter(): void {
    this.brPhase = 'parachute';
    this.currentActionLabel = null;
    this.brDropPos.copy(this.brHeliLivePos);
    this.brDropPos.y = Math.max(24, this.brDropPos.y - 2);
    this.player.resetToSpawn(this.brDropPos, this.player.getYaw());
    this.audio.playThrow();
    this.hud.setActionPrompt('PARACHUTE DEPLOYED // [WASD / JOYSTICK] STEER TO POI');
  }

  private switchWeapon(target: WeaponType): void {
    if (this.weapon.switchTo(target)) {
      this.fireCooldown = 0.24;
      this.touchAdsToggle = false;
      this.sniperAimHoldActive = false;
      this.touchAdsSemiFiredThisHold = false;
      this.syncTouchFireFlags();
      this.audio.playWeaponSwitch();
      this.syncWeaponHud();
    }
  }

  private tryReload(): void {
    const active = this.weapon.getActiveWeapon();
    const state = this.ammoState[active];
    if (state.mag >= state.maxMag || state.reserve <= 0) return;
    if (this.weapon.startReload()) {
      this.touchAdsToggle = false;
      this.sniperAimHoldActive = false;
      this.touchAdsSemiFiredThisHold = false;
      this.syncTouchFireFlags();
      this.audio.playReload(active === 'pistol');
    }
  }

  private tryThrowFrag(): void {
    if (this.fragCount <= 0) {
      this.audio.playEmptyClick();
      return;
    }
    this.fragCount -= 1;
    this.throwFromPlayer('frag');
  }

  private tryThrowUtility(): void {
    let utilKind = LOADOUTS[this.selectedLoadoutId].utilityKind;
    if (this.matchConfig.mode === 'battle_royale') {
      utilKind = 'smoke';
    }
    if (!utilKind || this.utilCount <= 0) {
      this.audio.playEmptyClick();
      return;
    }
    this.utilCount -= 1;
    this.throwFromPlayer(utilKind);
  }

  private throwFromPlayer(kind: 'frag' | 'smoke' | 'flare'): void {
    this.audio.playThrow();
    this.weapon.triggerThrowDip();

    this.throwDirScratch.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    this.throwRightScratch.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.throwOriginScratch
      .copy(this.camera.position)
      .addScaledVector(this.throwDirScratch, 0.55)
      .addScaledVector(this.throwRightScratch, 0.2);

    this.throwables.launch(
      kind,
      this.throwOriginScratch,
      this.throwDirScratch,
      this.player.velocity,
      this.matchConfig.playerTeam,
      true,
      16.5
    );
    if (this.lanMatchActive) {
      this.netManager.sendThrowable(
        kind,
        [this.throwOriginScratch.x, this.throwOriginScratch.y, this.throwOriginScratch.z],
        [this.throwDirScratch.x, this.throwDirScratch.y, this.throwDirScratch.z],
        [this.player.velocity.x, this.player.velocity.y, this.player.velocity.z]
      );
    }
    this.syncWeaponHud();
  }

  private tryShoot(): void {
    if (this.fireCooldown > 0 || this.weapon.isReloading() || this.weapon.isSwitching()) {
      return;
    }

    const active = this.weapon.getActiveWeapon();
    const state = this.ammoState[active];

    if (state.mag <= 0) {
      this.fireCooldown = 0.22;
      this.audio.playEmptyClick();
      if (state.reserve > 0) this.tryReload();
      return;
    }

    state.mag -= 1;
    this.fireCooldown = state.fireInterval * this.weaponRateMult[active];
    this.shotBloom = Math.min(24, this.shotBloom + (active === 'shotgun' || active === 'sniper' ? 14 : 6.5));

    if (active === 'shotgun') {
      this.audio.playShotgun();
      this.player.handleMouseMove((Math.random() - 0.5) * 14, -22, 0.0014);
    } else if (active === 'sniper') {
      this.audio.playSniper();
      this.player.handleMouseMove((Math.random() - 0.5) * 6, -26, 0.0015);
    } else if (active === 'pistol') {
      this.audio.playPistol();
      this.player.handleMouseMove((Math.random() - 0.5) * 4, -8, 0.001);
    } else {
      this.audio.playShoot();
      this.player.handleMouseMove((Math.random() - 0.5) * 4.8, -8.5, 0.0011);
    }

    this.weapon.triggerShot();
    this.weapon.getMuzzleWorldPosition(this.muzzlePos);
    this.weapon.getEjectWorldPosition(this.ejectPos);

    const adsT = this.weapon.getAdsProgress();
    const spreadRad = THREE.MathUtils.lerp(state.hipSpreadRad, state.adsSpreadRad, adsT);
    const botHitMeshes =
      this.matchConfig.mode === 'battle_royale'
        ? this.brManager.getHitMeshes()
        : this.enemyManager.getHitMeshes();
    const targetHitMeshes = this.lanMatchActive
      ? [...botHitMeshes, ...this.remotePlayers.getHitMeshes(this.matchConfig.playerTeam)]
      : botHitMeshes;

    const hits = this.combatEffects.fireHitscanVolley(
      this.camera,
      this.muzzlePos,
      this.ejectPos,
      this.shootableMeshes,
      targetHitMeshes,
      state.pellets,
      spreadRad
    );

    if (this.lanMatchActive) {
      this.camForwardScratch.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.assistTargetPos
        .copy(this.camera.position)
        .addScaledVector(this.camForwardScratch, hits.length > 0 ? this.camera.position.distanceTo(hits[0].point) : 55);
      this.netManager.sendShoot(
        [this.muzzlePos.x, this.muzzlePos.y, this.muzzlePos.z],
        [this.assistTargetPos.x, this.assistTargetPos.y, this.assistTargetPos.z],
        active
      );
    }

    if (hits.length > 0) {
      const weaponTags: Record<WeaponType, string> = {
        rifle: 'AK-47',
        shotgun: 'M870',
        sniper: 'M24-X',
        pistol: 'P226',
      };
      let anyHeadshot = false;
      let anyDamageApplied = false;
      for (const hit of hits) {
        if (hit.isHeadshot) anyHeadshot = true;
        const scaledDmg = Math.max(
          1,
          Math.round(state.damage * this.weaponDmgMult[active] * hit.damageScale)
        );
        const part = hit.isHeadshot ? 'head' : 'body';

        if (typeof hit.remotePlayerId === 'number') {
          const totalLanDmg = scaledDmg * (hit.isHeadshot ? 2 : 1);
          this.damageDealt += totalLanDmg;
          this.netManager.sendHit(
            hit.remotePlayerId,
            totalLanDmg,
            hit.isHeadshot,
            hit.isWallbang,
            weaponTags[active]
          );
          const remoteInfo = this.remotePlayers.triggerHitFlash(hit.remotePlayerId);
          const estHp = remoteInfo ? Math.max(0, Math.round(remoteInfo.hp - totalLanDmg)) : 0;
          console.log(
            `[HIT] target=${remoteInfo?.name ?? `PLAYER#${hit.remotePlayerId}`} part=${part} dmg=${totalLanDmg} hp=${estHp}`
          );
          anyDamageApplied = true;
        } else if (this.matchConfig.mode === 'battle_royale') {
          const res = this.brManager.applyDamage(
            hit.enemyId,
            scaledDmg,
            hit.isHeadshot,
            'YOU',
            this.matchConfig.playerTeam
          );
          if (res) {
            anyDamageApplied = true;
            this.damageDealt += res.damageApplied;
            console.log(
              `[HIT] target=${res.victimName} part=${part} dmg=${res.damageApplied} hp=${res.remainingHp}`
            );
            if (res.killed) this.kills += 1;
            if (res.killed && hit.isHeadshot) this.headshots += 1;
          }
        } else {
          const res = this.enemyManager.applyDamage(
            hit.enemyId,
            scaledDmg,
            hit.isHeadshot,
            hit.point
          );
          if (res) {
            anyDamageApplied = true;
            this.damageDealt += res.damageApplied;
            console.log(
              `[HIT] target=${res.enemyName} part=${part} dmg=${res.damageApplied} hp=${res.remainingHp}`
            );
            if (res.killed) {
              this.kills += 1;
              if (res.isHeadshot) this.headshots += 1;
              this.hud.addKillFeedEntry({
                killer: 'YOU',
                killerTeam: this.matchConfig.playerTeam,
                weapon: weaponTags[active],
                isHeadshot: res.isHeadshot,
                isWallbang: hit.isWallbang,
                victim: res.enemyName,
                victimTeam: this.getEnemyTeam(),
              });
            }
          }
        }
      }
      if (anyDamageApplied) {
        this.hud.triggerHitmarker(anyHeadshot);
        this.audio.playHitmarker(anyHeadshot);
      }
    }
  }

  private applyPlayerDamage(damage: number, bypassArmor = false): void {
    if (
      this.hp <= 0 ||
      this.screenMode !== 'playing' ||
      this.spectating ||
      (this.matchConfig.mode === 'battle_royale' && this.brPhase === 'warmup')
    ) {
      return;
    }

    let hpLoss = damage;
    if (!bypassArmor && this.armor > 0) {
      const absorbed = Math.min(this.armor, Math.round(damage * 0.72));
      this.armor -= absorbed;
      hpLoss = Math.max(1, damage - absorbed);
      this.hud.setArmor(this.armor, this.matchConfig.mode === 'battle_royale' || this.armor > 0);
    }

    this.hp = Math.max(0, this.hp - hpLoss);
    this.hud.setHP(this.hp);
    this.hud.triggerDamageFlash();
    if (!bypassArmor) {
      this.audio.playPlayerDamage();
      this.damageRollPunch = (Math.random() > 0.5 ? 1 : -1) * 0.045;
      this.player.handleMouseMove((Math.random() - 0.5) * 16, -9, 0.0013);
    }

    if (this.hp <= 0) {
      this.handlePlayerDeath();
    }
  }

  private handlePlayerDeath(): void {
    this.clearCombatInputs();
    this.currentActionLabel = null;
    this.player.clearInputs();
    this.weapon.setVisible(false);
    this.setNvgState(false, false);
    this.hud.setSniperScope(false, false, 0);
    this.hud.setActionPrompt(null);
    this.audio.updateLowHpHeartbeat(0, 0, false);

    this.hud.addKillFeedEntry({
      killer: this.lastEnemyDamageSource.name,
      killerTeam:
        this.lastEnemyDamageSource.name === 'YOU' ? this.matchConfig.playerTeam : this.getEnemyTeam(),
      weapon: this.lastEnemyDamageSource.weapon,
      isHeadshot: false,
      victim: 'YOU',
      victimTeam: this.matchConfig.playerTeam,
    });

    if (this.matchConfig.mode === 'battle_royale') {
      this.brPlayerPlacement = this.brManager.getAliveCombatantCount(false) + 1;
      const targets = this.brManager.getSpectateTargets();
      if (targets.length > 0) {
        this.spectating = true;
        this.spectateIndex = 0;
        this.currentActionLabel = 'NEXT BOT';
        this.touchControls.setGameplayVisible(true, true);
        this.hud.showWaveBanner(`ELIMINATED #${this.brPlayerPlacement} / 16 · SPECTATING`, 3.0);
      } else {
        this.finishMatch(false);
      }
      return;
    }

    if (this.matchConfig.mode === 'search_destroy') {
      const aliveAllies =
        this.alliedSquad.getAliveCount() +
        (this.lanMatchActive ? this.remotePlayers.getSpectateTargets(this.matchConfig.playerTeam).length : 0);
      if (aliveAllies > 0) {
        this.spectating = true;
        this.spectateIndex = 0;
        this.currentActionLabel = 'NEXT ALLY';
        this.touchControls.setGameplayVisible(true, true);
        this.hud.showWaveBanner('KIA THIS ROUND // SPECTATING TEAM', 2.5);
      } else if (this.lanMatchActive && this.netManager.isHost) {
        this.netManager.sendSdRoundWin(this.getEnemyTeam(), 'ELIMINATION');
      }
      return;
    }

    if (this.matchConfig.mode === 'team_battle') {
      this.awardTeamKill(this.getEnemyTeam());
      if (!this.missionActive) return;
    }

    const canRespawn =
      this.matchConfig.mode === 'team_battle' ||
      (this.matchConfig.mode === 'survival' &&
        this.matchConfig.survivalType === 'squad' &&
        this.alliedSquad.getAliveCount() > 0);

    if (canRespawn) {
      this.screenMode = 'respawning';
      this.respawnTimer = 4.0;
      this.deathDropProgress = 0;
      this.touchControls.setGameplayVisible(false);
      this.hud.setRespawnLoadoutHighlight(this.selectedLoadoutId);
      this.hud.updateRespawnCountdown(4);
      this.hud.setScreenMode('respawning');
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock();
      }
    } else {
      this.finishMatch(false);
    }
  }

  private completeRespawn(): void {
    const enemyTargets = this.enemyManager.getAliveTargets().map((e) => e.position);
    const spawnPool = this.currentArena.teamSpawns[this.matchConfig.playerTeam];
    const safePos = pickSafeSpawnPoint(enemyTargets, spawnPool.length > 0 ? spawnPool : undefined);
    const safeYaw = safePos.z < 0 ? Math.PI : 0;

    this.hp = 100;
    this.fireCooldown = 0;
    this.shotBloom = 0;
    this.damageRollPunch = 0;
    this.clearCombatInputs();
    this.currentActionLabel = null;
    this.player.resetToSpawn(safePos, safeYaw);
    this.applyLoadout(this.selectedLoadoutId);

    this.screenMode = 'playing';
    this.hud.setHP(this.hp);
    this.hud.setScreenMode('playing');
    this.weapon.setVisible(true);
    this.camera.rotation.z = 0;
    if (this.lanMatchActive) {
      this.netManager.sendRespawn(safePos.x, safePos.y, safePos.z, safeYaw);
    }
    this.enterGameplaySession();
  }

  private syncWeaponHud(): void {
    const active = this.weapon.getActiveWeapon();
    const state = this.ammoState[active];

    this.hud.setWeaponUI(
      this.primaryWeaponOwned,
      active,
      state.mag,
      state.maxMag,
      state.reserve,
      this.weapon.isReloading(),
      this.weapon.getReloadProgress()
    );
  }

  private toggleNvg(): void {
    if (!this.nvgActive && this.nvgBattery <= 0.04) {
      this.audio.playEmptyClick();
      this.hud.showPickupToast('NVG BATTERY DEPLETED');
      return;
    }
    this.setNvgState(!this.nvgActive, true);
  }

  private setNvgState(active: boolean, playSound: boolean): void {
    this.nvgActive = active;
    if (playSound) this.audio.playNvgToggle(active);
    this.audio.setNvgHumActive(active && this.screenMode === 'playing');
    this.enemyManager.setNvgActive(active);
    this.alliedSquad.setNvgActive(active);
    this.brManager.setNvgActive(active);
    this.remotePlayers.setNvgActive(active);
    this.weapon.setNvgLaserActive(active);
    if (!active) this.nvgBlinding = 0;
    this.applyNvgVisuals(active, this.nvgBlinding);
    this.hud.setNvgUI(active, this.nvgBattery, this.nvgBlinding);
  }

  private updateNvgSystem(dt: number): void {
    if (this.nvgActive) {
      this.nvgBattery = Math.max(0, this.nvgBattery - dt / 25.0);
      if (this.nvgBattery <= 0) {
        this.setNvgState(false, true);
        this.hud.showPickupToast('NVG BATTERY DEPLETED');
        return;
      }

      this.weapon.setNvgLaserActive(true);
      this.laserRaycaster.setFromCamera(this.zeroVec2, this.camera);
      const hits = this.laserRaycaster.intersectObjects(this.shootableMeshes, false);
      this.weapon.updateLaserDistance(hits.length > 0 ? hits[0].distance : 36);

      let targetBlind = 0;
      const aerial = this.atmosphere.getAerialFlareState();
      if (aerial.active && aerial.intensityFactor > 0.35) {
        targetBlind = Math.max(targetBlind, Math.min(1, (aerial.intensityFactor - 0.35) * 1.45));
      }

      this.camForwardScratch.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
      for (let i = 0; i < this.groundFlares.length; i++) {
        const flarePos = this.groundFlares[i].position;
        const dist = this.camera.position.distanceTo(flarePos);
        if (dist < 8.5) {
          this.toFlareScratch.subVectors(flarePos, this.camera.position).normalize();
          const viewAlign = 0.42 + 0.58 * Math.max(0, this.camForwardScratch.dot(this.toFlareScratch));
          targetBlind = Math.max(targetBlind, Math.min(0.95, (1 - dist / 8.5) * viewAlign * 1.15));
        }
      }
      const thrownFlares = this.throwables.getActiveFlarePositions();
      for (let i = 0; i < thrownFlares.length; i++) {
        const flarePos = thrownFlares[i];
        const dist = this.camera.position.distanceTo(flarePos);
        if (dist < 8.5) {
          this.toFlareScratch.subVectors(flarePos, this.camera.position).normalize();
          const viewAlign = 0.42 + 0.58 * Math.max(0, this.camForwardScratch.dot(this.toFlareScratch));
          targetBlind = Math.max(targetBlind, Math.min(0.95, (1 - dist / 8.5) * viewAlign * 1.15));
        }
      }

      const rate = targetBlind > this.nvgBlinding ? 7.5 : 3.2;
      this.nvgBlinding = THREE.MathUtils.lerp(this.nvgBlinding, targetBlind, Math.min(1, dt * rate));
    } else {
      this.nvgBattery = Math.min(1, this.nvgBattery + dt / 32.0);
      this.nvgBlinding = Math.max(0, this.nvgBlinding - dt * 6);
    }

    this.applyNvgVisuals(this.nvgActive, this.nvgBlinding);
    this.hud.setNvgUI(this.nvgActive, this.nvgBattery, this.nvgBlinding);
  }

  private applyNvgVisuals(active: boolean, blinding: number): void {
    this.nvgAmbientLight.intensity = active ? 1.85 : 0;
    this.renderer.toneMappingExposure = active ? 1.45 + blinding * 2.35 : 1.05;
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(active ? this.nvgFogColor : this.normalFogColor);
      this.scene.fog.density = active ? 0.0135 : this.normalFogDensity;
    }
  }

  private updateSearchDestroyRound(dt: number): void {
    if (this.sdRoundResetTimer > 0) {
      this.sdRoundResetTimer -= dt;
      if (this.sdRoundResetTimer <= 0) {
        this.startSearchDestroyRound(this.sdRoundNum + 1);
      }
      return;
    }

    const isPlayerAttacker = this.matchConfig.playerTeam === this.sdAttackers;
    const enemiesAlive = this.enemyManager.getStatus().aliveCount;
    const alliesAlive = this.alliedSquad.getAliveCount() + (this.hp > 0 ? 1 : 0);

    // Check Plant / Defuse [Hold E]
    let promptText: string | null = null;
    let shortAction: string | null = null;
    if (!this.spectating && this.hp > 0) {
      if (isPlayerAttacker && !this.sdBombPlanted) {
        for (const obj of this.currentArena.objectives) {
          if (
            obj.label !== 'CTR' &&
            Math.hypot(this.player.position.x - obj.x, this.player.position.z - obj.z) < 3.6
          ) {
            promptText = `[HOLD E] PLANT C4 AT SITE ${obj.label}`;
            shortAction = `HOLD: PLANT ${obj.label}`;
            if (this.keyEHeld) {
              this.holdEProgress += dt / 3.0;
              if (this.holdEProgress >= 1) {
                this.holdEProgress = 0;
                this.sdBombPlanted = true;
                this.sdBombSiteLabel = obj.label;
                this.sdBombFuse = 40;
                this.sdBeepTimer = 0.8;
                this.sdBombPos.set(obj.x, this.player.position.y + 0.05, obj.z);
                this.c4Group.position.copy(this.sdBombPos);
                this.c4Group.visible = true;
                this.audio.playC4Planted();
                this.hud.showWaveBanner(`C4 PLANTED AT SITE ${obj.label} // 40s`, 3.0);
                if (this.lanMatchActive) {
                  this.netManager.sendC4Plant(obj.label, [
                    this.sdBombPos.x,
                    this.sdBombPos.y,
                    this.sdBombPos.z,
                  ]);
                }
              }
            }
            break;
          }
        }
      } else if (!isPlayerAttacker && this.sdBombPlanted) {
        if (this.player.position.distanceTo(this.sdBombPos) < 3.2) {
          promptText = `[HOLD E] DEFUSE C4 AT SITE ${this.sdBombSiteLabel}`;
          shortAction = `HOLD: DEFUSE ${this.sdBombSiteLabel}`;
          if (this.keyEHeld) {
            this.holdEProgress += dt / 3.5;
            if (this.holdEProgress >= 1) {
              this.holdEProgress = 0;
              this.sdBombPlanted = false;
              this.c4Group.visible = false;
              this.audio.playC4Defused();
              if (this.lanMatchActive) {
                this.netManager.sendC4Defuse();
                return;
              }
              this.awardSearchDestroyRound(this.matchConfig.playerTeam, 'C4 DEFUSED');
              return;
            }
          }
        }
      }
    }
    this.currentActionLabel = this.spectating ? 'NEXT ALLY' : shortAction;
    if (!promptText || !this.keyEHeld) {
      this.holdEProgress = 0;
    }
    this.hud.setActionPrompt(promptText, this.holdEProgress);

    // Bomb Fuse Tick
    if (this.sdBombPlanted) {
      if (!this.lanMatchActive) {
        this.sdBombFuse -= dt;
      }
      this.sdBeepTimer -= dt;
      const urgent = this.sdBombFuse < 10;
      this.c4LedMat.color.setHex(this.sdBeepTimer < 0.14 ? 0xffffff : 0xff1e28);
      if (this.sdBeepTimer <= 0) {
        this.sdBeepTimer = this.sdBombFuse < 6 ? 0.25 : this.sdBombFuse < 15 ? 0.5 : 1.0;
        this.audio.playC4Beep(urgent);
      }
      if (!this.lanMatchActive && this.sdBombFuse <= 0) {
        this.sdBombPlanted = false;
        this.c4Group.visible = false;
        this.audio.playExplosion(1.0);
        this.awardSearchDestroyRound(this.sdAttackers, 'C4 DETONATED');
        return;
      }
    }

    // Elimination Check
    if (!this.lanMatchActive) {
      const attackerTeam = this.sdAttackers;
      const defenderTeam: TeamColor = attackerTeam === 'red' ? 'green' : 'red';
      const attackersAlive =
        this.matchConfig.playerTeam === attackerTeam ? alliesAlive : enemiesAlive;
      const defendersAlive =
        this.matchConfig.playerTeam === defenderTeam ? alliesAlive : enemiesAlive;

      if (defendersAlive === 0) {
        this.awardSearchDestroyRound(attackerTeam, 'DEFENDERS ELIMINATED');
      } else if (attackersAlive === 0 && !this.sdBombPlanted) {
        this.awardSearchDestroyRound(defenderTeam, 'ATTACKERS ELIMINATED');
      }
    }

    this.hud.setSearchDestroyStatus(
      this.sdRedRounds,
      this.sdGreenRounds,
      this.sdRoundNum,
      this.sdBombPlanted,
      this.sdBombFuse,
      this.sdBombSiteLabel,
      isPlayerAttacker
    );
  }

  private awardSearchDestroyRound(winner: TeamColor, reason: string): void {
    if (winner === 'red') this.sdRedRounds += 1;
    else this.sdGreenRounds += 1;

    this.hud.setSearchDestroyStatus(
      this.sdRedRounds,
      this.sdGreenRounds,
      this.sdRoundNum,
      false,
      0,
      this.sdBombSiteLabel,
      this.matchConfig.playerTeam === this.sdAttackers
    );

    if (this.sdRedRounds >= 5 || this.sdGreenRounds >= 5) {
      this.finishMatch(winner === this.matchConfig.playerTeam);
      return;
    }

    this.sdRoundResetTimer = 3.0;
    this.hud.showWaveBanner(`${winner.toUpperCase()} WINS ROUND (${reason})`, 2.8);
  }

  private updateSpectateCamera(
    targets: { id: number; name: string; position: THREE.Vector3; yaw: number }[]
  ): void {
    if (targets.length === 0) return;
    const target = targets[this.spectateIndex % targets.length];
    const backX = -Math.sin(target.yaw) * 3.2;
    const backZ = -Math.cos(target.yaw) * 3.2;
    this.camera.fov = 75;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(target.position.x + backX, target.position.y + 2.3, target.position.z + backZ);
    this.camera.lookAt(target.position.x, target.position.y + 1.4, target.position.z);
    this.hud.setSpectateTarget(target.name);
  }

  private readonly loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    if (this.appHidden) {
      this.lastTime = now;
      return;
    }

    const rawDt = (now - this.lastTime) / 1000;
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
    this.lastTime = now;
    this.elapsed += dt;

    if (this.settings.showFps && rawDt > 0) {
      this.fpsAccum += rawDt;
      this.fpsFrames++;
      if (this.fpsAccum >= 0.25) {
        this.hud.updateFps(this.fpsFrames / this.fpsAccum);
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }
    }

    if (this.screenMode === 'menu') {
      // Pause 3D WebGL scene rendering while menu overlays home.png so UI taps are instantaneous
      this.music.update(dt);
      this.hud.updateMenuEmbers(dt, this.elapsed);
      return;
    }

    this.atmosphere.update(dt);
    this.combatEffects.update(dt);
    this.music.update(dt);

    if (this.screenMode === 'respawning') {
      this.applyNvgVisuals(false, 0);
      this.throwables.update(dt);
      const enemyTargets = this.enemyManager.getAliveTargets();
      const allyTargets = this.alliedSquad.getAliveTargets();
      this.alliedSquad.update(dt, null, enemyTargets);
      this.enemyManager.update(dt, null, allyTargets);
      if (this.lanMatchActive) {
        this.remotePlayers.update(dt);
        this.netManager.update(dt, {
          x: this.player.position.x,
          y: this.player.position.y,
          z: this.player.position.z,
          yaw: this.player.getYaw(),
          pitch: this.player.getPitch(),
          weapon: this.weapon.getActiveWeapon(),
          crouching: true,
          sprinting: false,
          alive: false,
          hp: 0,
        });
      }

      this.deathDropProgress = Math.min(1, this.deathDropProgress + dt * 2.2);
      this.camera.position.y = THREE.MathUtils.lerp(
        this.camera.position.y,
        this.player.position.y + 0.35,
        Math.min(1, dt * 6)
      );
      this.camera.rotation.z = THREE.MathUtils.lerp(
        this.camera.rotation.z,
        0.28 * this.deathDropProgress,
        Math.min(1, dt * 5)
      );

      this.respawnTimer -= dt;
      this.hud.updateRespawnCountdown(this.respawnTimer);
      if (this.respawnTimer <= 0) {
        this.completeRespawn();
      }

      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.screenMode !== 'playing') {
      this.applyNvgVisuals(false, 0);
      this.audio.updateLowHpHeartbeat(dt, 100, false);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // ==================== BATTLE ROYALE MODE ====================
    if (this.matchConfig.mode === 'battle_royale') {
      this.throwables.update(dt);
      const isAirborne = this.brPhase === 'heli' || this.brPhase === 'parachute';
      const airdropPos = this.brPhase === 'ground' ? this.brAirdrop.getActiveAirdropPosition() : null;
      this.brManager.update(
        dt,
        !this.spectating && (this.brPhase === 'ground' || this.brPhase === 'warmup')
          ? this.player.position
          : null,
        this.matchConfig.playerTeam,
        isAirborne,
        airdropPos
      );

      // Keep helicopter synced along drop flight line while heli/parachute active
      if (isAirborne) {
        this.brHeliElapsed += dt;
        const frac = Math.min(1, this.brHeliElapsed / this.brHeliDuration);
        this.brHeliLivePos.lerpVectors(this.brFlightStart, this.brFlightEnd, frac);
        this.atmosphere.setHelicopterFlightOverride(this.brHeliLivePos, this.brFlightEnd);
        if (this.brPhase === 'heli' && this.brHeliElapsed >= this.brHeliDuration) {
          this.deployFromHelicopter();
        }
      } else {
        this.atmosphere.setHelicopterFlightOverride(null);
      }

      if (this.brPhase === 'warmup') {
        this.brWarmupTimer -= dt;
        this.hud.setBRWarmup(true, this.brWarmupTimer);
        // Unlimited ammo during warm-up
        this.ammoState.rifle.reserve = 180;
        this.ammoState.pistol.reserve = 72;

        if (this.brWarmupTimer <= 0) {
          this.beginBrHelicopterDrop();
          this.renderer.render(this.scene, this.camera);
          return;
        }
        this.runStandardPlayerAndHudFrame(dt, null);
        this.hud.setBRStatus(16, 1, 0);
        this.renderer.render(this.scene, this.camera);
        return;
      }

      // Check BR Win Condition (ground phase only)
      if (this.brPhase === 'ground') {
        const enemyBotsLeft = this.brManager.getAliveEnemyBotCount();
        if (!this.spectating && enemyBotsLeft === 0) {
          this.finishMatch(true);
          return;
        }
        if (this.spectating && this.brManager.getAliveCombatantCount(false) <= 1) {
          this.finishMatch(false);
          return;
        }
      }

      if (this.brPhase === 'heli') {
        this.touchControls.update(dt);
        this.currentActionLabel = 'DROP NOW';
        this.syncTouchStates();
        this.camera.position.set(
          this.brHeliLivePos.x,
          this.brHeliLivePos.y - 1.4,
          this.brHeliLivePos.z
        );
        this.camera.rotation.set(
          Math.max(-1.45, Math.min(-0.25, this.player.getPitch() - 0.55)),
          this.player.getYaw(),
          0,
          'YXZ'
        );
        this.hud.setBRStatus(this.brManager.getAliveCombatantCount(true), 1, this.kills);
        this.minimap.updateAndDraw(
          dt,
          this.brHeliLivePos,
          this.player.getYaw(),
          this.matchConfig.playerTeam,
          this.brManager.getAllyPositions(),
          this.brManager.getZoneState(),
          null,
          null
        );
        this.renderer.render(this.scene, this.camera);
        return;
      }

      if (this.brPhase === 'parachute') {
        this.touchControls.update(dt);
        this.currentActionLabel = null;
        this.syncTouchStates();
        const landed = this.player.updateParachuteGlide(dt, 6.6, 14.5);
        if (landed) {
          this.brPhase = 'ground';
          this.weapon.setVisible(true);
          this.audio.playLand(0.8);
          this.hud.setActionPrompt(null);
        }
        this.hud.setBRStatus(this.brManager.getAliveCombatantCount(true), 1, this.kills);
        this.minimap.updateAndDraw(
          dt,
          this.player.position,
          this.player.getYaw(),
          this.matchConfig.playerTeam,
          this.brManager.getAllyPositions(),
          this.brManager.getZoneState(),
          null,
          null
        );
        this.renderer.render(this.scene, this.camera);
        return;
      }

      if (this.spectating) {
        this.currentActionLabel = 'NEXT BOT';
        this.syncTouchStates();
        this.updateSpectateCamera(this.brManager.getSpectateTargets());
        this.hud.setBRStatus(this.brManager.getAliveCombatantCount(false), this.brManager.getZoneState().phase, this.kills);
        this.renderer.render(this.scene, this.camera);
        return;
      }

      // BR Ground Combat & Tactical Airdrop
      const zone = this.brManager.getZoneState();
      this.brAirdrop.update(dt, zone.centerX, zone.centerZ, zone.radius);

      if (this.brManager.isOutsideZone(this.player.position)) {
        this.applyPlayerDamage(zone.dps * dt, true);
        this.brCoughTimer -= dt;
        if (this.brCoughTimer <= 0) {
          this.brCoughTimer = 2.4;
          this.audio.playCough();
        }
        this.hud.triggerDamageFlash();
      }

      // Priority 1: Downed Squadmate Revive, Priority 2: Landed Airdrop Crate [Hold E]
      const downedAlly = this.brManager.findNearestDownedAlly(this.player.position);
      const nearAirdrop = !downedAlly
        ? this.brAirdrop.getNearestInteractable(this.player.position)
        : null;

      if (downedAlly) {
        this.currentActionLabel = `HOLD: REVIVE`;
        this.hud.setActionPrompt(`[HOLD E] REVIVE ${downedAlly.name}`, this.holdEProgress);
        if (this.keyEHeld) {
          this.holdEProgress += dt / 2.4;
          if (this.holdEProgress >= 1) {
            this.holdEProgress = 0;
            this.brManager.reviveAlly(downedAlly.id);
            this.audio.playRevive();
            this.hud.showPickupToast(`REVIVED ${downedAlly.name}`);
          }
        } else {
          this.holdEProgress = 0;
        }
      } else if (nearAirdrop) {
        this.currentActionLabel = `HOLD: AIRDROP`;
        this.hud.setActionPrompt('[HOLD E] OPEN TACTICAL AIRDROP', this.holdEProgress);
        if (this.keyEHeld) {
          this.holdEProgress += dt / 1.1;
          if (this.holdEProgress >= 1) {
            this.holdEProgress = 0;
            const reward = this.brAirdrop.openAirdrop(nearAirdrop.id);
            if (reward) {
              this.primaryWeaponOwned = reward.weapon;
              this.weaponDmgMult[reward.weapon] = reward.damageMult;
              this.weaponRateMult[reward.weapon] = reward.fireIntervalMult;
              this.ammoState[reward.weapon].mag = this.ammoState[reward.weapon].maxMag;
              this.ammoState[reward.weapon].reserve += this.ammoState[reward.weapon].maxMag * 4;
              this.switchWeapon(reward.weapon);

              this.armor = 100;
              this.hp = Math.min(100, this.hp + 60);
              this.nvgBattery = 1.0;
              this.fragCount += 2;
              this.utilCount += 2;

              this.hud.setArmor(this.armor, true);
              this.hud.setHP(this.hp);
              this.audio.playArmorEquip();
              this.hud.showPickupToast(`AIRDROP // ${reward.weaponTitle} + 100 ARMOR`);
            }
          }
        } else {
          this.holdEProgress = 0;
        }
      } else {
        this.holdEProgress = 0;
        this.currentActionLabel = null;
        this.hud.setActionPrompt(null);
      }

      // Loot Pickups
      this.brLoot.update(
        dt,
        this.player.position,
        (kind) => {
          if (kind === 'medkit') return this.hp < 100;
          if (kind === 'armor') return this.armor < 100;
          if (kind === 'nvg_battery') return this.nvgBattery < 0.98;
          return true;
        },
        (kind, label) => {
          if (kind === 'armor') {
            this.armor = Math.min(100, this.armor + 40);
            this.hud.setArmor(this.armor, true);
            this.audio.playArmorEquip();
          } else if (kind === 'medkit') {
            this.hp = Math.min(100, this.hp + 30);
            this.hud.setHP(this.hp);
            this.audio.playPickup('medkit');
          } else if (kind === 'nvg_battery') {
            this.nvgBattery = Math.min(1, this.nvgBattery + 0.5);
            this.audio.playPickup('medkit');
          } else if (kind === 'rifle' || kind === 'sniper' || kind === 'shotgun') {
            this.primaryWeaponOwned = kind;
            this.ammoState[kind].mag = this.ammoState[kind].maxMag;
            this.ammoState[kind].reserve += this.ammoState[kind].maxMag * 2;
            this.switchWeapon(kind);
            this.audio.playPickup('ammo');
          } else if (kind === 'ammo') {
            if (this.primaryWeaponOwned) {
              this.ammoState[this.primaryWeaponOwned].reserve += this.ammoState[this.primaryWeaponOwned].maxMag * 2;
            }
            this.ammoState.pistol.reserve += 24;
            this.audio.playPickup('ammo');
          } else if (kind === 'frag') {
            this.fragCount++;
            this.audio.playPickup('ammo');
          } else {
            this.utilCount++;
            this.audio.playPickup('ammo');
          }
          this.hud.showPickupToast(`LOOTED ${label}`);
        }
      );

      this.runStandardPlayerAndHudFrame(dt, zone);
      this.hud.setBRStatus(this.brManager.getAliveCombatantCount(true), zone.phase, this.kills);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // ==================== MULTIPLAYER MODES ====================
    this.throwables.update(dt);
    const enemyTargets = this.enemyManager.getAliveTargets();
    const allyTargets = this.alliedSquad.getAliveTargets();
    this.alliedSquad.update(dt, this.spectating ? null : this.player.position, enemyTargets);
    this.enemyManager.update(dt, this.spectating ? null : this.player.position, allyTargets);
    if (this.lanMatchActive) {
      this.remotePlayers.update(dt);
    }

    if (this.matchConfig.mode === 'search_destroy') {
      this.updateSearchDestroyRound(dt);
    } else if (!this.spectating) {
      this.currentActionLabel = null;
    }

    if (this.spectating) {
      this.currentActionLabel = 'NEXT ALLY';
      this.syncTouchStates();
      if (this.lanMatchActive) {
        this.netManager.update(dt, {
          x: this.player.position.x,
          y: this.player.position.y,
          z: this.player.position.z,
          yaw: this.player.getYaw(),
          pitch: this.player.getPitch(),
          weapon: this.weapon.getActiveWeapon(),
          crouching: false,
          sprinting: false,
          alive: false,
          hp: 0,
        });
      }
      let specTargets: { id: number; name: string; position: THREE.Vector3; yaw: number }[];
      if (this.lanMatchActive) {
        this.spectateTargetsScratch.length = 0;
        const localAllies = this.alliedSquad.getSpectateTargets();
        for (let i = 0; i < localAllies.length; i++) this.spectateTargetsScratch.push(localAllies[i]);
        const remoteAllies = this.remotePlayers.getSpectateTargets(this.matchConfig.playerTeam);
        for (let i = 0; i < remoteAllies.length; i++) this.spectateTargetsScratch.push(remoteAllies[i]);
        specTargets = this.spectateTargetsScratch;
      } else {
        specTargets = this.alliedSquad.getSpectateTargets();
      }
      this.updateSpectateCamera(specTargets);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.matchConfig.mode !== 'search_destroy') {
      this.pickupManager.update(dt, this.player.position, this.hp < 100, (kind) => {
        this.audio.playPickup(kind);
        if (kind === 'medkit') {
          this.hp = Math.min(100, this.hp + 30);
          this.hud.setHP(this.hp);
          this.hud.showPickupToast('+30 HP // MEDKIT');
        } else {
          const spec = LOADOUTS[this.selectedLoadoutId];
          this.ammoState[spec.primary].reserve += Math.ceil(spec.primaryReserve * 0.4);
          this.ammoState.pistol.reserve += 24;
          this.fragCount = Math.min(spec.fragCount, this.fragCount + 1);
          if (spec.utilityKind) this.utilCount = Math.min(spec.utilityCount, this.utilCount + 1);
          this.hud.showPickupToast('+AMMO & GEAR RESUPPLY');
        }
      });
    }

    this.runStandardPlayerAndHudFrame(dt, null);

    if (this.matchConfig.mode === 'survival') {
      const waveStatus = this.enemyManager.getStatus();
      this.hud.setWaveStatus(waveStatus.wave, waveStatus.aliveCount + waveStatus.pendingSpawns);
    }

    this.renderer.render(this.scene, this.camera);
  };

  private runStandardPlayerAndHudFrame(
    dt: number,
    brZone: { centerX: number; centerZ: number; radius: number } | null
  ): void {
    this.touchControls.update(dt);

    const activeWeapon = this.weapon.getActiveWeapon();
    const wantsAds = this.mouseAdsHeld || this.touchAdsActive;
    const isAiming =
      wantsAds && !this.weapon.isReloading() && !this.weapon.isSwitching();
    const adsTargetFov = isAiming ? this.ammoState[activeWeapon].adsFov : null;

    if (this.settings.aimAssist && isAiming && this.weapon.getAdsProgress() > 0.35) {
      this.applyAdsAimAssist(dt);
    }

    const steadyHeld =
      activeWeapon === 'sniper' && this.weapon.isSniperScoped() && this.player.isShiftHeld();
    let breathYaw = 0;
    let breathPitch = 0;
    if (activeWeapon === 'sniper' && this.weapon.getAdsProgress() > 0.4) {
      const swayAmp = steadyHeld ? 0.0005 : 0.0055;
      breathYaw = Math.sin(this.elapsed * 1.35) * swayAmp;
      breathPitch = Math.cos(this.elapsed * 2.05) * swayAmp * 0.75;
    }

    const moveState = this.player.update(
      dt,
      true,
      isAiming,
      adsTargetFov,
      breathYaw,
      breathPitch,
      this.damageRollPunch
    );
    this.updateNvgSystem(dt);

    if (Math.abs(this.damageRollPunch) > 0.0005) {
      this.damageRollPunch = THREE.MathUtils.lerp(this.damageRollPunch, 0, Math.min(1, dt * 12));
    } else {
      this.damageRollPunch = 0;
    }

    const reloadFinished = this.weapon.update(dt, moveState, isAiming);
    if (reloadFinished) {
      const state = this.ammoState[activeWeapon];
      const needed = Math.min(state.maxMag - state.mag, state.reserve);
      state.mag += needed;
      state.reserve -= needed;
    }

    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    }

    const directFireHeld = this.mouseFireHeld || this.touchHipFireHeld;
    const adsSettled =
      isAiming &&
      this.weapon.getAdsProgress() >= 0.9 &&
      !this.weapon.isReloading() &&
      !this.weapon.isSwitching();

    if (directFireHeld && this.ammoState[activeWeapon].auto && this.fireCooldown <= 0) {
      this.tryShoot();
    } else if (
      this.touchAdsFireHeld &&
      activeWeapon !== 'sniper' &&
      adsSettled &&
      this.fireCooldown <= 0
    ) {
      if (this.ammoState[activeWeapon].auto) {
        this.tryShoot();
      } else if (!this.touchAdsSemiFiredThisHold) {
        this.touchAdsSemiFiredThisHold = true;
        this.tryShoot();
      }
    } else if (this.settings.autoFire && !this.touchAdsFireHeld) {
      this.checkAutoFireOnTarget(dt);
    }

    this.audio.updateLowHpHeartbeat(dt, this.hp, true);

    this.shotBloom = Math.max(0, this.shotBloom - dt * 26);
    const moveSpread = (moveState.horizontalSpeed / moveState.maxSpeed) * 8.5;
    const crouchBonus = moveState.crouching ? -2.2 : 0;
    const airSpread = moveState.grounded ? 0 : 8.5;
    const baseWeaponSpread = activeWeapon === 'shotgun' ? 13 : activeWeapon === 'sniper' ? 11 : 6.5;
    const targetSpread = Math.max(
      3.5,
      baseWeaponSpread + moveSpread + crouchBonus + airSpread + this.shotBloom
    );

    this.hud.updateEffects(dt, this.hp, targetSpread, this.elapsed);
    this.hud.setSniperScope(this.weapon.isSniperScoped(), steadyHeld, this.weapon.getAdsProgress());

    this.nameplateTimer += dt;
    if (this.nameplateTimer >= 0.05) {
      this.nameplateTimer = 0;
      let plates: AllyNameplateInfo[];
      if (this.matchConfig.mode === 'battle_royale') {
        plates = this.brManager.getAllyNameplates();
      } else if (this.lanMatchActive) {
        this.allyPlatesScratch.length = 0;
        const localPlates = this.alliedSquad.getNameplates();
        for (let i = 0; i < localPlates.length; i++) this.allyPlatesScratch.push(localPlates[i]);
        const remotePlates = this.remotePlayers.getAllyNameplates(this.matchConfig.playerTeam);
        for (let i = 0; i < remotePlates.length; i++) this.allyPlatesScratch.push(remotePlates[i]);
        plates = this.allyPlatesScratch;
      } else {
        plates = this.alliedSquad.getNameplates();
      }
      this.hud.updateAllyNameplates(this.camera, plates);
    }

    let allyPositions: THREE.Vector3[];
    if (this.matchConfig.mode === 'battle_royale') {
      allyPositions = this.brManager.getAllyPositions();
    } else {
      const aliveAllies = this.alliedSquad.getAliveTargets();
      this.allyPosScratch.length = 0;
      for (let i = 0; i < aliveAllies.length; i++) {
        this.allyPosScratch.push(aliveAllies[i].position);
      }
      if (this.lanMatchActive) {
        const remoteAllies = this.remotePlayers.getAllyPositions(this.matchConfig.playerTeam);
        for (let i = 0; i < remoteAllies.length; i++) {
          this.allyPosScratch.push(remoteAllies[i]);
        }
      }
      allyPositions = this.allyPosScratch;
    }

    if (this.lanMatchActive) {
      this.netManager.update(dt, {
        x: this.player.position.x,
        y: this.player.position.y,
        z: this.player.position.z,
        yaw: this.player.getYaw(),
        pitch: this.player.getPitch(),
        weapon: activeWeapon,
        crouching: moveState.crouching,
        sprinting: moveState.sprinting,
        alive: this.hp > 0,
        hp: this.hp,
      });
    }

    const bombPos =
      this.matchConfig.mode === 'search_destroy' && this.sdBombPlanted
        ? { x: this.sdBombPos.x, z: this.sdBombPos.z }
        : null;

    const airdropMarker =
      this.matchConfig.mode === 'battle_royale' && this.brPhase === 'ground'
        ? this.brAirdrop.getMinimapMarker()
        : null;

    this.minimap.updateAndDraw(
      dt,
      this.player.position,
      this.player.getYaw(),
      this.matchConfig.playerTeam,
      allyPositions,
      brZone,
      bombPos,
      airdropMarker
    );
    this.syncWeaponHud();
    this.syncTouchStates();
  }

  private syncTouchStates(): void {
    const utilLabel =
      this.matchConfig.mode === 'battle_royale'
        ? 'SMOKE'
        : LOADOUTS[this.selectedLoadoutId].utilityLabel;
    this.touchControls.syncStates({
      crouching: this.player.isCrouching(),
      adsToggle: this.touchAdsToggle,
      sniperArmed: this.sniperAimHoldActive && this.weapon.getActiveWeapon() === 'sniper',
      nvg: this.nvgActive,
      nvgBattery: this.nvgBattery,
      fragCount: this.fragCount,
      utilCount: this.utilCount,
      utilLabel,
      actionLabel: this.currentActionLabel,
    });
  }

  private applyAdsAimAssist(dt: number): void {
    this.camForwardScratch.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    let bestTarget: THREE.Vector3 | null = null;
    let bestDot = 0.992; // ~7.2 degree gentle magnetism cone

    if (this.matchConfig.mode === 'battle_royale') {
      const targets = this.brManager.getEnemyPositions();
      for (let i = 0; i < targets.length; i++) {
        const pos = targets[i];
        this.assistTargetPos.set(pos.x, pos.y + 1.28, pos.z);
        this.assistDirScratch.subVectors(this.assistTargetPos, this.camera.position);
        const dist = this.assistDirScratch.length();
        if (dist < 1.2 || dist > 38) continue;
        this.assistDirScratch.divideScalar(dist);
        const dot = this.camForwardScratch.dot(this.assistDirScratch);
        if (dot > bestDot) {
          bestDot = dot;
          bestTarget = pos;
        }
      }
    } else {
      const targets = this.enemyManager.getAliveTargets();
      for (let i = 0; i < targets.length; i++) {
        const pos = targets[i].position;
        this.assistTargetPos.set(pos.x, pos.y + 1.28, pos.z);
        this.assistDirScratch.subVectors(this.assistTargetPos, this.camera.position);
        const dist = this.assistDirScratch.length();
        if (dist < 1.2 || dist > 38) continue;
        this.assistDirScratch.divideScalar(dist);
        const dot = this.camForwardScratch.dot(this.assistDirScratch);
        if (dot > bestDot) {
          bestDot = dot;
          bestTarget = pos;
        }
      }
      if (this.lanMatchActive) {
        const remoteTargets = this.remotePlayers.getEnemyPositions(this.matchConfig.playerTeam);
        for (let i = 0; i < remoteTargets.length; i++) {
          const pos = remoteTargets[i];
          this.assistTargetPos.set(pos.x, pos.y + 1.28, pos.z);
          this.assistDirScratch.subVectors(this.assistTargetPos, this.camera.position);
          const dist = this.assistDirScratch.length();
          if (dist < 1.2 || dist > 38) continue;
          this.assistDirScratch.divideScalar(dist);
          const dot = this.camForwardScratch.dot(this.assistDirScratch);
          if (dot > bestDot) {
            bestDot = dot;
            bestTarget = pos;
          }
        }
      }
    }

    if (!bestTarget) return;
    this.assistTargetPos.set(bestTarget.x, bestTarget.y + 1.28, bestTarget.z);
    if (this.throwables.isLineBlockedBySmoke(this.camera.position, this.assistTargetPos)) return;

    this.assistDirScratch.subVectors(this.assistTargetPos, this.camera.position);
    const desiredYaw = Math.atan2(-this.assistDirScratch.x, -this.assistDirScratch.z);
    const horizDist = Math.max(0.01, Math.hypot(this.assistDirScratch.x, this.assistDirScratch.z));
    const desiredPitch = Math.atan2(this.assistDirScratch.y, horizDist);

    let yawDiff = desiredYaw - this.player.getYaw();
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    const pitchDiff = desiredPitch - this.player.getPitch();

    const pull = Math.min(1, dt * 5.8);
    this.player.nudgeAim(yawDiff * pull, pitchDiff * pull);
  }

  private checkAutoFireOnTarget(dt: number): void {
    this.autoFireCheckTimer -= dt;
    if (this.autoFireCheckTimer > 0) return;
    this.autoFireCheckTimer = 0.065;

    if (this.fireCooldown > 0 || this.weapon.isReloading() || this.weapon.isSwitching()) return;
    const active = this.weapon.getActiveWeapon();
    if (this.ammoState[active].mag <= 0) return;

    const botMeshes =
      this.matchConfig.mode === 'battle_royale'
        ? this.brManager.getHitMeshes()
        : this.enemyManager.getHitMeshes();
    const remoteMeshes = this.lanMatchActive
      ? this.remotePlayers.getHitMeshes(this.matchConfig.playerTeam)
      : [];
    if (botMeshes.length === 0 && remoteMeshes.length === 0) return;

    this.combinedAssistScratch.length = 0;
    for (let i = 0; i < this.shootableMeshes.length; i++) {
      this.combinedAssistScratch.push(this.shootableMeshes[i]);
    }
    for (let i = 0; i < botMeshes.length; i++) {
      this.combinedAssistScratch.push(botMeshes[i]);
    }
    for (let i = 0; i < remoteMeshes.length; i++) {
      this.combinedAssistScratch.push(remoteMeshes[i]);
    }

    this.assistRaycaster.far = 65;
    this.assistRaycaster.setFromCamera(this.zeroVec2, this.camera);
    const hits = this.assistRaycaster.intersectObjects(this.combinedAssistScratch, true);

    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      if (!h.object.visible || h.object.userData?.nonSolid) continue;
      if (h.object.userData?.penetrable) continue;
      if (this.hasEnemyHitRef(h.object)) {
        if (!this.throwables.isLineBlockedBySmoke(this.camera.position, h.point)) {
          this.tryShoot();
        }
      }
      break;
    }
  }

  private hasEnemyHitRef(object: THREE.Object3D): boolean {
    let curr: THREE.Object3D | null = object;
    while (curr) {
      const ud = curr.userData;
      if (
        ud &&
        (typeof ud.entityId === 'number' ||
          typeof ud.enemyId === 'number' ||
          typeof ud.remotePlayerId === 'number')
      ) {
        return true;
      }
      curr = curr.parent;
    }
    return false;
  }
}
