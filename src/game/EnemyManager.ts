import * as THREE from 'three';
import { EntryAlley } from './ArenaMap';
import { ArenaCollisionWorld, sampleArenaFloorY } from './CollisionTypes';
import { DifficultyLevel, GameMode } from './Loadouts';
import { SoldierModelFactory, SoldierRig, TeamColor } from './SoldierModel';
import { hasTacticalLineOfSight, pickCoverPoint } from './TacticalCover';
import { ThrowableKind } from './ThrowableManager';

export type EnemyType = 'rusher' | 'rifleman';

export interface EnemyHitResult {
  killed: boolean;
  isHeadshot: boolean;
  damageApplied: number;
  remainingHp: number;
  hitPoint: THREE.Vector3;
  enemyPosition: THREE.Vector3;
  enemyName: string;
}

export interface TargetInfo {
  id: number;
  name: string;
  position: THREE.Vector3;
}

interface EnemyEntity {
  id: number;
  name: string;
  type: EnemyType;
  rig: SoldierRig;

  position: THREE.Vector3;
  velocity: THREE.Vector3;
  hp: number;
  maxHp: number;
  speed: number;
  radius: number;

  exitTarget: THREE.Vector3 | null;
  coverTarget: THREE.Vector3 | null;
  coverTimer: number;
  strafeDir: number;
  strafeTimer: number;
  burstRemaining: number;
  burstCooldown: number;
  shotIntervalTimer: number;
  grenadeCooldown: number;
  losTimer: number;
  lastCanSee: boolean;

  flashTimer: number;
  staggerTimer: number;
  dead: boolean;
  deathTimer: number;
  fallTiltDir: number;
}

export interface EnemyWaveCallbacks {
  onEnemyShoot: (
    muzzlePos: THREE.Vector3,
    targetPos: THREE.Vector3,
    shooterPos: THREE.Vector3,
    shooterName: string,
    hitPlayer: boolean,
    hitAllyId: number | null,
    damage: number
  ) => void;
  onEnemyThrow: (
    kind: ThrowableKind,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    team: TeamColor
  ) => void;
  onEnemyDown: (pos: THREE.Vector3, type: EnemyType, enemyName: string) => void;
  onWaveStart: (wave: number) => void;
  onWaveCleared: (wave: number) => void;
  isSmokeBlocked: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
}

export interface WaveStatus {
  wave: number;
  aliveCount: number;
  pendingSpawns: number;
  intermissionRemaining: number;
}

const ENEMY_CALLSIGNS = ['V. KANE', 'D. VOLKOV', 'S. REZA', 'J. WARD', 'M. CROSS', 'A. NOVAK', 'R. HARKER'];

export class EnemyManager {
  private readonly scene: THREE.Scene;
  private collision: ArenaCollisionWorld;
  private arenaShootables: THREE.Object3D[];
  private alleys: EntryAlley[];
  private coverPoints: THREE.Vector3[] = [];
  private teamSpawns: { red: THREE.Vector3[]; green: THREE.Vector3[] } = { red: [], green: [] };
  private readonly callbacks: EnemyWaveCallbacks;

  private readonly enemies: EnemyEntity[] = [];
  private readonly enemyMap = new Map<number, EnemyEntity>();
  private nextId = 1;

  private mode: GameMode = 'survival';
  private enemyTeam: TeamColor = 'red';
  private currentWave = 0;
  private spawnQueue: EnemyType[] = [];
  private spawnTimer = 0;
  private intermissionTimer = 0;
  private waveActive = false;
  private nvgActive = false;
  private difficulty: DifficultyLevel = 'normal';

  // Team Battle 5v5 respawn queue
  private teamBattleRespawns: number[] = [];

  private readonly losRaycaster = new THREE.Raycaster();
  private readonly _toTarget = new THREE.Vector3();
  private readonly _desiredDir = new THREE.Vector3();
  private readonly _sepForce = new THREE.Vector3();
  private readonly _rightVec = new THREE.Vector3();
  private readonly _fallbackEngage = new THREE.Vector3(0, 0, 12);
  private aiFrameCount = 0;

