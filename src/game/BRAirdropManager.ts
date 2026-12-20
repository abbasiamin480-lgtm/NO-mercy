import * as THREE from 'three';
import { ArenaCollisionWorld, sampleRampHeight } from './CollisionTypes';
import { WeaponType } from './WeaponModel';

export interface AirdropReward {
  weapon: WeaponType;
  weaponTitle: string;
  damageMult: number;
  fireIntervalMult: number;
}

interface AirdropCrate {
  id: number;
  root: THREE.Group;
  chuteGroup: THREE.Group;
  beaconMesh: THREE.Mesh;
  beaconMat: THREE.MeshBasicMaterial;
  position: THREE.Vector3;
  landingY: number;
  landed: boolean;
  looted: boolean;
  expireTimer: number;
  smokeTimer: number;
}

interface AirdropSmokeSlot {
  active: boolean;
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  age: number;
  lifetime: number;
  vy: number;
}

const AIRDROP_SMOKE_POOL = 28;

export class BRAirdropManager {
  private readonly scene: THREE.Scene;
  private collision: ArenaCollisionWorld;
  private readonly crates: AirdropCrate[] = [];
  private readonly smokePool: AirdropSmokeSlot[] = [];
  private readonly smokeTexture: THREE.CanvasTexture;

  private nextId = 1;
  private spawnTimer = 36; // First tactical airdrop ~36s after ground phase starts
  private elapsed = 0;

  private readonly onIncomingCallback?: () => void;

  constructor(
    scene: THREE.Scene,
    collision: ArenaCollisionWorld,
    onIncomingCallback?: () => void
  ) {
    this.scene = scene;
    this.collision = collision;
    this.onIncomingCallback = onIncomingCallback;
    this.smokeTexture = this.createSmokeTex();
    this.initSmokePool();
  }

  public setCollision(collision: ArenaCollisionWorld): void {
    this.collision = collision;
  }

  private createSmokeTex(): THREE.CanvasTexture {
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 90, 80, 0.88)');
    grad.addColorStop(0.45, 'rgba(210, 35, 35, 0.48)');
    grad.addColorStop(1, 'rgba(120, 20, 20, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private initSmokePool(): void {
    for (let i = 0; i < AIRDROP_SMOKE_POOL; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTexture,
        color: 0xff3b30,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.smokePool.push({ active: false, sprite, material: mat, age: 0, lifetime: 2.8, vy: 2.6 });
    }
  }

  public reset(): void {
    for (const c of this.crates) {
      this.scene.remove(c.root);
    }
    this.crates.length = 0;
    for (const s of this.smokePool) {
      s.active = false;
      s.sprite.visible = false;
    }
    this.spawnTimer = 36;
    this.elapsed = 0;
  }

  public getNearestInteractable(playerPos: THREE.Vector3): { id: number; distance: number } | null {
    for (const c of this.crates) {
      if (!c.landed || c.looted) continue;
      const dist = playerPos.distanceTo(c.position);
      if (dist <= 3.4) {
        return { id: c.id, distance: dist };
      }
    }
    return null;
  }

  public openAirdrop(crateId: number): AirdropReward | null {
    const crate = this.crates.find((c) => c.id === crateId);
    if (!crate || !crate.landed || crate.looted) return null;

    crate.looted = true;
    crate.beaconMesh.visible = false;
    crate.expireTimer = 8.0; // Cleanly despawn shortly after looting

    const roll = Math.random();
    if (roll < 0.34) {
      return {
        weapon: 'sniper',
        weaponTitle: 'M24-X HEAVY BARREL',
        damageMult: 1.25,
        fireIntervalMult: 0.88,
      };
    } else if (roll < 0.68) {
      return {
        weapon: 'rifle',
        weaponTitle: 'M4A1-S TACTICAL PRO',
        damageMult: 1.22,
        fireIntervalMult: 0.88,
      };
    }
    return {
      weapon: 'shotgun',
      weaponTitle: 'M870 BREACHER AUTO',
      damageMult: 1.15,
      fireIntervalMult: 0.56,
    };
  }

  public getActiveAirdropPosition(): THREE.Vector3 | null {
    for (let i = this.crates.length - 1; i >= 0; i--) {
      if (!this.crates[i].looted) {
        return this.crates[i].position;
      }
    }
    return null;
  }

