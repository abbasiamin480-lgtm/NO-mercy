import * as THREE from 'three';

interface TracerSlot {
  active: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  lifetime: number;
}

interface SparkSlot {
  active: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  velocity: THREE.Vector3;
  age: number;
  lifetime: number;
  baseScaleX: number;
  baseScaleY: number;
  baseScaleZ: number;
}

interface FlashSlot {
  active: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  lifetime: number;
}

export interface RayHitEnemy {
  enemyId: number;
  remotePlayerId?: number;
  isHeadshot: boolean;
  point: THREE.Vector3;
  damageScale: number;
  isWallbang: boolean;
}

const TRACER_POOL_SIZE = 48;
const SPARK_POOL_SIZE = 80;
const FLASH_POOL_SIZE = 24;
const SCORCH_POOL_SIZE = 48;

export class CombatEffects {
  private readonly scene: THREE.Scene;
  private readonly raycaster = new THREE.Raycaster();
  private readonly tracerPool: TracerSlot[] = [];
  private readonly sparkPool: SparkSlot[] = [];
  private readonly flashPool: FlashSlot[] = [];
  private readonly scorchPool: THREE.Mesh[] = [];
  private scorchCursor = 0;

  private particleScale = 1.0;

  private readonly tracerGeo = new THREE.CylinderGeometry(0.01, 0.01, 1, 6);
  private readonly sparkGeo = new THREE.BoxGeometry(0.026, 0.026, 0.08);
  private readonly brassGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.032, 6);
  private readonly flashGeo = new THREE.CircleGeometry(0.13, 12);
  private readonly scorchGeo = new THREE.PlaneGeometry(0.24, 0.24);
  private readonly scorchMaterial: THREE.MeshBasicMaterial;

  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly forwardAxis = new THREE.Vector3(0, 0, 1);

  // Reusable scratch objects (zero per-frame/per-shot GC)
  private readonly combinedTargets: THREE.Object3D[] = [];
  private readonly penetratedIds = new Set<number>();
  private readonly _camForward = new THREE.Vector3();
  private readonly _camRight = new THREE.Vector3();
  private readonly _camUp = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3();
  private readonly _endPoint = new THREE.Vector3();
  private readonly _worldNormal = new THREE.Vector3();
  private readonly _normalMat = new THREE.Matrix3();
  private readonly _tracerDir = new THREE.Vector3();
  private readonly _lookTarget = new THREE.Vector3();
  private readonly _burstOrigin = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.raycaster.far = 150;
    this.scorchMaterial = new THREE.MeshBasicMaterial({
      map: this.createScorchTexture(),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    this.initPools();
  }

  public setParticleScale(scale: number): void {
    this.particleScale = Math.max(0.25, Math.min(1.0, scale));
  }

  private initPools(): void {
    for (let i = 0; i < TRACER_POOL_SIZE; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffb86c,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.tracerGeo, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.tracerPool.push({ active: false, mesh, material, age: 0, lifetime: 0.08 });
    }

    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xff9a3c,
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, material);
      mesh.visible = false;
      this.scene.add(mesh);
      this.sparkPool.push({
        active: false,
        mesh,
        material,
        velocity: new THREE.Vector3(),
        age: 0,
        lifetime: 0.3,
        baseScaleX: 1,
        baseScaleY: 1,
        baseScaleZ: 1,
      });
    }

    for (let i = 0; i < FLASH_POOL_SIZE; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xff7b39,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.flashGeo, material);
      mesh.visible = false;
      this.scene.add(mesh);
      this.flashPool.push({ active: false, mesh, material, age: 0, lifetime: 0.12 });
    }

    for (let i = 0; i < SCORCH_POOL_SIZE; i++) {
      const scorch = new THREE.Mesh(this.scorchGeo, this.scorchMaterial);
      scorch.visible = false;
      this.scene.add(scorch);
      this.scorchPool.push(scorch);
    }
  }

  private createScorchTexture(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      2,
      size / 2,
      size / 2,
      size / 2
    );
    grad.addColorStop(0, 'rgba(6, 6, 8, 0.96)');
    grad.addColorStop(0.32, 'rgba(18, 16, 16, 0.8)');
    grad.addColorStop(0.68, 'rgba(30, 26, 26, 0.28)');
    grad.addColorStop(1, 'rgba(15, 15, 15, 0)');

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public fireHitscanVolley(
    camera: THREE.PerspectiveCamera,
    muzzleWorldPos: THREE.Vector3,
    ejectWorldPos: THREE.Vector3,
    arenaShootables: THREE.Object3D[],
    enemyHitMeshes: THREE.Object3D[],
    pelletCount: number,
    spreadRad: number
  ): RayHitEnemy[] {
    this.spawnBrassEject(camera, ejectWorldPos);

    this.combinedTargets.length = 0;
    for (let i = 0; i < arenaShootables.length; i++) {
      this.combinedTargets.push(arenaShootables[i]);
    }
    for (let i = 0; i < enemyHitMeshes.length; i++) {
      this.combinedTargets.push(enemyHitMeshes[i]);
    }

    const enemyHits: RayHitEnemy[] = [];

    this._camForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this._camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this._camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);

    for (let p = 0; p < pelletCount; p++) {
      this._rayDir.copy(this._camForward);
      if (spreadRad > 0) {
        const angle = Math.random() * Math.PI * 2;
        const mag = Math.sqrt(Math.random()) * spreadRad;
        this._rayDir
          .addScaledVector(this._camRight, Math.cos(angle) * mag)
          .addScaledVector(this._camUp, Math.sin(angle) * mag)
          .normalize();
      }

      this.raycaster.set(camera.position, this._rayDir);
      const hits = this.raycaster.intersectObjects(this.combinedTargets, true);

      this._endPoint.copy(camera.position).addScaledVector(this._rayDir, 100);
      let damageScale = 1.0;
      let isWallbang = false;
      this.penetratedIds.clear();

      for (let h = 0; h < hits.length; h++) {
        const hit = hits[h];
        if (!hit.object.visible || hit.object.userData?.nonSolid) continue;

        this._worldNormal.set(0, 1, 0);
        if (hit.face) {
          this._worldNormal.copy(hit.face.normal);
          this._normalMat.getNormalMatrix(hit.object.matrixWorld);
          this._worldNormal.applyMatrix3(this._normalMat).normalize();
        }

        if (hit.object.userData?.penetrable) {
          if (!this.penetratedIds.has(hit.object.id)) {
            this.penetratedIds.add(hit.object.id);
            const atten = (hit.object.userData.attenuation as number | undefined) ?? 0.5;
            damageScale *= atten;
            isWallbang = true;
            this.spawnWoodSplinters(hit.point, this._worldNormal, this._rayDir);
            this.spawnScorchMark(hit.point, this._worldNormal);
          }
          continue;
        }

        this._endPoint.copy(hit.point);
        const resolved = this.resolveHitEntity(hit.object);
        if (typeof resolved.remotePlayerId === 'number') {
          enemyHits.push({
            enemyId: -1,
            remotePlayerId: resolved.remotePlayerId,
            isHeadshot: resolved.isHeadshot,
            point: hit.point.clone(),
            damageScale,
            isWallbang,
          });
          this.spawnSparks(this._endPoint, this._worldNormal, resolved.isHeadshot ? 10 : 6, true);
        } else if (typeof resolved.entityId === 'number') {
          enemyHits.push({
            enemyId: resolved.entityId,
            isHeadshot: resolved.isHeadshot,
            point: hit.point.clone(),
            damageScale,
            isWallbang,
          });
          this.spawnSparks(this._endPoint, this._worldNormal, resolved.isHeadshot ? 10 : 6, true);
        } else {
          this.spawnImpactFlash(this._endPoint, this._worldNormal);
          this.spawnSparks(this._endPoint, this._worldNormal, pelletCount > 1 ? 4 : 10, false);
          if (pelletCount === 1 || p % 2 === 0) {
            this.spawnScorchMark(this._endPoint, this._worldNormal);
          }
        }
        break;
      }

      this.spawnTracer(muzzleWorldPos, this._endPoint, 0xffb86c, 0.075);
    }

    return enemyHits;
  }

  private resolveHitEntity(object: THREE.Object3D): {
    entityId?: number;
    remotePlayerId?: number;
    isHeadshot: boolean;
  } {
    let curr: THREE.Object3D | null = object;
    let isHeadshot = false;
    while (curr) {
      const ud = curr.userData;
      if (ud) {
        if (ud.hitZone === 'head' || ud.isHead === true) {
          isHeadshot = true;
        }
        if (typeof ud.remotePlayerId === 'number') {
          return { remotePlayerId: ud.remotePlayerId, isHeadshot };
        }
        const id = typeof ud.entityId === 'number' ? ud.entityId : ud.enemyId;
        if (typeof id === 'number') {
          return { entityId: id, isHeadshot };
        }
      }
      curr = curr.parent;
    }
    return { isHeadshot };
  }

  public spawnEnemyTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    this.spawnTracer(start, end, 0xff2a38, 0.09);
  }

  public spawnKillBurst(pos: THREE.Vector3): void {
    this._burstOrigin.set(pos.x, pos.y + 1.0, pos.z);
    this._worldNormal.set(0, 1, 0);
    this.spawnSparks(this._burstOrigin, this._worldNormal, 16, true);
  }

  private acquireSparkSlot(): SparkSlot | null {
    for (let i = 0; i < this.sparkPool.length; i++) {
      if (!this.sparkPool[i].active) return this.sparkPool[i];
    }
    return null;
  }

  private spawnWoodSplinters(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    bulletDir: THREE.Vector3
  ): void {
    const count = Math.max(2, Math.round(8 * this.particleScale));
    for (let i = 0; i < count; i++) {
      const slot = this.acquireSparkSlot();
      if (!slot) break;
      slot.active = true;
      slot.age = 0;
      slot.lifetime = 0.28 + Math.random() * 0.22;
      slot.baseScaleX = 1.2;
      slot.baseScaleY = 0.6;
      slot.baseScaleZ = 1.8;
      slot.material.color.setHex(Math.random() > 0.35 ? 0x9c6e44 : 0xc49563);
      slot.material.opacity = 1;
      slot.mesh.geometry = this.sparkGeo;
      slot.mesh.position.copy(point);
      slot.mesh.scale.set(1.2, 0.6, 1.8);

      const dirSign = i < count / 2 ? 1 : -1;
      slot.velocity
        .set(
          bulletDir.x * dirSign + normal.x * 0.4 + (Math.random() - 0.5) * 1.3,
          Math.random() * 1.4,
          bulletDir.z * dirSign + normal.z * 0.4 + (Math.random() - 0.5) * 1.3
        )
        .normalize()
        .multiplyScalar(3.5 + Math.random() * 5.0);

      slot.mesh.visible = true;
    }
  }

  private spawnBrassEject(camera: THREE.PerspectiveCamera, ejectPos: THREE.Vector3): void {
    const slot = this.acquireSparkSlot();
    if (!slot) return;

    this._camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this._camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    this._camForward.set(0, 0, -1).applyQuaternion(camera.quaternion);

    slot.active = true;
    slot.age = 0;
    slot.lifetime = 0.42;
    slot.baseScaleX = 1;
    slot.baseScaleY = 1;
    slot.baseScaleZ = 1;
    slot.material.color.setHex(0xd4a44a);
    slot.material.opacity = 0.95;
    slot.mesh.geometry = this.brassGeo;
    slot.mesh.position.copy(ejectPos);
    slot.mesh.scale.setScalar(1);

    slot.velocity
      .set(0, 0, 0)
      .addScaledVector(this._camRight, 2.2 + Math.random() * 0.9)
      .addScaledVector(this._camUp, 1.5 + Math.random() * 0.7)
      .addScaledVector(this._camForward, -0.4 + Math.random() * 0.6);

    slot.mesh.visible = true;
  }

  private spawnTracer(
    start: THREE.Vector3,
    end: THREE.Vector3,
    colorHex: number,
    lifetime: number
  ): void {
    this._tracerDir.subVectors(end, start);
    const dist = this._tracerDir.length();
    if (dist < 0.05) return;

    let slot: TracerSlot | null = null;
    for (let i = 0; i < this.tracerPool.length; i++) {
      if (!this.tracerPool[i].active) {
        slot = this.tracerPool[i];
        break;
      }
    }
    if (!slot) return;

    slot.active = true;
    slot.age = 0;
    slot.lifetime = lifetime;
    slot.material.color.setHex(colorHex);
    slot.material.opacity = 0.92;
    slot.mesh.position.copy(start).addScaledVector(this._tracerDir, 0.5);
    slot.mesh.scale.set(1, dist, 1);
    slot.mesh.quaternion.setFromUnitVectors(this.upAxis, this._tracerDir.normalize());
    slot.mesh.visible = true;
  }

  private spawnImpactFlash(point: THREE.Vector3, normal: THREE.Vector3): void {
    let slot: FlashSlot | null = null;
    for (let i = 0; i < this.flashPool.length; i++) {
      if (!this.flashPool[i].active) {
        slot = this.flashPool[i];
        break;
      }
    }
    if (!slot) return;

    slot.active = true;
    slot.age = 0;
    slot.lifetime = 0.12;
    slot.material.opacity = 0.9;
    slot.mesh.position.copy(point).addScaledVector(normal, 0.015);
    slot.mesh.quaternion.setFromUnitVectors(this.forwardAxis, normal);
    slot.mesh.scale.setScalar(0.7);
    slot.mesh.visible = true;
  }

  private spawnScorchMark(point: THREE.Vector3, normal: THREE.Vector3): void {
    const scorch = this.scorchPool[this.scorchCursor];
    this.scorchCursor = (this.scorchCursor + 1) % SCORCH_POOL_SIZE;

    scorch.position.copy(point).addScaledVector(normal, 0.008);
    scorch.quaternion.setFromUnitVectors(this.forwardAxis, normal);
    scorch.rotateZ(Math.random() * Math.PI * 2);
    scorch.scale.setScalar(0.75 + Math.random() * 0.55);
    scorch.visible = true;
  }

  private spawnSparks(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    count: number,
    crimsonImpact: boolean
  ): void {
    const scaledCount = Math.max(1, Math.round(count * this.particleScale));
    for (let i = 0; i < scaledCount; i++) {
      const slot = this.acquireSparkSlot();
      if (!slot) break;

      slot.active = true;
      slot.age = 0;
      slot.lifetime = 0.22 + Math.random() * 0.22;
      slot.baseScaleX = 1;
      slot.baseScaleY = 1;
      slot.baseScaleZ = 1;
      slot.mesh.geometry = this.sparkGeo;
      slot.material.color.setHex(
        crimsonImpact
          ? Math.random() > 0.35
            ? 0xff1e2d
            : 0xffffff
          : Math.random() > 0.25
            ? 0xff9a3c
            : 0xff3b30
      );
      slot.material.opacity = 1;
      slot.mesh.position.copy(point).addScaledVector(normal, 0.03);

      slot.velocity
        .set(
          normal.x * (0.6 + Math.random() * 1.1) + (Math.random() - 0.5) * 1.6,
          normal.y * (0.6 + Math.random() * 1.1) + Math.random() * 1.2,
          normal.z * (0.6 + Math.random() * 1.1) + (Math.random() - 0.5) * 1.6
        )
        .normalize()
        .multiplyScalar(3.5 + Math.random() * 6.5);

      this._lookTarget.copy(slot.mesh.position).add(slot.velocity);
      slot.mesh.lookAt(this._lookTarget);
      slot.mesh.visible = true;
    }
  }

  /** Lightweight ground dust specks spawned at the start of a tactical slide (reuses sparkPool, zero GC). */
  public spawnSlideDust(feetPos: THREE.Vector3): void {
    const count = Math.max(2, Math.round(6 * this.particleScale));
    for (let i = 0; i < count; i++) {
      const slot = this.acquireSparkSlot();
      if (!slot) break;
      slot.active = true;
      slot.age = 0;
      slot.lifetime = 0.24 + Math.random() * 0.16;
      slot.baseScaleX = 1.6;
      slot.baseScaleY = 1.4;
      slot.baseScaleZ = 0.8;
      slot.mesh.geometry = this.sparkGeo;
      slot.material.color.setHex(i % 2 === 0 ? 0xa3937e : 0x7d7264);
      slot.material.opacity = 0.65;
      slot.mesh.position.set(
        feetPos.x + (Math.random() - 0.5) * 0.5,
        feetPos.y + 0.08 + Math.random() * 0.08,
        feetPos.z + (Math.random() - 0.5) * 0.5
      );
      slot.velocity.set(
        (Math.random() - 0.5) * 2.4,
        0.9 + Math.random() * 1.4,
        (Math.random() - 0.5) * 2.4
      );
      this._lookTarget.copy(slot.mesh.position).add(slot.velocity);
      slot.mesh.lookAt(this._lookTarget);
      slot.mesh.visible = true;
    }
  }

  public clearScorchAndEffects(): void {
    for (let i = 0; i < this.scorchPool.length; i++) {
      this.scorchPool[i].visible = false;
    }
    this.scorchCursor = 0;
    for (let i = 0; i < this.tracerPool.length; i++) {
      this.tracerPool[i].active = false;
      this.tracerPool[i].mesh.visible = false;
    }
    for (let i = 0; i < this.sparkPool.length; i++) {
      this.sparkPool[i].active = false;
      this.sparkPool[i].mesh.visible = false;
    }
    for (let i = 0; i < this.flashPool.length; i++) {
      this.flashPool[i].active = false;
      this.flashPool[i].mesh.visible = false;
    }
  }

  public update(dt: number): void {
    for (let i = 0; i < this.tracerPool.length; i++) {
      const t = this.tracerPool[i];
      if (!t.active) continue;
      t.age += dt;
      const ratio = 1 - t.age / t.lifetime;
      if (ratio <= 0) {
        t.active = false;
        t.mesh.visible = false;
      } else {
        t.material.opacity = ratio * 0.9;
        t.mesh.scale.x = ratio;
        t.mesh.scale.z = ratio;
      }
    }

    for (let i = 0; i < this.flashPool.length; i++) {
      const f = this.flashPool[i];
      if (!f.active) continue;
      f.age += dt;
      const ratio = 1 - f.age / f.lifetime;
      if (ratio <= 0) {
        f.active = false;
        f.mesh.visible = false;
      } else {
        f.material.opacity = ratio * 0.85;
        f.mesh.scale.setScalar(0.7 + (1 - ratio) * 1.0);
      }
    }

    for (let i = 0; i < this.sparkPool.length; i++) {
      const s = this.sparkPool[i];
      if (!s.active) continue;
      s.age += dt;
      const ratio = 1 - s.age / s.lifetime;
      if (ratio <= 0) {
        s.active = false;
        s.mesh.visible = false;
      } else {
        s.velocity.y -= 18.0 * dt;
        s.velocity.multiplyScalar(Math.max(0, 1 - dt * 2.2));
        s.mesh.position.addScaledVector(s.velocity, dt);

        if (s.mesh.position.y < 0.02) {
          s.mesh.position.y = 0.02;
          s.velocity.y = Math.abs(s.velocity.y) * 0.38;
        }

        this._lookTarget.copy(s.mesh.position).add(s.velocity);
        s.mesh.lookAt(this._lookTarget);
        s.material.opacity = ratio;
        const sc = 0.5 + ratio * 0.6;
        s.mesh.scale.set(sc * s.baseScaleX, sc * s.baseScaleY, sc * s.baseScaleZ);
      }
    }
  }
}
