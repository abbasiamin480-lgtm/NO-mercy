import * as THREE from 'three';
import { PlayerMoveState } from './PlayerController';
import { getSharedGlowTexture } from './ProceduralTextures';

export type WeaponType = 'rifle' | 'shotgun' | 'sniper' | 'pistol';

export class WeaponModel {
  public readonly root = new THREE.Group();
  private readonly swayPivot = new THREE.Group();
  private readonly animPivot = new THREE.Group();

  // 1. Rifle parts
  private readonly rifleGroup = new THREE.Group();
  private readonly magazineGroup = new THREE.Group();
  private readonly chargingHandle: THREE.Mesh;
  private readonly rifleMuzzleAnchor = new THREE.Object3D();
  private readonly rifleEjectAnchor = new THREE.Object3D();

  // 2. Shotgun parts
  private readonly shotgunGroup = new THREE.Group();
  private readonly pumpSlideGroup = new THREE.Group();
  private readonly shotgunMuzzleAnchor = new THREE.Object3D();
  private readonly shotgunEjectAnchor = new THREE.Object3D();

  // 3. Sniper parts
  private readonly sniperGroup = new THREE.Group();
  private readonly sniperBoltGroup = new THREE.Group();
  private readonly sniperMagGroup = new THREE.Group();
  private readonly sniperMuzzleAnchor = new THREE.Object3D();
  private readonly sniperEjectAnchor = new THREE.Object3D();

  // 4. Pistol parts
  private readonly pistolGroup = new THREE.Group();
  private readonly pistolSlideGroup = new THREE.Group();
  private readonly pistolMagGroup = new THREE.Group();
  private readonly pistolMuzzleAnchor = new THREE.Object3D();
  private readonly pistolEjectAnchor = new THREE.Object3D();

  private readonly muzzleFlashGroup = new THREE.Group();
  private readonly irLaserMesh: THREE.Mesh;

  private readonly restPositions: Record<WeaponType, THREE.Vector3> = {
    rifle: new THREE.Vector3(0.24, -0.22, -0.44),
    shotgun: new THREE.Vector3(0.24, -0.22, -0.44),
    sniper: new THREE.Vector3(0.25, -0.23, -0.45),
    pistol: new THREE.Vector3(0.21, -0.2, -0.38),
  };

  // Calculated from each sight's local Y * 0.66 root scale so sights center dead-on (0, 0)
  private readonly adsPositions: Record<WeaponType, THREE.Vector3> = {
    rifle: new THREE.Vector3(0, -0.0468, -0.26),
    shotgun: new THREE.Vector3(0, -0.039, -0.33),
    sniper: new THREE.Vector3(0, -0.068, -0.26),
    pistol: new THREE.Vector3(0, -0.029, -0.29),
  };

  private activeWeapon: WeaponType = 'rifle';
  private baseVisible = false;
  private adsProgress = 0;

  private swayX = 0;
  private swayY = 0;
  private bobTimer = 0;

  private recoilZ = 0;
  private recoilPitch = 0;
  private recoilRoll = 0;
  private flashTimer = 0;

  private reloading = false;
  private reloadElapsed = 0;
  private reloadDuration = 1.45;

  private pumpTimer = 0;
  private readonly pumpDuration = 0.52;

  private boltTimer = 0;
  private readonly boltDuration = 0.78;

  private pistolSlideTimer = 0;

  private switchTimer = 0;
  private readonly switchDuration = 0.25;

