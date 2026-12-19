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

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public spawnInitialLoot(points: THREE.Vector3[]): void {
    this.clear();

    const pool: BRLootKind[] = [
      'rifle',
      'shotgun',
      'sniper',
      'armor',
      'armor',
      'medkit',
      'ammo',
      'ammo',
      'frag',
      'smoke',
      'flare',
      'nvg_battery',
    ];

    for (let i = 0; i < points.length; i++) {
      const kind = pool[i % pool.length];
      this.spawnLoot(kind, points[i]);
    }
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
      const gunLen = kind === 'sniper' ? 0.95 : 0.72;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.14, gunLen),
        new THREE.MeshStandardMaterial({ color: 0x1b1d22, metalness: 0.75, roughness: 0.4 })
      );
      mesh.add(body);
      const crateBase = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.12, 1.05),
        new THREE.MeshStandardMaterial({ color: 0x2b2924, roughness: 0.75 })
      );
      crateBase.position.y = -0.14;
      mesh.add(crateBase);
    } else if (kind === 'armor') {
      accentColor = 0x38bdf8;
      label = '+50 ARMOR PLATE';
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.44, 0.12),
        new THREE.MeshStandardMaterial({
          color: 0x1e293b,
          emissive: 0x0284c7,
          emissiveIntensity: 0.7,
          roughness: 0.4,
        })
      );
      plate.rotation.x = 0.35;
      mesh.add(plate);
    } else if (kind === 'medkit') {
      accentColor = 0xef4444;
      label = '+35 HP MEDKIT';
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.22, 0.32),
        new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.4 })
      );
      const cross = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.05, 0.06),
        new THREE.MeshBasicMaterial({ color: 0xef4444 })
      );
      cross.position.y = 0.12;
      const cross2 = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.05, 0.18),
        new THREE.MeshBasicMaterial({ color: 0xef4444 })
      );
      cross2.position.y = 0.12;
      mesh.add(box, cross, cross2);
    } else if (kind === 'nvg_battery') {
      accentColor = 0x4ade80;
      label = '+50% NVG BATTERY';
      const cell = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.28, 10),
        new THREE.MeshStandardMaterial({
          color: 0x14532d,
          emissive: 0x22c55e,
          emissiveIntensity: 0.85,
        })
      );
      mesh.add(cell);
    } else if (kind === 'ammo') {
      accentColor = 0xd97706;
      label = 'AMMO CRATE';
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 0.24, 0.28),
        new THREE.MeshStandardMaterial({ color: 0x2b3027, roughness: 0.65 })
      );
      const band = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.05, 0.09),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b })
      );
      mesh.add(box, band);
    } else {
      accentColor = kind === 'frag' ? 0xef4444 : kind === 'flare' ? 0xff2233 : 0x9ca3af;
      label = kind === 'frag' ? '+1 FRAG' : kind === 'smoke' ? '+1 SMOKE' : '+1 FLARE';
      const can = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.075, 0.25, 8),
        new THREE.MeshStandardMaterial({
          color: 0x24262b,
          emissive: accentColor,
          emissiveIntensity: 0.55,
        })
      );
      mesh.add(can);
    }

    // Subtle glowing ground ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.36, 16),
      new THREE.MeshBasicMaterial({
        color: accentColor,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
      })
    );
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
