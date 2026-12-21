import * as THREE from 'three';
import { AllyNameplateInfo } from './AlliedSquadManager';
import { ArenaCollisionWorld, sampleArenaFloorY } from './CollisionTypes';
import { DifficultyLevel } from './Loadouts';
import { SoldierModelFactory, SoldierRig, TeamColor } from './SoldierModel';
import { hasTacticalLineOfSight, pickCoverPoint } from './TacticalCover';

const BR_BOT_NAMES = [
  'K. VANCE', 'R. MERCER', 'D. KOWALSKI',
  'V. KANE', 'D. VOLKOV', 'S. REZA', 'J. WARD', 'M. CROSS',
  'A. NOVAK', 'R. HARKER', 'L. CHEN', 'T. SATO', 'E. ROSSI',
  'B. GRANT', 'N. FARIS',
];

export interface BRBot {
  id: number;
  name: string;
  squadId: number; // 0 = Player's squad
  team: TeamColor;
  rig: SoldierRig;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  weaponTier: 0 | 1 | 2;
  medkits: number;
  healTimer: number;
  lootGraceTimer: number;
  airdropClaimTimer: number;
  speed: number;
  radius: number;
  coverTarget: THREE.Vector3 | null;
  coverTimer: number;
  strafeDir: number;
  strafeTimer: number;
  burstRemaining: number;
  burstCooldown: number;
  shotIntervalTimer: number;
  losTimer: number;
  lastCanSee: boolean;
  flashTimer: number;
  staggerTimer: number;
  downed: boolean;
  bleedoutTimer: number;
  dead: boolean;
  deathTimer: number;
  fallTiltDir: number;
  inPlane: boolean;
  dropping: boolean;
  dropDelay: number;
  dropTargetPos: THREE.Vector3;
  chuteGroup: THREE.Group;
}

export interface BRZoneState {
  centerX: number;
  centerZ: number;
  radius: number;
  phase: number;
  dps: number;
}

export interface BRCallbacks {
  onBotShoot: (
    muzzlePos: THREE.Vector3,
    targetPos: THREE.Vector3,
    shooterPos: THREE.Vector3,
    shooterName: string,
    shooterTeam: TeamColor,
    hitPlayer: boolean,
    damage: number
  ) => void;
  onBotKilled: (
    killerName: string,
    killerTeam: TeamColor,
    victimName: string,
    victimTeam: TeamColor,
    pos: THREE.Vector3,
    isHeadshot: boolean
  ) => void;
  isSmokeBlocked: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
  onBotScavenge?: (
    botPos: THREE.Vector3,
    needsWeapon: boolean,
    needsArmor: boolean,
    needsMedkit: boolean
  ) => 'weapon' | 'armor' | 'medkit' | null;
  onBotClaimAirdrop?: (botPos: THREE.Vector3, botName: string, botTeam: TeamColor) => boolean;
}

export class BattleRoyaleManager {
  private readonly scene: THREE.Scene;
  private collision: ArenaCollisionWorld;
  private arenaShootables: THREE.Object3D[];
  private coverPoints: THREE.Vector3[];
  private readonly callbacks: BRCallbacks;

  private readonly bots: BRBot[] = [];
  private readonly botMap = new Map<number, BRBot>();
  private readonly losRaycaster = new THREE.Raycaster();
  private nextId = 2001;
  private nvgActive = false;
  private difficulty: DifficultyLevel = 'normal';

  // Shrinking Toxic Red Smoke Zone (176m x 176m expanded map, ~4.5-6 min tactical match)
  private readonly zoneMesh: THREE.Mesh;
  private readonly zoneRingMesh: THREE.Mesh;
  private readonly zoneMat: THREE.MeshBasicMaterial;
  private zoneCenterX = 0;
  private zoneCenterZ = 0;
  private zoneRadius = 92;
  private zoneElapsed = 0;
  private mapBoundsHalf = 88;