  constructor(
    scene: THREE.Scene,
    collision: ArenaCollisionWorld,
    arenaShootables: THREE.Object3D[],
    alleys: EntryAlley[],
    callbacks: EnemyWaveCallbacks
  ) {
    this.scene = scene;
    this.collision = collision;
    this.arenaShootables = arenaShootables;
    this.alleys = alleys;
    this.callbacks = callbacks;
  }

  public setMapData(
    collision: ArenaCollisionWorld,
    arenaShootables: THREE.Object3D[],
    alleys: EntryAlley[],
    coverPoints: THREE.Vector3[],
    teamSpawns: { red: THREE.Vector3[]; green: THREE.Vector3[] }
  ): void {
    this.collision = collision;
    this.arenaShootables = arenaShootables;
    this.alleys = alleys;
    this.coverPoints = coverPoints;
    this.teamSpawns = teamSpawns;
  }

  public setDifficulty(difficulty: DifficultyLevel): void {
    this.difficulty = difficulty;
  }

  public startSurvivalWave(waveNumber: number, enemyTeam: TeamColor): void {
    this.mode = 'survival';
    this.enemyTeam = enemyTeam;
    this.currentWave = waveNumber;
    this.waveActive = true;
    this.intermissionTimer = 0;
    this.spawnQueue = [];

    const totalCount = Math.min(18, 4 + waveNumber * 2);
    const riflemanRatio = Math.min(0.65, 0.25 + waveNumber * 0.08);
    for (let i = 0; i < totalCount; i++) {
      this.spawnQueue.push(Math.random() < riflemanRatio ? 'rifleman' : 'rusher');
    }
    this.spawnTimer = 0.4;
    this.callbacks.onWaveStart(this.currentWave);
  }

  public startTeamBattle(enemyTeam: TeamColor): void {
    this.mode = 'team_battle';
    this.enemyTeam = enemyTeam;
    this.currentWave = 1;
    this.waveActive = true;
    this.spawnQueue = [];
    this.teamBattleRespawns = [];

    for (let i = 0; i < 5; i++) {
      const type: EnemyType = i % 2 === 0 ? 'rifleman' : 'rusher';
      this.spawnEnemyInTeamZone(type);
    }
  }

  public startSearchDestroyRound(enemyTeam: TeamColor): void {
    this.reset();
    this.mode = 'search_destroy';
    this.enemyTeam = enemyTeam;
    this.currentWave = 1;
    this.waveActive = true;

    for (let i = 0; i < 5; i++) {
      const type: EnemyType = i % 2 === 0 ? 'rifleman' : 'rusher';
      this.spawnEnemyInTeamZone(type);
    }
  }

