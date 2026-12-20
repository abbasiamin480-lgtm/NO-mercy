import * as THREE from 'three';

export type BRLootKind =
  | 'rifle'
  | 'sniper'
  | 'shotgun'
  | 'ammo'
  | 'frag'
  | 'smoke'
  | 'flare'
  | 'nvg_battery'
  | 'medkit'
  | 'armor';

interface LootItem {
  id: number;
  kind: BRLootKind;
  label: string;
  mesh: THREE.Group;
  position: THREE.Vector3;
  baseY: number;
}

export class BRLootManager {
  private readonly scene: THREE.Scene;
  private readonly items: LootItem[] = [];
  private nextId = 1;
  private elapsed = 0;

  // Shared geometries & materials (zero GPU memory leak across spawns/restarts)
  private readonly gunBodyGeo = new THREE.BoxGeometry(0.12, 0.14, 0.72);
  private readonly sniperBodyGeo = new THREE.BoxGeometry(0.12, 0.14, 0.95);
  private readonly crateBaseGeo = new THREE.BoxGeometry(0.55, 0.12, 1.05);
  private readonly armorPlateGeo = new THREE.BoxGeometry(0.38, 0.44, 0.12);
  private readonly medBoxGeo = new THREE.BoxGeometry(0.42, 0.22, 0.32);
  private readonly medCross1Geo = new THREE.BoxGeometry(0.18, 0.05, 0.06);
  private readonly medCross2Geo = new THREE.BoxGeometry(0.06, 0.05, 0.18);
  private readonly nvgCellGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.28, 8);
  private readonly ammoBoxGeo = new THREE.BoxGeometry(0.44, 0.24, 0.28);
  private readonly ammoBandGeo = new THREE.BoxGeometry(0.46, 0.05, 0.09);
  private readonly canGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.25, 8);
  private readonly ringGeo = new THREE.RingGeometry(0.28, 0.36, 12);

  private readonly gunMat = new THREE.MeshStandardMaterial({ color: 0x1b1d22, metalness: 0.75, roughness: 0.4 });
  private readonly crateBaseMat = new THREE.MeshStandardMaterial({ color: 0x2b2924, roughness: 0.75 });
  private readonly armorMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    emissive: 0x0284c7,
    emissiveIntensity: 0.7,
    roughness: 0.4,
  });
  private readonly medBoxMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.4 });
  private readonly medCrossMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  private readonly nvgMat = new THREE.MeshStandardMaterial({
    color: 0x14532d,
    emissive: 0x22c55e,
    emissiveIntensity: 0.85,
  });
  private readonly ammoBoxMat = new THREE.MeshStandardMaterial({ color: 0x2b3027, roughness: 0.65 });
  private readonly ammoBandMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  private readonly fragMat = new THREE.MeshStandardMaterial({ color: 0x24262b, emissive: 0xef4444, emissiveIntensity: 0.55 });
  private readonly smokeMat = new THREE.MeshStandardMaterial({ color: 0x24262b, emissive: 0x9ca3af, emissiveIntensity: 0.55 });
  private readonly flareMat = new THREE.MeshStandardMaterial({ color: 0x24262b, emissive: 0xff2233, emissiveIntensity: 0.55 });

  private readonly ringMats = new Map<number, THREE.MeshBasicMaterial>();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  private getRingMaterial(colorHex: number): THREE.MeshBasicMaterial {
    let mat = this.ringMats.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.ringMats.set(colorHex, mat);
    }
    return mat;
  }

  public spawnInitialLoot(points: THREE.Vector3[]): void {
    this.clear();

    // Weighted ground rarity: rifles/snipers/armor/medkits are scarcer on open ground
    const groundPool: BRLootKind[] = [
      'ammo',
      'ammo',
      'shotgun',
      'frag',
      'smoke',
      'flare',
      'nvg_battery',
      'ammo',
      'medkit',
      'armor',
      'shotgun',
      'rifle',
      'ammo',
      'frag',
      'smoke',
      'medkit',
      'armor',
      'rifle',
      'sniper',
    ];

    for (let i = 0; i < points.length; i++) {
      // Elevated / risky POI spots (y >= 1.5) have boosted chance for tactical rifles/snipers/armor
      const pt = points[i];
      let kind: BRLootKind;
      if (pt.y >= 1.5) {
        const highTier: BRLootKind[] = ['rifle', 'armor', 'sniper', 'medkit', 'shotgun'];
        kind = highTier[i % highTier.length];
      } else {
        kind = groundPool[(i * 7 + Math.floor(Math.random() * 3)) % groundPool.length];
      }
      this.spawnLoot(kind, pt);
    }
  }

  public tryBotScavenge(
    botPos: THREE.Vector3,
    needsWeapon: boolean,
    needsArmor: boolean,
    needsMedkit: boolean
  ): BRLootKind | null {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      const dx = botPos.x - it.position.x;
      const dz = botPos.z - it.position.z;
      if (dx * dx + dz * dz > 2.4 * 2.4) continue;
      if (Math.abs(botPos.y + 0.5 - it.position.y) > 2.0) continue;

      const isWeapon = it.kind === 'rifle' || it.kind === 'sniper' || it.kind === 'shotgun';
      if (
        (isWeapon && needsWeapon) ||
        (it.kind === 'armor' && needsArmor) ||
        (it.kind === 'medkit' && needsMedkit)
      ) {
        this.scene.remove(it.mesh);
        this.items.splice(i, 1);
        return it.kind;
      }
    }
    return null;
  }

  public spawnDropBurst(pos: THREE.Vector3): void {
    const kinds: BRLootKind[] = ['ammo', Math.random() < 0.5 ? 'armor' : 'medkit'];
    if (Math.random() < 0.45) {
      kinds.push(Math.random() < 0.5 ? 'frag' : 'nvg_battery');
    }
    for (const k of kinds) {
      const offset = new THREE.Vector3((Math.random() - 0.5) * 1.6, 0, (Math.random() - 0.5) * 1.6);
      this.spawnLoot(k, pos.clone().add(offset));
    }
  }

  public spawnLoot(kind: BRLootKind, pos: THREE.Vector3): void {
    const mesh = new THREE.Group();
    const baseY = Math.max(0.28, pos.y + 0.32);
    mesh.position.set(pos.x, baseY, pos.z);

    let accentColor = 0xf59e0b;
    let label = 'LOOT';

    if (kind === 'rifle' || kind === 'sniper' || kind === 'shotgun') {
      accentColor = 0xfbbf24;
      label = kind === 'rifle' ? 'M4A1 RIFLE' : kind === 'sniper' ? 'M24-X SNIPER' : 'M870 SHOTGUN';
      const body = new THREE.Mesh(kind === 'sniper' ? this.sniperBodyGeo : this.gunBodyGeo, this.gunMat);
      mesh.add(body);
      const crateBase = new THREE.Mesh(this.crateBaseGeo, this.crateBaseMat);
      crateBase.position.y = -0.14;
      mesh.add(crateBase);
    } else if (kind === 'armor') {
      accentColor = 0x38bdf8;
      label = '+50 ARMOR PLATE';
      const plate = new THREE.Mesh(this.armorPlateGeo, this.armorMat);
      plate.rotation.x = 0.35;
      mesh.add(plate);
    } else if (kind === 'medkit') {
      accentColor = 0xef4444;
      label = '+35 HP MEDKIT';
      const box = new THREE.Mesh(this.medBoxGeo, this.medBoxMat);
      const cross = new THREE.Mesh(this.medCross1Geo, this.medCrossMat);
      cross.position.y = 0.12;
      const cross2 = new THREE.Mesh(this.medCross2Geo, this.medCrossMat);
      cross2.position.y = 0.12;
      mesh.add(box, cross, cross2);
    } else if (kind === 'nvg_battery') {
      accentColor = 0x4ade80;
      label = '+50% NVG BATTERY';
      mesh.add(new THREE.Mesh(this.nvgCellGeo, this.nvgMat));
    } else if (kind === 'ammo') {
      accentColor = 0xd97706;
      label = 'AMMO CRATE';
      const box = new THREE.Mesh(this.ammoBoxGeo, this.ammoBoxMat);
      const band = new THREE.Mesh(this.ammoBandGeo, this.ammoBandMat);
      mesh.add(box, band);
    } else {
      accentColor = kind === 'frag' ? 0xef4444 : kind === 'flare' ? 0xff2233 : 0x9ca3af;
      label = kind === 'frag' ? '+1 FRAG' : kind === 'smoke' ? '+1 SMOKE' : '+1 FLARE';
      const canMat = kind === 'frag' ? this.fragMat : kind === 'flare' ? this.flareMat : this.smokeMat;
      mesh.add(new THREE.Mesh(this.canGeo, canMat));
    }

    const ring = new THREE.Mesh(this.ringGeo, this.getRingMaterial(accentColor));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.24;
    mesh.add(ring);

    this.scene.add(mesh);
    this.items.push({
      id: this.nextId++,
      kind,
      label,
      mesh,
      position: pos.clone(),
      baseY,
    });
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    canCollect: (kind: BRLootKind) => boolean,
    onCollect: (kind: BRLootKind, label: string) => void
  ): void {
    this.elapsed += dt;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.mesh.rotation.y += dt * 1.5;
      it.mesh.position.y = it.baseY + Math.sin(this.elapsed * 3.0 + it.id) * 0.07;

      const dx = playerPos.x - it.position.x;
      const dz = playerPos.z - it.position.z;
      const dy = Math.abs(playerPos.y + 0.5 - it.position.y);
      if (dx * dx + dz * dz < 1.65 * 1.65 && dy < 1.8) {
        if (!canCollect(it.kind)) continue;
        this.scene.remove(it.mesh);
        this.items.splice(i, 1);
        onCollect(it.kind, it.label);
      }
    }
  }

  public clear(): void {
    for (const it of this.items) {
      this.scene.remove(it.mesh);
    }
    this.items.length = 0;
  }
}
