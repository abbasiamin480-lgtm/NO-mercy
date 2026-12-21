import { MapId, WeatherMode } from './Loadouts';
import { TeamColor } from './SoldierModel';
import { ThrowableKind } from './ThrowableManager';
import { WeaponType } from './WeaponModel';

export type LanSubMode = 'team_battle' | 'search_destroy' | 'battle_royale';

export interface LanLobbyConfig {
  mode: LanSubMode;
  mapId: MapId;
  weather: WeatherMode;
  fillBots: boolean;
}

export interface LanLobbyPlayer {
  id: number;
  name: string;
  team: TeamColor;
  isHost: boolean;
  kills: number;
}

export interface LanLobbyState {
  hostId: number | null;
  matchStarted: boolean;
  config: LanLobbyConfig;
  players: LanLobbyPlayer[];
}

export interface RemotePlayerSnapshot {
  id: number;
  name: string;
  team: TeamColor;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  weapon: WeaponType;
  crouching: boolean;
  sprinting: boolean;
  alive: boolean;
  hp: number;
  kills: number;
}

export interface LanBotSnapshot {
  id: number;
  name: string;
  team: TeamColor;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  alive: boolean;
}

export interface WorldTickPayload {
  players: RemotePlayerSnapshot[];
  bots: LanBotSnapshot[];
  redScore: number;
  greenScore: number;
  sdRedRounds: number;
  sdGreenRounds: number;
  sdRoundNum: number;
  sdBombPlanted: boolean;
  sdBombFuse: number;
  aerialCycleElapsed: number;
}

export interface LocalPlayerNetState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  weapon: WeaponType;
  crouching: boolean;
  sprinting: boolean;
  alive: boolean;
  hp: number;
}

export type ConnectionPhase = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface NetworkCallbacks {
  onConnectionChange: (phase: ConnectionPhase, message: string) => void;
  onLobbyUpdate: (lobby: LanLobbyState, localPlayerId: number | null) => void;
  onMatchStarted: (lobby: LanLobbyState, localPlayerId: number) => void;
  onWorldTick: (tick: WorldTickPayload) => void;
  onRemoteShoot: (
    fromId: number,
    muzzle: [number, number, number],
    end: [number, number, number],
    weapon: WeaponType
  ) => void;
  onLocalDamaged: (damage: number, fromName: string, weapon: string) => void;
  onKillEvent: (evt: {
    killer: string;
    killerTeam: TeamColor;
    victimId: number;
    victimName: string;
    victimTeam: TeamColor;
    weapon: string;
    isHeadshot: boolean;
    isWallbang: boolean;
    redScore: number;
    greenScore: number;
  }) => void;
  onThrowable: (
    kind: ThrowableKind,
    origin: [number, number, number],
    dir: [number, number, number],
    vel: [number, number, number],
    team: TeamColor
  ) => void;
  onC4Plant: (siteLabel: string, pos: [number, number, number], by: string) => void;
  onC4Defuse: (by: string) => void;
  onC4Explode: () => void;
  onSdRoundEnd: (data: {
    winner: TeamColor;
    reason: string;
    sdRedRounds: number;
    sdGreenRounds: number;
    sdRoundNum?: number;
    sdAttackers?: TeamColor;
    matchOver: boolean;
  }) => void;
  onMatchEnd: (winner: TeamColor, redScore: number, greenScore: number) => void;
}

/**
 * Clean NetworkManager interface abstracting multiplayer sync.
 * Offline Single-Player Bots uses `OfflineBotNetworkManager` cleanly with zero sockets.
 */
export interface INetworkManager {
  readonly isLanActive: boolean;
  readonly localPlayerId: number | null;
  readonly isHost: boolean;
  connect(hostAddress: string, playerName: string, team: TeamColor): void;
  disconnect(): void;
  switchTeam(team: TeamColor): void;
  updateLobbyConfig(config: Partial<LanLobbyConfig>): void;
  startMatch(): void;
  returnToLobby(): void;
  update(dt: number, localState: LocalPlayerNetState | null): void;
  sendShoot(muzzle: [number, number, number], end: [number, number, number], weapon: WeaponType): void;
  sendHit(targetPlayerId: number, damage: number, isHeadshot: boolean, isWallbang: boolean, weapon: string): void;
  sendRespawn(x: number, y: number, z: number, yaw: number): void;
  sendThrowable(
    kind: ThrowableKind,
    origin: [number, number, number],
    dir: [number, number, number],
    vel: [number, number, number]
  ): void;
  sendC4Plant(siteLabel: string, pos: [number, number, number]): void;
  sendC4Defuse(): void;
  sendSdRoundWin(winner: TeamColor, reason: string): void;
  sendBotKillScore(scoringTeam: TeamColor): void;
}

export class OfflineBotNetworkManager implements INetworkManager {
  public readonly isLanActive = false;
  public readonly localPlayerId = null;
  public readonly isHost = true;

