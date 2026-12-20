import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { getSharedContactShadowTexture } from './ProceduralTextures';

export type TeamColor = 'red' | 'green';
export type SoldierRole = 'rusher' | 'rifleman' | 'ally';

export interface SoldierRig {
  root: THREE.Group;
  upperBodyPivot: THREE.Group;
  headGroup: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightKneePivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  muzzlePoint: THREE.Object3D;
  irLaserMesh: THREE.Mesh;
  visorMat: THREE.MeshStandardMaterial;
  armorMat: THREE.MeshStandardMaterial;
  hitMeshes: THREE.Object3D[];
  mixer: THREE.AnimationMixer | null;
  clips: Record<string, THREE.AnimationAction>;
  setAnimState: (
    dt: number,
    horizSpeed: number,
    strafeAmount: number,
    isAiming: boolean,
    staggerRatio: number
  ) => void;
  playDeathAnim: (deathTimer: number, fallTiltDir: number) => void;
}

interface ManifestData {
  model?: string;
}

/**
 * Factory & optional GLB loader for 1.8m anatomical humanoid tactical soldiers.
 * Automatically swaps in `public/models/soldier.glb` when configured in manifest.json.
 */
export class SoldierModelFactory {
  private static glbTemplate: GLTF | null = null;
  private static preloadAttempted = false;
  private static readonly geoCache = new Map<string, THREE.BufferGeometry>();
  private static contactShadowMat: THREE.MeshBasicMaterial | null = null;

