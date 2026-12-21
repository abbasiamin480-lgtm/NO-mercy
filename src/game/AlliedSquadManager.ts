import * as THREE from 'three';
import { ArenaCollisionWorld, sampleArenaFloorY } from './CollisionTypes';
import { TargetInfo } from './EnemyManager';
import { GameMode } from './Loadouts';
import { SoldierModelFactory, SoldierRig, TeamColor } from './SoldierModel';
import { hasTacticalLineOfSight, pickCoverPoint, pickSafeSpawnPoint } from './TacticalCover';
import { ThrowableKind } from './ThrowableManager';

export interface AllyNameplateInfo {
  id: number;
  name: string;
  hp: number;
  maxHp: number;
  team: TeamColor;
  worldHeadPos: THREE.Vector3;
}

interface AllyEntity {
  id: number;
  name: string;
  rig: SoldierRig;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  homeOffset: THREE.Vector3;
  coverTarget: THREE.Vector3 | null;
  coverTimer: number;
  hp: number;
  maxHp: number;
  radius: number;
  strafeDir: number;
  strafeTimer: number;
  burstRemaining: number;
  burstCooldown: number;
  shotIntervalTimer: number;
  grenadeCooldown: number;
  losTimer: number;
  lastCanSee: boolean;
  staggerTimer: number;
  dead: boolean;
  deathTimer: number;
  fallTiltDir: number;
}

const ALLY_CALLSIGNS = ['K. VANCE', 'R. MERCER', 'D. KOWALSKI', 'T. SATO'];

export interface AlliedSquadCallbacks {
  onAllyShoot: (
    muzzlePos: THREE.Vector3,
    targetPos: THREE.Vector3,
    allyName: string,
    hitEnemyId: number | null,
    isHeadshot: boolean,
    damage: number
  ) => void;
  onAllyThrow: (
    kind: ThrowableKind,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    team: TeamColor
  ) => void;
  onAllyDown: (allyName: string) => void;
  isSmokeBlocked: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
}

export class AlliedSquadManager {
  private readonly scene: THREE.Scene;
  private collision: ArenaCollisionWorld;
  private arenaShootables: THREE.Object3D[];
  private coverPoints: THREE.Vector3[] = [];
  private teamSpawns: { red: THREE.Vector3[]; green: THREE.Vector3[] } = { red: [], green: [] };
  private readonly callbacks: AlliedSquadCallbacks;

  private readonly allies: AllyEntity[] = [];
  private readonly allyMap = new Map<number, AllyEntity>();
  private readonly losRaycaster = new THREE.Raycaster();
  private nvgActive = false;
  private allyTeam: TeamColor = 'green';
  private mode: GameMode = 'survival';
  private targetCount = 2;
  private teamBattleRespawns: number[] = [];
  private nextId = 1001;

  constructor(
    scene: THREE.Scene,
    collision: ArenaCollisionWorld,
    arenaShootables: THREE.Object3D[],
    callbacks: AlliedSquadCallbacks
  ) {
    this.scene = scene;
    this.collision = collision;
    this.arenaShootables = arenaShootables;
    this.callbacks = callbacks;
  }

  public setMapData(
    collision: ArenaCollisionWorld,
    arenaShootables: THREE.Object3D[],
    coverPoints: THREE.Vector3[],
    teamSpawns: { red: THREE.Vector3[]; green: THREE.Vector3[] }
  ): void {
    this.collision = collision;
    this.arenaShootables = arenaShootables;
    this.coverPoints = coverPoints;
    this.teamSpawns = teamSpawns;
  }

  public spawnSquad(count: number, allyTeam: TeamColor, mode: GameMode): void {
    this.reset();
    this.allyTeam = allyTeam;
    this.mode = mode;
    this.targetCount = count;

    const offsets = [
      new THREE.Vector3(-5.2, 0, -3.5),
      new THREE.Vector3(5.2, 0, -3.5),
      new THREE.Vector3(-10.5, 0, -5.5),
      new THREE.Vector3(10.5, 0, -5.5),
    ];

    const spawnPool = this.teamSpawns[allyTeam];
    for (let i = 0; i < count; i++) {
      const off = offsets[i % offsets.length];
      const basePos =
        spawnPool.length > 0
          ? spawnPool[i % spawnPool.length].clone().add(new THREE.Vector3((i - 1.5) * 1.4, 0, 0))
          : new THREE.Vector3(off.x, 0, 17.5 + (i >= 2 ? 2.0 : 0));
      this.createAlly(ALLY_CALLSIGNS[i % ALLY_CALLSIGNS.length], off, basePos);
    }
  }

