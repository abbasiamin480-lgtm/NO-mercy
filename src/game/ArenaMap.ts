import * as THREE from 'three';
import { ArenaCollisionWorld, BoxCollider, RampCollider, RampHighEdge } from './CollisionTypes';
import { createWarzoneMaterials, getSharedGlowTexture } from './ProceduralTextures';
import { COURTYARD_COVER_POINTS } from './TacticalCover';

export interface MapBuildOptions {
  dynamicPointLights?: boolean;
}

export interface FlareSource {
  position: THREE.Vector3;
  light: THREE.PointLight | null;
  glowSprite?: THREE.Sprite;
  baseIntensity: number;
  phase: number;
}

export interface EntryAlley {
  spawnPos: THREE.Vector3;
  exitPos: THREE.Vector3;
  warningLight: THREE.PointLight | null;
  glowSprite?: THREE.Sprite;
  flarePos: THREE.Vector3;
  warningTimer: number;
}

export interface MinimapRect {
  x: number;
  z: number;
  w: number;
  d: number;
  isCover?: boolean;
}

export interface ObjectiveZone {
  label: string;
  x: number;
  z: number;
}

export interface ArenaLights {
  hemi: THREE.HemisphereLight;
  dir: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
}

export interface ArenaBuildResult {
  group: THREE.Group;
  collision: ArenaCollisionWorld;
  shootableMeshes: THREE.Object3D[];
  flares: FlareSource[];
  entryAlleys: EntryAlley[];
  spawnPoint: THREE.Vector3;
  teamSpawns: { red: THREE.Vector3[]; green: THREE.Vector3[] };
  coverPoints: THREE.Vector3[];
  minimapWalls: MinimapRect[];
  objectives: ObjectiveZone[];
  lights: ArenaLights;
  boundsHalf: number;
}

