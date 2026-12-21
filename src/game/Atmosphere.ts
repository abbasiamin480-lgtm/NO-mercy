import * as THREE from 'three';
import { EntryAlley, FlareSource } from './ArenaMap';
import { WeatherMode } from './Loadouts';
import { getSharedGlowTexture } from './ProceduralTextures';

interface SmokePuffSlot {
  active: boolean;
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  velocity: THREE.Vector3;
  age: number;
  lifetime: number;
  startScale: number;
  endScale: number;
  isFlarePlume: boolean;
  maxOpacity: number;
}

interface DriftingState {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  vx: number;
  vy: number;
  vz: number;
  isEmber: boolean;
  phase: number;
}

export interface AerialFlareState {
  active: boolean;
  intensityFactor: number;
  position: THREE.Vector3;
}

export class Atmosphere {
  private readonly scene: THREE.Scene;
  private flares: FlareSource[];
  private entryAlleys: EntryAlley[];
  private readonly onAerialFlareLaunch?: () => void;
  private weather: WeatherMode = 'night_sandstorm';

  // Military Helicopter
  private readonly heliRoot = new THREE.Group();
  private readonly mainRotor = new THREE.Group();
  private readonly tailRotor = new THREE.Group();
  private readonly navLightMat: THREE.MeshBasicMaterial;
  private readonly navGlowSprite: THREE.Sprite;
  private heliAngle = 0;
  private heliFlightPos: THREE.Vector3 | null = null;
  private heliFlightLook: THREE.Vector3 | null = null;

  // Periodic Aerial Flare (15s cycle: 1s ascent, 2s peak, 5s fade-out)
  private readonly aerialRoot = new THREE.Group();
  private readonly chuteGroup = new THREE.Group();
  private readonly aerialCoreMat: THREE.MeshBasicMaterial;
  private readonly aerialSpotLight: THREE.SpotLight;
  private readonly aerialStartPos = new THREE.Vector3();
  private readonly aerialApexPos = new THREE.Vector3();
  private aerialCooldown = 4.5;
  private aerialTimer = 0;
  private aerialActive = false;
  private aerialIntensityFactor = 0;

  // Smoke & Ember particles (object-pooled & instanced)
  private readonly smokeTexture: THREE.CanvasTexture;
  private readonly smokePool: SmokePuffSlot[] = [];
  private readonly emberStates: DriftingState[] = [];
  private readonly ashStates: DriftingState[] = [];
  private emberInstMesh!: THREE.InstancedMesh;
  private ashInstMesh!: THREE.InstancedMesh;
  private emberMat!: THREE.MeshBasicMaterial;
  private ashMat!: THREE.MeshBasicMaterial;
  private readonly instDummy = new THREE.Object3D();
  private smokeSpawnTimer = 0;
  private maxSmokeActive = 48;
  private activeEmberCount = 32;
  private activeAshCount = 56;

  private elapsed = 0;

  constructor(
    scene: THREE.Scene,
    flares: FlareSource[],
    entryAlleys: EntryAlley[],
    onAerialFlareLaunch?: () => void
  ) {
    this.scene = scene;
    this.flares = flares;
    this.entryAlleys = entryAlleys;
    this.onAerialFlareLaunch = onAerialFlareLaunch;
    this.smokeTexture = this.createSmokeTexture();

    const { navMat, navGlow } = this.buildHelicopter();
    this.navLightMat = navMat;
    this.navGlowSprite = navGlow;
    this.scene.add(this.heliRoot);

    const aerial = this.buildAerialFlare();
    this.aerialCoreMat = aerial.coreMat;
    this.aerialSpotLight = aerial.spotLight;
    this.scene.add(this.aerialRoot);
    this.scene.add(this.aerialSpotLight.target);

    this.initSmokePool(72);
    this.initDriftingEmbersAndAsh(32, 56);
  }

