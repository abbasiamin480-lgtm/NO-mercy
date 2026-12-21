import * as THREE from 'three';
import { ArenaCollisionWorld } from './CollisionTypes';
import { getSharedGlowTexture } from './ProceduralTextures';
import { TeamColor } from './SoldierModel';

export type ThrowableKind = 'frag' | 'smoke' | 'flare';

interface ActiveProjectile {
  kind: ThrowableKind;
  team: TeamColor;
  fromPlayer: boolean;
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  angVel: THREE.Vector3;
  age: number;
  fuse: number;
  settled: boolean;
  activated: boolean;
  activeRemaining: number;
  glowSprite: THREE.Sprite | null;
  smokeSpawnTimer: number;
}

interface SmokeCloud {
  position: THREE.Vector3;
  radius: number;
  age: number;
  duration: number;
}

interface SmokeParticleSlot {
  active: boolean;
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  velocity: THREE.Vector3;
  age: number;
  lifetime: number;
  startScale: number;
  endScale: number;
  maxOpacity: number;
}

interface ExplosionSlot {
  active: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  lifetime: number;
  isRing: boolean;
}

interface ShrapnelSparkSlot {
  active: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  velocity: THREE.Vector3;
  age: number;
  lifetime: number;
}

export interface ThrowableCallbacks {
  onBounce: () => void;
  onFragExplode: (
    position: THREE.Vector3,
    radius: number,
    maxDamage: number,
    team: TeamColor,
    fromPlayer: boolean
  ) => void;
  onSmokePop: () => void;
  onFlareIgnite: () => void;
}

const SMOKE_POOL_SIZE = 84;
const SPARK_POOL_SIZE = 48;
const EXPLOSION_POOL_SIZE = 10;

export class ThrowableManager {
  private readonly scene: THREE.Scene;
  private collision: ArenaCollisionWorld;
  private readonly callbacks: ThrowableCallbacks;

  private readonly projectiles: ActiveProjectile[] = [];
  private readonly smokeClouds: SmokeCloud[] = [];
  private readonly smokePool: SmokeParticleSlot[] = [];
  private readonly explosionPool: ExplosionSlot[] = [];
  private readonly sparkPool: ShrapnelSparkSlot[] = [];

  private particleScale = 1.0;
  private maxSmokeActive = SMOKE_POOL_SIZE;