  public reinforceBetweenWaves(playerPos: THREE.Vector3): void {
    if (this.targetCount === 0) return;

    for (const a of this.allies) {
      if (!a.dead) a.hp = Math.min(a.maxHp, a.hp + 45);
    }
    const aliveCount = this.allies.filter((a) => !a.dead).length;
    for (let k = aliveCount; k < this.targetCount; k++) {
      const side = k % 2 === 0 ? -5.2 : 5.2;
      const offset = new THREE.Vector3(side, 0, -3.5);
      const name = ALLY_CALLSIGNS[k % ALLY_CALLSIGNS.length];
      const spawnNear = new THREE.Vector3(
        THREE.MathUtils.clamp(playerPos.x + side, -22, 22),
        0,
        THREE.MathUtils.clamp(playerPos.z + 2, -22, 22)
      );
      this.createAlly(name, offset, spawnNear);
    }
  }

  private createAlly(name: string, homeOffset: THREE.Vector3, pos: THREE.Vector3): void {
    const id = this.nextId++;
    const rig = SoldierModelFactory.createSoldier(id, this.allyTeam, 'ally');
    rig.irLaserMesh.visible = this.nvgActive;

    rig.root.position.copy(pos);
    this.scene.add(rig.root);

    const entity: AllyEntity = {
      id,
      name,
      rig,
      position: pos,
      velocity: new THREE.Vector3(),
      homeOffset,
      coverTarget: null,
      coverTimer: 2 + Math.random() * 2.5,
      hp: 130,
      maxHp: 130,
      radius: 0.44,
      strafeDir: Math.random() > 0.5 ? 1 : -1,
      strafeTimer: 1.5 + Math.random() * 1.5,
      burstRemaining: 0,
      burstCooldown: 0.8 + Math.random() * 0.8,
      shotIntervalTimer: 0,
      grenadeCooldown: 12 + Math.random() * 12,
      losTimer: (id % 4) * 0.03,
      lastCanSee: false,
      staggerTimer: 0,
      dead: false,
      deathTimer: 0,
      fallTiltDir: 1,
    };

    this.allies.push(entity);
    this.allyMap.set(id, entity);
  }

  public reset(): void {
    for (const a of this.allies) {
      this.scene.remove(a.rig.root);
    }
    this.allies.length = 0;
    this.allyMap.clear();
    this.teamBattleRespawns = [];
  }

  public setNvgActive(active: boolean): void {
    this.nvgActive = active;
    for (const a of this.allies) {
      a.rig.irLaserMesh.visible = active && !a.dead;
    }
  }

  public getAliveCount(): number {
    let count = 0;
    for (const a of this.allies) {
      if (!a.dead) count++;
    }
    return count;
  }

  public getAliveTargets(): TargetInfo[] {
    const list: TargetInfo[] = [];
    for (const a of this.allies) {
      if (!a.dead) list.push({ id: a.id, name: a.name, position: a.position });
    }
    return list;
  }

  public getSpectateTargets(): { id: number; name: string; position: THREE.Vector3; yaw: number }[] {
    const list: { id: number; name: string; position: THREE.Vector3; yaw: number }[] = [];
    for (const a of this.allies) {
      if (!a.dead) {
        list.push({ id: a.id, name: a.name, position: a.position, yaw: a.rig.root.rotation.y });
      }
    }
    return list;
  }

  public getNameplates(): AllyNameplateInfo[] {
    const list: AllyNameplateInfo[] = [];
    for (const a of this.allies) {
      if (!a.dead) {
        list.push({
          id: a.id,
          name: a.name,
          hp: a.hp,
          maxHp: a.maxHp,
          team: this.allyTeam,
          worldHeadPos: new THREE.Vector3(a.position.x, a.position.y + 2.02, a.position.z),
        });
      }
    }
    return list;
  }