  public reset(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.rig.root);
    }
    this.enemies.length = 0;
    this.enemyMap.clear();
    this.currentWave = 0;
    this.spawnQueue = [];
    this.teamBattleRespawns = [];
    this.spawnTimer = 0;
    this.intermissionTimer = 0;
    this.waveActive = false;
  }

  public getStatus(): WaveStatus {
    let alive = 0;
    for (const e of this.enemies) {
      if (!e.dead) alive++;
    }
    return {
      wave: this.currentWave,
      aliveCount: alive,
      pendingSpawns: this.spawnQueue.length,
      intermissionRemaining: this.intermissionTimer,
    };
  }

  public getAliveTargets(): TargetInfo[] {
    const out: TargetInfo[] = [];
    for (const e of this.enemies) {
      if (!e.dead) out.push({ id: e.id, name: e.name, position: e.position });
    }
    return out;
  }

  public getHitMeshes(): THREE.Object3D[] {
    const list: THREE.Object3D[] = [];
    for (const e of this.enemies) {
      if (!e.dead) list.push(...e.rig.hitMeshes);
    }
    return list;
  }

  public setNvgActive(active: boolean): void {
    this.nvgActive = active;
    for (const e of this.enemies) {
      e.rig.irLaserMesh.visible = active && !e.dead;
    }
  }

  public applyDamage(
    enemyId: number,
    baseDamage: number,
    isHeadshot: boolean,
    hitPoint: THREE.Vector3
  ): EnemyHitResult | null {
    const enemy = this.enemyMap.get(enemyId);
    if (!enemy || enemy.dead) return null;

    const finalDamage = isHeadshot ? baseDamage * 2 : baseDamage;
    enemy.hp -= finalDamage;
    enemy.flashTimer = 0.12;
    enemy.staggerTimer = isHeadshot ? 0.24 : 0.14;
    enemy.rig.armorMat.emissive.setHex(0xff3b3b);
    enemy.rig.armorMat.emissiveIntensity = 1.9;

    const clampedHp = Math.max(0, Math.round(enemy.hp));
    if (enemy.hp <= 0) {
      enemy.dead = true;
      enemy.deathTimer = 0;
      enemy.fallTiltDir = Math.random() > 0.5 ? 1 : -1;
      enemy.rig.irLaserMesh.visible = false;
      enemy.rig.visorMat.emissiveIntensity = 0;
      enemy.rig.visorMat.color.setHex(0x1a0808);
      this.callbacks.onEnemyDown(enemy.position.clone(), enemy.type, enemy.name);

      if (this.mode === 'team_battle') {
        this.teamBattleRespawns.push(3.8);
      }

      return {
        killed: true,
        isHeadshot,
        damageApplied: finalDamage,
        remainingHp: 0,
        hitPoint,
        enemyPosition: enemy.position.clone(),
        enemyName: enemy.name,
      };
    }

    return {
      killed: false,
      isHeadshot,
      damageApplied: finalDamage,
      remainingHp: clampedHp,
      hitPoint,
      enemyPosition: enemy.position.clone(),
      enemyName: enemy.name,
    };
  }

  public applySplashDamage(center: THREE.Vector3, radius: number, maxDamage: number): number {
    let kills = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dist = e.position.distanceTo(center);
      if (dist <= radius) {
        const falloff = 1 - dist / radius;
        const dmg = Math.round(maxDamage * Math.max(0.2, falloff));
        const res = this.applyDamage(e.id, dmg, false, e.position.clone());
        if (res?.killed) kills++;
      }
    }
    return kills;
  }

  private spawnEnemyInTeamZone(type: EnemyType): void {
    const pool = this.teamSpawns[this.enemyTeam];
    if (pool.length === 0) {
      this.spawnEnemyFromAlley(type);
      return;
    }
    const base = pool[Math.floor(Math.random() * pool.length)];
    const pos = base.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.4, 0, (Math.random() - 0.5) * 1.8));
    this.createEnemyEntity(type, pos, null);
  }

  private spawnEnemyFromAlley(type: EnemyType): void {
    const alley = this.alleys[Math.floor(Math.random() * this.alleys.length)];
    alley.warningTimer = 2.6;
    const spawnOffset = new THREE.Vector3(
      (Math.random() - 0.5) * 1.4,
      0,
      (Math.random() - 0.5) * 1.4
    );
    const pos = alley.spawnPos.clone().add(spawnOffset);
    this.createEnemyEntity(type, pos, alley.exitPos.clone());
  }

  private createEnemyEntity(
    type: EnemyType,
    pos: THREE.Vector3,
    exitTarget: THREE.Vector3 | null
  ): void {
    const id = this.nextId++;
    const name = ENEMY_CALLSIGNS[(id - 1) % ENEMY_CALLSIGNS.length];
    const rig = SoldierModelFactory.createSoldier(id, this.enemyTeam, type);
    rig.irLaserMesh.visible = this.nvgActive;

    rig.root.position.copy(pos);
    this.scene.add(rig.root);

    const hpScale = this.mode === 'survival' ? 1 + (this.currentWave - 1) * 0.1 : 1;
    const baseHp = type === 'rifleman' ? 105 : 75;
    const maxHp = Math.round(baseHp * hpScale);

    const entity: EnemyEntity = {
      id,
      name,
      type,
      rig,
      position: pos,
      velocity: new THREE.Vector3(),
      hp: maxHp,
      maxHp,
      speed: type === 'rusher' ? 5.6 + Math.min(1.3, this.currentWave * 0.12) : 3.55,
      radius: 0.44,
      exitTarget,
      coverTarget: null,
      coverTimer: 2.5 + Math.random() * 2.5,
      strafeDir: Math.random() > 0.5 ? 1 : -1,
      strafeTimer: 1.2 + Math.random() * 1.5,
      burstRemaining: 0,
      burstCooldown: 0.9 + Math.random() * 0.9,
      shotIntervalTimer: 0,
      grenadeCooldown: 10 + Math.random() * 10,
      losTimer: (id % 4) * 0.03,
      lastCanSee: false,
      flashTimer: 0,
      staggerTimer: 0,
      dead: false,
      deathTimer: 0,
      fallTiltDir: 1,
    };

    this.enemies.push(entity);
    this.enemyMap.set(id, entity);
  }

  public update(dt: number, playerPos: THREE.Vector3 | null, allies: TargetInfo[]): void {
    // 1. Mode spawning logic
    if (this.mode === 'survival') {
      if (this.waveActive) {
        if (this.spawnQueue.length > 0) {
          this.spawnTimer -= dt;
          if (this.spawnTimer <= 0) {
            this.spawnEnemyFromAlley(this.spawnQueue.shift()!);
            this.spawnTimer = 0.65;
          }
        } else if (this.getStatus().aliveCount === 0) {
          this.waveActive = false;
          this.intermissionTimer = 4.5;
          this.callbacks.onWaveCleared(this.currentWave);
        }
      } else if (this.currentWave > 0) {
        this.intermissionTimer -= dt;
        if (this.intermissionTimer <= 0) {
          this.startSurvivalWave(this.currentWave + 1, this.enemyTeam);
        }
      }
    } else if (this.mode === 'team_battle') {
      for (let r = this.teamBattleRespawns.length - 1; r >= 0; r--) {
        this.teamBattleRespawns[r] -= dt;
        if (this.teamBattleRespawns[r] <= 0) {
          this.teamBattleRespawns.splice(r, 1);
          this.spawnEnemyInTeamZone(Math.random() < 0.55 ? 'rifleman' : 'rusher');
        }
      }
    }

    this.aiFrameCount++;
    const toTarget = this._toTarget;
    const desiredDir = this._desiredDir;
    const sepForce = this._sepForce;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];

      if (e.dead) {
        e.deathTimer += dt;
        e.rig.playDeathAnim(e.deathTimer, e.fallTiltDir);
        e.rig.root.position.y = e.position.y - Math.min(1, e.deathTimer / 0.38) * 0.14;
        if (e.deathTimer >= 1.15) {
          this.scene.remove(e.rig.root);
          this.enemyMap.delete(e.id);
          this.enemies.splice(i, 1);
        }
        continue;
      }

      if (e.flashTimer > 0) {
        e.flashTimer -= dt;
        e.rig.armorMat.emissive.setHex(e.flashTimer > 0 ? 0xff3b3b : 0x000000);
        e.rig.armorMat.emissiveIntensity = e.flashTimer > 0 ? 1.9 : 0;
      }
      if (e.staggerTimer > 0) {
        e.staggerTimer = Math.max(0, e.staggerTimer - dt);
      }

      // Select nearest alive hostile (player if alive, or nearest ally)
      let engagePos: THREE.Vector3 | null = playerPos;
      let engageAllyId: number | null = null;
      let bestDistSq = playerPos ? e.position.distanceToSquared(playerPos) : Infinity;

      for (const ally of allies) {
        const dSq = e.position.distanceToSquared(ally.position);
        if (dSq < bestDistSq * 0.88) {
          bestDistSq = dSq;
          engagePos = ally.position;
          engageAllyId = ally.id;
        }
      }

      if (!engagePos) {
        engagePos = this._fallbackEngage;
      }

      if (e.exitTarget) {
        toTarget.subVectors(e.exitTarget, e.position);
        toTarget.y = 0;
        if (toTarget.lengthSq() < 1.2) {
          e.exitTarget = null;
        }
      }

      // Tactical cover hopping
      e.coverTimer -= dt;
      if (!e.exitTarget && (e.coverTimer <= 0 || !e.coverTarget)) {
        e.coverTimer = 3.2 + Math.random() * 2.8;
        if (e.type === 'rifleman' || Math.random() < 0.65) {
          e.coverTarget = pickCoverPoint(
            e.position,
            engagePos,
            e.type === 'rifleman' ? 10 : 5,
            e.type === 'rifleman' ? 19 : 13,
            this.coverPoints.length > 0 ? this.coverPoints : undefined
          );
        } else {
          e.coverTarget = null;
        }
      }

      const navTarget =
        e.exitTarget ??
        (e.coverTarget && e.position.distanceTo(e.coverTarget) > 1.3 ? e.coverTarget : engagePos);
      toTarget.subVectors(navTarget, e.position);
      toTarget.y = 0;
      const navDist = toTarget.length();
      if (navDist > 0.001) toTarget.divideScalar(navDist);

      e.strafeTimer -= dt;
      if (e.strafeTimer <= 0) {
        e.strafeTimer = 1.4 + Math.random() * 1.8;
        e.strafeDir *= -1;
      }

      const distToEngage = e.position.distanceTo(engagePos);
      const right = this._rightVec.set(-toTarget.z, 0, toTarget.x);
      desiredDir.set(0, 0, 0);

      if (e.exitTarget) {
        desiredDir.copy(toTarget);
      } else if (e.coverTarget && e.position.distanceTo(e.coverTarget) > 1.3) {
        desiredDir.copy(toTarget).addScaledVector(right, e.strafeDir * 0.25);
      } else if (e.type === 'rusher' && distToEngage > 4.2) {
        desiredDir.copy(toTarget).addScaledVector(right, e.strafeDir * 0.4);
      } else {
        desiredDir.addScaledVector(right, e.strafeDir * 0.65);
      }

      desiredDir.addScaledVector(this.computeObstacleAvoidance(e.position, desiredDir), 1.45);

      sepForce.set(0, 0, 0);
      for (let j = 0; j < this.enemies.length; j++) {
        if (i === j || this.enemies[j].dead) continue;
        const other = this.enemies[j];
        const sx = e.position.x - other.position.x;
        const sz = e.position.z - other.position.z;
        const dSq = sx * sx + sz * sz;
        const minSep = 1.5;
        if (dSq > 0.0001 && dSq < minSep * minSep) {
          const d = Math.sqrt(dSq);
          const push = (minSep - d) / minSep;
          sepForce.x += (sx / d) * push;
          sepForce.z += (sz / d) * push;
        }
      }
      desiredDir.addScaledVector(sepForce, 1.6);

      if (desiredDir.lengthSq() > 0.001) desiredDir.normalize();

      const speedScale = e.staggerTimer > 0 ? 0.3 : 1.0;
      e.velocity.x = THREE.MathUtils.lerp(
        e.velocity.x,
        desiredDir.x * e.speed * speedScale,
        Math.min(1, dt * 8)
      );
      e.velocity.z = THREE.MathUtils.lerp(
        e.velocity.z,
        desiredDir.z * e.speed * speedScale,
        Math.min(1, dt * 8)
      );

      if (this.collision.meshCollider) {
        e.position.x += e.velocity.x * dt;
        e.position.z += e.velocity.z * dt;
        this.collision.meshCollider.resolveCylinderHorizontal(
          e.position,
          e.velocity,
          e.radius,
          1.75,
          0.44
        );
      } else {
        e.position.x += e.velocity.x * dt;
        this.resolveEnemyAxis(e, 'x', e.velocity.x * dt);
        e.position.z += e.velocity.z * dt;
        this.resolveEnemyAxis(e, 'z', e.velocity.z * dt);
      }
      e.position.y = this.sampleGroundY(e.position.x, e.position.z, e.position.y + 0.45);
      e.rig.root.position.copy(e.position);

      const targetYaw = Math.atan2(engagePos.x - e.position.x, engagePos.z - e.position.z);
      e.rig.root.rotation.y = lerpAngle(e.rig.root.rotation.y, targetYaw, Math.min(1, dt * 9));

      const horizSpeed = Math.hypot(e.velocity.x, e.velocity.z);
      const strafeDot = (e.velocity.x * right.x + e.velocity.z * right.z) / Math.max(1, e.speed);
      const isAiming = !e.exitTarget && (e.burstRemaining > 0 || distToEngage < 24);
      e.rig.setAnimState(dt, horizSpeed, strafeDot, isAiming, e.staggerTimer / 0.24);

      if (!e.exitTarget && e.staggerTimer <= 0 && (playerPos !== null || engageAllyId !== null)) {
        const distantIdle = playerPos !== null && bestDistSq > 784 && e.burstRemaining === 0;
        if (!distantIdle || (i + this.aiFrameCount) % 2 === 0) {
          this.updateEnemyCombat(e, distantIdle ? dt * 2 : dt, engagePos, engageAllyId);
        }
      }
    }
  }

  private updateEnemyCombat(
    e: EnemyEntity,
    dt: number,
    targetPos: THREE.Vector3,
    targetAllyId: number | null
  ): void {
    const dist = e.position.distanceTo(targetPos);
    const maxEngageRange = e.type === 'rifleman' ? 32 : 18;

    // Rare grenade throw (Frag or Smoke) at mid-range
    e.grenadeCooldown -= dt;
    if (e.grenadeCooldown <= 0 && dist > 9 && dist < 21) {
      e.grenadeCooldown = 15 + Math.random() * 12;
      if (Math.random() < 0.35) {
        const origin = new THREE.Vector3(e.position.x, e.position.y + 1.5, e.position.z);
        const dir = new THREE.Vector3(
          targetPos.x - e.position.x,
          2.2,
          targetPos.z - e.position.z
        ).normalize();
        const kind: ThrowableKind = Math.random() < 0.72 ? 'frag' : 'smoke';
        this.callbacks.onEnemyThrow(kind, origin, dir, this.enemyTeam);
      }
    }

    if (dist > maxEngageRange) return;

    e.losTimer -= dt;
    if (e.losTimer <= 0) {
      e.losTimer = 0.12 + Math.random() * 0.04;
      e.lastCanSee = hasTacticalLineOfSight(
        this.losRaycaster,
        e.position,
        targetPos,
        this.arenaShootables,
        this.callbacks.isSmokeBlocked
      );
    }
    const canSee = e.lastCanSee;

    if (e.burstRemaining > 0) {
      e.shotIntervalTimer -= dt;
      if (e.shotIntervalTimer <= 0) {
        e.burstRemaining--;
        e.shotIntervalTimer = e.type === 'rifleman' ? 0.13 : 0.11;

        if (canSee) {
          e.rig.muzzlePoint.updateWorldMatrix(true, false);
          const muzzleWorld = e.rig.muzzlePoint.getWorldPosition(new THREE.Vector3());

          const spreadMult = this.difficulty === 'easy' ? 1.35 : this.difficulty === 'hard' ? 0.72 : 1.0;
          const dmgMult = this.difficulty === 'easy' ? 0.65 : this.difficulty === 'hard' ? 1.35 : 1.0;
          const spread = (e.type === 'rifleman' ? 0.085 : 0.12) * spreadMult;
          const aimCenter = new THREE.Vector3(targetPos.x, targetPos.y + 1.25, targetPos.z);
          const aimDir = new THREE.Vector3().subVectors(aimCenter, muzzleWorld).normalize();
          aimDir.x += (Math.random() - 0.5) * spread;
          aimDir.y += (Math.random() - 0.5) * spread * 0.7;
          aimDir.z += (Math.random() - 0.5) * spread;
          aimDir.normalize();

          this.losRaycaster.set(muzzleWorld, aimDir);
          this.losRaycaster.far = 45;
          const envHits = this.losRaycaster.intersectObjects(this.arenaShootables, false);
          const envDist = envHits.length > 0 ? envHits[0].distance : 45;

          const targetEyeDist = muzzleWorld.distanceTo(aimCenter);
          const closestPt = new THREE.Vector3();
          this.losRaycaster.ray.closestPointToPoint(aimCenter, closestPt);
          const hitRadius = closestPt.distanceTo(aimCenter);

          const hitTarget = targetEyeDist < envDist && hitRadius < 0.62;
          const endPoint = hitTarget
            ? closestPt
            : muzzleWorld.clone().addScaledVector(aimDir, envDist);
          const dmg = Math.max(2, Math.round((e.type === 'rifleman' ? 7 : 5) * dmgMult));

          this.callbacks.onEnemyShoot(
            muzzleWorld,
            endPoint,
            e.position,
            e.name,
            hitTarget && targetAllyId === null,
            hitTarget ? targetAllyId : null,
            dmg
          );
        }
      }
      return;
    }

    e.burstCooldown -= dt;
    if (e.burstCooldown <= 0) {
      if (canSee) {
        const cdScale = this.difficulty === 'easy' ? 1.35 : this.difficulty === 'hard' ? 0.78 : 1.0;
        e.burstRemaining = e.type === 'rifleman' ? 3 : 2;
        e.shotIntervalTimer = 0.05;
        e.burstCooldown = ((e.type === 'rifleman' ? 1.55 : 1.2) + Math.random() * 0.85) * cdScale;
      } else {
        e.burstCooldown = 0.35;
      }
    }
  }

  private computeObstacleAvoidance(pos: THREE.Vector3, forward: THREE.Vector3): THREE.Vector3 {
    const steer = new THREE.Vector3();
    if (forward.lengthSq() < 0.001) return steer;

    const probeDist = 2.0;
    const meshCol = this.collision.meshCollider;
    for (const ang of [0, 0.65, -0.65]) {
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const fx = forward.x * cos - forward.z * sin;
      const fz = forward.x * sin + forward.z * cos;

      if (meshCol) {
        const hit = meshCol.probeHorizontal(pos.x, pos.y + 0.95, pos.z, fx, fz, probeDist);
        if (hit) {
          steer.x += hit.nx;
          steer.z += hit.nz;
        }
        continue;
      }

      const px = pos.x + fx * probeDist;
      const pz = pos.z + fz * probeDist;

      for (const box of this.collision.boxes) {
        if (box.maxY <= pos.y + 0.45 || box.minY >= pos.y + 1.75) continue;
        if (px > box.minX - 0.5 && px < box.maxX + 0.5 && pz > box.minZ - 0.5 && pz < box.maxZ + 0.5) {
          const cx = (box.minX + box.maxX) * 0.5;
          const cz = (box.minZ + box.maxZ) * 0.5;
          const awayX = pos.x - cx;
          const awayZ = pos.z - cz;
          const len = Math.hypot(awayX, awayZ) || 1;
          steer.x += awayX / len;
          steer.z += awayZ / len;
        }
      }
    }
    return steer;
  }

  private resolveEnemyAxis(e: EnemyEntity, axis: 'x' | 'z', delta: number): void {
    const r = e.radius;
    const stepCutoff = e.position.y + 0.4;
    const headY = e.position.y + 1.75;

    for (const box of this.collision.boxes) {
      if (box.maxY <= stepCutoff || box.minY >= headY) continue;
      if (axis === 'x') {
        if (e.position.z + r <= box.minZ || e.position.z - r >= box.maxZ) continue;
        if (e.position.x + r > box.minX && e.position.x - r < box.maxX) {
          e.position.x =
            delta > 0 || (delta === 0 && e.position.x < (box.minX + box.maxX) * 0.5)
              ? box.minX - r - 0.002
              : box.maxX + r + 0.002;
          e.velocity.x = 0;
        }
      } else {
        if (e.position.x + r <= box.minX || e.position.x - r >= box.maxX) continue;
        if (e.position.z + r > box.minZ && e.position.z - r < box.maxZ) {
          e.position.z =
            delta > 0 || (delta === 0 && e.position.z < (box.minZ + box.maxZ) * 0.5)
              ? box.minZ - r - 0.002
              : box.maxZ + r + 0.002;
          e.velocity.z = 0;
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