  constructor(camera: THREE.Camera) {
    this.root.position.copy(this.restPositions.rifle);
    this.root.scale.setScalar(0.66);
    this.root.visible = false;
    this.root.add(this.swayPivot);
    this.swayPivot.add(this.animPivot);
    this.animPivot.add(this.rifleGroup, this.shotgunGroup, this.sniperGroup, this.pistolGroup);
    this.shotgunGroup.visible = false;
    this.sniperGroup.visible = false;
    this.pistolGroup.visible = false;

    const matteCharcoal = new THREE.MeshStandardMaterial({
      color: 0x15171b,
      roughness: 0.56,
      metalness: 0.72,
    });
    const gunmetal = new THREE.MeshStandardMaterial({
      color: 0x22262d,
      roughness: 0.42,
      metalness: 0.82,
    });
    const polymer = new THREE.MeshStandardMaterial({
      color: 0x111215,
      roughness: 0.82,
      metalness: 0.14,
    });
    const lensGlass = new THREE.MeshStandardMaterial({
      color: 0x2a0c0e,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.25,
      transparent: true,
      opacity: 0.4,
      roughness: 0.12,
      metalness: 0.2,
    });
    const redDotMat = new THREE.MeshBasicMaterial({ color: 0xff2430 });
    const tritiumGreenMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
    const warmWood = new THREE.MeshLambertMaterial({ color: 0x8b4a26 });
    const darkWood = new THREE.MeshLambertMaterial({ color: 0x673217 });
    const akSteel = new THREE.MeshLambertMaterial({ color: 0x242830 });
    const akDarkSteel = new THREE.MeshLambertMaterial({ color: 0x14171c });
    const frontPostGlowMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

    const addPart = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      parent: THREE.Object3D,
      rx = 0,
      ry = 0,
      rz = 0
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      parent.add(mesh);
      return mesh;
    };