  // Warm-up + Helicopter Flight Parachute Drop
  private warmupActive = false;
  private dropElapsed = 0;
  private readonly flightStart = new THREE.Vector3(-76, 34, -36);
  private readonly flightEnd = new THREE.Vector3(76, 34, 36);
  private flightDuration = 16;
  private readonly sharedChuteGeo = new THREE.SphereGeometry(1.15, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.45);
  private readonly sharedChuteMatEnemy = new THREE.MeshStandardMaterial({
    color: 0x2f343a,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  private readonly sharedChuteMatAlly = new THREE.MeshStandardMaterial({
    color: 0x166534,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  private readonly heliTempPos = new THREE.Vector3();
  private readonly _desiredDir = new THREE.Vector3();
  private readonly _toTarget = new THREE.Vector3();
  private readonly _rightVec = new THREE.Vector3();
  private readonly _zoneCenterTarget = new THREE.Vector3();
  private aiFrameCount = 0;

  constructor(
    scene: THREE.Scene,
    collision: ArenaCollisionWorld,
    arenaShootables: THREE.Object3D[],
    coverPoints: THREE.Vector3[],
    callbacks: BRCallbacks
  ) {
    this.scene = scene;
    this.collision = collision;
    this.arenaShootables = arenaShootables;
    this.coverPoints = coverPoints;
    this.callbacks = callbacks;

    this.zoneMat = new THREE.MeshBasicMaterial({
      color: 0xdc2626,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.zoneMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 26, 48, 1, true),
      this.zoneMat
    );
    this.zoneMesh.position.y = 13;
    this.zoneMesh.visible = false;
    this.scene.add(this.zoneMesh);

    this.zoneRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.985, 1.0, 48),
      new THREE.MeshBasicMaterial({
        color: 0xff2a38,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      })
    );
    this.zoneRingMesh.rotation.x = -Math.PI / 2;
    this.zoneRingMesh.position.y = 0.06;
    this.zoneRingMesh.visible = false;
    this.scene.add(this.zoneRingMesh);
  }

  public setDifficulty(difficulty: DifficultyLevel): void {
    this.difficulty = difficulty;
  }

  public setMapData(
    collision: ArenaCollisionWorld,
    arenaShootables: THREE.Object3D[],
    coverPoints: THREE.Vector3[],
    boundsHalf = 88
  ): void {
    this.collision = collision;
    this.arenaShootables = arenaShootables;
    this.coverPoints = coverPoints;
    this.mapBoundsHalf = Math.max(20, boundsHalf);
  }

  public startWarmup(isSquad: boolean, playerTeam: TeamColor): void {
    this.reset();
    this.warmupActive = true;
    this.zoneCenterX = 0;
    this.zoneCenterZ = 0;
    this.zoneRadius = Math.max(30, this.mapBoundsHalf * 1.08);
    this.zoneElapsed = 0;
    this.zoneMesh.visible = false;
    this.zoneRingMesh.visible = false;

    const enemyTeam: TeamColor = playerTeam === 'red' ? 'green' : 'red';
    const squadAllyCount = isSquad ? 3 : 0;

    for (let i = 0; i < 15; i++) {
      const isAlly = i < squadAllyCount;
      const squadId = isAlly ? 0 : isSquad ? Math.floor((i - squadAllyCount) / 3) + 1 : i + 1;
      const team: TeamColor = isAlly ? playerTeam : enemyTeam;
      let pos: THREE.Vector3;
      if (this.coverPoints.length > 0) {
        const base = this.coverPoints[i % this.coverPoints.length];
        pos = new THREE.Vector3(base.x, sampleArenaFloorY(this.collision, base.x, base.z, base.y + 1.5, base.y), base.z);
      } else {
        const angle = (i / 15) * Math.PI * 2;
        const dist = 12 + (i % 4) * 5;
        pos = new THREE.Vector3(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
        pos.y = sampleArenaFloorY(this.collision, pos.x, pos.z, 12, 0);
      }
      this.spawnBot(
        BR_BOT_NAMES[i % BR_BOT_NAMES.length],
        squadId,
        team,
        isAlly ? 'ally' : i % 3 === 0 ? 'rusher' : 'rifleman',
        pos,
        false,
        0,
        pos.clone()
      );
    }
  }

  public startMatch(
    isSquad: boolean,
    playerTeam: TeamColor,
    flightStart?: THREE.Vector3,
    flightEnd?: THREE.Vector3,
    flightDuration = 16,
    pois: { x: number; z: number }[] = []
  ): void {
    this.reset();
    this.warmupActive = false;
    this.dropElapsed = 0;
    if (flightStart) this.flightStart.copy(flightStart);
    if (flightEnd) this.flightEnd.copy(flightEnd);
    this.flightDuration = flightDuration;

    const zScale = this.mapBoundsHalf / 88;
    this.zoneCenterX = (Math.random() - 0.5) * 32 * zScale;
    this.zoneCenterZ = (Math.random() - 0.5) * 32 * zScale;
    this.zoneRadius = 92 * zScale;
    this.zoneElapsed = 0;
    this.zoneMesh.visible = true;
    this.zoneRingMesh.visible = true;
    this.syncZoneMeshes();

    const enemyTeam: TeamColor = playerTeam === 'red' ? 'green' : 'red';
    const squadAllyCount = isSquad ? 3 : 0;

    const maxSpread = Math.max(18, this.mapBoundsHalf * 0.78);
    const dropSectors: { x: number; z: number }[] =
      pois.length > 0
        ? [
            ...pois,
            { x: -64, z: 0 },
            { x: 64, z: 0 },
            { x: 0, z: -64 },
            { x: 0, z: 64 },
          ]
        : this.coverPoints.length > 0
          ? this.coverPoints.map((p) => ({ x: p.x, z: p.z }))
          : [
              { x: -maxSpread * 0.65, z: -maxSpread * 0.65 },
              { x: maxSpread * 0.65, z: -maxSpread * 0.65 },
              { x: maxSpread * 0.65, z: maxSpread * 0.65 },
              { x: -maxSpread * 0.65, z: maxSpread * 0.65 },
              { x: 0, z: 0 },
            ];
    for (let s = dropSectors.length - 1; s > 0; s--) {
      const rIdx = Math.floor(Math.random() * (s + 1));
      const tmp = dropSectors[s];
      dropSectors[s] = dropSectors[rIdx];
      dropSectors[rIdx] = tmp;
    }

    const jitter = Math.min(20, maxSpread * 0.25);
    for (let i = 0; i < 15; i++) {
      const isAlly = i < squadAllyCount;
      const squadId = isAlly ? 0 : isSquad ? Math.floor((i - squadAllyCount) / 3) + 1 : i + 1;
      const team: TeamColor = isAlly ? playerTeam : enemyTeam;

      const sectorIdx = isAlly ? 0 : isSquad ? squadId % dropSectors.length : i % dropSectors.length;
      const poi = dropSectors[sectorIdx];
      const targetPos = new THREE.Vector3(
        THREE.MathUtils.clamp(poi.x + (Math.random() - 0.5) * jitter, -maxSpread, maxSpread),
        0,
        THREE.MathUtils.clamp(poi.z + (Math.random() - 0.5) * jitter, -maxSpread, maxSpread)
      );
      const dropDelay = isAlly ? 2.0 + i * 0.5 : 1.0 + (i / 15) * 9.8 + Math.random() * 0.8;

      this.spawnBot(
        BR_BOT_NAMES[i % BR_BOT_NAMES.length],
        squadId,
        team,
        isAlly ? 'ally' : i % 3 === 0 ? 'rusher' : 'rifleman',
        this.flightStart.clone(),
        true,
        dropDelay,
        targetPos
      );
    }
  }

  private createBotChuteGroup(isAlly: boolean): THREE.Group {
    const g = new THREE.Group();
    const canopy = new THREE.Mesh(
      this.sharedChuteGeo,
      isAlly ? this.sharedChuteMatAlly : this.sharedChuteMatEnemy
    );
    canopy.position.y = 2.65;
    g.add(canopy);
    g.visible = false;
    return g;
  }

  private spawnBot(
    name: string,
    squadId: number,
    team: TeamColor,
    role: 'ally' | 'rusher' | 'rifleman',
    pos: THREE.Vector3,
    startInPlane: boolean,
    dropDelay: number,
    dropTargetPos: THREE.Vector3
  ): void {
    const id = this.nextId++;
    const rig = SoldierModelFactory.createSoldier(id, team, role);
    rig.irLaserMesh.visible = this.nvgActive && !startInPlane;
    rig.root.position.copy(pos);
    rig.root.visible = !startInPlane;

    const chuteGroup = this.createBotChuteGroup(squadId === 0);
    rig.root.add(chuteGroup);
    this.scene.add(rig.root);

    const baseMaxHp = this.difficulty === 'easy' ? 85 : this.difficulty === 'hard' ? 115 : 100;
    const baseArmor = this.difficulty === 'easy' ? 0 : this.difficulty === 'hard' ? 50 : 25;
    const bot: BRBot = {
      id,
      name,
      squadId,
      team,
      rig,
      position: pos,
      velocity: new THREE.Vector3(),
      hp: baseMaxHp,
      maxHp: baseMaxHp,
      armor: baseArmor,
      maxArmor: 100,
      weaponTier: 0,
      medkits: this.difficulty === 'hard' ? 2 : 1,
      healTimer: 0,
      lootGraceTimer: startInPlane ? 9.0 + Math.random() * 4.0 : 0,
      airdropClaimTimer: 0,
      speed: role === 'rusher' ? 5.2 : 4.3,
      radius: 0.44,
      coverTarget: null,
      coverTimer: 2 + Math.random() * 3,
      strafeDir: Math.random() > 0.5 ? 1 : -1,
      strafeTimer: 1.5 + Math.random() * 1.5,
      burstRemaining: 0,
      burstCooldown: 1.4 + Math.random() * 1.2,
      shotIntervalTimer: 0,
      losTimer: (id % 4) * 0.03,
      lastCanSee: false,
      flashTimer: 0,
      staggerTimer: 0,
      downed: false,
      bleedoutTimer: 18,
      dead: false,
      deathTimer: 0,
      fallTiltDir: 1,
      inPlane: startInPlane,
      dropping: false,
      dropDelay,
      dropTargetPos,
      chuteGroup,
    };

    this.bots.push(bot);
    this.botMap.set(id, bot);
  }

  public reset(): void {
    for (const b of this.bots) {
      this.scene.remove(b.rig.root);
    }
    this.bots.length = 0;
    this.botMap.clear();
    this.zoneMesh.visible = false;
    this.zoneRingMesh.visible = false;
  }

  public setNvgActive(active: boolean): void {
    this.nvgActive = active;
    for (const b of this.bots) {
      b.rig.irLaserMesh.visible = active && !b.dead && !b.downed;
    }
  }

  public getZoneState(): BRZoneState {
    const t = this.zoneElapsed;
    let phase = 1;
    let dps = 3;
    if (t >= 225) {
      phase = 4;
      dps = 16;
    } else if (t >= 160) {
      phase = 3;
      dps = 10;
    } else if (t >= 85) {
      phase = 2;
      dps = 6;
    }
    return {
      centerX: this.zoneCenterX,
      centerZ: this.zoneCenterZ,
      radius: this.zoneRadius,
      phase,
      dps,
    };
  }

  public isOutsideZone(pos: THREE.Vector3): boolean {
    const dx = pos.x - this.zoneCenterX;
    const dz = pos.z - this.zoneCenterZ;
    return Math.hypot(dx, dz) > this.zoneRadius;
  }

  public getAliveCombatantCount(playerAlive: boolean): number {
    let count = playerAlive ? 1 : 0;
    for (const b of this.bots) {
      if (!b.dead) count++;
    }
    return count;
  }

  public getAliveEnemyBotCount(): number {
    let count = 0;
    for (const b of this.bots) {
      if (!b.dead && b.squadId !== 0) count++;
    }
    return count;
  }

  public getAliveSquadMateCount(): number {
    let count = 0;
    for (const b of this.bots) {
      if (!b.dead && b.squadId === 0) count++;
    }
    return count;
  }

  public getHitMeshes(): THREE.Object3D[] {
    const list: THREE.Object3D[] = [];
    for (const b of this.bots) {
      if (!b.dead && !b.inPlane && b.squadId !== 0) {
        list.push(...b.rig.hitMeshes);
      }
    }
    return list;
  }

  private readonly allyPositionsScratch: THREE.Vector3[] = [];
  private readonly enemyPositionsScratch: THREE.Vector3[] = [];

  public getAllyPositions(): THREE.Vector3[] {
    this.allyPositionsScratch.length = 0;
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      if (!b.dead && b.squadId === 0) {
        this.allyPositionsScratch.push(b.position);
      }
    }
    return this.allyPositionsScratch;
  }

  public getEnemyPositions(): THREE.Vector3[] {
    this.enemyPositionsScratch.length = 0;
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      if (!b.dead && !b.inPlane && b.squadId !== 0) {
        this.enemyPositionsScratch.push(b.position);
      }
    }
    return this.enemyPositionsScratch;
  }

  public getAllyNameplates(): AllyNameplateInfo[] {
    const list: AllyNameplateInfo[] = [];
    for (const b of this.bots) {
      if (!b.dead && b.squadId === 0) {
        list.push({
          id: b.id,
          name: b.downed ? `DOWNED (${Math.ceil(b.bleedoutTimer)}s)` : b.name,
          hp: b.downed ? b.bleedoutTimer : b.hp,
          maxHp: b.downed ? 18 : b.maxHp,
          team: b.team,
          worldHeadPos: new THREE.Vector3(
            b.position.x,
            b.position.y + (b.downed ? 1.1 : 2.02),
            b.position.z
          ),
        });
      }
    }
    return list;
  }

  public findNearestDownedAlly(playerPos: THREE.Vector3): { id: number; name: string } | null {
    for (const b of this.bots) {
      if (!b.dead && b.downed && b.squadId === 0) {
        if (b.position.distanceTo(playerPos) < 2.8) {
          return { id: b.id, name: b.name };
        }
      }
    }
    return null;
  }

  public reviveAlly(allyId: number): void {
    const bot = this.botMap.get(allyId);
    if (!bot || bot.dead || !bot.downed) return;
    bot.downed = false;
    bot.hp = 55;
    bot.rig.root.rotation.x = 0;
    bot.rig.irLaserMesh.visible = this.nvgActive;
  }

  public getSpectateTargets(): { id: number; name: string; position: THREE.Vector3; yaw: number }[] {
    const list: { id: number; name: string; position: THREE.Vector3; yaw: number }[] = [];
    for (const b of this.bots) {
      if (!b.dead && !b.downed) {
        list.push({
          id: b.id,
          name: b.name,
          position: b.position,
          yaw: b.rig.root.rotation.y,
        });
      }
    }
    return list;
  }

  public applyDamage(
    botId: number,
    baseDamage: number,
    isHeadshot: boolean,
    killerName: string,
    killerTeam: TeamColor
  ): {
    killed: boolean;
    damageApplied: number;
    remainingHp: number;
    victimName: string;
    victimTeam: TeamColor;
    pos: THREE.Vector3;
  } | null {
    const bot = this.botMap.get(botId);
    if (!bot || bot.dead) return null;

    let finalDmg = isHeadshot ? baseDamage * 1.75 : baseDamage;
    if (bot.armor > 0) {
      const absorbRatio = isHeadshot ? 0.25 : 0.55;
      const absorbed = Math.min(bot.armor, finalDmg * absorbRatio);
      bot.armor -= absorbed;
      finalDmg -= absorbed;
    }
    bot.hp -= finalDmg;
    bot.flashTimer = 0.12;
    bot.staggerTimer = isHeadshot ? 0.22 : 0.12;
    bot.rig.armorMat.emissive.setHex(0xff3b3b);
    bot.rig.armorMat.emissiveIntensity = 1.9;

    const clampedHp = Math.max(0, Math.round(bot.hp));
    if (bot.hp <= 0) {
      // Warm-up: instant heal + relocate so zero deaths / eliminations happen
      if (this.warmupActive) {
        bot.hp = bot.maxHp;
        return {
          killed: false,
          damageApplied: finalDmg,
          remainingHp: bot.maxHp,
          victimName: bot.name,
          victimTeam: bot.team,
          pos: bot.position.clone(),
        };
      }

      // Allied squadmates enter Downed state first if not already downed
      if (bot.squadId === 0 && !bot.downed) {
        bot.downed = true;
        bot.hp = 0;
        bot.bleedoutTimer = 18;
        bot.rig.irLaserMesh.visible = false;
        return {
          killed: false,
          damageApplied: finalDmg,
          remainingHp: 0,
          victimName: bot.name,
          victimTeam: bot.team,
          pos: bot.position.clone(),
        };
      }

      bot.dead = true;
      bot.deathTimer = 0;
      bot.fallTiltDir = Math.random() > 0.5 ? 1 : -1;
      bot.rig.irLaserMesh.visible = false;
      bot.rig.visorMat.emissiveIntensity = 0;
      this.callbacks.onBotKilled(
        killerName,
        killerTeam,
        bot.name,
        bot.team,
        bot.position.clone(),
        isHeadshot
      );
      return {
        killed: true,
        damageApplied: finalDmg,
        remainingHp: 0,
        victimName: bot.name,
        victimTeam: bot.team,
        pos: bot.position.clone(),
      };
    }

    return {
      killed: false,
      damageApplied: finalDmg,
      remainingHp: clampedHp,
      victimName: bot.name,
      victimTeam: bot.team,
      pos: bot.position.clone(),
    };
  }

  public applySplashDamage(
    center: THREE.Vector3,
    radius: number,
    maxDamage: number,
    killerName: string,
    killerTeam: TeamColor,
    excludeSquadId?: number
  ): number {
    let kills = 0;
    for (const b of this.bots) {
      if (b.dead || (excludeSquadId !== undefined && b.squadId === excludeSquadId)) continue;
      const dist = b.position.distanceTo(center);
      if (dist <= radius) {
        const dmg = Math.round(maxDamage * Math.max(0.2, 1 - dist / radius));
        const res = this.applyDamage(b.id, dmg, false, killerName, killerTeam);
        if (res?.killed) kills++;
      }
    }
    return kills;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3 | null,
    playerTeam: TeamColor,
    isAirbornePhase = false,
    airdropPos: THREE.Vector3 | null = null
  ): void {
    this.dropElapsed += dt;

    // 1. 4-Phase Toxic Red Smoke Zone (275s total collapse: generous loot/rotate early, lethal late)
    if (!this.warmupActive && !isAirbornePhase) {
      this.zoneElapsed += dt;
      const t = this.zoneElapsed;
      const zScale = this.mapBoundsHalf / 88;
      if (t < 85) {
        this.zoneRadius = THREE.MathUtils.lerp(92 * zScale, 64 * zScale, t / 85);
      } else if (t < 160) {
        this.zoneRadius = THREE.MathUtils.lerp(64 * zScale, 38 * zScale, (t - 85) / 75);
      } else if (t < 225) {
        this.zoneRadius = THREE.MathUtils.lerp(38 * zScale, 17 * zScale, (t - 160) / 65);
      } else {
        this.zoneRadius = THREE.MathUtils.lerp(17 * zScale, 4.5, Math.min(1, (t - 225) / 50));
      }
      this.syncZoneMeshes();
    }

    this.aiFrameCount++;
    const zoneDps = this.getZoneState().dps;
    const desiredDir = this._desiredDir;
    const toTarget = this._toTarget;

    const flightFrac = Math.min(1, this.dropElapsed / Math.max(1, this.flightDuration));
    this.heliTempPos.lerpVectors(this.flightStart, this.flightEnd, flightFrac);

    for (let i = this.bots.length - 1; i >= 0; i--) {
      const b = this.bots[i];

      if (b.dead) {
        b.deathTimer += dt;
        b.rig.playDeathAnim(b.deathTimer, b.fallTiltDir);
        b.rig.root.position.y = b.position.y - Math.min(1, b.deathTimer / 0.38) * 0.14;
        if (b.deathTimer >= 1.3) {
          this.scene.remove(b.rig.root);
          this.botMap.delete(b.id);
          this.bots.splice(i, 1);
        }
        continue;
      }

      // 1b. Aboard Helicopter -> Staggered Parachute Ejection
      if (b.inPlane) {
        b.position.copy(this.heliTempPos);
        if (this.dropElapsed >= b.dropDelay) {
          b.inPlane = false;
          b.dropping = true;
          b.position.x += (Math.random() - 0.5) * 2.5;
          b.position.z += (Math.random() - 0.5) * 2.5;
          b.rig.root.position.copy(b.position);
          b.rig.root.visible = true;
          b.chuteGroup.visible = true;
          b.rig.irLaserMesh.visible = this.nvgActive;
        }
        continue;
      }

      if (b.dropping) {
        const dx = b.dropTargetPos.x - b.position.x;
        const dz = b.dropTargetPos.z - b.position.z;
        const horizDist = Math.hypot(dx, dz);
        if (horizDist > 1.2) {
          const glideSpeed = 10.8;
          b.position.x += (dx / horizDist) * glideSpeed * dt;
          b.position.z += (dz / horizDist) * glideSpeed * dt;
          b.rig.root.rotation.y = Math.atan2(dx, dz);
        }
        b.position.y -= 6.4 * dt;
        b.chuteGroup.rotation.z = Math.sin(this.dropElapsed * 2.4 + b.id) * 0.08;
        b.rig.root.position.copy(b.position);
        b.rig.setAnimState(dt, 0.2, 0, false, 0);

        const groundY = this.sampleGroundY(b.position.x, b.position.z, b.position.y + 0.5);
        if (b.position.y <= groundY + 0.05) {
          b.position.y = groundY;
          b.dropping = false;
          b.chuteGroup.visible = false;
          b.rig.root.position.copy(b.position);
        }
        continue;
      }

      if (b.downed) {
        b.bleedoutTimer -= dt;
        b.rig.root.rotation.x = -0.75;
        b.rig.root.position.y = b.position.y - 0.35;
        if (b.bleedoutTimer <= 0) {
          b.dead = true;
          b.deathTimer = 0;
          this.callbacks.onBotKilled('RED ZONE', 'red', b.name, b.team, b.position.clone(), false);
        }
        continue;
      }

      // Red Smoke Zone damage to bots outside circle (disabled during Warm-up)
      if (!this.warmupActive && this.isOutsideZone(b.position)) {
        b.hp -= zoneDps * dt;
        if (b.hp <= 0) {
          b.dead = true;
          b.deathTimer = 0;
          b.rig.irLaserMesh.visible = false;
          this.callbacks.onBotKilled('RED ZONE', 'red', b.name, b.team, b.position.clone(), false);
          continue;
        }
      }

      if (b.flashTimer > 0) {
        b.flashTimer -= dt;
        b.rig.armorMat.emissive.setHex(b.flashTimer > 0 ? 0xff3b3b : 0x000000);
        b.rig.armorMat.emissiveIntensity = b.flashTimer > 0 ? 1.9 : 0;
      }
      if (b.staggerTimer > 0) {
        b.staggerTimer = Math.max(0, b.staggerTimer - dt);
      }
      if (b.lootGraceTimer > 0) {
        b.lootGraceTimer = Math.max(0, b.lootGraceTimer - dt);
      }

      // Scavenge nearby ground loot (weapons, armor plates, medkits)
      if (!this.warmupActive && this.callbacks.onBotScavenge && (i + this.aiFrameCount) % 4 === 0) {
        const picked = this.callbacks.onBotScavenge(
          b.position,
          b.weaponTier === 0,
          b.armor < b.maxArmor * 0.75,
          b.medkits < 2
        );
        if (picked === 'weapon') {
          b.weaponTier = 1;
        } else if (picked === 'armor') {
          b.armor = Math.min(b.maxArmor, b.armor + 50);
        } else if (picked === 'medkit') {
          b.medkits = Math.min(3, b.medkits + 1);
        }
      }

      // Heal behind cover when injured
      if (!this.warmupActive && b.hp < b.maxHp * 0.55 && b.medkits > 0 && b.burstRemaining === 0) {
        b.healTimer += dt;
        if (b.healTimer >= 2.2) {
          b.healTimer = 0;
          b.medkits -= 1;
          b.hp = Math.min(b.maxHp, b.hp + 45);
        }
      } else {
        b.healTimer = Math.max(0, b.healTimer - dt * 0.5);
      }

      // Contest & claim Airdrop crates if nearby
      if (
        !this.warmupActive &&
        airdropPos &&
        b.position.distanceToSquared(airdropPos) <= 3.6 * 3.6
      ) {
        b.airdropClaimTimer += dt;
        if (b.airdropClaimTimer >= 1.5 && this.callbacks.onBotClaimAirdrop?.(b.position, b.name, b.team)) {
          b.airdropClaimTimer = 0;
          b.weaponTier = 2;
          b.armor = b.maxArmor;
          b.hp = b.maxHp;
          b.medkits = Math.min(3, b.medkits + 1);
        }
      } else {
        b.airdropClaimTimer = 0;
      }

      // Find nearest hostile combatant (player if alive & diff squad, or another bot from diff squad)
      let targetPos: THREE.Vector3 | null = null;
      let targetBot: BRBot | null = null;
      let bestDistSq = Infinity;

      if (playerPos && b.squadId !== 0) {
        bestDistSq = b.position.distanceToSquared(playerPos);
        targetPos = playerPos;
      }

      for (const other of this.bots) {
        if (other.dead || other.downed || other.inPlane || other.dropping || other.squadId === b.squadId) continue;
        const dSq = b.position.distanceToSquared(other.position);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          targetPos = other.position;
          targetBot = other;
        }
      }

      // Flee shrinking Red Smoke Zone EARLY (before taking toxic damage)
      const distFromZoneCenter = Math.hypot(
        b.position.x - this.zoneCenterX,
        b.position.z - this.zoneCenterZ
      );
      const outsideSafe = !this.warmupActive && distFromZoneCenter > this.zoneRadius * 0.7;

      b.coverTimer -= dt;
      if (b.coverTimer <= 0 || !b.coverTarget) {
        b.coverTimer = outsideSafe ? 1.8 : 2.8 + Math.random() * 2.2;
        if (outsideSafe) {
          const inwardR = Math.max(2, this.zoneRadius * 0.42);
          b.coverTarget = new THREE.Vector3(
            this.zoneCenterX + (Math.random() - 0.5) * inwardR,
            0,
            this.zoneCenterZ + (Math.random() - 0.5) * inwardR
          );
        } else if (
          !this.warmupActive &&
          airdropPos &&
          b.weaponTier < 2 &&
          Math.hypot(airdropPos.x - this.zoneCenterX, airdropPos.z - this.zoneCenterZ) < this.zoneRadius * 0.9 &&
          b.position.distanceToSquared(airdropPos) < 62 * 62 &&
          (b.id % 2 === 0 || b.position.distanceToSquared(airdropPos) < 28 * 28)
        ) {
          // Nearby bots actively contest landed/incoming Airdrops!
          b.coverTarget = new THREE.Vector3(
            airdropPos.x + (Math.random() - 0.5) * 3.0,
            0,
            airdropPos.z + (Math.random() - 0.5) * 3.0
          );
        } else if (targetPos) {
          b.coverTarget = pickCoverPoint(b.position, targetPos, 11, 23, this.coverPoints);
        }
      }

      this._zoneCenterTarget.set(this.zoneCenterX, 0, this.zoneCenterZ);
      const navTarget = b.coverTarget ?? this._zoneCenterTarget;
      toTarget.subVectors(navTarget, b.position);
      toTarget.y = 0;
      const navDist = toTarget.length();
      if (navDist > 0.001) toTarget.divideScalar(navDist);

      b.strafeTimer -= dt;
      if (b.strafeTimer <= 0) {
        b.strafeTimer = 1.4 + Math.random() * 1.6;
        b.strafeDir *= -1;
      }

      const right = this._rightVec.set(-toTarget.z, 0, toTarget.x);
      desiredDir.set(0, 0, 0);
      if (navDist > 1.5) {
        desiredDir.copy(toTarget).addScaledVector(right, b.strafeDir * 0.25);
      } else {
        desiredDir.addScaledVector(right, b.strafeDir * 0.65);
      }

      desiredDir.addScaledVector(this.computeAvoidance(b.position, desiredDir), 1.4);

      for (let j = 0; j < this.bots.length; j++) {
        if (i === j || this.bots[j].dead) continue;
        const dx = b.position.x - this.bots[j].position.x;
        const dz = b.position.z - this.bots[j].position.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > 0.001 && dSq < 2.25) {
          const d = Math.sqrt(dSq);
          desiredDir.x += (dx / d) * (1.5 - d);
          desiredDir.z += (dz / d) * (1.5 - d);
        }
      }

      if (desiredDir.lengthSq() > 0.001) desiredDir.normalize();

      const zoneSprintBoost = outsideSafe ? 1.18 : 1.0;
      const spd = (b.staggerTimer > 0 ? b.speed * 0.3 : b.speed) * zoneSprintBoost;
      b.velocity.x = THREE.MathUtils.lerp(b.velocity.x, desiredDir.x * spd, Math.min(1, dt * 8));
      b.velocity.z = THREE.MathUtils.lerp(b.velocity.z, desiredDir.z * spd, Math.min(1, dt * 8));

      if (this.collision.meshCollider) {
        b.position.x += b.velocity.x * dt;
        b.position.z += b.velocity.z * dt;
        this.collision.meshCollider.resolveCylinderHorizontal(
          b.position,
          b.velocity,
          b.radius,
          1.75,
          0.44
        );
      } else {
        b.position.x += b.velocity.x * dt;
        this.resolveAxis(b, 'x', b.velocity.x * dt);
        b.position.z += b.velocity.z * dt;
        this.resolveAxis(b, 'z', b.velocity.z * dt);
      }
      b.position.y = this.sampleGroundY(b.position.x, b.position.z, b.position.y + 0.45);
      b.rig.root.position.copy(b.position);

      const lookAtPos = targetPos ?? navTarget;
      const targetYaw = Math.atan2(lookAtPos.x - b.position.x, lookAtPos.z - b.position.z);
      b.rig.root.rotation.y = lerpAngle(b.rig.root.rotation.y, targetYaw, Math.min(1, dt * 9));

      const horizSpeed = Math.hypot(b.velocity.x, b.velocity.z);
      b.rig.setAnimState(dt, horizSpeed, 0, targetPos !== null, b.staggerTimer / 0.22);

      // Bot Combat (pause firing while healing; throttle distant bots)
      if (targetPos && b.staggerTimer <= 0 && b.healTimer <= 0.1) {
        const distantIdle =
          playerPos !== null &&
          b.position.distanceToSquared(playerPos) > 1444 &&
          b.burstRemaining === 0;
        if (!distantIdle || (i + this.aiFrameCount) % 2 === 0) {
          const farFromPlayer =
            playerPos === null || b.position.distanceToSquared(playerPos) > 1296;
          this.updateBotCombat(
            b,
            distantIdle ? dt * 2 : dt,
            targetPos,
            targetBot,
            playerTeam,
            farFromPlayer
          );
        }
      }
    }
  }

  private updateBotCombat(
    b: BRBot,
    dt: number,
    targetPos: THREE.Vector3,
    targetBot: BRBot | null,
    playerTeam: TeamColor,
    farFromPlayer: boolean
  ): void {
    const dist = b.position.distanceTo(targetPos);
    if (dist > 36) return;
    // Brief landing grace period unless fighting at close quarters (prevents 15s instant wipes)
    if (targetBot && b.lootGraceTimer > 0 && dist > 14) return;

    b.losTimer -= dt;
    if (b.losTimer <= 0) {
      b.losTimer = 0.12 + Math.random() * 0.04;
      b.lastCanSee = hasTacticalLineOfSight(
        this.losRaycaster,
        b.position,
        targetPos,
        this.arenaShootables,
        this.callbacks.isSmokeBlocked
      );
    }
    const canSee = b.lastCanSee;

    if (b.burstRemaining > 0) {
      b.shotIntervalTimer -= dt;
      if (b.shotIntervalTimer <= 0) {
        b.burstRemaining--;
        b.shotIntervalTimer = b.weaponTier === 2 ? 0.1 : 0.13;

        if (canSee) {
          b.rig.muzzlePoint.updateWorldMatrix(true, false);
          const muzzle = b.rig.muzzlePoint.getWorldPosition(new THREE.Vector3());
          const aimCenter = new THREE.Vector3(targetPos.x, targetPos.y + 1.25, targetPos.z);
          const dir = new THREE.Vector3().subVectors(aimCenter, muzzle).normalize();
          const spread = this.difficulty === 'easy' ? 0.11 : this.difficulty === 'hard' ? 0.065 : 0.085;
          dir.x += (Math.random() - 0.5) * spread;
          dir.y += (Math.random() - 0.5) * spread * 0.7;
          dir.z += (Math.random() - 0.5) * spread;
          dir.normalize();

          const basePlayerAcc =
            this.difficulty === 'easy' ? 0.3 : this.difficulty === 'hard' ? 0.62 : 0.48;
          const botVsBotAcc = farFromPlayer ? 0.22 : 0.38;
          const hit = Math.random() < (targetBot ? botVsBotAcc : basePlayerAcc);
          const endPt = hit ? aimCenter : muzzle.clone().addScaledVector(dir, dist);

          const tierBonus = b.weaponTier === 2 ? 1.4 : b.weaponTier === 1 ? 1.1 : 0.9;
          const playerDmgBase =
            this.difficulty === 'easy' ? 6 : this.difficulty === 'hard' ? 12 : 9;
          const dmg = targetBot
            ? Math.round((farFromPlayer ? 4.5 : 8) * tierBonus)
            : Math.max(3, Math.round(playerDmgBase * tierBonus));

          if (targetBot && hit) {
            this.applyDamage(targetBot.id, dmg, Math.random() < 0.12, b.name, b.team);
          }

          this.callbacks.onBotShoot(
            muzzle,
            endPt,
            b.position,
            b.name,
            b.team,
            !targetBot && hit && b.team !== playerTeam,
            dmg
          );
        }
      }
      return;
    }

    b.burstCooldown -= dt;
    if (b.burstCooldown <= 0) {
      if (canSee) {
        b.burstRemaining = b.weaponTier === 2 ? 4 : 3;
        b.shotIntervalTimer = 0.05;
        if (this.difficulty === 'easy') {
          b.burstCooldown = 2.0 + Math.random() * 0.9;
        } else if (this.difficulty === 'hard') {
          b.burstCooldown = 0.85 + Math.random() * 0.5;
        } else {
          b.burstCooldown = 1.25 + Math.random() * 0.65;
        }
      } else {
        b.burstCooldown = 0.4;
      }
    }
  }

  private syncZoneMeshes(): void {
    this.zoneMesh.position.set(this.zoneCenterX, 13, this.zoneCenterZ);
    this.zoneMesh.scale.set(this.zoneRadius, 1, this.zoneRadius);
    this.zoneRingMesh.position.set(this.zoneCenterX, 0.06, this.zoneCenterZ);
    this.zoneRingMesh.scale.set(this.zoneRadius, this.zoneRadius, 1);
  }

  private computeAvoidance(pos: THREE.Vector3, forward: THREE.Vector3): THREE.Vector3 {
    const steer = new THREE.Vector3();
    if (forward.lengthSq() < 0.001) return steer;
    if (this.collision.meshCollider) {
      for (const ang of [0, 0.65, -0.65]) {
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        const fx = forward.x * cos - forward.z * sin;
        const fz = forward.x * sin + forward.z * cos;
        const hit = this.collision.meshCollider.probeHorizontal(pos.x, pos.y + 0.95, pos.z, fx, fz, 2.0);
        if (hit) {
          steer.x += hit.nx;
          steer.z += hit.nz;
        }
      }
      return steer;
    }
    const px = pos.x + forward.x * 2.0;
    const pz = pos.z + forward.z * 2.0;

    for (const box of this.collision.boxes) {
      if (box.maxY <= pos.y + 0.45 || box.minY >= pos.y + 1.75) continue;
      if (px > box.minX - 0.5 && px < box.maxX + 0.5 && pz > box.minZ - 0.5 && pz < box.maxZ + 0.5) {
        const cx = (box.minX + box.maxX) * 0.5;
        const cz = (box.minZ + box.maxZ) * 0.5;
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const len = Math.hypot(dx, dz) || 1;
        steer.x += dx / len;
        steer.z += dz / len;
      }
    }
    return steer;
  }

  private resolveAxis(b: BRBot, axis: 'x' | 'z', delta: number): void {
    const r = b.radius;
    const stepCutoff = b.position.y + 0.4;
    const headY = b.position.y + 1.75;

    for (const box of this.collision.boxes) {
      if (box.maxY <= stepCutoff || box.minY >= headY) continue;
      if (axis === 'x') {
        if (b.position.z + r <= box.minZ || b.position.z - r >= box.maxZ) continue;
        if (b.position.x + r > box.minX && b.position.x - r < box.maxX) {
          b.position.x =
            delta > 0 || (delta === 0 && b.position.x < (box.minX + box.maxX) * 0.5)
              ? box.minX - r - 0.002
              : box.maxX + r + 0.002;
          b.velocity.x = 0;
        }
      } else {
        if (b.position.x + r <= box.minX || b.position.x - r >= box.maxX) continue;
        if (b.position.z + r > box.minZ && b.position.z - r < box.maxZ) {
          b.position.z =
            delta > 0 || (delta === 0 && b.position.z < (box.minZ + box.maxZ) * 0.5)
              ? box.minZ - r - 0.002
              : box.maxZ + r + 0.002;
          b.velocity.z = 0;
        }
      }
    }
  }

  private sampleGroundY(x: number, z: number, maxStepY: number): number {
    return sampleArenaFloorY(this.collision, x, z, maxStepY, maxStepY - 0.45);
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
