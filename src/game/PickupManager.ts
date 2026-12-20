import * as THREE from 'three';

export type PickupKind = 'medkit' | 'ammo';

interface ActivePickup {
  kind: PickupKind;
  root: THREE.Group;
  baseY: number;
  age: number;
  lifetime: number;
}

export class PickupManager {
  private readonly scene: THREE.Scene;
  private readonly pickups: ActivePickup[] = [];
  private elapsed = 0;

  private readonly medkitCaseMat = new THREE.MeshStandardMaterial({
    color: 0x1e2024,
    roughness: 0.55,
    metalness: 0.35,
  });
  private readonly crossWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf3f4f6,
    emissive: 0xffffff,
    emissiveIntensity: 0.45,
    roughness: 0.3,
  });
  private readonly crossRedMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xff1e2d,
    emissiveIntensity: 1.5,
    roughness: 0.25,
  });
  private readonly ammoBoxMat = new THREE.MeshStandardMaterial({
    color: 0x252924,
    roughness: 0.6,
    metalness: 0.55,
  });
  private readonly ammoStripeMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    emissive: 0xb91c1c,
    emissiveIntensity: 0.7,
    roughness: 0.4,
  });
  private readonly glowHaloMat = new THREE.MeshBasicMaterial({
    color: 0xff3b3b,
    transparent: true,
    opacity: 0.35,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // Shared geometries (zero per-drop allocations)
  private readonly medBoxGeo = new THREE.BoxGeometry(0.46, 0.22, 0.34);
  private readonly medPadGeo = new THREE.BoxGeometry(0.26, 0.03, 0.26);
  private readonly medBar1Geo = new THREE.BoxGeometry(0.18, 0.038, 0.055);
  private readonly medBar2Geo = new THREE.BoxGeometry(0.055, 0.038, 0.18);
  private readonly ammoCrateGeo = new THREE.BoxGeometry(0.5, 0.28, 0.32);
  private readonly ammoLidGeo = new THREE.BoxGeometry(0.52, 0.06, 0.34);
  private readonly ammoBandGeo = new THREE.BoxGeometry(0.53, 0.04, 0.08);
  private readonly haloRingGeo = new THREE.RingGeometry(0.28, 0.4, 14);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public trySpawnDrop(position: THREE.Vector3, playerHp: number): void {
    // 42% drop chance on enemy kill
    if (Math.random() > 0.42) return;
    // Bias toward medkit when player is hurt
    const medkitWeight = playerHp < 65 ? 0.65 : 0.42;
    const kind: PickupKind = Math.random() < medkitWeight ? 'medkit' : 'ammo';
    this.spawnPickup(kind, position);
  }

  public spawnPickup(kind: PickupKind, position: THREE.Vector3): void {
    const root = new THREE.Group();
    const baseY = Math.max(0.28, position.y + 0.35);
    root.position.set(position.x, baseY, position.z);

    if (kind === 'medkit') {
      const box = new THREE.Mesh(this.medBoxGeo, this.medkitCaseMat);
      root.add(box);

      const pad = new THREE.Mesh(this.medPadGeo, this.crossWhiteMat);
      pad.position.y = 0.12;
      root.add(pad);

      const bar1 = new THREE.Mesh(this.medBar1Geo, this.crossRedMat);
      bar1.position.y = 0.13;
      const bar2 = new THREE.Mesh(this.medBar2Geo, this.crossRedMat);
      bar2.position.y = 0.13;
      root.add(bar1, bar2);
    } else {
      const crate = new THREE.Mesh(this.ammoCrateGeo, this.ammoBoxMat);
      root.add(crate);

      const lid = new THREE.Mesh(this.ammoLidGeo, this.medkitCaseMat);
      lid.position.y = 0.13;
      root.add(lid);

      const band = new THREE.Mesh(this.ammoBandGeo, this.ammoStripeMat);
      band.position.y = 0.03;
      root.add(band);
    }

    const halo = new THREE.Mesh(this.haloRingGeo, this.glowHaloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = -0.22;
    root.add(halo);

    this.scene.add(root);
    this.pickups.push({
      kind,
      root,
      baseY,
      age: 0,
      lifetime: 28,
    });
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    canCollectMedkit: boolean,
    onCollect: (kind: PickupKind) => void
  ): void {
    this.elapsed += dt;

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.age += dt;
      if (p.age >= p.lifetime) {
        this.scene.remove(p.root);
        this.pickups.splice(i, 1);
        continue;
      }

      p.root.rotation.y += dt * 1.65;
      p.root.position.y = p.baseY + Math.sin(this.elapsed * 3.2 + i) * 0.09;

      if (p.age > p.lifetime - 4) {
        p.root.visible = Math.floor(p.age * 8) % 2 === 0;
      }

      const dx = playerPos.x - p.root.position.x;
      const dz = playerPos.z - p.root.position.z;
      const dy = Math.abs(playerPos.y + 0.6 - p.root.position.y);
      if (dx * dx + dz * dz < 1.65 * 1.65 && dy < 1.8) {
        if (p.kind === 'medkit' && !canCollectMedkit) {
          continue;
        }
        this.scene.remove(p.root);
        this.pickups.splice(i, 1);
        onCollect(p.kind);
      }
    }
  }

  public clear(): void {
    for (const p of this.pickups) {
      this.scene.remove(p.root);
    }
    this.pickups.length = 0;
  }
}