export function buildUrbanRuinsArena(
  scene: THREE.Scene,
  options: MapBuildOptions = {}
): ArenaBuildResult {
  const dynamicPointLights = options.dynamicPointLights ?? false;
  const group = new THREE.Group();
  const mats = createWarzoneMaterials();
  const glowTex = getSharedGlowTexture();
  const boxes: BoxCollider[] = [];
  const ramps: RampCollider[] = [];
  const shootableMeshes: THREE.Object3D[] = [];
  const flares: FlareSource[] = [];
  const entryAlleys: EntryAlley[] = [];
  const minimapWalls: MinimapRect[] = [];

  // Instanced batch transforms for repeated concrete/metal meshes
  const concreteMatrices: THREE.Matrix4[] = [];
  const concreteDarkMatrices: THREE.Matrix4[] = [];
  const rebarMatrices: THREE.Matrix4[] = [];
  const instDummy = new THREE.Object3D();
  const parentMatrix = new THREE.Matrix4();

  // Storm-cloud overcast sky + moody dark grey fog (readable silhouettes)
  const skyColor = new THREE.Color(0x1b1f27);
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2(0x181c23, 0.0175);

  // Cool moonlight / overcast ambient lighting with soft shadows
  const hemi = new THREE.HemisphereLight(0x8290a4, 0x242730, 1.08);
  hemi.position.set(0, 35, 0);
  scene.add(hemi);

  const dirLight = new THREE.DirectionalLight(0xc8d4e4, 1.78);
  dirLight.position.set(24, 38, 16);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 96;
  const extent = 34;
  dirLight.shadow.camera.left = -extent;
  dirLight.shadow.camera.right = extent;
  dirLight.shadow.camera.top = extent;
  dirLight.shadow.camera.bottom = -extent;
  dirLight.shadow.bias = -0.0005;
  dirLight.shadow.normalBias = 0.03;
  scene.add(dirLight);

  // Subtle cool rim fill for building & soldier silhouette separation
  const rimLight = new THREE.DirectionalLight(0x6b7a8f, 0.62);
  rimLight.position.set(-22, 16, -22);
  scene.add(rimLight);

  // Courtyard Charred Asphalt Ground (54m x 54m)
  const arenaHalf = 26;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(arenaHalf * 2 + 8, arenaHalf * 2 + 8),
    mats.asphalt
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  shootableMeshes.push(ground);

  const addBox = (
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    collide = true
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    shootableMeshes.push(mesh);

    if (collide) {
      boxes.push({
        minX: cx - w / 2,
        maxX: cx + w / 2,
        minY: cy - h / 2,
        maxY: cy + h / 2,
        minZ: cz - d / 2,
        maxZ: cz + d / 2,
      });
      if (cy + h / 2 > 0.5) {
        minimapWalls.push({ x: cx, z: cz, w, d, isCover: cy + h / 2 < 2.2 });
      }
    }
    return mesh;
  };

  const addRamp = (
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    highEdge: RampHighEdge
  ): void => {
    const mesh = createRampMesh(minX, maxX, minY, maxY, minZ, maxZ, highEdge, mats.rubble);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    shootableMeshes.push(mesh);
    ramps.push({ minX, maxX, minY, maxY, minZ, maxZ, highEdge });
  };

  const addCrate = (x: number, baseY: number, z: number, size: number, rotY = 0): void => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mats.crate);
    mesh.position.set(x, baseY + size / 2, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    shootableMeshes.push(mesh);
    // Keep collision AABB slightly padded for rotated crates
    const half = (size * (Math.abs(Math.cos(rotY)) + Math.abs(Math.sin(rotY)))) * 0.5;
    boxes.push({
      minX: x - half,
      maxX: x + half,
      minY: baseY,
      maxY: baseY + size,
      minZ: z - half,
      maxZ: z + half,
    });
  };

  const addJerseyBarrier = (
    cx: number,
    baseY: number,
    cz: number,
    length: number,
    alongX: boolean
  ): void => {
    const height = 1.08;
    const width = 0.72;
    const mesh = createJerseyBarrierMesh(length, height, width, mats.barrier);
    mesh.position.set(cx, baseY, cz);
    if (!alongX) {
      mesh.rotation.y = Math.PI / 2;
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    shootableMeshes.push(mesh);

    const hx = alongX ? length / 2 : width / 2;
    const hz = alongX ? width / 2 : length / 2;
    boxes.push({
      minX: cx - hx,
      maxX: cx + hx,
      minY: baseY,
      maxY: baseY + height,
      minZ: cz - hz,
      maxZ: cz + hz,
    });
    minimapWalls.push({ x: cx, z: cz, w: hx * 2, d: hz * 2, isCover: true });
  };

  const addRubblePile = (cx: number, cz: number, w: number, h: number, d: number): void => {
    // Base collision mound + tilted jagged concrete slabs for organic ruined silhouette
    addBox(cx, h * 0.4, cz, w, h * 0.8, d, mats.rubble, true);

    const slabCount = 4;
    for (let i = 0; i < slabCount; i++) {
      const sw = w * (0.45 + Math.random() * 0.35);
      const sh = 0.22 + Math.random() * 0.2;
      const sd = d * (0.45 + Math.random() * 0.35);
      instDummy.position.set(
        cx + (Math.random() - 0.5) * w * 0.45,
        h * 0.75 + Math.random() * 0.25,
        cz + (Math.random() - 0.5) * d * 0.45
      );
      instDummy.rotation.set(
        (Math.random() - 0.5) * 0.45,
        Math.random() * Math.PI,
        (Math.random() - 0.5) * 0.45
      );
      instDummy.scale.set(sw, sh, sd);
      instDummy.updateMatrix();
      concreteDarkMatrices.push(instDummy.matrix.clone());
    }
  };

  const flareGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xff2a2a,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const addFlare = (x: number, y: number, z: number): void => {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.34, 6), mats.flareBody);
    body.position.set(x, y + 0.07, z);
    body.rotation.z = 1.25;
    body.rotation.y = Math.random() * Math.PI;
    group.add(body);

    const tipPos = new THREE.Vector3(x - 0.14, y + 0.13, z);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), mats.flareTip);
    tip.position.copy(tipPos);
    group.add(tip);

    const glowSprite = new THREE.Sprite(flareGlowMat.clone());
    glowSprite.position.set(tipPos.x, tipPos.y + 0.18, tipPos.z);
    glowSprite.scale.setScalar(2.6);
    group.add(glowSprite);

    let light: THREE.PointLight | null = null;
    if (dynamicPointLights) {
      light = new THREE.PointLight(0xff2222, 6.2, 16, 1.7);
      light.position.set(tipPos.x, tipPos.y + 0.35, tipPos.z);
      group.add(light);
    }

    flares.push({
      position: tipPos,
      light,
      glowSprite,
      baseIntensity: 6.2,
      phase: Math.random() * Math.PI * 2,
    });
  };

  // ---------------- Perimeter Ruined Multi-Story Concrete Buildings ----------------
  // Segmented perimeter collision walls leaving 4 dark smoky entry alley alcoves (4m wide):
  // North alleys at x = -11 and x = +11; West alley at z = -12; East alley at z = +12
  const wallT = 2.5;
  const alleyHalfW = 2.0;

  // South wall (solid)
  addBox(0, 2.5, arenaHalf + wallT / 2, arenaHalf * 2 + wallT * 2, 5, wallT, mats.concreteDark, true);

  // North wall segments around x = -11 (gap -13..-9) and x = +11 (gap 9..13)
  addBox(-20.75, 2.5, -arenaHalf - wallT / 2, 15.5, 5, wallT, mats.concreteDark, true); // -28.5 .. -13
  addBox(0, 2.5, -arenaHalf - wallT / 2, 18, 5, wallT, mats.concreteDark, true);       // -9 .. +9
  addBox(20.75, 2.5, -arenaHalf - wallT / 2, 15.5, 5, wallT, mats.concreteDark, true);  // +13 .. +28.5

  // West wall segments around z = -12 (gap -14..-10)
  addBox(-arenaHalf - wallT / 2, 2.5, -20, wallT, 5, 12, mats.concreteDark, true); // -26 .. -14
  addBox(-arenaHalf - wallT / 2, 2.5, 8, wallT, 5, 36, mats.concreteDark, true);   // -10 .. +26

  // East wall segments around z = +12 (gap 10..14)
  addBox(arenaHalf + wallT / 2, 2.5, -8, wallT, 5, 36, mats.concreteDark, true);  // -26 .. +10
  addBox(arenaHalf + wallT / 2, 2.5, 20, wallT, 5, 12, mats.concreteDark, true);  // +14 .. +26

  const addEntryAlley = (
    cx: number,
    cz: number,
    dirX: number,
    dirZ: number
  ): void => {
    // dir points INTO the courtyard from the alley
    const depth = 5.2;
    const width = alleyHalfW * 2;
    const height = 4.2;
    const alleyCenterX = cx - dirX * (depth * 0.5);
    const alleyCenterZ = cz - dirZ * (depth * 0.5);

    // Dark floor inside alley
    const floorExt = new THREE.Mesh(
      new THREE.PlaneGeometry(dirZ !== 0 ? width + 1 : depth + 1, dirZ !== 0 ? depth + 1 : width + 1),
      mats.asphalt
    );
    floorExt.rotation.x = -Math.PI / 2;
    floorExt.position.set(alleyCenterX, 0.005, alleyCenterZ);
    floorExt.receiveShadow = true;
    group.add(floorExt);

    // Roof & Back sealed wall + side tunnel walls
    if (dirZ !== 0) {
      addBox(alleyCenterX, height + 0.3, alleyCenterZ, width + 1.6, 0.6, depth, mats.concreteDark, true);
      addBox(cx - dirX * depth, height / 2, cz - dirZ * depth, width + 1.6, height, 1.0, mats.concreteDark, true);
      addBox(alleyCenterX - width / 2 - 0.5, height / 2, alleyCenterZ, 1.0, height, depth, mats.concreteDark, true);
      addBox(alleyCenterX + width / 2 + 0.5, height / 2, alleyCenterZ, 1.0, height, depth, mats.concreteDark, true);
    } else {
      addBox(alleyCenterX, height + 0.3, alleyCenterZ, depth, 0.6, width + 1.6, mats.concreteDark, true);
      addBox(cx - dirX * depth, height / 2, cz - dirZ * depth, 1.0, height, width + 1.6, mats.concreteDark, true);
      addBox(alleyCenterX, height / 2, alleyCenterZ - width / 2 - 0.5, depth, height, 1.0, mats.concreteDark, true);
      addBox(alleyCenterX, height / 2, alleyCenterZ + width / 2 + 0.5, depth, height, 1.0, mats.concreteDark, true);
    }

    // Faint red warning flare beacon at the alley threshold
    const flarePos = new THREE.Vector3(cx - dirX * 1.1, 0.14, cz - dirZ * 1.1);
    const flareBulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), mats.flareTip);
    flareBulb.position.copy(flarePos);
    group.add(flareBulb);

    const glowSprite = new THREE.Sprite(flareGlowMat.clone());
    glowSprite.position.set(flarePos.x, 0.65, flarePos.z);
    glowSprite.scale.setScalar(2.0);
    group.add(glowSprite);

    let warningLight: THREE.PointLight | null = null;
    if (dynamicPointLights) {
      warningLight = new THREE.PointLight(0xff1e28, 1.4, 12, 1.8);
      warningLight.position.set(flarePos.x, 1.4, flarePos.z);
      group.add(warningLight);
    }

    entryAlleys.push({
      spawnPos: new THREE.Vector3(cx - dirX * 2.8, 0, cz - dirZ * 2.8),
      exitPos: new THREE.Vector3(cx + dirX * 2.6, 0, cz + dirZ * 2.6),
      warningLight,
      glowSprite,
      flarePos,
      warningTimer: 0,
    });
  };

  addEntryAlley(-11, -arenaHalf, 0, 1);
  addEntryAlley(11, -arenaHalf, 0, 1);
  addEntryAlley(-arenaHalf, -12, 1, 0);
  addEntryAlley(arenaHalf, 12, -1, 0);

  const isAlleyDoorway = (wx: number, wz: number): boolean => {
    for (const alley of entryAlleys) {
      if (Math.hypot(wx - alley.flarePos.x, wz - alley.flarePos.z) < 3.1) {
        return true;
      }
    }
    return false;
  };

  // Build tall multi-story ruined facades with broken window cutouts, exposed floors, and rebar
  const buildRuinedFacade = (
    cx: number,
    cz: number,
    length: number,
    stories: number,
    facing: 'north' | 'south' | 'east' | 'west'
  ): void => {
    const storyH = 3.8;
    const depth = 3.6;
    const bGroup = new THREE.Group();
    bGroup.position.set(cx, 0, cz);
    if (facing === 'east') bGroup.rotation.y = Math.PI / 2;
    if (facing === 'west') bGroup.rotation.y = -Math.PI / 2;
    if (facing === 'south') bGroup.rotation.y = Math.PI;
    bGroup.updateMatrix();
    parentMatrix.copy(bGroup.matrix);

    const bayCount = Math.max(3, Math.floor(length / 5.2));
    const bayW = length / bayCount;

    // Dark interior backing wall (recessed behind windows)
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(length, stories * storyH - 1.2, 0.6),
      mats.concreteDark
    );
    backWall.position.set(0, (stories * storyH - 1.2) / 2, -depth + 0.4);
    backWall.receiveShadow = true;
    bGroup.add(backWall);

    for (let s = 0; s < stories; s++) {
      const yBase = s * storyH;
      // Exposed interior concrete floor slab (instanced)
      instDummy.position.set(0, yBase + 0.17, -depth / 2);
      instDummy.rotation.set(0, 0, 0);
      instDummy.scale.set(length + 0.4, 0.35, depth);
      instDummy.updateMatrix();
      concreteMatrices.push(new THREE.Matrix4().multiplyMatrices(parentMatrix, instDummy.matrix));

      for (let b = 0; b < bayCount; b++) {
        const bx = -length / 2 + (b + 0.5) * bayW;
        const isTopRuined = s === stories - 1 && (b + s) % 2 === 0;

        // Compute approximate world bay center to avoid blocking ground-floor entry alleys
        const cosR = Math.cos(bGroup.rotation.y);
        const sinR = Math.sin(bGroup.rotation.y);
        const worldBayX = cx + bx * cosR;
        const worldBayZ = cz - bx * sinR;
        const skipGroundBay = s === 0 && isAlleyDoorway(worldBayX, worldBayZ);

        // Vertical structural piers (instanced)
        if (!skipGroundBay) {
          const pierH = isTopRuined ? storyH * 0.62 : storyH;
          instDummy.position.set(bx - bayW / 2 + 0.55, yBase + pierH / 2, -0.45);
          instDummy.rotation.set(0, 0, 0);
          instDummy.scale.set(1.1, pierH, 0.9);
          instDummy.updateMatrix();
          concreteMatrices.push(new THREE.Matrix4().multiplyMatrices(parentMatrix, instDummy.matrix));
        }

        // Broken window sill (instanced)
        const sillH = isTopRuined ? 0.8 + Math.random() * 0.6 : 1.15;
        if (!skipGroundBay) {
          instDummy.position.set(bx, yBase + sillH / 2, -0.4);
          instDummy.rotation.set(0, 0, 0);
          instDummy.scale.set(bayW - 1.0, sillH, 0.7);
          instDummy.updateMatrix();
          concreteDarkMatrices.push(new THREE.Matrix4().multiplyMatrices(parentMatrix, instDummy.matrix));
        }

        // Upper lintel (instanced)
        if (!isTopRuined) {
          instDummy.position.set(bx, yBase + storyH - 0.47, -0.42);
          instDummy.rotation.set(0, 0, 0);
          instDummy.scale.set(bayW - 1.0, 0.95, 0.75);
          instDummy.updateMatrix();
          concreteMatrices.push(new THREE.Matrix4().multiplyMatrices(parentMatrix, instDummy.matrix));
        } else {
          // Protruding rusted rebar rods (instanced)
          for (let r = 0; r < 3; r++) {
            instDummy.position.set(bx + (r - 1) * 0.9, yBase + sillH + 0.45, -0.4);
            instDummy.rotation.set(0, 0, (Math.random() - 0.5) * 0.5);
            instDummy.scale.set(1, 1.3 + Math.random() * 0.8, 1);
            instDummy.updateMatrix();
            rebarMatrices.push(new THREE.Matrix4().multiplyMatrices(parentMatrix, instDummy.matrix));
          }
        }
      }
    }

    group.add(bGroup);
  };

  // Perimeter ruined skyline buildings
  buildRuinedFacade(-13, -26.2, 26, 4, 'north');
  buildRuinedFacade(14, -26.2, 24, 3, 'north');
  buildRuinedFacade(0, 26.2, 52, 3, 'south');
  buildRuinedFacade(-26.2, 0, 52, 4, 'east');
  buildRuinedFacade(26.2, 0, 52, 3, 'west');

  // Hanging tattered dark banner with white/red "NM" tactical emblem on North ruined building
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 8.4), mats.tatteredBanner);
  banner.position.set(0, 8.4, -25.65);
  banner.castShadow = true;
  group.add(banner);
  shootableMeshes.push(banner);

  // ---------------- Elevated Broken Platforms & Concrete Ramps ----------------
  // West collapsed concrete mezzanine: X [-22.5, -15.5], Z [-9, 9], topY = 2.4m
  addBox(-19, 2.2, 0, 7, 0.4, 18, mats.concrete, true);
  // Structural concrete pillars supporting West mezzanine
  addBox(-16.2, 1.0, -7.5, 1.1, 2.0, 1.1, mats.concreteDark, true);
  addBox(-16.2, 1.0, 0, 1.1, 2.0, 1.1, mats.concreteDark, true);
  addBox(-16.2, 1.0, 7.5, 1.1, 2.0, 1.1, mats.concreteDark, true);
  // Rubble ramps up to West mezzanine from North & South
  addRamp(-21.8, -16.2, 0, 2.4, 9, 16.5, 'north');
  addRamp(-21.8, -16.2, 0, 2.4, -16.5, -9, 'south');
  // Cover on West mezzanine
  addJerseyBarrier(-16.4, 2.4, -3.5, 3.8, false);
  addCrate(-19.5, 2.4, 3.5, 1.15, 0.15);

  // East broken steel/concrete platform: X [15.5, 22.5], Z [-9, 9], topY = 2.4m
  addBox(19, 2.2, 0, 7, 0.4, 18, mats.rustedMetal, true);
  addBox(16.2, 1.0, -7.5, 1.1, 2.0, 1.1, mats.concreteDark, true);
  addBox(16.2, 1.0, 0, 1.1, 2.0, 1.1, mats.concreteDark, true);
  addBox(16.2, 1.0, 7.5, 1.1, 2.0, 1.1, mats.concreteDark, true);
  addRamp(16.2, 21.8, 0, 2.4, 9, 16.5, 'north');
  addRamp(16.2, 21.8, 0, 2.4, -16.5, -9, 'south');
  addJerseyBarrier(16.4, 2.4, 3.5, 3.8, false);
  addCrate(19.5, 2.4, -3.5, 1.15, -0.2);

  // Center shattered overpass / rubble bunker platform: X [-4.5, 4.5], Z [-4, 4], topY = 1.6m
  addBox(0, 0.8, 0, 9, 1.6, 8, mats.concrete, true);
  addRamp(-10.2, -4.5, 0, 1.6, -2.2, 2.2, 'east');
  addRamp(4.5, 10.2, 0, 1.6, -2.2, 2.2, 'west');
  addJerseyBarrier(0, 1.6, -2.8, 4.2, true);
  addCrate(-2.4, 1.6, 1.8, 1.1, 0.1);

  // ---------------- Courtyard Cover: Jersey Barriers, Crates, & Rubble Piles ----------------
  // Forward South spawn defensive line
  addJerseyBarrier(-3.6, 0, 13.5, 3.8, true);
  addJerseyBarrier(3.6, 0, 13.5, 3.8, true);
  addCrate(-7.4, 0, 12.2, 1.35, 0.2);
  addCrate(7.2, 0, 11.8, 1.35, -0.15);

  // Mid courtyard tactical cover
  addJerseyBarrier(-8.5, 0, 6.2, 3.6, false);
  addJerseyBarrier(8.5, 0, 6.2, 3.6, false);
  addJerseyBarrier(-8.5, 0, -6.2, 3.6, false);
  addJerseyBarrier(8.5, 0, -6.2, 3.6, false);

  // North courtyard ruins & cover
  addRubblePile(-11, -18, 4.8, 1.4, 4.2);
  addRubblePile(11, -18, 4.8, 1.4, 4.2);
  addJerseyBarrier(0, 0, -13.5, 4.4, true);
  addCrate(-3.8, 0, -14.2, 1.3, 0.08);
  addCrate(3.8, 0, -14.2, 1.3, -0.12);

  // Corner concrete rubble piles
  addRubblePile(-21, 21, 5.5, 1.6, 5.0);
  addRubblePile(21, 21, 5.5, 1.6, 5.0);
  addRubblePile(-21, -21, 5.2, 1.5, 4.8);
  addRubblePile(21, -21, 5.2, 1.5, 4.8);

  // Fallen rusted I-beams / girders for visual grit
  addBox(-11.5, 0.28, 16.5, 5.5, 0.56, 0.6, mats.rustedMetal, true);
  addBox(11.5, 0.28, -10.5, 0.6, 0.56, 5.2, mats.rustedMetal, true);

  // ---------------- Burning Red Flares Around the Rubble ----------------
  addFlare(-19.5, 0, 19.2);
  addFlare(19.5, 0, 19.2);
  addFlare(-18.8, 0, -18.5);
  addFlare(18.8, 0, -18.5);
  addFlare(-2.8, 1.6, -1.8); // Flare on center ruined platform
  addFlare(4.6, 0, 14.3);   // Near spawn barrier

  // Finalize InstancedMeshes for facade piers/slabs/lintels, sills/rubble, and rebar
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  if (concreteMatrices.length > 0) {
    const concreteInst = new THREE.InstancedMesh(unitBoxGeo, mats.concrete, concreteMatrices.length);
    for (let i = 0; i < concreteMatrices.length; i++) {
      concreteInst.setMatrixAt(i, concreteMatrices[i]);
    }
    concreteInst.instanceMatrix.needsUpdate = true;
    concreteInst.castShadow = true;
    concreteInst.receiveShadow = true;
    concreteInst.frustumCulled = false;
    group.add(concreteInst);
    shootableMeshes.push(concreteInst);
  }
  if (concreteDarkMatrices.length > 0) {
    const darkInst = new THREE.InstancedMesh(unitBoxGeo, mats.concreteDark, concreteDarkMatrices.length);
    for (let i = 0; i < concreteDarkMatrices.length; i++) {
      darkInst.setMatrixAt(i, concreteDarkMatrices[i]);
    }
    darkInst.instanceMatrix.needsUpdate = true;
    darkInst.castShadow = true;
    darkInst.receiveShadow = true;
    darkInst.frustumCulled = false;
    group.add(darkInst);
    shootableMeshes.push(darkInst);
  }
  if (rebarMatrices.length > 0) {
    const rebarGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 5);
    const rebarInst = new THREE.InstancedMesh(rebarGeo, mats.rustedMetal, rebarMatrices.length);
    for (let i = 0; i < rebarMatrices.length; i++) {
      rebarInst.setMatrixAt(i, rebarMatrices[i]);
    }
    rebarInst.instanceMatrix.needsUpdate = true;
    rebarInst.frustumCulled = false;
    group.add(rebarInst);
  }

  scene.add(group);

  return {
    group,
    collision: { boxes, ramps },
    shootableMeshes,
    flares,
    entryAlleys,
    spawnPoint: new THREE.Vector3(0, 0, 20),
    teamSpawns: {
      red: [
        new THREE.Vector3(-8, 0, -20),
        new THREE.Vector3(0, 0, -21),
        new THREE.Vector3(8, 0, -20),
      ],
      green: [
        new THREE.Vector3(-8, 0, 20),
        new THREE.Vector3(0, 0, 21),
        new THREE.Vector3(8, 0, 20),
      ],
    },
    coverPoints: COURTYARD_COVER_POINTS,
    minimapWalls,
    objectives: [
      { label: 'B', x: -13.5, z: 1.5 },
      { label: 'A', x: 13.5, z: -1.5 },
      { label: 'CTR', x: 0, z: 0 },
    ],
    lights: { hemi, dir: dirLight, rim: rimLight },
    boundsHalf: arenaHalf + 2,
  };
}

