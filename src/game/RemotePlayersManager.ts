import * as THREE from 'three';
import { AllyNameplateInfo } from './AlliedSquadManager';
import { RemotePlayerSnapshot } from './NetworkManager';
import { SoldierModelFactory, SoldierRig, TeamColor } from './SoldierModel';

interface RemoteUnit {
  id: number;
  name: string;
  team: TeamColor;
  rig: SoldierRig;
  position: THREE.Vector3;
  headPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  yaw: number;
  targetYaw: number;
  hp: number;
  alive: boolean;
  crouching: boolean;
  sprinting: boolean;
  flashTimer: number;
  deathTimer: number;
  fallTiltDir: number;
}

export class RemotePlayersManager {
  private readonly scene: THREE.Scene;
  private readonly units = new Map<number, RemoteUnit>();
  private nvgActive = false;

  private readonly hitMeshesScratch: THREE.Object3D[] = [];
  private readonly enemyPositionsScratch: THREE.Vector3[] = [];
  private readonly allyPositionsScratch: THREE.Vector3[] = [];
  private readonly allyPlatesScratch: AllyNameplateInfo[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public clear(): void {
    for (const u of this.units.values()) {
      this.scene.remove(u.rig.root);
    }
    this.units.clear();
  }

  public setNvgActive(active: boolean): void {
    this.nvgActive = active;
    for (const u of this.units.values()) {
      u.rig.irLaserMesh.visible = active && u.alive;
    }
  }

  public applySnapshots(
    snapshots: RemotePlayerSnapshot[],
    localPlayerId: number | null
  ): void {
    const seen = new Set<number>();

    for (let i = 0; i < snapshots.length; i++) {
      const snap = snapshots[i];
      if (snap.id === localPlayerId) continue;
      seen.add(snap.id);

      let unit = this.units.get(snap.id);
      if (!unit || unit.team !== snap.team) {
        if (unit) {
          this.scene.remove(unit.rig.root);
        }
        const rig = SoldierModelFactory.createSoldier(10000 + snap.id, snap.team, 'rifleman');
        for (let m = 0; m < rig.hitMeshes.length; m++) {
          rig.hitMeshes[m].userData.remotePlayerId = snap.id;
        }
        rig.irLaserMesh.visible = this.nvgActive && snap.alive;
        rig.root.position.set(snap.x, snap.y, snap.z);
        rig.root.rotation.y = snap.yaw + Math.PI;
        this.scene.add(rig.root);

        unit = {
          id: snap.id,
          name: snap.name,
          team: snap.team,
          rig,
          position: new THREE.Vector3(snap.x, snap.y, snap.z),
          headPos: new THREE.Vector3(snap.x, snap.y + 2.05, snap.z),
          targetPos: new THREE.Vector3(snap.x, snap.y, snap.z),
          yaw: snap.yaw,
          targetYaw: snap.yaw,
          hp: snap.hp,
          alive: snap.alive,
          crouching: snap.crouching,
          sprinting: snap.sprinting,
          flashTimer: 0,
          deathTimer: 0,
          fallTiltDir: Math.random() > 0.5 ? 1 : -1,
        };
        this.units.set(snap.id, unit);
      } else {
        unit.name = snap.name;
        unit.targetPos.set(snap.x, snap.y, snap.z);
        unit.targetYaw = snap.yaw;
        if (snap.hp < unit.hp) {
          unit.flashTimer = 0.12;
          unit.rig.armorMat.emissive.setHex(0xff3b3b);
          unit.rig.armorMat.emissiveIntensity = 1.9;
        }
        unit.hp = snap.hp;
        unit.crouching = snap.crouching;
        unit.sprinting = snap.sprinting;

        if (!unit.alive && snap.alive) {
          // Respawned remotely
          unit.position.set(snap.x, snap.y, snap.z);
          unit.deathTimer = 0;
          unit.rig.root.rotation.set(0, snap.yaw + Math.PI, 0);
          unit.rig.root.position.copy(unit.position);
          unit.rig.root.visible = true;
          for (let m = 0; m < unit.rig.hitMeshes.length; m++) {
            unit.rig.hitMeshes[m].visible = true;
          }
        }
        unit.alive = snap.alive;
        unit.rig.irLaserMesh.visible = this.nvgActive && unit.alive;
      }
    }

    // Remove disconnected remote peers
    for (const [id, unit] of this.units.entries()) {
      if (!seen.has(id)) {
        this.scene.remove(unit.rig.root);
        this.units.delete(id);
      }
    }
  }

  public update(dt: number): void {
    const posBlend = Math.min(1, dt * 15);
    for (const u of this.units.values()) {
      if (!u.alive) {
        u.deathTimer += dt;
        u.rig.playDeathAnim(u.deathTimer, u.fallTiltDir);
        u.rig.root.visible = u.deathTimer < 3.2;
        for (let m = 0; m < u.rig.hitMeshes.length; m++) {
          u.rig.hitMeshes[m].visible = false;
        }
        continue;
      }

      const prevX = u.position.x;
      const prevZ = u.position.z;
      u.position.lerp(u.targetPos, posBlend);
      const speed = Math.hypot(u.position.x - prevX, u.position.z - prevZ) / Math.max(0.001, dt);

      if (u.flashTimer > 0) {
        u.flashTimer -= dt;
        u.rig.armorMat.emissive.setHex(u.flashTimer > 0 ? 0xff3b3b : 0x000000);
        u.rig.armorMat.emissiveIntensity = u.flashTimer > 0 ? 1.9 : 0;
      }

      let yawDiff = u.targetYaw - u.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      u.yaw += yawDiff * Math.min(1, dt * 16);

      u.rig.root.position.copy(u.position);
      u.rig.root.position.y = u.position.y - (u.crouching ? 0.25 : 0);
      u.headPos.set(u.position.x, u.position.y + (u.crouching ? 1.55 : 2.05), u.position.z);
      u.rig.root.rotation.set(0, u.yaw + Math.PI, 0);
      u.rig.setAnimState(dt, speed, 0, true, 0);
    }
  }

  public triggerHitFlash(remotePlayerId: number): { name: string; hp: number } | null {
    const u = this.units.get(remotePlayerId);
    if (!u || !u.alive) return null;
    u.flashTimer = 0.12;
    u.rig.armorMat.emissive.setHex(0xff3b3b);
    u.rig.armorMat.emissiveIntensity = 1.9;
    return { name: u.name, hp: u.hp };
  }

  public getHitMeshes(localTeam: TeamColor): THREE.Object3D[] {
    this.hitMeshesScratch.length = 0;
    for (const u of this.units.values()) {
      if (u.alive && u.team !== localTeam) {
        for (let i = 0; i < u.rig.hitMeshes.length; i++) {
          this.hitMeshesScratch.push(u.rig.hitMeshes[i]);
        }
      }
    }
    return this.hitMeshesScratch;
  }

  public getEnemyPositions(localTeam: TeamColor): THREE.Vector3[] {
    this.enemyPositionsScratch.length = 0;
    for (const u of this.units.values()) {
      if (u.alive && u.team !== localTeam) {
        this.enemyPositionsScratch.push(u.position);
      }
    }
    return this.enemyPositionsScratch;
  }

  public getAllyPositions(localTeam: TeamColor): THREE.Vector3[] {
    this.allyPositionsScratch.length = 0;
    for (const u of this.units.values()) {
      if (u.alive && u.team === localTeam) {
        this.allyPositionsScratch.push(u.position);
      }
    }
    return this.allyPositionsScratch;
  }

  public getAllyNameplates(localTeam: TeamColor): AllyNameplateInfo[] {
    this.allyPlatesScratch.length = 0;
    for (const u of this.units.values()) {
      if (u.alive && u.team === localTeam) {
        this.allyPlatesScratch.push({
          id: 10000 + u.id,
          name: u.name,
          hp: u.hp,
          maxHp: 100,
          team: u.team,
          worldHeadPos: u.headPos,
        });
      }
    }
    return this.allyPlatesScratch;
  }

  public getSpectateTargets(localTeam: TeamColor): {
    id: number;
    name: string;
    position: THREE.Vector3;
    yaw: number;
  }[] {
    const out: { id: number; name: string; position: THREE.Vector3; yaw: number }[] = [];
    for (const u of this.units.values()) {
      if (u.alive && u.team === localTeam) {
        out.push({ id: u.id, name: u.name, position: u.position, yaw: u.yaw + Math.PI });
      }
    }
    return out;
  }
}