    // ==================== 1. AK-47 KALASHNIKOV (OPEN IRON SIGHTS) ====================
    // Stamped steel receiver & ribbed dust cover (top at y = 0.052, cleanly below y = 0.071 sight line)
    addPart(new THREE.BoxGeometry(0.068, 0.062, 0.34), akSteel, 0, 0.0, -0.02, this.rifleGroup);
    addPart(new THREE.BoxGeometry(0.06, 0.022, 0.25), akDarkSteel, 0, 0.041, 0.015, this.rifleGroup);
    addPart(new THREE.BoxGeometry(0.008, 0.02, 0.11), akDarkSteel, 0.037, 0.008, 0.01, this.rifleGroup);
    // Bakelite / wood pistol grip + angled wood buttstock + steel buttplate
    addPart(new THREE.BoxGeometry(0.038, 0.118, 0.048), darkWood, 0, -0.088, 0.115, this.rifleGroup, -0.32);
    addPart(new THREE.BoxGeometry(0.048, 0.092, 0.28), warmWood, 0, -0.028, 0.285, this.rifleGroup, 0.09);
    addPart(new THREE.BoxGeometry(0.05, 0.102, 0.02), akDarkSteel, 0, -0.04, 0.425, this.rifleGroup, 0.09);
    // Lower + upper wooden handguards (kept below y = 0.042 for completely clear sight picture)
    addPart(new THREE.BoxGeometry(0.058, 0.046, 0.21), warmWood, 0, -0.006, -0.305, this.rifleGroup);
    addPart(new THREE.BoxGeometry(0.044, 0.024, 0.175), darkWood, 0, 0.028, -0.295, this.rifleGroup);
    // Steel barrel, under-barrel cleaning rod, angled gas block, and slant muzzle brake
    addPart(new THREE.CylinderGeometry(0.012, 0.014, 0.4, 10), akDarkSteel, 0, 0.01, -0.56, this.rifleGroup, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.004, 0.004, 0.34, 6), akSteel, 0, -0.012, -0.54, this.rifleGroup, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.026, 0.04, 0.034), akSteel, 0, 0.021, -0.44, this.rifleGroup, 0.42);
    addPart(new THREE.CylinderGeometry(0.017, 0.015, 0.052, 10), akSteel, 0, 0.01, -0.77, this.rifleGroup, Math.PI / 2);
    // Open Rear Sight Leaf (U-notch centered cleanly at y = 0.071 with zero obstructing center mesh)
    addPart(new THREE.BoxGeometry(0.034, 0.016, 0.046), akDarkSteel, 0, 0.051, -0.145, this.rifleGroup);
    addPart(new THREE.BoxGeometry(0.01, 0.015, 0.012), akDarkSteel, -0.0085, 0.066, -0.13, this.rifleGroup);
    addPart(new THREE.BoxGeometry(0.01, 0.015, 0.012), akDarkSteel, 0.0085, 0.066, -0.13, this.rifleGroup);
    // Front Sight Hood Ears & Crisp Open Post (post tip aligned at y = 0.071)
    addPart(new THREE.BoxGeometry(0.026, 0.036, 0.022), akDarkSteel, 0, 0.027, -0.71, this.rifleGroup);
    addPart(new THREE.BoxGeometry(0.004, 0.03, 0.014), akDarkSteel, -0.011, 0.061, -0.71, this.rifleGroup, 0, 0, -0.12);
    addPart(new THREE.BoxGeometry(0.004, 0.03, 0.014), akDarkSteel, 0.011, 0.061, -0.71, this.rifleGroup, 0, 0, 0.12);
    addPart(new THREE.CylinderGeometry(0.0018, 0.0022, 0.022, 6), akDarkSteel, 0, 0.058, -0.71, this.rifleGroup);
    addPart(new THREE.CylinderGeometry(0.0019, 0.0019, 0.0035, 6), frontPostGlowMat, 0, 0.0695, -0.71, this.rifleGroup);
    // AK right-side bolt carrier charging handle (reciprocates on reload)
    this.chargingHandle = addPart(new THREE.BoxGeometry(0.036, 0.014, 0.028), akSteel, 0.042, 0.024, -0.055, this.rifleGroup);

    // Curved Steel Banana Magazine (2-segment iconic curve)
    this.magazineGroup.position.set(0, -0.088, -0.092);
    this.rifleGroup.add(this.magazineGroup);
    addPart(new THREE.BoxGeometry(0.034, 0.105, 0.064), akDarkSteel, 0, 0.018, 0, this.magazineGroup, 0.14);
    addPart(new THREE.BoxGeometry(0.033, 0.105, 0.062), akSteel, 0, -0.072, -0.024, this.magazineGroup, 0.34);
    addPart(new THREE.BoxGeometry(0.036, 0.014, 0.066), akDarkSteel, 0, -0.122, -0.041, this.magazineGroup, 0.34);

    this.rifleEjectAnchor.position.set(0.042, 0.022, -0.05);
    this.rifleGroup.add(this.rifleEjectAnchor);
    this.rifleMuzzleAnchor.position.set(0, 0.01, -0.81);
    this.rifleGroup.add(this.rifleMuzzleAnchor);

    // ==================== 2. TACTICAL SHOTGUN (M870) ====================
    addPart(new THREE.BoxGeometry(0.084, 0.095, 0.34), gunmetal, 0, 0, -0.04, this.shotgunGroup);
    addPart(new THREE.TorusGeometry(0.014, 0.0035, 6, 12), matteCharcoal, 0, 0.06, 0.05, this.shotgunGroup);
    addPart(new THREE.SphereGeometry(0.0045, 8, 8), redDotMat, 0, 0.058, -0.74, this.shotgunGroup);
    addPart(new THREE.CylinderGeometry(0.022, 0.024, 0.56, 12), matteCharcoal, 0, 0.028, -0.49, this.shotgunGroup, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.046, 0.026, 0.36), gunmetal, 0, 0.042, -0.42, this.shotgunGroup);
    addPart(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 10), gunmetal, 0, -0.018, -0.45, this.shotgunGroup, Math.PI / 2);

    this.pumpSlideGroup.position.set(0, -0.024, -0.38);
    this.shotgunGroup.add(this.pumpSlideGroup);
    addPart(new THREE.BoxGeometry(0.068, 0.058, 0.22), polymer, 0, 0, 0, this.pumpSlideGroup);
    for (let pz = -0.08; pz <= 0.08; pz += 0.026) {
      addPart(new THREE.BoxGeometry(0.073, 0.062, 0.01), matteCharcoal, 0, 0, pz, this.pumpSlideGroup);
    }

    addPart(new THREE.BoxGeometry(0.048, 0.13, 0.058), polymer, 0, -0.1, 0.14, this.shotgunGroup, -0.38);
    addPart(new THREE.BoxGeometry(0.062, 0.11, 0.28), polymer, 0, -0.032, 0.28, this.shotgunGroup, 0.08);
    const shellBrassMat = new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.7, roughness: 0.3 });
    const shellRedMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.6 });
    for (let s = 0; s < 4; s++) {
      addPart(new THREE.CylinderGeometry(0.0085, 0.0085, 0.034, 8), shellRedMat, -0.048, 0.005, -0.12 + s * 0.028, this.shotgunGroup);
      addPart(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 8), shellBrassMat, -0.048, -0.016, -0.12 + s * 0.028, this.shotgunGroup);
    }

    this.shotgunEjectAnchor.position.set(0.046, 0.014, -0.05);
    this.shotgunGroup.add(this.shotgunEjectAnchor);
    this.shotgunMuzzleAnchor.position.set(0, 0.028, -0.78);
    this.shotgunGroup.add(this.shotgunMuzzleAnchor);

    // ==================== 3. TACTICAL SNIPER (M24-X) ====================
    addPart(new THREE.BoxGeometry(0.072, 0.08, 0.42), gunmetal, 0, 0, -0.04, this.sniperGroup);
    addPart(new THREE.BoxGeometry(0.062, 0.055, 0.36), polymer, 0, -0.02, -0.34, this.sniperGroup);
    // Heavy fluted barrel + suppressor
    addPart(new THREE.CylinderGeometry(0.015, 0.018, 0.68, 12), matteCharcoal, 0, 0.02, -0.56, this.sniperGroup, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.026, 0.026, 0.24, 12), polymer, 0, 0.02, -0.96, this.sniperGroup, Math.PI / 2);
    // Folded bipod legs
    for (const bx of [-0.036, 0.036]) {
      addPart(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 8), gunmetal, bx, -0.05, -0.38, this.sniperGroup, Math.PI / 2);
    }
    // Large Tactical Scope (centered at y = 0.103)
    addPart(new THREE.BoxGeometry(0.034, 0.04, 0.18), matteCharcoal, 0, 0.056, -0.03, this.sniperGroup);
    addPart(new THREE.CylinderGeometry(0.024, 0.024, 0.34, 14), gunmetal, 0, 0.103, -0.04, this.sniperGroup, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.032, 0.025, 0.09, 14), matteCharcoal, 0, 0.103, -0.22, this.sniperGroup, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.029, 0.029, 0.006, 12), lensGlass, 0, 0.103, -0.26, this.sniperGroup, Math.PI / 2);
    // Stock & cheek rest
    addPart(new THREE.BoxGeometry(0.046, 0.115, 0.054), polymer, 0, -0.095, 0.13, this.sniperGroup, -0.32);
    addPart(new THREE.BoxGeometry(0.054, 0.09, 0.32), polymer, 0, -0.015, 0.32, this.sniperGroup);
    addPart(new THREE.BoxGeometry(0.058, 0.034, 0.16), matteCharcoal, 0, 0.042, 0.3, this.sniperGroup);
    // Bolt handle (animates on cycle)
    this.sniperBoltGroup.position.set(0.04, 0.025, 0.06);
    this.sniperGroup.add(this.sniperBoltGroup);
    addPart(new THREE.CylinderGeometry(0.007, 0.007, 0.055, 8), gunmetal, 0.022, 0, 0, this.sniperBoltGroup, 0, 0, Math.PI / 2);
    addPart(new THREE.SphereGeometry(0.013, 8, 8), matteCharcoal, 0.05, 0, 0, this.sniperBoltGroup);

    this.sniperMagGroup.position.set(0, -0.082, -0.1);
    this.sniperGroup.add(this.sniperMagGroup);
    addPart(new THREE.BoxGeometry(0.04, 0.1, 0.088), matteCharcoal, 0, 0, 0, this.sniperMagGroup);

    this.sniperEjectAnchor.position.set(0.044, 0.022, -0.04);
    this.sniperGroup.add(this.sniperEjectAnchor);
    this.sniperMuzzleAnchor.position.set(0, 0.02, -1.09);
    this.sniperGroup.add(this.sniperMuzzleAnchor);

    // ==================== 4. TACTICAL PISTOL (P226-TAC) ====================
    // Frame + Grip
    addPart(new THREE.BoxGeometry(0.042, 0.036, 0.24), polymer, 0, -0.005, -0.05, this.pistolGroup);
    addPart(new THREE.BoxGeometry(0.04, 0.135, 0.056), polymer, 0, -0.085, 0.03, this.pistolGroup, -0.26);
    // Trigger guard + underbarrel laser/light module
    addPart(new THREE.BoxGeometry(0.024, 0.024, 0.055), polymer, 0, -0.036, -0.04, this.pistolGroup);
    addPart(new THREE.BoxGeometry(0.034, 0.028, 0.075), matteCharcoal, 0, -0.032, -0.13, this.pistolGroup);

    // Blowback Slide + 3-dot tritium sights (top at y = 0.044)
    this.pistolSlideGroup.position.set(0, 0.024, -0.05);
    this.pistolGroup.add(this.pistolSlideGroup);
    addPart(new THREE.BoxGeometry(0.044, 0.036, 0.245), gunmetal, 0, 0, 0, this.pistolSlideGroup);
    // Rear sight notch + green tritium dots
    addPart(new THREE.BoxGeometry(0.012, 0.012, 0.014), matteCharcoal, -0.012, 0.021, 0.1, this.pistolSlideGroup);
    addPart(new THREE.BoxGeometry(0.012, 0.012, 0.014), matteCharcoal, 0.012, 0.021, 0.1, this.pistolSlideGroup);
    addPart(new THREE.SphereGeometry(0.0024, 6, 6), tritiumGreenMat, -0.012, 0.022, 0.108, this.pistolSlideGroup);
    addPart(new THREE.SphereGeometry(0.0024, 6, 6), tritiumGreenMat, 0.012, 0.022, 0.108, this.pistolSlideGroup);
    // Front crimson tritium blade
    addPart(new THREE.BoxGeometry(0.006, 0.012, 0.014), matteCharcoal, 0, 0.021, -0.11, this.pistolSlideGroup);
    addPart(new THREE.SphereGeometry(0.0028, 6, 6), redDotMat, 0, 0.023, -0.103, this.pistolSlideGroup);
    // Threaded barrel tip
    addPart(new THREE.CylinderGeometry(0.011, 0.011, 0.045, 10), matteCharcoal, 0, 0.002, -0.135, this.pistolSlideGroup, Math.PI / 2);

    this.pistolMagGroup.position.set(0, -0.09, 0.032);
    this.pistolGroup.add(this.pistolMagGroup);
    addPart(new THREE.BoxGeometry(0.032, 0.12, 0.044), matteCharcoal, 0, 0, 0, this.pistolMagGroup, -0.26);

    this.pistolEjectAnchor.position.set(0.026, 0.028, -0.04);
    this.pistolGroup.add(this.pistolEjectAnchor);
    this.pistolMuzzleAnchor.position.set(0, 0.024, -0.21);
    this.pistolGroup.add(this.pistolMuzzleAnchor);

    // ==================== SHARED MUZZLE FLASH & IR LASER ====================
    this.muzzleFlashGroup.position.copy(this.rifleMuzzleAnchor.position);
    this.muzzleFlashGroup.visible = false;
    this.animPivot.add(this.muzzleFlashGroup);

    const flashOuterMat = new THREE.MeshBasicMaterial({
      color: 0xffaa44,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const flashCoreMat = new THREE.MeshBasicMaterial({
      color: 0xfff0d4,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });

    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.068), flashOuterMat);
      fin.rotation.z = (i * Math.PI) / 3;
      this.muzzleFlashGroup.add(fin);
    }
    const flashCone = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.18, 6), flashCoreMat);
    flashCone.rotation.x = -Math.PI / 2;
    flashCone.position.z = -0.08;
    this.muzzleFlashGroup.add(flashCone);

    const flashGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getSharedGlowTexture(),
        color: 0xff9b3d,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    flashGlow.scale.setScalar(0.55);
    this.muzzleFlashGroup.add(flashGlow);

    addPart(new THREE.BoxGeometry(0.026, 0.018, 0.065), polymer, -0.036, 0.002, -0.31, this.rifleGroup);
    const laserGeo = new THREE.CylinderGeometry(0.0022, 0.0022, 1, 6);
    laserGeo.rotateX(Math.PI / 2);
    laserGeo.translate(0, 0, -0.5);
    const laserMat = new THREE.MeshBasicMaterial({
      color: 0x4cff72,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.irLaserMesh = new THREE.Mesh(laserGeo, laserMat);
    this.irLaserMesh.position.set(-0.036, 0.002, -0.345);
    this.irLaserMesh.scale.set(1, 1, 24);
    this.irLaserMesh.visible = false;
    this.animPivot.add(this.irLaserMesh);

    camera.add(this.root);
  }

  public setNvgLaserActive(active: boolean): void {
    this.irLaserMesh.visible = active && !this.reloading && !this.isSniperScoped();
  }

  public updateLaserDistance(worldDistance: number): void {
    const localDist = Math.max(0.5, Math.min(45, worldDistance / 0.66));
    this.irLaserMesh.scale.set(1, 1, localDist);
  }

  public setVisible(visible: boolean): void {
    this.baseVisible = visible;
    this.root.visible = visible && !this.isSniperScoped();
  }

  public getActiveWeapon(): WeaponType {
    return this.activeWeapon;
  }

  public getAdsProgress(): number {
    return this.adsProgress;
  }

  public isSniperScoped(): boolean {
    return this.activeWeapon === 'sniper' && this.adsProgress > 0.72 && !this.reloading;
  }

  public switchTo(type: WeaponType): boolean {
    if (this.activeWeapon === type) return false;
    this.activeWeapon = type;
    this.reloading = false;
    this.reloadElapsed = 0;
    this.pumpTimer = 0;
    this.boltTimer = 0;
    this.pistolSlideTimer = 0;
    this.switchTimer = this.switchDuration;

    this.rifleGroup.visible = type === 'rifle';
    this.shotgunGroup.visible = type === 'shotgun';
    this.sniperGroup.visible = type === 'sniper';
    this.pistolGroup.visible = type === 'pistol';

    this.reloadDuration =
      type === 'rifle' ? 1.45 : type === 'shotgun' ? 1.6 : type === 'sniper' ? 1.85 : 1.15;
    return true;
  }

  public isSwitching(): boolean {
    return this.switchTimer > 0;
  }

  public triggerThrowDip(): void {
    this.switchTimer = this.switchDuration;
  }

  public triggerShot(): void {
    const muzzleAnchors: Record<WeaponType, THREE.Object3D> = {
      rifle: this.rifleMuzzleAnchor,
      shotgun: this.shotgunMuzzleAnchor,
      sniper: this.sniperMuzzleAnchor,
      pistol: this.pistolMuzzleAnchor,
    };
    const anchor = muzzleAnchors[this.activeWeapon];
    this.muzzleFlashGroup.position.copy(anchor.position);

    if (this.activeWeapon === 'shotgun') {
      this.recoilZ = 0.145;
      this.recoilPitch = 0.19;
      this.recoilRoll = (Math.random() - 0.5) * 0.08;
      this.pumpTimer = this.pumpDuration;
      this.muzzleFlashGroup.scale.setScalar(1.45);
    } else if (this.activeWeapon === 'sniper') {
      this.recoilZ = 0.16;
      this.recoilPitch = 0.22;
      this.recoilRoll = (Math.random() - 0.5) * 0.05;
      this.boltTimer = this.boltDuration;
      this.muzzleFlashGroup.scale.setScalar(1.1);
    } else if (this.activeWeapon === 'pistol') {
      this.recoilZ = 0.065;
      this.recoilPitch = 0.09;
      this.recoilRoll = (Math.random() - 0.5) * 0.04;
      this.pistolSlideTimer = 0.11;
      this.muzzleFlashGroup.scale.setScalar(0.65);
    } else {
      this.recoilZ = Math.min(0.095, this.recoilZ + 0.072);
      this.recoilPitch = Math.min(0.13, this.recoilPitch + 0.065);
      this.recoilRoll = (Math.random() - 0.5) * 0.055;
      this.muzzleFlashGroup.scale.setScalar(0.85 + Math.random() * 0.45);
    }

    this.flashTimer = 0.05;
    this.muzzleFlashGroup.visible = !this.isSniperScoped();
    this.muzzleFlashGroup.rotation.z = Math.random() * Math.PI * 2;
  }

  public startReload(): boolean {
    if (this.reloading || this.switchTimer > 0) return false;
    this.reloading = true;
    this.reloadElapsed = 0;
    return true;
  }

  public isReloading(): boolean {
    return this.reloading;
  }

  public getReloadProgress(): number {
    return this.reloading ? Math.min(1, this.reloadElapsed / this.reloadDuration) : 0;
  }

  public getMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    const anchors: Record<WeaponType, THREE.Object3D> = {
      rifle: this.rifleMuzzleAnchor,
      shotgun: this.shotgunMuzzleAnchor,
      sniper: this.sniperMuzzleAnchor,
      pistol: this.pistolMuzzleAnchor,
    };
    const anchor = anchors[this.activeWeapon];
    anchor.updateWorldMatrix(true, false);
    return anchor.getWorldPosition(out);
  }

  public getEjectWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    const anchors: Record<WeaponType, THREE.Object3D> = {
      rifle: this.rifleEjectAnchor,
      shotgun: this.shotgunEjectAnchor,
      sniper: this.sniperEjectAnchor,
      pistol: this.pistolEjectAnchor,
    };
    const anchor = anchors[this.activeWeapon];
    anchor.updateWorldMatrix(true, false);
    return anchor.getWorldPosition(out);
  }

  public update(dt: number, move: PlayerMoveState, aiming: boolean): boolean {
    let reloadCompleted = false;

    // 0. Smooth ADS transition
    const targetAds = aiming && !this.reloading && this.switchTimer <= 0 ? 1 : 0;
    this.adsProgress = THREE.MathUtils.lerp(this.adsProgress, targetAds, Math.min(1, dt * 13));

    this.root.position.lerpVectors(
      this.restPositions[this.activeWeapon],
      this.adsPositions[this.activeWeapon],
      this.adsProgress
    );
    this.root.visible = this.baseVisible && !this.isSniperScoped();

    // 1. Mouse sway (reduced during ADS)
    const swayMult = 1 - 0.72 * this.adsProgress;
    const targetSwayX = THREE.MathUtils.clamp(-move.lookDeltaX * 0.00075 * swayMult, -0.045, 0.045);
    const targetSwayY = THREE.MathUtils.clamp(move.lookDeltaY * 0.00075 * swayMult, -0.045, 0.045);
    const swayLerp = Math.min(1, dt * 12);
    this.swayX = THREE.MathUtils.lerp(this.swayX, targetSwayX, swayLerp);
    this.swayY = THREE.MathUtils.lerp(this.swayY, targetSwayY, swayLerp);

    // 2. Walk / sprint / crouch bob (greatly damped during ADS)
    const speedRatio = move.grounded ? Math.min(1.35, move.horizontalSpeed / 7.2) : 0;
    if (speedRatio > 0.05) {
      const bobFreq = move.sprinting ? 13.8 : move.crouching ? 7.2 : 9.6;
      this.bobTimer += dt * bobFreq;
    } else {
      this.bobTimer += dt * 1.7;
    }

    const bobScale = (move.crouching ? 0.55 : 1.0) * (1 - 0.7 * this.adsProgress);
    const idleBreath = Math.sin(this.bobTimer) * 0.002 * (1 - 0.65 * this.adsProgress);
    const bobX = Math.cos(this.bobTimer * 0.5) * 0.015 * speedRatio * bobScale;
    const bobY = Math.abs(Math.sin(this.bobTimer)) * -0.018 * speedRatio * bobScale + idleBreath;
    const slideDipY = move.sliding && this.adsProgress < 0.25 ? -0.024 : 0;
    const sprintCant =
      !this.reloading && this.adsProgress < 0.22
        ? move.sliding
          ? 0.26
          : move.sprinting
            ? -0.18
            : 0
        : 0;

    this.swayPivot.position.set(this.swayX + bobX, this.swayY + bobY + slideDipY, 0);
    this.swayPivot.rotation.set(
      this.swayY * 1.35,
      this.swayX * 1.55,
      THREE.MathUtils.lerp(this.swayPivot.rotation.z, sprintCant, Math.min(1, dt * 10))
    );

    // 3. Recoil spring recovery
    const recDecay = Math.min(1, dt * (this.activeWeapon === 'shotgun' || this.activeWeapon === 'sniper' ? 11 : 16));
    this.recoilZ = THREE.MathUtils.lerp(this.recoilZ, 0, recDecay);
    this.recoilPitch = THREE.MathUtils.lerp(this.recoilPitch, 0, recDecay);
    this.recoilRoll = THREE.MathUtils.lerp(this.recoilRoll, 0, recDecay);

    // 4. Muzzle flash decay
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.muzzleFlashGroup.visible = false;
      }
    }

    // 5. Switch animation dip
    let switchY = 0;
    let switchRotX = 0;
    if (this.switchTimer > 0) {
      this.switchTimer = Math.max(0, this.switchTimer - dt);
      const t = this.switchTimer / this.switchDuration;
      switchY = -0.18 * t;
      switchRotX = -0.35 * t;
    }

    // 6. Weapon-specific cycling animations
    let pumpOffsetZ = 0;
    if (this.pumpTimer > 0) {
      this.pumpTimer = Math.max(0, this.pumpTimer - dt);
      const ep = this.pumpDuration - this.pumpTimer;
      if (ep >= 0.2 && ep <= 0.48) {
        pumpOffsetZ = Math.sin(((ep - 0.2) / 0.28) * Math.PI) * 0.11;
      }
    }
    this.pumpSlideGroup.position.set(0, -0.024, -0.38 + pumpOffsetZ);

    let boltOffsetZ = 0;
    let boltRotZ = 0;
    if (this.boltTimer > 0) {
      this.boltTimer = Math.max(0, this.boltTimer - dt);
      const eb = this.boltDuration - this.boltTimer;
      if (eb >= 0.18 && eb <= 0.72) {
        const bt = (eb - 0.18) / 0.54;
        boltRotZ = Math.sin(bt * Math.PI) * 0.9;
        boltOffsetZ = Math.sin(bt * Math.PI) * 0.085;
      }
    }
    this.sniperBoltGroup.position.set(0.04, 0.025, 0.06 + boltOffsetZ);
    this.sniperBoltGroup.rotation.z = boltRotZ;

    let slideOffsetZ = 0;
    if (this.pistolSlideTimer > 0) {
      this.pistolSlideTimer = Math.max(0, this.pistolSlideTimer - dt);
      slideOffsetZ = Math.sin((this.pistolSlideTimer / 0.11) * Math.PI) * 0.045;
    }
    this.pistolSlideGroup.position.set(0, 0.024, -0.05 + slideOffsetZ);

    // 7. Reload animation
    let reloadPosY = 0;
    let reloadRotX = 0;
    let reloadRotY = 0;
    let reloadRotZ = 0;
    let magDropY = 0;
    let magTiltX = 0;
    let chargeOffsetZ = 0;

    if (this.reloading) {
      this.reloadElapsed += dt;
      const p = Math.min(1, this.reloadElapsed / this.reloadDuration);

      if (this.activeWeapon === 'rifle' || this.activeWeapon === 'sniper' || this.activeWeapon === 'pistol') {
        const tiltEnv = Math.sin(Math.min(1, p / 0.85) * Math.PI);
        reloadPosY = -0.055 * tiltEnv;
        reloadRotX = -0.2 * tiltEnv;
        reloadRotY = 0.28 * tiltEnv;
        reloadRotZ = 0.4 * tiltEnv;

        if (p < 0.28) {
          const t = p / 0.28;
          magDropY = -0.26 * t * t;
          magTiltX = 0.32 * t;
        } else if (p < 0.6) {
          const t = (p - 0.28) / 0.32;
          const ease = 1 - Math.pow(1 - t, 3);
          magDropY = -0.26 * (1 - ease);
          magTiltX = 0.32 * (1 - ease);
        } else if (p < 0.68) {
          reloadPosY += Math.sin(((p - 0.6) / 0.08) * Math.PI) * 0.02;
        }

        if (this.activeWeapon === 'rifle' && p >= 0.72 && p < 0.94) {
          chargeOffsetZ = Math.sin(((p - 0.72) / 0.22) * Math.PI) * 0.075;
        }
      } else {
        const tiltEnv = Math.sin(Math.min(1, p / 0.9) * Math.PI);
        reloadPosY = -0.04 * tiltEnv;
        reloadRotX = 0.18 * tiltEnv;
        reloadRotY = -0.25 * tiltEnv;
        reloadRotZ = -0.58 * tiltEnv;
        if (p < 0.75) {
          reloadPosY += Math.abs(Math.sin(p * Math.PI * 4)) * 0.018;
        } else {
          this.pumpSlideGroup.position.z = -0.38 + Math.sin(((p - 0.75) / 0.25) * Math.PI) * 0.11;
        }
      }

      if (this.reloadElapsed >= this.reloadDuration) {
        this.reloading = false;
        this.reloadElapsed = 0;
        reloadCompleted = true;
      }
    }

    this.animPivot.position.set(0, reloadPosY + switchY, this.recoilZ);
    this.animPivot.rotation.set(
      this.recoilPitch + reloadRotX + switchRotX,
      reloadRotY,
      this.recoilRoll + reloadRotZ
    );

    this.magazineGroup.position.set(0, -0.088 + magDropY, -0.092);
    this.magazineGroup.rotation.set(magTiltX, 0, 0);
    this.sniperMagGroup.position.set(0, -0.082 + magDropY * 0.85, -0.1);
    this.pistolMagGroup.position.set(0, -0.09 + magDropY * 0.7, 0.032);
    this.chargingHandle.position.set(0.042, 0.024, -0.055 + chargeOffsetZ);

    return reloadCompleted;
  }
}