  private static getGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.geoCache.get(key);
    if (!g) {
      g = make();
      this.geoCache.set(key, g);
    }
    return g;
  }

  private static attachContactShadow(root: THREE.Group): void {
    if (!this.contactShadowMat) {
      this.contactShadowMat = new THREE.MeshBasicMaterial({
        map: getSharedContactShadowTexture(),
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
    }
    const disc = new THREE.Mesh(
      this.getGeo('contactShadow', () => new THREE.PlaneGeometry(0.95, 0.95)),
      this.contactShadowMat
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.03;
    disc.userData = { nonSolid: true };
    root.add(disc);
  }

  public static async preloadOptionalGLB(): Promise<void> {
    if (this.preloadAttempted) return;
    this.preloadAttempted = true;

    try {
      const res = await fetch('./models/manifest.json', { cache: 'no-store' });
      if (!res.ok) return;
      const manifest = (await res.json()) as ManifestData;
      if (!manifest.model) return;

      const loader = new GLTFLoader();
      this.glbTemplate = await loader.loadAsync(`./models/${manifest.model}`);
    } catch {
      this.glbTemplate = null;
    }
  }

  public static createSoldier(
    entityId: number,
    team: TeamColor,
    role: SoldierRole
  ): SoldierRig {
    if (this.glbTemplate) {
      return this.instantiateFromGLB(this.glbTemplate, entityId, team);
    }
    return this.buildAnatomicalProcedural(entityId, team, role);
  }

  private static instantiateFromGLB(
    gltf: GLTF,
    entityId: number,
    team: TeamColor
  ): SoldierRig {
    const root = new THREE.Group();
    root.userData = { entityId, team };
    this.attachContactShadow(root);
    const cloned = SkeletonUtils.clone(gltf.scene) as THREE.Group;
    root.add(cloned);

    const hitMeshes: THREE.Object3D[] = [];
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x202328, roughness: 0.7 });
    const visorMat = new THREE.MeshStandardMaterial({
      color: team === 'red' ? 0xff2233 : 0x22c55e,
      emissive: team === 'red' ? 0xff1122 : 0x16a34a,
      emissiveIntensity: 2.2,
    });

    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const isHead = /head|helmet|neck/i.test(mesh.name);
        mesh.userData = {
          entityId,
          enemyId: entityId,
          team,
          hitZone: isHead ? 'head' : 'body',
          isHead,
        };
        hitMeshes.push(mesh);
      }
    });

    const muzzlePoint = new THREE.Object3D();
    muzzlePoint.position.set(0.2, 1.32, 0.78);
    root.add(muzzlePoint);

    const irLaserMesh = this.createIrLaserMesh(team);
    irLaserMesh.visible = false;
    muzzlePoint.add(irLaserMesh);

    // Attach upper-arm team armbands onto root/bones if found
    const bandColor = team === 'red' ? 0xdc2626 : 0x16a34a;
    const bandMat = new THREE.MeshStandardMaterial({
      color: bandColor,
      emissive: bandColor,
      emissiveIntensity: 0.35,
      roughness: 0.55,
    });
    for (const sx of [-0.26, 0.26]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.085, 12), bandMat);
      band.position.set(sx, 1.28, 0);
      root.add(band);
    }

    const mixer = gltf.animations.length > 0 ? new THREE.AnimationMixer(cloned) : null;
    const clips: Record<string, THREE.AnimationAction> = {};
    if (mixer) {
      for (const clip of gltf.animations) {
        clips[clip.name.toLowerCase()] = mixer.clipAction(clip);
      }
      clips['idle']?.play();
    }

    const dummy = new THREE.Group();

    return {
      root,
      upperBodyPivot: dummy,
      headGroup: dummy,
      leftLegPivot: dummy,
      rightLegPivot: dummy,
      leftKneePivot: dummy,
      rightKneePivot: dummy,
      leftArmPivot: dummy,
      rightArmPivot: dummy,
      muzzlePoint,
      irLaserMesh,
      visorMat,
      armorMat,
      hitMeshes,
      mixer,
      clips,
      setAnimState: (dt, horizSpeed) => {
        if (mixer) {
          mixer.update(dt);
          if (horizSpeed > 0.5 && clips['run']) {
            clips['run'].play();
          } else if (clips['idle']) {
            clips['idle'].play();
          }
        }
      },
      playDeathAnim: (deathTimer, fallTiltDir) => {
        if (clips['death'] && deathTimer < 0.05) {
          clips['death'].reset().setLoop(THREE.LoopOnce, 1).play();
          clips['death'].clampWhenFinished = true;
        } else {
          const t = Math.min(1, deathTimer / 0.4);
          root.rotation.x = t * Math.PI * 0.48;
          root.rotation.z = t * fallTiltDir * 0.3;
        }
      },
    };
  }

  private static buildAnatomicalProcedural(
    entityId: number,
    team: TeamColor,
    role: SoldierRole
  ): SoldierRig {
    const root = new THREE.Group();
    root.userData = { entityId, team };
    this.attachContactShadow(root);
    const hitMeshes: THREE.Object3D[] = [];

    const tagHit = (mesh: THREE.Mesh, zone: 'head' | 'body'): void => {
      mesh.userData = {
        entityId,
        enemyId: entityId,
        team,
        hitZone: zone,
        isHead: zone === 'head',
      };
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      hitMeshes.push(mesh);
    };

    // Palette
    const fatiguesColor =
      role === 'ally' ? 0x262b26 : role === 'rifleman' ? 0x202328 : 0x181a1e;
    const armorColor =
      role === 'ally' ? 0x1c211d : role === 'rifleman' ? 0x262a30 : 0x15171b;
    const teamColorHex = team === 'red' ? 0xdc2626 : 0x16a34a;

    const fatiguesMat = new THREE.MeshStandardMaterial({
      color: fatiguesColor,
      roughness: 0.85,
      metalness: 0.08,
    });
    const armorMat = new THREE.MeshStandardMaterial({
      color: armorColor,
      roughness: 0.62,
      metalness: 0.32,
    });
    const gearMat = new THREE.MeshStandardMaterial({
      color: 0x131518,
      roughness: 0.78,
      metalness: 0.2,
    });
    const teamBandMat = new THREE.MeshStandardMaterial({
      color: teamColorHex,
      emissive: teamColorHex,
      emissiveIntensity: 0.42,
      roughness: 0.5,
      metalness: 0.1,
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: team === 'red' ? 0xff2233 : 0x22d3ee,
      emissive: team === 'red' ? 0xff1122 : 0x10b981,
      emissiveIntensity: team === 'red' ? 2.6 : 1.7,
      roughness: 0.2,
      metalness: 0.3,
    });
    const gunMat = new THREE.MeshStandardMaterial({
      color: 0x121417,
      roughness: 0.45,
      metalness: 0.82,
    });

    // ---------------- PELVIS & BELT (0.88m - 0.98m) ----------------
    const pelvis = new THREE.Mesh(
      this.getGeo('pelvis', () => new THREE.CylinderGeometry(0.145, 0.15, 0.14, 8)),
      fatiguesMat
    );
    pelvis.scale.set(1.08, 1, 0.78);
    pelvis.position.set(0, 0.92, 0);
    tagHit(pelvis, 'body');
    root.add(pelvis);

    const belt = new THREE.Mesh(
      this.getGeo('belt', () => new THREE.CylinderGeometry(0.156, 0.156, 0.06, 8)),
      gearMat
    );
    belt.scale.set(1.08, 1, 0.82);
    belt.position.set(0, 0.97, 0);
    tagHit(belt, 'body');
    root.add(belt);

    // Drop-leg holster on right thigh
    const holster = new THREE.Mesh(
      this.getGeo('holster', () => new THREE.CapsuleGeometry(0.032, 0.08, 3, 6)),
      gearMat
    );
    holster.position.set(-0.15, 0.74, 0.02);
    root.add(holster);

    // ---------------- LEGS (0.00m - 0.90m) ----------------
    const buildLeg = (side: -1 | 1): { hip: THREE.Group; knee: THREE.Group } => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.105, 0.88, 0);
      root.add(hip);

      // Hip ball joint
      const hipJoint = new THREE.Mesh(
        this.getGeo('hipJoint', () => new THREE.SphereGeometry(0.072, 7, 6)),
        fatiguesMat
      );
      hip.add(hipJoint);

      // Muscular tapered thigh
      const thigh = new THREE.Mesh(
        this.getGeo('thigh', () => new THREE.CylinderGeometry(0.076, 0.058, 0.4, 8)),
        fatiguesMat
      );
      thigh.position.set(0, -0.2, 0);
      tagHit(thigh, 'body');
      hip.add(thigh);

      // Knee joint + curved knee pad
      const knee = new THREE.Group();
      knee.position.set(0, -0.4, 0);
      hip.add(knee);

      const kneePad = new THREE.Mesh(
        this.getGeo('kneePad', () => new THREE.SphereGeometry(0.062, 7, 6, 0, Math.PI * 2, 0, Math.PI * 0.6)),
        gearMat
      );
      kneePad.rotation.x = Math.PI / 2;
      kneePad.position.set(0, 0, 0.022);
      tagHit(kneePad, 'body');
      knee.add(kneePad);

      // Shin / calf
      const shin = new THREE.Mesh(
        this.getGeo('shin', () => new THREE.CylinderGeometry(0.056, 0.044, 0.36, 8)),
        fatiguesMat
      );
      shin.position.set(0, -0.18, 0);
      tagHit(shin, 'body');
      knee.add(shin);

      // Tactical combat boot
      const bootShaft = new THREE.Mesh(
        this.getGeo('bootShaft', () => new THREE.CylinderGeometry(0.048, 0.046, 0.12, 8)),
        gearMat
      );
      bootShaft.position.set(0, -0.37, 0);
      knee.add(bootShaft);

      const bootFoot = new THREE.Mesh(
        this.getGeo('bootFoot', () => new THREE.CapsuleGeometry(0.042, 0.12, 3, 6)),
        gearMat
      );
      bootFoot.rotation.x = Math.PI / 2;
      bootFoot.scale.set(1.05, 1, 0.72);
      bootFoot.position.set(0, -0.44, 0.05);
      tagHit(bootFoot, 'body');
      knee.add(bootFoot);

      return { hip, knee };
    };

    const leftLeg = buildLeg(-1);
    const rightLeg = buildLeg(1);

    // ---------------- UPPER BODY / TORSO (0.96m - 1.48m) ----------------
    const upperBodyPivot = new THREE.Group();
    upperBodyPivot.position.set(0, 0.96, 0);
    root.add(upperBodyPivot);

    // Anatomical Lathe Torso profile (cached)
    const torsoGeo = this.getGeo('torso', () => {
      const torsoProfile = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.145, 0.02),
        new THREE.Vector2(0.138, 0.13),
        new THREE.Vector2(0.175, 0.30),
        new THREE.Vector2(0.185, 0.41),
        new THREE.Vector2(0.13, 0.48),
        new THREE.Vector2(0.06, 0.51),
      ];
      return new THREE.LatheGeometry(torsoProfile, 10);
    });
    const torsoMesh = new THREE.Mesh(torsoGeo, fatiguesMat);
    torsoMesh.scale.set(1.05, 1, 0.68);
    tagHit(torsoMesh, 'body');
    upperBodyPivot.add(torsoMesh);

    // Plate Carrier Tactical Vest
    const vestMain = new THREE.Mesh(
      this.getGeo('vestMain', () => new THREE.CylinderGeometry(0.185, 0.16, 0.35, 9)),
      armorMat
    );
    vestMain.scale.set(1.06, 1, 0.76);
    vestMain.position.set(0, 0.29, 0.005);
    tagHit(vestMain, 'body');
    upperBodyPivot.add(vestMain);

    // Front mag pouches
    const pouchGeo = this.getGeo('pouch', () => new THREE.CapsuleGeometry(0.026, 0.075, 3, 5));
    for (const px of [-0.075, 0, 0.075]) {
      const pouch = new THREE.Mesh(pouchGeo, gearMat);
      pouch.position.set(px, 0.19, 0.135);
      upperBodyPivot.add(pouch);
    }

    // Team Chest Patch
    const chestPatch = new THREE.Mesh(
      this.getGeo('chestPatch', () => new THREE.BoxGeometry(0.095, 0.045, 0.016)),
      teamBandMat
    );
    chestPatch.position.set(0, 0.37, 0.136);
    upperBodyPivot.add(chestPatch);

    // Tactical Backpack
    const pack = new THREE.Mesh(
      this.getGeo('pack', () => new THREE.CapsuleGeometry(0.105, 0.18, 4, 7)),
      gearMat
    );
    pack.scale.set(1.15, 1, 0.65);
    pack.position.set(0, 0.28, -0.155);
    tagHit(pack, 'body');
    upperBodyPivot.add(pack);

    // Heavy ballistic collar / shoulder pads for rifleman & ally
    if (role !== 'rusher') {
      const pauldronGeo = this.getGeo(
        'pauldron',
        () => new THREE.SphereGeometry(0.088, 7, 6, 0, Math.PI * 2, 0, Math.PI * 0.55)
      );
      for (const sx of [-0.21, 0.21]) {
        const pauldron = new THREE.Mesh(pauldronGeo, armorMat);
        pauldron.rotation.z = sx > 0 ? -0.45 : 0.45;
        pauldron.position.set(sx, 0.43, 0);
        tagHit(pauldron, 'body');
        upperBodyPivot.add(pauldron);
      }
    }

    // ---------------- HEAD & CURVED TACTICAL HELMET (1.48m - 1.80m) ----------------
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.51, 0);
    upperBodyPivot.add(headGroup);

    const neck = new THREE.Mesh(
      this.getGeo('neck', () => new THREE.CylinderGeometry(0.052, 0.058, 0.09, 7)),
      gearMat
    );
    neck.position.set(0, 0.04, 0);
    tagHit(neck, 'head');
    headGroup.add(neck);

    const cranium = new THREE.Mesh(
      this.getGeo('cranium', () => new THREE.SphereGeometry(0.105, 9, 8)),
      gearMat
    );
    cranium.scale.set(0.92, 1.08, 1.02);
    cranium.position.set(0, 0.17, 0.005);
    tagHit(cranium, 'head');
    headGroup.add(cranium);

    const helmetDome = new THREE.Mesh(
      this.getGeo('helmetDome', () => new THREE.SphereGeometry(0.122, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58)),
      armorMat
    );
    helmetDome.scale.set(0.98, 1.04, 1.08);
    helmetDome.position.set(0, 0.185, -0.005);
    helmetDome.rotation.x = -0.14;
    tagHit(helmetDome, 'head');
    headGroup.add(helmetDome);

    const hPatchGeo = this.getGeo('hPatch', () => new THREE.BoxGeometry(0.014, 0.036, 0.058));
    for (const hx of [-0.116, 0.116]) {
      const hPatch = new THREE.Mesh(hPatchGeo, teamBandMat);
      hPatch.position.set(hx, 0.21, -0.01);
      headGroup.add(hPatch);
    }

    const shroud = new THREE.Mesh(
      this.getGeo('shroud', () => new THREE.BoxGeometry(0.046, 0.044, 0.025)),
      gearMat
    );
    shroud.position.set(0, 0.245, 0.118);
    headGroup.add(shroud);

    if (role === 'rusher') {
      const goggleGeo = this.getGeo('goggle', () => new THREE.CylinderGeometry(0.028, 0.028, 0.065, 7));
      for (const gx of [-0.042, 0.042]) {
        const goggle = new THREE.Mesh(goggleGeo, visorMat);
        goggle.rotation.x = Math.PI / 2;
        goggle.position.set(gx, 0.19, 0.11);
        tagHit(goggle, 'head');
        headGroup.add(goggle);
      }
    } else {
      const visor = new THREE.Mesh(
        this.getGeo('visor', () => new THREE.CylinderGeometry(0.106, 0.106, 0.046, 9, 1, false, -0.75, 1.5)),
        visorMat
      );
      visor.position.set(0, 0.185, 0.022);
      tagHit(visor, 'head');
      headGroup.add(visor);
    }

    // ---------------- ARTICULATED ARMS, TEAM ARMBANDS & HELD RIFLE ----------------
    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.22, 0.41, 0);
    upperBodyPivot.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.22, 0.41, 0);
    upperBodyPivot.add(rightArmPivot);

    const shoulderGeo = this.getGeo('shoulder', () => new THREE.SphereGeometry(0.066, 7, 6));
    const upperArmGeo = this.getGeo('upperArm', () => new THREE.CylinderGeometry(0.052, 0.045, 0.26, 7));
    const armbandGeo = this.getGeo('armband', () => new THREE.CylinderGeometry(0.054, 0.052, 0.082, 8));
    const forearmGeo = this.getGeo('forearm', () => new THREE.CylinderGeometry(0.043, 0.036, 0.25, 7));
    const handGeo = this.getGeo('hand', () => new THREE.SphereGeometry(0.038, 6, 6));

    const buildArm = (pivot: THREE.Group, isRight: boolean): void => {
      const shoulder = new THREE.Mesh(shoulderGeo, fatiguesMat);
      pivot.add(shoulder);

      const upperArm = new THREE.Mesh(upperArmGeo, fatiguesMat);
      upperArm.position.set(0, -0.13, 0);
      tagHit(upperArm, 'body');
      pivot.add(upperArm);

      const armband = new THREE.Mesh(armbandGeo, teamBandMat);
      armband.position.set(0, -0.115, 0);
      tagHit(armband, 'body');
      pivot.add(armband);

      const forearm = new THREE.Mesh(forearmGeo, fatiguesMat);
      forearm.rotation.x = isRight ? -0.95 : -1.15;
      forearm.position.set(isRight ? -0.04 : 0.09, -0.28, 0.11);
      tagHit(forearm, 'body');
      pivot.add(forearm);

      const hand = new THREE.Mesh(handGeo, gearMat);
      hand.position.set(isRight ? -0.07 : 0.16, -0.34, 0.24);
      pivot.add(hand);
    };

    buildArm(leftArmPivot, false);
    buildArm(rightArmPivot, true);

    // Held Tactical Carbine attached to upperBodyPivot in natural shouldered grip
    const weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.14, 0.24, 0.28);
    upperBodyPivot.add(weaponGroup);

    const gunLen = role === 'rusher' ? 0.56 : 0.72;
    const gunReceiver = new THREE.Mesh(
      this.getGeo('gunReceiver', () => new THREE.BoxGeometry(0.052, 0.085, 0.34)),
      gunMat
    );
    weaponGroup.add(gunReceiver);

    const barrelKey = role === 'rusher' ? 'gunBarrelShort' : 'gunBarrelLong';
    const gunBarrel = new THREE.Mesh(
      this.getGeo(barrelKey, () => new THREE.CylinderGeometry(0.014, 0.016, gunLen * 0.55, 6)),
      gunMat
    );
    gunBarrel.rotation.x = Math.PI / 2;
    gunBarrel.position.set(0, 0.015, gunLen * 0.45);
    weaponGroup.add(gunBarrel);

    const gunMag = new THREE.Mesh(
      this.getGeo('gunMag', () => new THREE.BoxGeometry(0.03, 0.13, 0.05)),
      gunMat
    );
    gunMag.position.set(0, -0.09, 0.05);
    gunMag.rotation.x = 0.18;
    weaponGroup.add(gunMag);

    const gunStock = new THREE.Mesh(
      this.getGeo('gunStock', () => new THREE.BoxGeometry(0.042, 0.09, 0.22)),
      gearMat
    );
    gunStock.position.set(0, -0.01, -0.22);
    weaponGroup.add(gunStock);

    const muzzlePoint = new THREE.Object3D();
    muzzlePoint.position.set(0, 0.015, gunLen * 0.75);
    weaponGroup.add(muzzlePoint);

    const irLaserMesh = this.createIrLaserMesh(team);
    irLaserMesh.visible = false;
    muzzlePoint.add(irLaserMesh);

    let walkPhase = Math.random() * Math.PI * 2;

    return {
      root,
      upperBodyPivot,
      headGroup,
      leftLegPivot: leftLeg.hip,
      rightLegPivot: rightLeg.hip,
      leftKneePivot: leftLeg.knee,
      rightKneePivot: rightLeg.knee,
      leftArmPivot,
      rightArmPivot,
      muzzlePoint,
      irLaserMesh,
      visorMat,
      armorMat,
      hitMeshes,
      mixer: null,
      clips: {},
      setAnimState: (dt, horizSpeed, strafeAmount, isAiming, staggerRatio) => {
        if (horizSpeed > 0.35) {
          walkPhase += dt * (2.6 + horizSpeed * 1.45);
          const stride = Math.min(0.65, horizSpeed * 0.11);
          const lSwing = Math.sin(walkPhase) * stride;
          const rSwing = -lSwing;

          leftLeg.hip.rotation.x = lSwing;
          rightLeg.hip.rotation.x = rSwing;
          leftLeg.knee.rotation.x = Math.max(0, -Math.cos(walkPhase) * 0.55);
          rightLeg.knee.rotation.x = Math.max(0, Math.cos(walkPhase) * 0.55);

          // Subtle hip/torso bob & athletic lean
          upperBodyPivot.position.y = 0.96 + Math.abs(Math.sin(walkPhase)) * 0.032;
          upperBodyPivot.rotation.z = THREE.MathUtils.lerp(
            upperBodyPivot.rotation.z,
            -strafeAmount * 0.08,
            Math.min(1, dt * 8)
          );
          upperBodyPivot.rotation.y = Math.cos(walkPhase) * 0.04;
        } else {
          leftLeg.hip.rotation.x = THREE.MathUtils.lerp(leftLeg.hip.rotation.x, 0, Math.min(1, dt * 10));
          rightLeg.hip.rotation.x = THREE.MathUtils.lerp(rightLeg.hip.rotation.x, 0, Math.min(1, dt * 10));
          leftLeg.knee.rotation.x = THREE.MathUtils.lerp(leftLeg.knee.rotation.x, 0, Math.min(1, dt * 10));
          rightLeg.knee.rotation.x = THREE.MathUtils.lerp(rightLeg.knee.rotation.x, 0, Math.min(1, dt * 10));
          upperBodyPivot.position.y = THREE.MathUtils.lerp(upperBodyPivot.position.y, 0.96, Math.min(1, dt * 8));
        }

        // Aiming arm posture + stagger recoil
        const targetAimPitch = isAiming ? -0.45 : -0.18;
        leftArmPivot.rotation.x = THREE.MathUtils.lerp(leftArmPivot.rotation.x, targetAimPitch, Math.min(1, dt * 10));
        rightArmPivot.rotation.x = THREE.MathUtils.lerp(rightArmPivot.rotation.x, targetAimPitch, Math.min(1, dt * 10));

        const targetTorsoPitch = (isAiming ? 0.06 : 0.02) - staggerRatio * 0.34;
        upperBodyPivot.rotation.x = THREE.MathUtils.lerp(
          upperBodyPivot.rotation.x,
          targetTorsoPitch,
          Math.min(1, dt * 14)
        );
      },
      playDeathAnim: (deathTimer, fallTiltDir) => {
        const t = Math.min(1, deathTimer / 0.38);
        const ease = 1 - Math.pow(1 - t, 2);
        root.rotation.x = -ease * (Math.PI * 0.48);
        root.rotation.z = ease * fallTiltDir * 0.3;
        leftLeg.knee.rotation.x = ease * 0.7;
        rightLeg.knee.rotation.x = ease * 0.5;
      },
    };
  }

  private static createIrLaserMesh(team: TeamColor): THREE.Mesh {
    const geo = this.getGeo('irLaser', () => {
      const g = new THREE.CylinderGeometry(0.004, 0.004, 1, 5);
      g.rotateX(Math.PI / 2);
      g.translate(0, 0, 0.5);
      return g;
    });
    const mat = new THREE.MeshBasicMaterial({
      color: team === 'red' ? 0xff3b47 : 0x4ade80,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.set(1, 1, 16);
    mesh.userData = { nonSolid: true };
    return mesh;
  }
}