  public applyDamage(allyId: number, damage: number): void {
    const ally = this.allyMap.get(allyId);
    if (!ally || ally.dead) return;

    ally.hp = Math.max(0, ally.hp - damage);
    ally.staggerTimer = 0.14;
    if (ally.hp <= 0) {
      ally.dead = true;
      ally.deathTimer = 0;
      ally.fallTiltDir = Math.random() > 0.5 ? 1 : -1;
      ally.rig.irLaserMesh.visible = false;
      ally.rig.visorMat.emissiveIntensity = 0;
      this.callbacks.onAllyDown(ally.name);
      if (this.mode === 'team_battle') {
        this.teamBattleRespawns.push(4.0);
      }
    }
  }

  public applySplashDamage(center: THREE.Vector3, radius: number, maxDamage: number): void {
    for (const a of this.allies) {
      if (a.dead) continue;
      const dist = a.position.distanceTo(center);
      if (dist <= radius) {
        const falloff = 1 - dist / radius;
        this.applyDamage(a.id, Math.round(maxDamage * Math.max(0.2, falloff)));
      }
    }
  }

  public update(dt: number, playerPos: THREE.Vector3 | null, enemies: TargetInfo[]): void {
    // Respawn allied bots in Team Battle
    if (this.mode === 'team_battle') {
      for (let r = this.teamBattleRespawns.length - 1; r >= 0; r--) {
        this.teamBattleRespawns[r] -= dt;
        if (this.teamBattleRespawns[r] <= 0) {
          this.teamBattleRespawns.splice(r, 1);
          const spawnPool = this.teamSpawns[this.allyTeam];
          const spawnPos = pickSafeSpawnPoint(
            enemies.map((e) => e.position),
            spawnPool.length > 0 ? spawnPool : undefined
          );
          const idx = Math.floor(Math.random() * ALLY_CALLSIGNS.length);
          this.createAlly(
            ALLY_CALLSIGNS[idx],
            new THREE.Vector3((Math.random() - 0.5) * 10, 0, -4),
            spawnPos
          );
        }
      }
    }

    const anchorTarget = new THREE.Vector3();
    const toTarget = new THREE.Vector3();
    const desiredDir = new THREE.Vector3();

    for (let i = this.allies.length - 1; i >= 0; i--) {
      const a = this.allies[i];

      if (a.dead) {
        a.deathTimer += dt;
        a.rig.playDeathAnim(a.deathTimer, a.fallTiltDir);
        a.rig.root.position.y = a.position.y - Math.min(1, a.deathTimer / 0.38) * 0.14;
        if (a.deathTimer >= 1.4) {
          this.scene.remove(a.rig.root);
          this.allyMap.delete(a.id);
          this.allies.splice(i, 1);
        }
        continue;
      }

      if (a.staggerTimer > 0) {
        a.staggerTimer = Math.max(0, a.staggerTimer - dt);
      }

      let nearestEnemy: TargetInfo | null = null;
      let nearestDistSq = Infinity;
      for (const e of enemies) {
        const dSq = a.position.distanceToSquared(e.position);
        if (dSq < nearestDistSq) {
          nearestDistSq = dSq;
          nearestEnemy = e;
        }
      }

      a.strafeTimer -= dt;
      if (a.strafeTimer <= 0) {
        a.strafeTimer = 1.6 + Math.random() * 1.6;
        a.strafeDir *= -1;
      }

      // Tactical cover navigation
      a.coverTimer -= dt;
      if (a.coverTimer <= 0 || !a.coverTarget) {
        a.coverTimer = 3.6 + Math.random() * 2.8;
        if (nearestEnemy) {
          a.coverTarget = pickCoverPoint(
            a.position,
            nearestEnemy.position,
            9,
            18,
            this.coverPoints.length > 0 ? this.coverPoints : undefined
          );
        } else if (playerPos) {
          a.coverTarget = new THREE.Vector3(
            THREE.MathUtils.clamp(playerPos.x + a.homeOffset.x, -22, 22),
            0,
            THREE.MathUtils.clamp(playerPos.z + a.homeOffset.z, -22, 22)
          );
        }
      }

      anchorTarget.copy(
        a.coverTarget ??
          (playerPos
            ? new THREE.Vector3(
                THREE.MathUtils.clamp(playerPos.x + a.homeOffset.x, -22, 22),
                0,
                THREE.MathUtils.clamp(playerPos.z + a.homeOffset.z, -22, 22)
              )
            : a.position)
      );

      toTarget.subVectors(anchorTarget, a.position);
      toTarget.y = 0;
      const distToAnchor = toTarget.length();
      desiredDir.set(0, 0, 0);

      if (distToAnchor > 1.8) {
        desiredDir.copy(toTarget.divideScalar(distToAnchor));
      } else if (nearestEnemy) {
        const enemyDir = new THREE.Vector3().subVectors(nearestEnemy.position, a.position);
        enemyDir.y = 0;
        const ed = enemyDir.length();
        if (ed > 0.01) enemyDir.divideScalar(ed);
        const right = new THREE.Vector3(-enemyDir.z, 0, enemyDir.x);
        desiredDir.addScaledVector(right, a.strafeDir * 0.55);
      }

      if (playerPos) {
        const awayP = new THREE.Vector3().subVectors(a.position, playerPos);
        awayP.y = 0;
        const dp = awayP.length();
        if (dp > 0.01 && dp < 2.1) {
          desiredDir.addScaledVector(awayP.divideScalar(dp), 1.6);
        }
      }
      for (let j = 0; j < this.allies.length; j++) {
        if (i === j || this.allies[j].dead) continue;
        const awayA = new THREE.Vector3().subVectors(a.position, this.allies[j].position);
        awayA.y = 0;
        const da = awayA.length();
        if (da > 0.01 && da < 2.0) {
          desiredDir.addScaledVector(awayA.divideScalar(da), 1.5);
        }
      }

      desiredDir.addScaledVector(this.computeAvoidance(a.position, desiredDir), 1.4);
      if (desiredDir.lengthSq() > 0.001) desiredDir.normalize();

      const moveSpeed = 4.6;
      a.velocity.x = THREE.MathUtils.lerp(a.velocity.x, desiredDir.x * moveSpeed, Math.min(1, dt * 7));
      a.velocity.z = THREE.MathUtils.lerp(a.velocity.z, desiredDir.z * moveSpeed, Math.min(1, dt * 7));

      if (this.collision.meshCollider) {
        a.position.x += a.velocity.x * dt;
        a.position.z += a.velocity.z * dt;
        this.collision.meshCollider.resolveCylinderHorizontal(
          a.position,
          a.velocity,
          a.radius,
          1.75,
          0.44
        );
      } else {
        a.position.x += a.velocity.x * dt;
        this.resolveAxis(a, 'x', a.velocity.x * dt);
        a.position.z += a.velocity.z * dt;
        this.resolveAxis(a, 'z', a.velocity.z * dt);
      }
      a.position.y = this.sampleGroundY(a.position.x, a.position.z, a.position.y + 0.45);
      a.rig.root.position.copy(a.position);

      const lookPos = nearestEnemy ? nearestEnemy.position : anchorTarget;
      const targetYaw = Math.atan2(lookPos.x - a.position.x, lookPos.z - a.position.z);
      a.rig.root.rotation.y = lerpAngle(a.rig.root.rotation.y, targetYaw, Math.min(1, dt * 9));

      const horizSpeed = Math.hypot(a.velocity.x, a.velocity.z);
      a.rig.setAnimState(dt, horizSpeed, 0, nearestEnemy !== null, a.staggerTimer / 0.14);

      if (nearestEnemy) {
        this.updateCombat(a, dt, nearestEnemy);
      }
    }
  }