  public setQualityMode(
    particleScale: number,
    enableSpotShadow: boolean,
    shadowSize: number
  ): void {
    const s = Math.max(0.25, Math.min(1.0, particleScale));
    this.maxSmokeActive = Math.max(18, Math.round(72 * s));
    this.activeEmberCount = Math.max(10, Math.round(this.emberStates.length * s));
    this.activeAshCount = Math.max(14, Math.round(this.ashStates.length * s));
    this.emberInstMesh.count = this.activeEmberCount;
    this.ashInstMesh.count = this.activeAshCount;

    this.aerialSpotLight.castShadow = enableSpotShadow;
    if (enableSpotShadow && this.aerialSpotLight.shadow.mapSize.x !== shadowSize) {
      this.aerialSpotLight.shadow.mapSize.set(shadowSize, shadowSize);
      this.aerialSpotLight.shadow.map?.dispose();
      this.aerialSpotLight.shadow.map = null;
    }
  }

  private initSmokePool(size: number): void {
    for (let i = 0; i < size; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTexture,
        color: 0xb91c1c,
        transparent: true,
        opacity: 0.45,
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
        startScale: 0.6,
        endScale: 3.0,
        isFlarePlume: true,
        maxOpacity: 0.45,
      });
    }
  }

  private acquireSmokeSlot(): SmokePuffSlot | null {
    let activeCount = 0;
    let firstFree: SmokePuffSlot | null = null;
    for (let i = 0; i < this.smokePool.length; i++) {
      const slot = this.smokePool[i];
      if (slot.active) {
        activeCount++;
      } else if (!firstFree) {
        firstFree = slot;
      }
    }
    if (activeCount >= this.maxSmokeActive) return null;
    return firstFree;
  }

  private buildAerialFlare(): {
    coreMat: THREE.MeshBasicMaterial;
    spotLight: THREE.SpotLight;
  } {
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffe4b8 });
    const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.36, 6), coreMat);
    this.aerialRoot.add(canister);

    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 8, 8),
      new THREE.MeshBasicMaterial({
        color: 0xffc67a,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      })
    );
    this.aerialRoot.add(halo);

    // Tiny parachute canopy + suspension cords
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x2a2d30,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.45),
      canopyMat
    );
    canopy.position.y = 1.15;
    this.chuteGroup.add(canopy);

    const cordMat = new THREE.LineBasicMaterial({ color: 0x6b7280, transparent: true, opacity: 0.7 });
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const cordGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0.18, 0),
        new THREE.Vector3(Math.cos(ang) * 0.78, 1.32, Math.sin(ang) * 0.78),
      ]);
      this.chuteGroup.add(new THREE.Line(cordGeo, cordMat));
    }
    this.chuteGroup.visible = false;
    this.aerialRoot.add(this.chuteGroup);

    // Downward SpotLight (shadows disabled by default on mobile for FPS)
    const spotLight = new THREE.SpotLight(0xffcf94, 0, 72, Math.PI * 0.48, 0.72, 1.15);
    spotLight.castShadow = false;
    spotLight.shadow.mapSize.set(512, 512);
    spotLight.shadow.camera.near = 2;
    spotLight.shadow.camera.far = 42;
    spotLight.shadow.bias = -0.0005;
    this.aerialRoot.add(spotLight);

    this.aerialRoot.visible = false;
    return { coreMat, spotLight };
  }

  public getAerialFlareState(): AerialFlareState {
    return {
      active: this.aerialActive,
      intensityFactor: this.aerialIntensityFactor,
      position: this.aerialRoot.position,
    };
  }

  /** Synchronizes periodic 15s aerial flare phase across LAN clients */
  public syncAerialCycleElapsed(cycleSec: number): void {
    if (this.weather !== 'night_sandstorm') return;
    const t = ((cycleSec % 15) + 15) % 15;
    if (t < 8.0) {
      if (!this.aerialActive) {
        this.aerialActive = true;
        this.aerialTimer = t;
        this.aerialStartPos.set(7, 1.5, -21);
        this.aerialApexPos.set(0, 23.5, 0);
        this.aerialRoot.visible = true;
      } else if (Math.abs(this.aerialTimer - t) > 0.75) {
        this.aerialTimer = t;
      }
    } else if (this.aerialActive) {
      this.aerialActive = false;
      this.aerialIntensityFactor = 0;
      this.aerialRoot.visible = false;
      this.aerialSpotLight.intensity = 0;
      this.aerialCooldown = Math.max(0.2, 15.0 - t);
    } else {
      const targetCooldown = 15.0 - t;
      if (Math.abs(this.aerialCooldown - targetCooldown) > 0.75) {
        this.aerialCooldown = targetCooldown;
      }
    }
  }

  public getHelicopterPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.heliRoot.position);
  }

  public setHelicopterFlightOverride(pos: THREE.Vector3 | null, lookAtTarget?: THREE.Vector3): void {
    if (!pos) {
      this.heliFlightPos = null;
      this.heliFlightLook = null;
      return;
    }
    if (!this.heliFlightPos) this.heliFlightPos = new THREE.Vector3();
    if (!this.heliFlightLook) this.heliFlightLook = new THREE.Vector3();
    this.heliFlightPos.copy(pos);
    if (lookAtTarget) {
      this.heliFlightLook.copy(lookAtTarget);
    }
  }

  public setMapSources(flares: FlareSource[], entryAlleys: EntryAlley[]): void {
    this.flares = flares;
    this.entryAlleys = entryAlleys;
    for (let i = 0; i < this.smokePool.length; i++) {
      this.smokePool[i].active = false;
      this.smokePool[i].sprite.visible = false;
    }
  }

  public setWeatherMode(weather: WeatherMode): void {
    this.weather = weather;
    const isNight = weather === 'night_sandstorm';
    if (!isNight) {
      this.aerialActive = false;
      this.aerialIntensityFactor = 0;
      this.aerialRoot.visible = false;
      this.aerialSpotLight.intensity = 0;
    }

    if (isNight) {
      this.emberMat.color.setHex(0xff3b2f);
      this.emberMat.opacity = 0.85;
      this.ashMat.color.setHex(0x7c7b77);
      this.ashMat.opacity = 0.42;
    } else {
      this.emberMat.color.setHex(0xcab596);
      this.emberMat.opacity = 0.3;
      this.ashMat.color.setHex(0xcab596);
      this.ashMat.opacity = 0.28;
    }
  }

  private createSmokeTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      4,
      size / 2,
      size / 2,
      size / 2
    );
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    grad.addColorStop(0.45, 'rgba(200, 200, 205, 0.35)');
    grad.addColorStop(1, 'rgba(120, 120, 125, 0)');

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildHelicopter(): {
    navMat: THREE.MeshBasicMaterial;
    navGlow: THREE.Sprite;
  } {
    const darkHull = new THREE.MeshStandardMaterial({
      color: 0x16181c,
      roughness: 0.65,
      metalness: 0.5,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x0b0d10,
      roughness: 0.2,
      metalness: 0.85,
    });
    const rotorMat = new THREE.MeshStandardMaterial({
      color: 0x101215,
      roughness: 0.7,
      metalness: 0.4,
    });

    // Fuselage
    const fuselage = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.55, 5.2), darkHull);
    this.heliRoot.add(fuselage);

    // Nose & Cockpit canopy
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.15, 1.7), canopyMat);
    nose.position.set(0, -0.1, 3.1);
    nose.rotation.x = 0.25;
    this.heliRoot.add(nose);

    // Stub wings / weapon pods
    const wings = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.18, 1.0), darkHull);
    wings.position.set(0, 0.05, 0.3);
    this.heliRoot.add(wings);

    // Tail boom
    const tailBoom = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 5.4), darkHull);
    tailBoom.position.set(0, 0.25, -4.9);
    this.heliRoot.add(tailBoom);

    // Tail vertical fin
    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.4, 0.9), darkHull);
    tailFin.position.set(0, 0.85, -7.3);
    tailFin.rotation.x = -0.25;
    this.heliRoot.add(tailFin);

    // Landing skids
    for (const sx of [-0.95, 0.95]) {
      const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.2, 6), rotorMat);
      skid.rotation.x = Math.PI / 2;
      skid.position.set(sx, -1.15, 0.2);
      this.heliRoot.add(skid);
    }

    // Main Rotor Mast + 4 Blades
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.65, 8), rotorMat);
    mast.position.set(0, 1.05, 0.1);
    this.heliRoot.add(mast);

    this.mainRotor.position.set(0, 1.35, 0.1);
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.05, 0.34), rotorMat);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 10.8), rotorMat);
    this.mainRotor.add(blade1, blade2);
    this.heliRoot.add(this.mainRotor);

    // Tail Rotor
    this.tailRotor.position.set(0.2, 1.0, -7.4);
    const tBlade1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.65, 0.14), rotorMat);
    const tBlade2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 1.65), rotorMat);
    this.tailRotor.add(tBlade1, tBlade2);
    this.heliRoot.add(this.tailRotor);

    // Blinking Red Navigation Light (emissive glow sprite — zero dynamic PointLight overhead)
    const navMat = new THREE.MeshBasicMaterial({ color: 0xff1e2d });
    const navBulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), navMat);
    navBulb.position.set(0, 1.6, -7.45);
    this.heliRoot.add(navBulb);

    const navGlowMat = new THREE.SpriteMaterial({
      map: getSharedGlowTexture(),
      color: 0xff1e2d,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const navGlow = new THREE.Sprite(navGlowMat);
    navGlow.position.copy(navBulb.position);
    navGlow.scale.setScalar(2.4);
    this.heliRoot.add(navGlow);

    this.heliRoot.scale.setScalar(0.95);
    return { navMat, navGlow };
  }

  private initDriftingEmbersAndAsh(emberCount: number, ashCount: number): void {
    const emberGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
    const ashGeo = new THREE.PlaneGeometry(0.08, 0.08);
    this.emberMat = new THREE.MeshBasicMaterial({
      color: 0xff3b2f,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.ashMat = new THREE.MeshBasicMaterial({
      color: 0x6f757e,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.emberInstMesh = new THREE.InstancedMesh(emberGeo, this.emberMat, emberCount);
    this.emberInstMesh.frustumCulled = false;
    this.scene.add(this.emberInstMesh);

    this.ashInstMesh = new THREE.InstancedMesh(ashGeo, this.ashMat, ashCount);
    this.ashInstMesh.frustumCulled = false;
    this.scene.add(this.ashInstMesh);

    for (let i = 0; i < emberCount; i++) {
      this.emberStates.push({
        x: (Math.random() - 0.5) * 48,
        y: 0.5 + Math.random() * 14,
        z: (Math.random() - 0.5) * 48,
        rx: 0,
        ry: 0,
        vx: 0.4 + Math.random() * 0.9,
        vy: 0.55 + Math.random() * 0.9,
        vz: (Math.random() - 0.5) * 0.7,
        isEmber: true,
        phase: Math.random() * Math.PI * 2,
      });
    }

    for (let i = 0; i < ashCount; i++) {
      this.ashStates.push({
        x: (Math.random() - 0.5) * 48,
        y: 0.5 + Math.random() * 14,
        z: (Math.random() - 0.5) * 48,
        rx: Math.random() * Math.PI,
        ry: Math.random() * Math.PI,
        vx: 0.4 + Math.random() * 0.9,
        vy: -0.35 - Math.random() * 0.4,
        vz: (Math.random() - 0.5) * 0.7,
        isEmber: false,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private spawnFlareSmoke(flare: FlareSource): void {
    const slot = this.acquireSmokeSlot();
    if (!slot) return;

    slot.active = true;
    slot.age = 0;
    slot.lifetime = 2.6 + Math.random() * 0.9;
    slot.startScale = 0.55 + Math.random() * 0.25;
    slot.endScale = 3.1 + Math.random() * 1.1;
    slot.isFlarePlume = true;
    slot.maxOpacity = 0.48;
    slot.material.color.setHex(0xb91c1c);
    slot.material.opacity = 0.48;
    slot.sprite.position.set(
      flare.position.x + (Math.random() - 0.5) * 0.16,
      flare.position.y + 0.12,
      flare.position.z + (Math.random() - 0.5) * 0.16
    );
    slot.sprite.scale.setScalar(slot.startScale);
    slot.velocity.set(
      0.35 + (Math.random() - 0.5) * 0.35,
      1.45 + Math.random() * 0.65,
      (Math.random() - 0.5) * 0.35
    );
    slot.sprite.visible = true;
  }

  private spawnAlleySmoke(alley: EntryAlley): void {
    const slot = this.acquireSmokeSlot();
    if (!slot) return;

    const isWarn = alley.warningTimer > 0;
    slot.active = true;
    slot.age = 0;
    slot.lifetime = 2.2 + Math.random() * 0.8;
    slot.startScale = 1.2 + Math.random() * 0.5;
    slot.endScale = 3.4 + Math.random() * 1.0;
    slot.isFlarePlume = isWarn;
    slot.maxOpacity = isWarn ? 0.36 : 0.22;
    slot.material.color.setHex(isWarn ? 0x991b1b : 0x3b3e45);
    slot.material.opacity = slot.maxOpacity;
    slot.sprite.position.set(
      alley.flarePos.x + (Math.random() - 0.5) * 1.6,
      alley.flarePos.y + 0.22 + Math.random() * 0.4,
      alley.flarePos.z + (Math.random() - 0.5) * 1.6
    );
    slot.sprite.scale.setScalar(slot.startScale);
    slot.velocity.set(
      (Math.random() - 0.5) * 0.4,
      0.85 + Math.random() * 0.45,
      (Math.random() - 0.5) * 0.4
    );
    slot.sprite.visible = true;
  }

  public update(dt: number): void {
    this.elapsed += dt;

    // 1. Update military helicopter (flight-path override during BR drop, else orbit)
    if (this.heliFlightPos) {
      this.heliRoot.position.copy(this.heliFlightPos);
      if (this.heliFlightLook) {
        this.heliRoot.lookAt(this.heliFlightLook.x, this.heliFlightPos.y - 0.5, this.heliFlightLook.z);
      }
    } else {
      this.heliAngle += dt * 0.24;
      const radius = 32;
      const hx = Math.cos(this.heliAngle) * radius;
      const hz = Math.sin(this.heliAngle) * radius;
      const hy = 24 + Math.sin(this.elapsed * 0.9) * 0.8;
      this.heliRoot.position.set(hx, hy, hz);

      const nextX = Math.cos(this.heliAngle + 0.05) * radius;
      const nextZ = Math.sin(this.heliAngle + 0.05) * radius;
      this.heliRoot.lookAt(nextX, hy - 0.6, nextZ);
      this.heliRoot.rotateZ(-0.18);
    }

    this.mainRotor.rotation.y += dt * 26;
    this.tailRotor.rotation.x += dt * 34;

    // Blinking crimson nav strobe
    const blinkCycle = this.elapsed % 1.25;
    const blinkOn = blinkCycle < 0.14 || (blinkCycle > 0.22 && blinkCycle < 0.34);
    this.navLightMat.color.setHex(blinkOn ? 0xff1a24 : 0x3b070a);
    this.navGlowSprite.visible = blinkOn;

    // 1b. Update Periodic Aerial Flare (15s interval: 1s ascent, 2s peak, 5s fade-out)
    if (this.weather === 'night_sandstorm') {
      this.updateAerialFlare(dt);
    }

    // 2. Flicker flare lights/sprites & spawn red flare smoke plumes
    for (let i = 0; i < this.flares.length; i++) {
      const flare = this.flares[i];
      const flicker =
        0.82 +
        Math.sin(this.elapsed * 19 + flare.phase) * 0.12 +
        Math.sin(this.elapsed * 37 + flare.phase * 2) * 0.08;
      if (flare.light) {
        flare.light.intensity = flare.baseIntensity * flicker;
      }
      if (flare.glowSprite) {
        flare.glowSprite.scale.setScalar(2.3 + flicker * 0.45);
      }
    }

    this.smokeSpawnTimer += dt;
    if (this.smokeSpawnTimer >= 0.22) {
      this.smokeSpawnTimer = 0;
      for (let i = 0; i < this.flares.length; i++) {
        this.spawnFlareSmoke(this.flares[i]);
      }
      for (let i = 0; i < this.entryAlleys.length; i++) {
        if (Math.random() < 0.5) {
          this.spawnAlleySmoke(this.entryAlleys[i]);
        }
      }
    }

    // Update entry alley red flare warning beacons
    for (let i = 0; i < this.entryAlleys.length; i++) {
      const alley = this.entryAlleys[i];
      if (alley.warningTimer > 0) {
        alley.warningTimer = Math.max(0, alley.warningTimer - dt);
        const pulse = 0.55 + 0.45 * Math.sin(this.elapsed * 18);
        if (alley.warningLight) alley.warningLight.intensity = 2.4 + pulse * 6.5;
        if (alley.glowSprite) alley.glowSprite.scale.setScalar(2.1 + pulse * 1.1);
      } else {
        const idlePulse = Math.sin(this.elapsed * 4 + alley.flarePos.x) * 0.25;
        if (alley.warningLight) alley.warningLight.intensity = 1.2 + idlePulse;
        if (alley.glowSprite) alley.glowSprite.scale.setScalar(1.8 + idlePulse * 0.4);
      }
    }

    for (let i = 0; i < this.smokePool.length; i++) {
      const p = this.smokePool[i];
      if (!p.active) continue;
      p.age += dt;
      const t = p.age / p.lifetime;
      if (t >= 1) {
        p.active = false;
        p.sprite.visible = false;
      } else {
        p.sprite.position.addScaledVector(p.velocity, dt);
        const scale = p.startScale + (p.endScale - p.startScale) * t;
        p.sprite.scale.setScalar(scale);

        if (p.isFlarePlume) {
          const r = (185 * (1 - t) + 52 * t) / 255;
          const g = (28 * (1 - t) + 54 * t) / 255;
          const b = (28 * (1 - t) + 60 * t) / 255;
          p.material.color.setRGB(r, g, b);
        }
        p.material.opacity = (1 - t) * (1 - t) * p.maxOpacity;
      }
    }

    // 3. Instanced drifting glowing red embers & grey ash across courtyard (2 draw calls total)
    const emberLimit = Math.min(this.activeEmberCount, this.emberStates.length);
    for (let i = 0; i < emberLimit; i++) {
      const d = this.emberStates[i];
      const swirl = Math.sin(this.elapsed * 1.4 + d.phase) * 0.45;
      d.x += (d.vx + swirl) * dt;
      d.y += d.vy * dt;
      d.z += (d.vz + Math.cos(this.elapsed * 1.1 + d.phase) * 0.3) * dt;
      if (d.x > 25) d.x = -25;
      if (d.x < -25) d.x = 25;
      if (d.z > 25) d.z = -25;
      if (d.z < -25) d.z = 25;
      if (d.y > 15) d.y = 0.4;

      this.instDummy.position.set(d.x, d.y, d.z);
      this.instDummy.rotation.set(0, 0, 0);
      this.instDummy.updateMatrix();
      this.emberInstMesh.setMatrixAt(i, this.instDummy.matrix);
    }
    this.emberInstMesh.instanceMatrix.needsUpdate = true;

    const ashLimit = Math.min(this.activeAshCount, this.ashStates.length);
    for (let i = 0; i < ashLimit; i++) {
      const d = this.ashStates[i];
      const swirl = Math.sin(this.elapsed * 1.4 + d.phase) * 0.45;
      d.x += (d.vx + swirl) * dt;
      d.y += d.vy * dt;
      d.z += (d.vz + Math.cos(this.elapsed * 1.1 + d.phase) * 0.3) * dt;
      d.rx += dt * 1.2;
      d.ry += dt * 0.9;
      if (d.x > 25) d.x = -25;
      if (d.x < -25) d.x = 25;
      if (d.z > 25) d.z = -25;
      if (d.z < -25) d.z = 25;
      if (d.y < 0.2) d.y = 14.5;

      this.instDummy.position.set(d.x, d.y, d.z);
      this.instDummy.rotation.set(d.rx, d.ry, 0);
      this.instDummy.updateMatrix();
      this.ashInstMesh.setMatrixAt(i, this.instDummy.matrix);
    }
    this.ashInstMesh.instanceMatrix.needsUpdate = true;
  }

  private updateAerialFlare(dt: number): void {
    if (!this.aerialActive) {
      this.aerialCooldown -= dt;
      if (this.aerialCooldown <= 0) {
        this.aerialActive = true;
        this.aerialTimer = 0;
        const side = Math.random() > 0.5 ? 1 : -1;
        this.aerialStartPos.set(side * (6 + Math.random() * 5), 1.5, -21);
        this.aerialApexPos.set((Math.random() - 0.5) * 8, 23.5, (Math.random() - 0.5) * 6);
        this.aerialRoot.position.copy(this.aerialStartPos);
        this.aerialRoot.visible = true;
        this.chuteGroup.visible = false;
        this.onAerialFlareLaunch?.();
      }
      return;
    }

    this.aerialTimer += dt;
    const t = this.aerialTimer;

    if (t < 1.0) {
      // 1s ascent
      const p = t / 1.0;
      const ease = 1 - Math.pow(1 - p, 3);
      this.aerialRoot.position.lerpVectors(this.aerialStartPos, this.aerialApexPos, ease);
      this.aerialRoot.rotation.set(0, 0, 0);
      this.chuteGroup.visible = false;
      this.aerialIntensityFactor = 0.15 + 0.45 * p;
    } else if (t < 8.0) {
      // 2s intense illumination (1..3s) + 5s smooth fade-out (3..8s)
      this.chuteGroup.visible = true;
      const driftElapsed = t - 1.0;
      const swayX = Math.sin(driftElapsed * 1.4) * 1.1;
      const swayZ = Math.cos(driftElapsed * 1.1) * 0.8;
      this.aerialRoot.position.set(
        this.aerialApexPos.x + swayX + driftElapsed * 0.25,
        this.aerialApexPos.y - driftElapsed * 0.72,
        this.aerialApexPos.z + swayZ
      );
      this.aerialRoot.rotation.z = Math.sin(driftElapsed * 1.4) * 0.1;

      if (t < 3.0) {
        this.aerialIntensityFactor = 0.94 + Math.sin(this.elapsed * 24) * 0.06;
      } else {
        const fadeP = (t - 3.0) / 5.0;
        const flicker = 0.92 + Math.sin(this.elapsed * 20) * 0.08;
        this.aerialIntensityFactor = Math.pow(Math.max(0, 1 - fadeP), 1.6) * flicker;
      }
    } else {
      // Done — wait remaining 7s for exact 15s launch cadence
      this.aerialActive = false;
      this.aerialIntensityFactor = 0;
      this.aerialRoot.visible = false;
      this.aerialSpotLight.intensity = 0;
      this.aerialCooldown = 7.0;
      return;
    }

    // Apply light intensity & aim spotlight into courtyard
    this.aerialSpotLight.intensity = 96 * this.aerialIntensityFactor;
    this.aerialSpotLight.target.position.set(
      this.aerialRoot.position.x * 0.35,
      0,
      this.aerialRoot.position.z * 0.35
    );
    this.aerialSpotLight.target.updateMatrixWorld();

    const coreBright = 0.4 + 0.6 * this.aerialIntensityFactor;
    this.aerialCoreMat.color.setRGB(1, 0.88 * coreBright, 0.68 * coreBright);

    // Emit faint warm smoke trail puff
    if (Math.random() < dt * 16) {
      const slot = this.acquireSmokeSlot();
      if (slot) {
        slot.active = true;
        slot.age = 0;
        slot.lifetime = 1.5;
        slot.startScale = 0.5;
        slot.endScale = 2.2;
        slot.isFlarePlume = false;
        slot.maxOpacity = 0.28 * Math.max(0.25, this.aerialIntensityFactor);
        slot.material.color.setHex(0xd6b08a);
        slot.material.opacity = slot.maxOpacity;
        slot.sprite.position.copy(this.aerialRoot.position);
        slot.sprite.scale.setScalar(0.5);
        slot.velocity.set(0.25, 0.6, 0.1);
        slot.sprite.visible = true;
      }
    }
  }
}