  public getNearestLandedCrate(pos: THREE.Vector3): { id: number; position: THREE.Vector3; distanceSq: number } | null {
    let best: { id: number; position: THREE.Vector3; distanceSq: number } | null = null;
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      if (!c.landed || c.looted) continue;
      const dx = pos.x - c.position.x;
      const dz = pos.z - c.position.z;
      const dSq = dx * dx + dz * dz;
      if (!best || dSq < best.distanceSq) {
        best = { id: c.id, position: c.position, distanceSq: dSq };
      }
    }
    return best;
  }

  public getMinimapMarker(): { x: number; z: number; landed: boolean } | null {
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i];
      if (!c.looted) {
        return { x: c.position.x, z: c.position.z, landed: c.landed };
      }
    }
    return null;
  }

  public update(
    dt: number,
    zoneCenterX: number,
    zoneCenterZ: number,
    zoneRadius: number
  ): void {
    this.elapsed += dt;

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 64;
      this.spawnCrateInSafeZone(zoneCenterX, zoneCenterZ, zoneRadius);
    }

    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i];
      if (!c.landed) {
        c.position.y -= 4.4 * dt;
        c.root.position.set(c.position.x, c.position.y, c.position.z);
        c.root.rotation.y += dt * 0.45;
        c.root.rotation.z = Math.sin(this.elapsed * 1.6 + c.id) * 0.06;
        if (c.position.y <= c.landingY) {
          c.position.y = c.landingY;
          c.root.position.y = c.landingY;
          c.root.rotation.set(0, c.root.rotation.y, 0);
          c.landed = true;
          c.chuteGroup.visible = false;
          c.beaconMesh.visible = true;
        }
        continue;
      }

      if (!c.looted) {
        c.beaconMat.opacity = 0.24 + Math.sin(this.elapsed * 5.2 + c.id) * 0.1;
        c.smokeTimer -= dt;
        if (c.smokeTimer <= 0) {
          c.smokeTimer = 0.22;
          this.spawnFlareSmoke(c.position);
        }
      }

      c.expireTimer -= dt;
      if (c.expireTimer <= 0) {
        this.scene.remove(c.root);
        this.crates.splice(i, 1);
      }
    }

    for (let i = 0; i < this.smokePool.length; i++) {
      const s = this.smokePool[i];
      if (!s.active) continue;
      s.age += dt;
      const t = s.age / s.lifetime;
      if (t >= 1) {
        s.active = false;
        s.sprite.visible = false;
      } else {
        s.sprite.position.y += s.vy * dt;
        s.sprite.scale.setScalar(1.2 + t * 3.4);
        s.material.opacity = (1 - t) * 0.55;
      }
    }
  }

  private spawnCrateInSafeZone(cx: number, cz: number, radius: number): void {
    // Keep max 2 crates active/in world to protect mobile FPS
    while (this.crates.length >= 2) {
      const oldest = this.crates.shift();
      if (oldest) this.scene.remove(oldest.root);
    }

    const angle = Math.random() * Math.PI * 2;
    const r = Math.random() * Math.max(4, radius * 0.48);
    const x = THREE.MathUtils.clamp(cx + Math.cos(angle) * r, -78, 78);
    const z = THREE.MathUtils.clamp(cz + Math.sin(angle) * r, -78, 78);
    const landingY = this.sampleGroundY(x, z);

    const root = new THREE.Group();
    root.position.set(x, 48, z);

    // Armored Tactical Supply Crate
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 1.1, 1.4),
      new THREE.MeshStandardMaterial({ color: 0x2a3129, roughness: 0.58, metalness: 0.42 })
    );
    box.position.y = 0.55;
    box.castShadow = true;
    root.add(box);

    const crimsonStripe = new THREE.Mesh(
      new THREE.BoxGeometry(1.44, 0.2, 1.44),
      new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        emissive: 0x991b1b,
        emissiveIntensity: 0.9,
      })
    );
    crimsonStripe.position.y = 0.65;
    root.add(crimsonStripe);

    // Parachute Canopy
    const chuteGroup = new THREE.Group();
    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(2.1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45),
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.8, side: THREE.DoubleSide })
    );
    canopy.position.y = 2.6;
    chuteGroup.add(canopy);
    root.add(chuteGroup);

    // Tall Vertical Crimson Flare Beacon visible across the 176m map
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xff2a38,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });
    const beaconMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.42, 26, 8), beaconMat);
    beaconMesh.position.y = 13.5;
    beaconMesh.visible = false;
    root.add(beaconMesh);

    this.scene.add(root);
    this.crates.push({
      id: this.nextId++,
      root,
      chuteGroup,
      beaconMesh,
      beaconMat,
      position: new THREE.Vector3(x, 48, z),
      landingY,
      landed: false,
      looted: false,
      expireTimer: 78,
      smokeTimer: 0,
    });

    this.onIncomingCallback?.();
  }

  private spawnFlareSmoke(pos: THREE.Vector3): void {
    for (let i = 0; i < this.smokePool.length; i++) {
      const s = this.smokePool[i];
      if (s.active) continue;
      s.active = true;
      s.age = 0;
      s.lifetime = 2.6;
      s.sprite.position.set(
        pos.x + (Math.random() - 0.5) * 0.4,
        pos.y + 1.2,
        pos.z + (Math.random() - 0.5) * 0.4
      );
      s.sprite.scale.setScalar(1.2);
      s.material.opacity = 0.65;
      s.sprite.visible = true;
      break;
    }
  }

  private sampleGroundY(x: number, z: number): number {
    let highest = 0;
    for (const box of this.collision.boxes) {
      if (x > box.minX && x < box.maxX && z > box.minZ && z < box.maxZ && box.maxY < 7) {
        if (box.maxY > highest) highest = box.maxY;
      }
    }
    for (const ramp of this.collision.ramps) {
      const ry = sampleRampHeight(ramp, x, z, 0.05);
      if (ry !== null && ry > highest) highest = ry;
    }
    return highest;
  }
}