  private updateCombat(a: AllyEntity, dt: number, target: TargetInfo): void {
    const dist = a.position.distanceTo(target.position);

    a.grenadeCooldown -= dt;
    if (a.grenadeCooldown <= 0 && dist > 10 && dist < 21) {
      a.grenadeCooldown = 18 + Math.random() * 14;
      if (Math.random() < 0.28) {
        const origin = new THREE.Vector3(a.position.x, a.position.y + 1.5, a.position.z);
        const dir = new THREE.Vector3(
          target.position.x - a.position.x,
          2.2,
          target.position.z - a.position.z
        ).normalize();
        this.callbacks.onAllyThrow(Math.random() < 0.75 ? 'frag' : 'smoke', origin, dir, this.allyTeam);
      }
    }

    if (dist > 34) return;

    a.losTimer -= dt;
    if (a.losTimer <= 0) {
      a.losTimer = 0.12 + Math.random() * 0.04;
      a.lastCanSee = hasTacticalLineOfSight(
        this.losRaycaster,
        a.position,
        target.position,
        this.arenaShootables,
        this.callbacks.isSmokeBlocked
      );
    }
    const canSee = a.lastCanSee;

    if (a.burstRemaining > 0) {
      a.shotIntervalTimer -= dt;
      if (a.shotIntervalTimer <= 0) {
        a.burstRemaining--;
        a.shotIntervalTimer = 0.14;

        if (canSee) {
          a.rig.muzzlePoint.updateWorldMatrix(true, false);
          const muzzle = a.rig.muzzlePoint.getWorldPosition(new THREE.Vector3());
          const aimCenter = new THREE.Vector3(target.position.x, target.position.y + 1.25, target.position.z);
          const dir = new THREE.Vector3().subVectors(aimCenter, muzzle).normalize();
          dir.x += (Math.random() - 0.5) * 0.06;
          dir.y += (Math.random() - 0.5) * 0.05;
          dir.z += (Math.random() - 0.5) * 0.06;
          dir.normalize();

          const hit = Math.random() < 0.62;
          const isHeadshot = hit && Math.random() < 0.18;
          const endPos = hit ? aimCenter : muzzle.clone().addScaledVector(dir, dist);
          this.callbacks.onAllyShoot(muzzle, endPos, a.name, hit ? target.id : null, isHeadshot, 14);
        }
      }
      return;
    }

    a.burstCooldown -= dt;
    if (a.burstCooldown <= 0) {
      if (canSee) {
        a.burstRemaining = 3;
        a.shotIntervalTimer = 0.05;
        a.burstCooldown = 1.45 + Math.random() * 0.9;
      } else {
        a.burstCooldown = 0.4;
      }
    }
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
        const hit = this.collision.meshCollider.probeHorizontal(pos.x, pos.y + 0.95, pos.z, fx, fz, 1.9);
        if (hit) {
          steer.x += hit.nx;
          steer.z += hit.nz;
        }
      }
      return steer;
    }
    const px = pos.x + forward.x * 1.9;
    const pz = pos.z + forward.z * 1.9;

    for (const box of this.collision.boxes) {
      if (box.maxY <= pos.y + 0.45 || box.minY >= pos.y + 1.75) continue;
      if (px > box.minX - 0.45 && px < box.maxX + 0.45 && pz > box.minZ - 0.45 && pz < box.maxZ + 0.45) {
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

  private resolveAxis(a: AllyEntity, axis: 'x' | 'z', delta: number): void {
    const r = a.radius;
    const stepCutoff = a.position.y + 0.4;
    const headY = a.position.y + 1.75;

    for (const box of this.collision.boxes) {
      if (box.maxY <= stepCutoff || box.minY >= headY) continue;
      if (axis === 'x') {
        if (a.position.z + r <= box.minZ || a.position.z - r >= box.maxZ) continue;
        if (a.position.x + r > box.minX && a.position.x - r < box.maxX) {
          a.position.x =
            delta > 0 || (delta === 0 && a.position.x < (box.minX + box.maxX) * 0.5)
              ? box.minX - r - 0.002
              : box.maxX + r + 0.002;
          a.velocity.x = 0;
        }
      } else {
        if (a.position.x + r <= box.minX || a.position.x - r >= box.maxX) continue;
        if (a.position.z + r > box.minZ && a.position.z - r < box.maxZ) {
          a.position.z =
            delta > 0 || (delta === 0 && a.position.z < (box.minZ + box.maxZ) * 0.5)
              ? box.minZ - r - 0.002
              : box.maxZ + r + 0.002;
          a.velocity.z = 0;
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