  private readonly smokeTexture: THREE.CanvasTexture;
  private readonly fragMat = new THREE.MeshStandardMaterial({
    color: 0x262b26,
    roughness: 0.65,
    metalness: 0.45,
  });
  private readonly smokeCanMat = new THREE.MeshStandardMaterial({
    color: 0x3b4046,
    roughness: 0.55,
    metalness: 0.55,
  });
  private readonly flareMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    roughness: 0.6,
    metalness: 0.25,
  });
  private readonly sparkGeo = new THREE.BoxGeometry(0.04, 0.04, 0.14);
  private readonly fireballGeo = new THREE.SphereGeometry(0.65, 10, 8);
  private readonly ringGeo = new THREE.RingGeometry(0.45, 0.75, 16);

  // Shared projectile geometries/materials
  private readonly fragBodyGeo = new THREE.SphereGeometry(0.095, 8, 6);
  private readonly fragSpoonGeo = new THREE.BoxGeometry(0.03, 0.09, 0.03);
  private readonly fragLedGeo = new THREE.SphereGeometry(0.02, 6, 6);
  private readonly smokeCanGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.24, 8);
  private readonly smokeBandGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.045, 8);
  private readonly flareTubeGeo = new THREE.CylinderGeometry(0.048, 0.052, 0.3, 6);
  private readonly flareTipGeo = new THREE.SphereGeometry(0.058, 6, 6);
  private readonly redGlowMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
  private readonly greyBandMat = new THREE.MeshBasicMaterial({ color: 0x9ca3af });
  private readonly flareGlowSpriteMat = new THREE.SpriteMaterial({
    map: getSharedGlowTexture(),
    color: 0xff2222,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Scratch vectors (zero GC in loop)
  private readonly _ab = new THREE.Vector3();
  private readonly _ac = new THREE.Vector3();
  private readonly _closest = new THREE.Vector3();
  private readonly _lookTarget = new THREE.Vector3();
  private readonly _smokeOrigin = new THREE.Vector3();
  private readonly _flarePosOut: THREE.Vector3[] = [];

  constructor(
    scene: THREE.Scene,
    collision: ArenaCollisionWorld,
    callbacks: ThrowableCallbacks
  ) {
    this.scene = scene;
    this.collision = collision;
    this.callbacks = callbacks;
    this.smokeTexture = this.createSmokeTexture();
    this.initPools();
  }

  public setParticleScale(scale: number): void {
    this.particleScale = Math.max(0.25, Math.min(1.0, scale));
    this.maxSmokeActive = Math.max(40, Math.round(SMOKE_POOL_SIZE * this.particleScale));
  }

  private initPools(): void {
    for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTexture,
        color: 0x888d95,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.smokePool.push({
        active: false,
        sprite,
        material: mat,
        velocity: new THREE.Vector3(),
        age: 0,
        lifetime: 2.5,
        startScale: 1,
        endScale: 4,
        maxOpacity: 0.65,
      });
    }

    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffb347,
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.sparkPool.push({
        active: false,
        mesh,
        material: mat,
        velocity: new THREE.Vector3(),
        age: 0,
        lifetime: 0.5,
      });
    }

    for (let i = 0; i < EXPLOSION_POOL_SIZE; i++) {
      const isRing = i % 2 === 1;
      const mat = new THREE.MeshBasicMaterial({
        color: isRing ? 0xff3b30 : 0xff9a3c,
        transparent: true,
        opacity: isRing ? 0.75 : 0.9,
        side: isRing ? THREE.DoubleSide : THREE.FrontSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(isRing ? this.ringGeo : this.fireballGeo, mat);
      if (isRing) {
        mesh.rotation.x = -Math.PI / 2;
      }
      mesh.visible = false;
      this.scene.add(mesh);
      this.explosionPool.push({
        active: false,
        mesh,
        material: mat,
        age: 0,
        lifetime: 0.3,
        isRing,
      });
    }
  }

  public setCollision(collision: ArenaCollisionWorld): void {
    this.collision = collision;
  }

  private createSmokeTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    grad.addColorStop(0.5, 'rgba(215, 218, 222, 0.52)');
    grad.addColorStop(1, 'rgba(130, 134, 140, 0)');

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public launch(
    kind: ThrowableKind,
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    inherentVelocity: THREE.Vector3,
    team: TeamColor,
    fromPlayer: boolean,
    speed = 16.5
  ): void {
    const mesh = new THREE.Group();

    if (kind === 'frag') {
      const body = new THREE.Mesh(this.fragBodyGeo, this.fragMat);
      body.scale.set(0.95, 1.18, 0.95);
      mesh.add(body);
      const spoon = new THREE.Mesh(this.fragSpoonGeo, this.smokeCanMat);
      spoon.position.set(0, 0.09, 0);
      mesh.add(spoon);
      const led = new THREE.Mesh(this.fragLedGeo, this.redGlowMat);
      led.position.set(0, 0.12, 0);
      mesh.add(led);
    } else if (kind === 'smoke') {
      const can = new THREE.Mesh(this.smokeCanGeo, this.smokeCanMat);
      mesh.add(can);
      const band = new THREE.Mesh(this.smokeBandGeo, this.greyBandMat);
      mesh.add(band);
    } else {
      const tube = new THREE.Mesh(this.flareTubeGeo, this.flareMat);
      tube.rotation.z = Math.PI / 2;
      mesh.add(tube);
      const tip = new THREE.Mesh(this.flareTipGeo, this.redGlowMat);
      tip.position.set(0.15, 0, 0);
      mesh.add(tip);
    }

    mesh.position.copy(origin);
    this.scene.add(mesh);

    const vel = direction
      .clone()
      .normalize()
      .multiplyScalar(speed)
      .add(new THREE.Vector3(0, 4.2, 0))
      .addScaledVector(inherentVelocity, 0.35);

    this.projectiles.push({
      kind,
      team,
      fromPlayer,
      mesh,
      position: origin.clone(),
      velocity: vel,
      angVel: new THREE.Vector3(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14
      ),
      age: 0,
      fuse: kind === 'frag' ? 2.2 : kind === 'smoke' ? 1.0 : 0.38,
      settled: false,
      activated: false,
      activeRemaining: kind === 'flare' ? 10.0 : 0,
      glowSprite: null,
      smokeSpawnTimer: 0,
    });
  }

  public isLineBlockedBySmoke(a: THREE.Vector3, b: THREE.Vector3): boolean {
    if (this.smokeClouds.length === 0) return false;
    this._ab.subVectors(b, a);
    const lenSq = this._ab.lengthSq();
    if (lenSq < 0.0001) return false;

    for (let i = 0; i < this.smokeClouds.length; i++) {
      const cloud = this.smokeClouds[i];
      const grow = Math.min(1, 0.45 + (cloud.age / 1.2) * 0.55);
      const fadeShrink = cloud.duration - cloud.age < 1.2 ? (cloud.duration - cloud.age) / 1.2 : 1;
      const effRadius = cloud.radius * grow * Math.max(0.2, fadeShrink);

      this._ac.subVectors(cloud.position, a);
      const t = Math.max(0, Math.min(1, this._ac.dot(this._ab) / lenSq));
      this._closest.copy(a).addScaledVector(this._ab, t);
      if (this._closest.distanceToSquared(cloud.position) <= effRadius * effRadius) {
        return true;
      }
    }
    return false;
  }

  public getActiveFlarePositions(): THREE.Vector3[] {
    this._flarePosOut.length = 0;
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (p.kind === 'flare' && p.activated && p.activeRemaining > 0.5) {
        this._flarePosOut.push(p.position);
      }
    }
    return this._flarePosOut;
  }

  public update(dt: number): void {
    // 1. Update active thrown projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;

      if (!p.settled) {
        p.velocity.y -= 19.5 * dt;
        p.velocity.multiplyScalar(Math.max(0, 1 - dt * 0.16));

        const prevX = p.position.x;
        const prevZ = p.position.z;
        p.position.addScaledVector(p.velocity, dt);

        if (this.collision.meshCollider) {
          const hit = this.collision.meshCollider.resolveSphereBounce(p.position, p.velocity, 0.11);
          if (hit) {
            if (
              Math.abs(p.velocity.y) < 0.45 &&
              Math.hypot(p.velocity.x, p.velocity.z) < 0.35
            ) {
              p.velocity.set(0, 0, 0);
              p.settled = true;
            } else {
              this.callbacks.onBounce();
            }
          }
        } else {
          if (p.position.y < 0.09) {
            p.position.y = 0.09;
            if (Math.abs(p.velocity.y) > 1.4) {
              p.velocity.y = Math.abs(p.velocity.y) * 0.42;
              p.velocity.x *= 0.72;
              p.velocity.z *= 0.72;
              this.callbacks.onBounce();
            } else {
              p.velocity.y = 0;
              p.velocity.x *= 0.8;
              p.velocity.z *= 0.8;
              if (Math.hypot(p.velocity.x, p.velocity.z) < 0.25) {
                p.settled = true;
              }
            }
          }

          this.resolveBoxBounce(p, prevX, prevZ);
        }

        p.mesh.position.copy(p.position);
        if (!p.settled) {
          p.mesh.rotation.x += p.angVel.x * dt;
          p.mesh.rotation.y += p.angVel.y * dt;
          p.mesh.rotation.z += p.angVel.z * dt;
        }
      }

      if (!p.activated && p.age >= p.fuse) {
        p.activated = true;
        if (p.kind === 'frag') {
          this.detonateFrag(p);
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          continue;
        } else if (p.kind === 'smoke') {
          this.callbacks.onSmokePop();
          this.smokeClouds.push({
            position: new THREE.Vector3(p.position.x, p.position.y + 1.4, p.position.z),
            radius: 4.7,
            age: 0,
            duration: 9.0,
          });
          const burstCount = Math.max(6, Math.round(16 * this.particleScale));
          for (let s = 0; s < burstCount; s++) {
            this.spawnSmokeCloudPuff(p.position, 0x888d95, 0.65, 5.2, false);
          }
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          continue;
        } else {
          this.callbacks.onFlareIgnite();
          const sprite = new THREE.Sprite(this.flareGlowSpriteMat.clone());
          sprite.position.set(0, 0.22, 0);
          sprite.scale.setScalar(2.8);
          p.mesh.add(sprite);
          p.glowSprite = sprite;
        }
      }

      if (p.kind === 'flare' && p.activated) {
        p.activeRemaining -= dt;
        if (p.activeRemaining <= 0) {
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          continue;
        }

        if (p.glowSprite) {
          const fade = p.activeRemaining < 1.5 ? p.activeRemaining / 1.5 : 1;
          const flicker = 0.8 + Math.sin(p.age * 24) * 0.14 + Math.sin(p.age * 41) * 0.08;
          p.glowSprite.scale.setScalar(2.4 + flicker * 0.6);
          (p.glowSprite.material as THREE.SpriteMaterial).opacity = 0.88 * flicker * fade;
        }

        p.smokeSpawnTimer += dt;
        if (p.smokeSpawnTimer >= 0.16) {
          p.smokeSpawnTimer = 0;
          this.spawnSmokeCloudPuff(p.position, 0xb91c1c, 0.45, 2.4, true);
        }
      }
    }

    // 2. Update active Smoke Clouds (9s duration)
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      const c = this.smokeClouds[i];
      c.age += dt;
      if (c.age >= c.duration) {
        this.smokeClouds.splice(i, 1);
        continue;
      }

      if (c.age < c.duration - 1.4 && Math.random() < dt * 16 * this.particleScale) {
        const shade = Math.round((0.48 + Math.random() * 0.18) * 255);
        const colorHex = (shade << 16) | (shade << 8) | Math.min(255, shade + 5);
        this._smokeOrigin.set(
          c.position.x + (Math.random() - 0.5) * 3.4,
          Math.max(0.4, c.position.y - 0.8 + (Math.random() - 0.5) * 1.4),
          c.position.z + (Math.random() - 0.5) * 3.4
        );
        this.spawnSmokeCloudPuff(this._smokeOrigin, colorHex, 0.62, 5.8, false);
      }
    }

    // 3. Update pooled smoke sprites
    for (let i = 0; i < this.smokePool.length; i++) {
      const s = this.smokePool[i];
      if (!s.active) continue;
      s.age += dt;
      const t = s.age / s.lifetime;
      if (t >= 1) {
        s.active = false;
        s.sprite.visible = false;
      } else {
        s.sprite.position.addScaledVector(s.velocity, dt);
        const scale = s.startScale + (s.endScale - s.startScale) * t;
        s.sprite.scale.setScalar(scale);
        const fadeEnv = t < 0.18 ? t / 0.18 : 1 - (t - 0.18) / 0.82;
        s.material.opacity = fadeEnv * s.maxOpacity;
      }
    }

    // 4. Update pooled explosion shockwaves & shrapnel sparks
    for (let i = 0; i < this.explosionPool.length; i++) {
      const ex = this.explosionPool[i];
      if (!ex.active) continue;
      ex.age += dt;
      const t = ex.age / ex.lifetime;
      if (t >= 1) {
        ex.active = false;
        ex.mesh.visible = false;
      } else {
        const s = ex.isRing ? 1 + t * 9 : 0.6 + t * 4.8;
        ex.mesh.scale.setScalar(s);
        ex.material.opacity = (1 - t) * (1 - t) * (ex.isRing ? 0.75 : 0.9);
      }
    }

    for (let i = 0; i < this.sparkPool.length; i++) {
      const sp = this.sparkPool[i];
      if (!sp.active) continue;
      sp.age += dt;
      const ratio = 1 - sp.age / sp.lifetime;
      if (ratio <= 0) {
        sp.active = false;
        sp.mesh.visible = false;
      } else {
        sp.velocity.y -= 18 * dt;
        sp.mesh.position.addScaledVector(sp.velocity, dt);
        if (sp.mesh.position.y < 0.03) {
          sp.mesh.position.y = 0.03;
          sp.velocity.y = Math.abs(sp.velocity.y) * 0.4;
        }
        this._lookTarget.copy(sp.mesh.position).add(sp.velocity);
        sp.mesh.lookAt(this._lookTarget);
        sp.material.opacity = ratio;
      }
    }
  }

  private resolveBoxBounce(p: ActiveProjectile, prevX: number, prevZ: number): void {
    const r = 0.11;
    for (let i = 0; i < this.collision.boxes.length; i++) {
      const box = this.collision.boxes[i];
      if (p.position.y + r < box.minY || p.position.y - r > box.maxY) continue;
      if (
        p.position.x + r > box.minX &&
        p.position.x - r < box.maxX &&
        p.position.z + r > box.minZ &&
        p.position.z - r < box.maxZ
      ) {
        const wasOutsideX = prevX + r <= box.minX || prevX - r >= box.maxX;
        const wasOutsideZ = prevZ + r <= box.minZ || prevZ - r >= box.maxZ;
        if (wasOutsideX) {
          p.position.x = prevX;
          p.velocity.x *= -0.48;
        } else if (wasOutsideZ) {
          p.position.z = prevZ;
          p.velocity.z *= -0.48;
        } else {
          p.position.y = box.maxY + r;
          p.velocity.y = Math.abs(p.velocity.y) * 0.42;
        }
        this.callbacks.onBounce();
        break;
      }
    }
  }

  private spawnExplosionEffect(isRing: boolean, pos: THREE.Vector3, lifetime: number): void {
    for (let i = 0; i < this.explosionPool.length; i++) {
      const slot = this.explosionPool[i];
      if (!slot.active && slot.isRing === isRing) {
        slot.active = true;
        slot.age = 0;
        slot.lifetime = lifetime;
        slot.material.opacity = isRing ? 0.75 : 0.9;
        slot.mesh.position.set(pos.x, isRing ? Math.max(0.05, pos.y) : pos.y, pos.z);
        slot.mesh.scale.setScalar(1);
        slot.mesh.visible = true;
        return;
      }
    }
  }

  private detonateFrag(p: ActiveProjectile): void {
    const pos = p.position;
    this.callbacks.onFragExplode(pos.clone(), 7.2, 135, p.team, p.fromPlayer);

    this.spawnExplosionEffect(false, pos, 0.28);
    this.spawnExplosionEffect(true, pos, 0.36);

    const sparkCount = Math.max(6, Math.round(24 * this.particleScale));
    let spawned = 0;
    for (let i = 0; i < this.sparkPool.length && spawned < sparkCount; i++) {
      const slot = this.sparkPool[i];
      if (slot.active) continue;
      spawned++;
      slot.active = true;
      slot.age = 0;
      slot.lifetime = 0.4 + Math.random() * 0.3;
      slot.material.color.setHex(Math.random() > 0.35 ? 0xffb347 : 0xff2a38);
      slot.material.opacity = 1;
      slot.mesh.position.copy(pos);
      slot.velocity
        .set((Math.random() - 0.5) * 2, 0.4 + Math.random() * 1.4, (Math.random() - 0.5) * 2)
        .normalize()
        .multiplyScalar(7 + Math.random() * 11);
      slot.mesh.visible = true;
    }

    const smokePuffs = Math.max(2, Math.round(6 * this.particleScale));
    for (let s = 0; s < smokePuffs; s++) {
      this.spawnSmokeCloudPuff(pos, 0x282a2e, 0.7, 3.6, false);
    }
  }

  private spawnSmokeCloudPuff(
    origin: THREE.Vector3,
    colorHex: number,
    maxOpacity: number,
    endScale: number,
    isFlare = false
  ): void {
    let activeCount = 0;
    let freeSlot: SmokeParticleSlot | null = null;
    for (let i = 0; i < this.smokePool.length; i++) {
      const s = this.smokePool[i];
      if (s.active) activeCount++;
      else if (!freeSlot) freeSlot = s;
    }
    if (!freeSlot || activeCount >= this.maxSmokeActive) return;

    freeSlot.active = true;
    freeSlot.age = 0;
    freeSlot.lifetime = isFlare ? 2.1 : 2.4 + Math.random() * 1.1;
    freeSlot.startScale = isFlare ? 0.55 : 2.1;
    freeSlot.endScale = endScale;
    freeSlot.maxOpacity = maxOpacity;
    freeSlot.material.color.setHex(colorHex);
    freeSlot.material.opacity = maxOpacity;
    freeSlot.sprite.position.set(
      origin.x + (Math.random() - 0.5) * 0.6,
      origin.y + (isFlare ? 0.15 : 0.4),
      origin.z + (Math.random() - 0.5) * 0.6
    );
    freeSlot.sprite.scale.setScalar(freeSlot.startScale);
    freeSlot.velocity.set(
      (Math.random() - 0.5) * (isFlare ? 0.4 : 0.55),
      isFlare ? 1.35 + Math.random() * 0.5 : 0.32 + Math.random() * 0.35,
      (Math.random() - 0.5) * (isFlare ? 0.4 : 0.55)
    );
    freeSlot.sprite.visible = true;
  }

  public clear(): void {
    for (let i = 0; i < this.projectiles.length; i++) {
      this.scene.remove(this.projectiles[i].mesh);
    }
    for (let i = 0; i < this.smokePool.length; i++) {
      this.smokePool[i].active = false;
      this.smokePool[i].sprite.visible = false;
    }
    for (let i = 0; i < this.explosionPool.length; i++) {
      this.explosionPool[i].active = false;
      this.explosionPool[i].mesh.visible = false;
    }
    for (let i = 0; i < this.sparkPool.length; i++) {
      this.sparkPool[i].active = false;
      this.sparkPool[i].mesh.visible = false;
    }
    this.projectiles.length = 0;
    this.smokeClouds.length = 0;
  }
}