function createJerseyBarrierMesh(
  length: number,
  height: number,
  width: number,
  material: THREE.Material
): THREE.Mesh {
  const halfW = width / 2;
  const topW = width * 0.24;
  const footH = height * 0.22;

  const shape = new THREE.Shape();
  shape.moveTo(-halfW, 0);
  shape.lineTo(halfW, 0);
  shape.lineTo(halfW, footH);
  shape.lineTo(topW, height);
  shape.lineTo(-topW, height);
  shape.lineTo(-halfW, footH);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 2,
  });

  // Center along X (rotate Y by 90deg so extrude depth runs along X)
  geo.translate(0, 0, -length / 2);
  geo.rotateY(Math.PI / 2);
  return new THREE.Mesh(geo, material);
}

function createRampMesh(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  highEdge: RampHighEdge,
  material: THREE.Material
): THREE.Mesh {
  const yNW = highEdge === 'north' || highEdge === 'west' ? maxY : minY;
  const yNE = highEdge === 'north' || highEdge === 'east' ? maxY : minY;
  const ySW = highEdge === 'south' || highEdge === 'west' ? maxY : minY;
  const ySE = highEdge === 'south' || highEdge === 'east' ? maxY : minY;

  const positions: number[] = [];
  const uvs: number[] = [];

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    ua: [number, number],
    ub: [number, number],
    uc: [number, number]
  ): void => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
  };

  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number]
  ): void => {
    pushTri(p0, p1, p2, [0, 0], [1, 0], [1, 1]);
    pushTri(p0, p2, p3, [0, 0], [1, 1], [0, 1]);
  };

  const topNW: [number, number, number] = [minX, yNW, minZ];
  const topNE: [number, number, number] = [maxX, yNE, minZ];
  const topSE: [number, number, number] = [maxX, ySE, maxZ];
  const topSW: [number, number, number] = [minX, ySW, maxZ];

  const botNW: [number, number, number] = [minX, minY, minZ];
  const botNE: [number, number, number] = [maxX, minY, minZ];
  const botSE: [number, number, number] = [maxX, minY, maxZ];
  const botSW: [number, number, number] = [minX, minY, maxZ];

  if (highEdge === 'north' || highEdge === 'south') {
    pushQuad(topSW, topSE, topNE, topNW);
  } else {
    pushQuad(topNW, topSW, topSE, topNE);
  }
  pushQuad(botNW, botNE, botSE, botSW);

  if (yNW > minY || yNE > minY) pushQuad(botNE, botNW, topNW, topNE);
  if (ySW > minY || ySE > minY) pushQuad(botSW, botSE, topSE, topSW);
  if (yNW > minY || ySW > minY) pushQuad(botNW, botSW, topSW, topNW);
  if (yNE > minY || ySE > minY) pushQuad(botSE, botNE, topNE, topSE);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();

  return new THREE.Mesh(geo, material);
}