  public connect(): void {}
  public disconnect(): void {}
  public switchTeam(): void {}
  public updateLobbyConfig(): void {}
  public startMatch(): void {}
  public returnToLobby(): void {}
  public update(): void {}
  public sendShoot(): void {}
  public sendHit(): void {}
  public sendRespawn(): void {}
  public sendThrowable(): void {}
  public sendC4Plant(): void {}
  public sendC4Defuse(): void {}
  public sendSdRoundWin(): void {}
  public sendBotKillScore(): void {}
}

export class LanNetworkManager implements INetworkManager {
  public isLanActive = false;
  public localPlayerId: number | null = null;
  public isHost = false;

  private ws: WebSocket | null = null;
  private connectTimeoutId: number | null = null;
  private manualDisconnect = false;
  private stateSendAccum = 0;
  private readonly callbacks: NetworkCallbacks;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
  }

  public connect(hostAddress: string, playerName: string, team: TeamColor): void {
    this.cleanupSocket();
    this.manualDisconnect = false;

    const cleanHost = hostAddress.trim().replace(/^ws:\/\//i, '').replace(/\/+$/, '');
    if (!cleanHost || cleanHost.length < 3) {
      this.callbacks.onConnectionChange('error', 'ENTER VALID HOST IP:PORT (E.G. 192.168.43.10:8080)');
      return;
    }

    const withPort = cleanHost.includes(':') ? cleanHost : `${cleanHost}:8080`;
    const url = `ws://${withPort}`;

    this.callbacks.onConnectionChange('connecting', `CONNECTING TO ${withPort}...`);

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      this.connectTimeoutId = window.setTimeout(() => {
        if (this.ws === ws && ws.readyState !== WebSocket.OPEN) {
          this.cleanupSocket();
          this.callbacks.onConnectionChange(
            'error',
            `CONNECTION TIMED OUT (${withPort}) — CHECK WI-FI / HOTSPOT & SERVER`
          );
        }
      }, 5000);

      ws.onopen = () => {
        if (this.connectTimeoutId !== null) {
          clearTimeout(this.connectTimeoutId);
          this.connectTimeoutId = null;
        }
        this.isLanActive = true;
        this.callbacks.onConnectionChange('connected', `CONNECTED TO ${withPort}`);
        this.send({ type: 'join', name: playerName || 'OPERATOR', team });
      };

      ws.onmessage = (ev) => {
        this.handleMessage(String(ev.data));
      };

      ws.onerror = () => {
        if (!this.manualDisconnect && !this.isLanActive) {
          this.callbacks.onConnectionChange(
            'error',
            `UNABLE TO REACH ${withPort} — ENSURE LAN SERVER IS RUNNING ON PORT 8080`
          );
        }
      };

      ws.onclose = () => {
        const wasConnected = this.isLanActive;
        this.cleanupSocket();
        if (!this.manualDisconnect) {
          this.callbacks.onConnectionChange(
            wasConnected ? 'error' : 'disconnected',
            wasConnected
              ? 'DISCONNECTED FROM LAN HOST — TAP RECONNECT OR CHECK WI-FI'
              : 'CONNECTION CLOSED'
          );
        } else {
          this.callbacks.onConnectionChange('disconnected', 'DISCONNECTED');
        }
      };
    } catch {
      this.cleanupSocket();
      this.callbacks.onConnectionChange('error', `INVALID ADDRESS: ${withPort}`);
    }
  }

  public disconnect(): void {
    this.manualDisconnect = true;
    this.cleanupSocket();
    this.callbacks.onConnectionChange('disconnected', 'OFFLINE');
  }

  private cleanupSocket(): void {
    if (this.connectTimeoutId !== null) {
      clearTimeout(this.connectTimeoutId);
      this.connectTimeoutId = null;
    }
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // Ignore close error
      }
      this.ws = null;
    }
    this.isLanActive = false;
    this.localPlayerId = null;
    this.isHost = false;
  }

  private send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public switchTeam(team: TeamColor): void {
    this.send({ type: 'switch_team', team });
  }

  public updateLobbyConfig(config: Partial<LanLobbyConfig>): void {
    if (!this.isHost) return;
    this.send({ type: 'lobby_config', config });
  }

  public startMatch(): void {
    if (!this.isHost) return;
    this.send({ type: 'start_match' });
  }

  public returnToLobby(): void {
    if (!this.isHost) return;
    this.send({ type: 'return_lobby' });
  }

  public update(dt: number, localState: LocalPlayerNetState | null): void {
    if (!this.isLanActive || !localState) return;
    this.stateSendAccum += dt;
    if (this.stateSendAccum >= 0.05) {
      this.stateSendAccum = 0;
      this.send({
        type: 'state',
        x: Number(localState.x.toFixed(3)),
        y: Number(localState.y.toFixed(3)),
        z: Number(localState.z.toFixed(3)),
        yaw: Number(localState.yaw.toFixed(3)),
        pitch: Number(localState.pitch.toFixed(3)),
        weapon: localState.weapon,
        crouching: localState.crouching,
        sprinting: localState.sprinting,
        alive: localState.alive,
        hp: Math.round(localState.hp),
      });
    }
  }

  public sendShoot(
    muzzle: [number, number, number],
    end: [number, number, number],
    weapon: WeaponType
  ): void {
    this.send({ type: 'shoot', muzzle, end, weapon });
  }

  public sendHit(
    targetPlayerId: number,
    damage: number,
    isHeadshot: boolean,
    isWallbang: boolean,
    weapon: string
  ): void {
    this.send({
      type: 'hit',
      targetPlayerId,
      damage,
      isHeadshot,
      isWallbang,
      weapon,
    });
  }

  public sendRespawn(x: number, y: number, z: number, yaw: number): void {
    this.send({ type: 'respawn', x, y, z, yaw });
  }

  public sendThrowable(
    kind: ThrowableKind,
    origin: [number, number, number],
    dir: [number, number, number],
    vel: [number, number, number]
  ): void {
    this.send({ type: 'throwable', kind, origin, dir, vel });
  }

  public sendC4Plant(siteLabel: string, pos: [number, number, number]): void {
    this.send({ type: 'c4_plant', siteLabel, pos });
  }

  public sendC4Defuse(): void {
    this.send({ type: 'c4_defuse' });
  }

  public sendSdRoundWin(winner: TeamColor, reason: string): void {
    if (!this.isHost) return;
    this.send({ type: 'sd_round_win', winner, reason });
  }

  public sendBotKillScore(scoringTeam: TeamColor): void {
    if (!this.isHost) return;
    this.send({ type: 'bot_kill_score', scoringTeam });
  }

  private handleMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'welcome': {
        this.localPlayerId = Number(msg.playerId);
        const lobby = msg.lobby as LanLobbyState;
        this.isHost = lobby.hostId === this.localPlayerId;
        this.callbacks.onLobbyUpdate(lobby, this.localPlayerId);
        break;
      }
      case 'lobby_state': {
        const lobby = msg as unknown as LanLobbyState;
        this.isHost = lobby.hostId === this.localPlayerId;
        this.callbacks.onLobbyUpdate(lobby, this.localPlayerId);
        break;
      }
      case 'match_started': {
        const lobby = msg as unknown as LanLobbyState;
        this.isHost = lobby.hostId === this.localPlayerId;
        if (this.localPlayerId !== null) {
          this.callbacks.onMatchStarted(lobby, this.localPlayerId);
        }
        break;
      }
      case 'world_tick': {
        this.callbacks.onWorldTick(msg as unknown as WorldTickPayload);
        break;
      }
      case 'shoot': {
        this.callbacks.onRemoteShoot(
          Number(msg.fromId),
          msg.muzzle as [number, number, number],
          msg.end as [number, number, number],
          (msg.weapon as WeaponType) || 'rifle'
        );
        break;
      }
      case 'damaged': {
        this.callbacks.onLocalDamaged(
          Number(msg.damage) || 0,
          String(msg.fromName || 'HOSTILE'),
          String(msg.weapon || 'CARBINE')
        );
        break;
      }
      case 'kill_event': {
        this.callbacks.onKillEvent({
          killer: String(msg.killer || 'PLAYER'),
          killerTeam: msg.killerTeam === 'red' ? 'red' : 'green',
          victimId: Number(msg.victimId),
          victimName: String(msg.victimName || 'PLAYER'),
          victimTeam: msg.victimTeam === 'red' ? 'red' : 'green',
          weapon: String(msg.weapon || 'CARBINE'),
          isHeadshot: Boolean(msg.isHeadshot),
          isWallbang: Boolean(msg.isWallbang),
          redScore: Number(msg.redScore) || 0,
          greenScore: Number(msg.greenScore) || 0,
        });
        break;
      }
      case 'throwable': {
        this.callbacks.onThrowable(
          (msg.kind as ThrowableKind) || 'frag',
          msg.origin as [number, number, number],
          msg.dir as [number, number, number],
          msg.vel as [number, number, number],
          msg.team === 'red' ? 'red' : 'green'
        );
        break;
      }
      case 'c4_plant': {
        this.callbacks.onC4Plant(
          String(msg.siteLabel || 'A'),
          msg.pos as [number, number, number],
          String(msg.by || 'ATTACKER')
        );
        break;
      }
      case 'c4_defuse': {
        this.callbacks.onC4Defuse(String(msg.by || 'DEFENDER'));
        break;
      }
      case 'c4_explode': {
        this.callbacks.onC4Explode();
        break;
      }
      case 'sd_round_end': {
        this.callbacks.onSdRoundEnd({
          winner: msg.winner === 'red' ? 'red' : 'green',
          reason: String(msg.reason || 'ROUND OVER'),
          sdRedRounds: Number(msg.sdRedRounds) || 0,
          sdGreenRounds: Number(msg.sdGreenRounds) || 0,
          sdRoundNum: typeof msg.sdRoundNum === 'number' ? msg.sdRoundNum : undefined,
          sdAttackers:
            msg.sdAttackers === 'red' || msg.sdAttackers === 'green' ? msg.sdAttackers : undefined,
          matchOver: Boolean(msg.matchOver),
        });
        break;
      }
      case 'match_end': {
        this.callbacks.onMatchEnd(
          msg.winner === 'red' ? 'red' : 'green',
          Number(msg.redScore) || 0,
          Number(msg.greenScore) || 0
        );
        break;
      }
      default:
        break;
    }
  }
}
