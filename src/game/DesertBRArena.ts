import * as THREE from 'three';
import { ArenaBuildResult, MapBuildOptions, MinimapRect } from './ArenaMap';
import { BoxCollider, RampCollider, RampHighEdge } from './CollisionTypes';
import { createSectorD2Materials, getSharedGlowTexture } from './ProceduralTextures';

export interface DesertMapPOI {
  label: string;
  shortLabel: string;
  x: number;
  z: number;
}

export interface DesertBRArenaResult extends ArenaBuildResult {
  lootPoints: THREE.Vector3[];
  pois: DesertMapPOI[];
}

export function buildDesertBRArena(
  scene: THREE.Scene,
  options: MapBuildOptions = {}
): DesertBRArenaResult {
  const dynamicPointLights = options.dynamicPointLights ?? false;
  const group = new THREE.Group();
  const mats = createSectorD2Materials();
  const glowTex = getSharedGlowTexture();
  const amberGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const metalContainerMat = new THREE.MeshStandardMaterial({
    color: 0x3b444b,
    roughness: 0.68,
    metalness: 0.48,
  });
  const rustTankMat = new THREE.MeshStandardMaterial({
    color: 0x5c3c2e,
    roughness: 0.62,
    metalness: 0.52,
  });
  const sandbagMat = new THREE.MeshStandardMaterial({
    color: 0x87775c,
    roughness: 0.94,
    metalness: 0.04,
  });

  const boxes: BoxCollider[] = [];
  const ramps: RampCollider[] = [];
  const shootableMeshes: THREE.Object3D[] = [];
  const minimapWalls: MinimapRect[] = [];
  const lootPoints: THREE.Vector3[] = [];
  const coverPoints: THREE.Vector3[] = [];

  scene.background = new THREE.Color(0x1e1a16);
  scene.fog = new THREE.FogExp2(0x1b1713, 0.0085);

  const hemi = new THREE.HemisphereLight(0x8a96a8, 0x2e271f, 1.15);
  hemi.position.set(0, 56, 0);
  scene.add(hemi);

  const dirLight = new THREE.DirectionalLight(0xd6cbb5, 1.88);
  dirLight.position.set(52, 72, 40);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.near = 4;
  dirLight.shadow.camera.far = 190;
  const extent = 92;
  dirLight.shadow.camera.left = -extent;
  dirLight.shadow.camera.right = extent;
  dirLight.shadow.camera.top = extent;
  dirLight.shadow.camera.bottom = -extent;
  dirLight.shadow.bias = -0.0006;
  dirLight.shadow.normalBias = 0.03;
  scene.add(dirLight);

  const rimLight = new THREE.DirectionalLight(0x707e94, 0.58);
  rimLight.position.set(-48, 28, -48);
  scene.add(rimLight);

  // Expanded ~3.1x playable area (176m x 176m vs previous 100m x 100m)
  const arenaHalf = 88;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(arenaHalf * 2 + 24, arenaHalf * 2 + 24),
    mats.ground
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
    options?: { penetrable?: boolean; hideMinimap?: boolean }
  ): void => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (options?.penetrable) {
      mesh.userData = { penetrable: true, attenuation: 0.5, materialType: 'wood' };
    }
    group.add(mesh);
    shootableMeshes.push(mesh);

    boxes.push({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minY: cy - h / 2,
      maxY: cy + h / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
    });
    if (!options?.hideMinimap && cy - h / 2 < 4.5 && cy + h / 2 > 0.5) {
      minimapWalls.push({ x: cx, z: cz, w, d, isCover: cy + h / 2 < 2.2 });
    }
  };

  const addCrate = (x: number, baseY: number, z: number, size: number, rotY = 0): void => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mats.desertCrate);
    mesh.position.set(x, baseY + size / 2, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    shootableMeshes.push(mesh);

    const half = size * (Math.abs(Math.cos(rotY)) + Math.abs(Math.sin(rotY))) * 0.5;
    boxes.push({
      minX: x - half,
      maxX: x + half,
      minY: baseY,
      maxY: baseY + size,
      minZ: z - half,
      maxZ: z + half,
    });
    minimapWalls.push({ x, z, w: half * 2, d: half * 2, isCover: true });
  };

  const addRamp = (
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    highEdge: RampHighEdge,
    mat: THREE.Material = mats.dustyConcrete
  ): void => {
    const mesh = createRampMesh(minX, maxX, minY, maxY, minZ, maxZ, highEdge, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    shootableMeshes.push(mesh);
    ramps.push({ minX, maxX, minY, maxY, minZ, maxZ, highEdge });
  };

  // ---------------- 1. OUTER PERIMETER WALL (176m x 176m) ----------------
  const wallT = 2.8;
  addBox(0, 3.4, -arenaHalf - wallT / 2, arenaHalf * 2 + wallT * 2, 6.8, wallT, mats.sandstone);
  addBox(0, 3.4, arenaHalf + wallT / 2, arenaHalf * 2 + wallT * 2, 6.8, wallT, mats.sandstone);
  addBox(-arenaHalf - wallT / 2, 3.4, 0, wallT, 6.8, arenaHalf * 2, mats.sandstone);
  addBox(arenaHalf + wallT / 2, 3.4, 0, wallT, 6.8, arenaHalf * 2, mats.sandstone);

  // ---------------- 2. POI 1: CENTRAL SECTOR D2 RUINS (0, 0) ----------------
  // Penetrable Wooden Mid Doors
  addBox(-4.8, 2.2, -5, 1.0, 4.4, 0.9, mats.sandstoneDark);
  addBox(4.8, 2.2, -5, 1.0, 4.4, 0.9, mats.sandstoneDark);
  addBox(-2.3, 1.7, -5, 3.6, 3.4, 0.24, mats.timberDoor, { penetrable: true });
  addBox(2.3, 1.7, -5, 3.6, 3.4, 0.24, mats.timberDoor, { penetrable: true });

  addBox(-6.5, 2.4, 8, 1.2, 4.8, 11, mats.sandstone);
  addBox(6.5, 2.4, 8, 1.2, 4.8, 11, mats.sandstone);
  addCrate(-2.2, 0, 7, 1.35, 0.12);
  addCrate(2.4, 0, 2.5, 1.3, -0.15);
  addCrate(0, 0, -14, 1.4, 0.1);
  lootPoints.push(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(-2, 0, -10),
    new THREE.Vector3(2, 0, 11)
  );
  coverPoints.push(
    new THREE.Vector3(0, 0, -14),
    new THREE.Vector3(-2.2, 0, 7),
    new THREE.Vector3(2.4, 0, 2.5)
  );

  // Site A Platform + Catwalk Ramp
  addBox(19.5, 0.65, -16, 11, 1.3, 13, mats.dustyConcrete);
  addRamp(14.5, 24.5, 0, 1.3, -9.5, -4, 'north');
  addRamp(6.5, 12.5, 0, 2.0, -3, 2.5, 'east');
  addBox(13.8, 1.0, -7, 2.8, 2.0, 12, mats.sandstoneDark);
  addCrate(18, 1.3, -15, 1.3, 0.08);
  addCrate(21.5, 1.3, -18, 1.35, -0.12);
  lootPoints.push(new THREE.Vector3(19.5, 1.3, -16.5), new THREE.Vector3(13.8, 2.0, -7));
  coverPoints.push(new THREE.Vector3(19.5, 1.3, -15));

  // Semi-Dark B Tunnels & Site B
  addBox(-19.5, 4.1, 4, 13, 0.7, 18, mats.sandstoneDark, { hideMinimap: true });
  addBox(-24, 2.0, 13, 4.0, 4.0, 1.2, mats.sandstoneDark);
  addBox(-15, 2.0, 13, 4.0, 4.0, 1.2, mats.sandstoneDark);
  addBox(-24, 2.0, -5, 4.0, 4.0, 1.2, mats.sandstoneDark);
  addBox(-15, 2.0, -5, 4.0, 4.0, 1.2, mats.sandstoneDark);
  addCrate(-20.5, 0, 5, 1.35, 0.15);
  addCrate(-19.5, 0, -16, 1.4, -0.1);
  const tSprite = new THREE.Sprite(amberGlowMat);
  tSprite.position.set(-19.5, 3.55, 4);
  tSprite.scale.setScalar(3.0);
  group.add(tSprite);
  if (dynamicPointLights) {
    const tLight = new THREE.PointLight(0xd97706, 2.6, 15, 1.6);
    tLight.position.set(-19.5, 3.2, 4);
    group.add(tLight);
  }
  lootPoints.push(new THREE.Vector3(-19.5, 0, 2), new THREE.Vector3(-19.5, 0, -14));
  coverPoints.push(new THREE.Vector3(-19.5, 0, -14), new THREE.Vector3(-20.5, 0, 5));

  // ---------------- 3. POI 2: MILITARY OUTPOST (-54, -48) ----------------
  // Shipping containers + Sandbag trench + 2 Guard Towers
  addBox(-52, 1.5, -42, 7.0, 3.0, 2.8, metalContainerMat);
  addBox(-62, 1.5, -52, 2.8, 3.0, 7.2, metalContainerMat);
  addBox(-43, 1.5, -54, 6.8, 3.0, 2.8, metalContainerMat);
  // Sandbag trench perimeter
  addBox(-52, 0.65, -58, 12, 1.3, 1.1, sandbagMat);
  addBox(-40, 0.65, -47, 1.1, 1.3, 10, sandbagMat);
  addBox(-60, 0.65, -39, 9, 1.3, 1.1, sandbagMat);
  // Outpost Watchtowers (Y = 3.2m)
  addBox(-68, 1.6, -66, 6.5, 3.2, 6.5, mats.sandstoneDark);
  addBox(-68, 3.65, -69, 6.5, 0.9, 0.7, mats.sandstone);
  addRamp(-64.75, -59, 0, 3.2, -68, -64, 'west');

  addBox(-36, 1.6, -66, 6.5, 3.2, 6.5, mats.sandstoneDark);
  addBox(-36, 3.65, -69, 6.5, 0.9, 0.7, mats.sandstone);
  addRamp(-45, -39.25, 0, 3.2, -68, -64, 'east');

  addCrate(-51, 0, -49, 1.4, 0.15);
  addCrate(-56, 0, -47, 1.3, -0.1);
  lootPoints.push(
    new THREE.Vector3(-52, 0, -52),
    new THREE.Vector3(-57, 0, -44),
    new THREE.Vector3(-68, 3.2, -66),
    new THREE.Vector3(-36, 3.2, -66),
    new THREE.Vector3(-44, 0, -48)
  );
  coverPoints.push(
    new THREE.Vector3(-51, 0, -51),
    new THREE.Vector3(-58, 0, -45),
    new THREE.Vector3(-68, 3.2, -66),
    new THREE.Vector3(-36, 3.2, -66)
  );

  // ---------------- 4. POI 3: ABANDONED FUEL DEPOT (+54, -48) ----------------
  // Cylindrical storage tanks + Open-bay warehouse + loading ramp
  const tankPositions: [number, number][] = [
    [45, -58],
    [55, -58],
    [65, -58],
  ];
  const tankGeo = new THREE.CylinderGeometry(3.2, 3.2, 5.2, 14);
  for (const [tx, tz] of tankPositions) {
    const tank = new THREE.Mesh(tankGeo, rustTankMat);
    tank.position.set(tx, 2.6, tz);
    tank.castShadow = true;
    tank.receiveShadow = true;
    group.add(tank);
    shootableMeshes.push(tank);
    boxes.push({ minX: tx - 3.0, maxX: tx + 3.0, minY: 0, maxY: 5.2, minZ: tz - 3.0, maxZ: tz + 3.0 });
    minimapWalls.push({ x: tx, z: tz, w: 6.0, d: 6.0, isCover: false });
  }
  // Corrugated Warehouse (open front/back sightlines)
  addBox(55, 4.4, -39, 18, 0.55, 13, mats.sandstoneDark, { hideMinimap: true });
  addBox(46.5, 2.2, -39, 0.9, 4.4, 13, mats.sandstone);
  addBox(63.5, 2.2, -39, 0.9, 4.4, 13, mats.sandstone);
  // Loading platform + ramp
  addBox(71, 1.0, -48, 8, 2.0, 12, mats.dustyConcrete);
  addRamp(67, 75, 0, 2.0, -42, -36, 'north');
  addCrate(52, 0, -40, 1.45, 0.12);
  addCrate(58, 0, -37, 1.4, -0.18);
  addCrate(71, 2.0, -48, 1.35, 0.1);
  lootPoints.push(
    new THREE.Vector3(54, 0, -41),
    new THREE.Vector3(60, 0, -52),
    new THREE.Vector3(48, 0, -50),
    new THREE.Vector3(71, 2.0, -50),
    new THREE.Vector3(55, 0, -34)
  );
  coverPoints.push(
    new THREE.Vector3(51, 0, -40),
    new THREE.Vector3(60, 0, -50),
    new THREE.Vector3(71, 2.0, -47)
  );

  // ---------------- 5. POI 4: SNIPER RIDGE (+52, +50) ----------------
  // Multi-tier elevated rocky desert ridge overlooking Sector D2!
  addBox(54, 1.7, 54, 24, 3.4, 22, mats.sandstone);
  addBox(60, 4.7, 60, 13, 2.6, 13, mats.sandstoneDark);
  // Wide sloped ramps ascending Ridge Tier 1 & Tier 2
  addRamp(36, 42, 0, 3.4, 46, 58, 'east', mats.sandstone);
  addRamp(44, 56, 0, 3.4, 36, 43, 'south', mats.sandstone);
  addRamp(47, 53.5, 3.4, 6.0, 56, 63, 'east', mats.sandstoneDark);
  // Crest parapet rocks & crates on Ridge
  addBox(54.5, 6.55, 54.5, 3.6, 1.1, 1.2, mats.sandstone);
  addBox(54.5, 6.55, 61, 1.2, 1.1, 4.0, mats.sandstone);
  addCrate(49, 3.4, 49, 1.35, 0.2);
  addCrate(61, 6.0, 58, 1.2, -0.15);
  lootPoints.push(
    new THREE.Vector3(59, 6.0, 57),
    new THREE.Vector3(48, 3.4, 52),
    new THREE.Vector3(54, 3.4, 46),
    new THREE.Vector3(63, 6.0, 62),
    new THREE.Vector3(36, 0, 48)
  );
  coverPoints.push(
    new THREE.Vector3(58, 6.0, 56),
    new THREE.Vector3(48, 3.4, 50),
    new THREE.Vector3(35, 0, 47)
  );

  // ---------------- 6. POI 5: SHADED UNDERPASS (-52, +50) ----------------
  // Concrete highway overpass slab (Y=4.2m) creating a shaded tactical tunnel underneath
  addBox(-52, 4.35, 50, 26, 0.7, 24, mats.dustyConcrete, { hideMinimap: true });
  addBox(-52, 2.0, 61.5, 26, 4.0, 1.5, mats.sandstoneDark);
  addBox(-52, 2.0, 38.5, 26, 4.0, 1.5, mats.sandstoneDark);
  // Support columns & wrecked concrete barriers inside tunnel
  addBox(-46, 2.0, 50, 1.6, 4.0, 4.2, mats.dustyConcrete);
  addBox(-58, 2.0, 50, 1.6, 4.0, 4.2, mats.dustyConcrete);
  addCrate(-52, 0, 48, 1.4, 0.15);
  addCrate(-50, 0, 54, 1.35, -0.2);
  addCrate(-61, 0, 46, 1.4, 0.05);
  const tunnelSpriteA = new THREE.Sprite(amberGlowMat);
  tunnelSpriteA.position.set(-46, 3.8, 50);
  tunnelSpriteA.scale.setScalar(3.2);
  const tunnelSpriteB = new THREE.Sprite(amberGlowMat);
  tunnelSpriteB.position.set(-58, 3.8, 50);
  tunnelSpriteB.scale.setScalar(3.2);
  group.add(tunnelSpriteA, tunnelSpriteB);
  if (dynamicPointLights) {
    const tunnelLightA = new THREE.PointLight(0xf59e0b, 2.8, 18, 1.5);
    tunnelLightA.position.set(-46, 3.4, 50);
    const tunnelLightB = new THREE.PointLight(0xd97706, 2.5, 18, 1.5);
    tunnelLightB.position.set(-58, 3.4, 50);
    group.add(tunnelLightA, tunnelLightB);
  }
  // Ramps onto Overpass Top Deck!
  addRamp(-39, -32, 0, 4.7, 45, 55, 'west', mats.dustyConcrete);
  addCrate(-52, 4.7, 50, 1.4, 0.1);
  lootPoints.push(
    new THREE.Vector3(-52, 0, 51),
    new THREE.Vector3(-44, 0, 44),
    new THREE.Vector3(-60, 0, 55),
    new THREE.Vector3(-52, 4.7, 50),
    new THREE.Vector3(-34, 0, 50)
  );
  coverPoints.push(
    new THREE.Vector3(-52, 0, 50),
    new THREE.Vector3(-45, 0, 46),
    new THREE.Vector3(-59, 0, 53),
    new THREE.Vector3(-52, 4.7, 51)
  );

  // ---------------- 7. SCATTERED FIELD BUNKERS, RUBBLE & INSTANCED PROPS ----------------
  // Small tactical field bunkers between POIs
  const bunkerCoords: [number, number, boolean][] = [
    [0, -56, true],
    [0, 58, true],
    [-58, 0, false],
    [58, 0, false],
  ];
  for (const [bx, bz, faceNS] of bunkerCoords) {
    addBox(bx, 3.2, bz, 8.2, 0.45, 6.4, mats.dustyConcrete, { hideMinimap: true });
    if (faceNS) {
      addBox(bx, 1.5, bz + (bz > 0 ? 2.8 : -2.8), 8.0, 3.0, 0.75, mats.sandstone);
      addBox(bx - 3.6, 1.5, bz, 0.75, 3.0, 5.6, mats.sandstone);
      addBox(bx + 3.6, 1.5, bz, 0.75, 3.0, 5.6, mats.sandstone);
    } else {
      addBox(bx + (bx > 0 ? 2.8 : -2.8), 1.5, bz, 0.75, 3.0, 8.0, mats.sandstone);
      addBox(bx, 1.5, bz - 3.6, 5.6, 3.0, 0.75, mats.sandstone);
      addBox(bx, 1.5, bz + 3.6, 5.6, 3.0, 0.75, mats.sandstone);
    }
    addCrate(bx, 0, bz, 1.3, 0.12);
    lootPoints.push(new THREE.Vector3(bx + 1.5, 0, bz), new THREE.Vector3(bx - 1.5, 0, bz + 4.5));
    coverPoints.push(new THREE.Vector3(bx, 0, bz));
  }

  // InstancedMesh Boulders & Low Barriers across open desert corridors (low draw calls!)
  const rockCoords: [number, number, number][] = [
    [-26, 26, 2.2], [26, -26, 2.4], [-28, -28, 2.1], [28, 24, 2.5],
    [-40, -24, 2.0], [40, -24, 2.2], [-42, 24, 2.3], [42, 22, 2.0],
    [-16, -42, 2.1], [16, -42, 2.3], [-16, 44, 2.2], [18, 44, 2.0],
    [-72, -18, 2.4], [72, -18, 2.3], [-72, 20, 2.2], [74, 20, 2.4],
    [-14, 72, 2.2], [18, 72, 2.3], [-20, -72, 2.1], [20, -72, 2.4],
  ];
  const rockInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(2.6, 1.8, 2.2),
    mats.sandstoneDark,
    rockCoords.length
  );
  rockInst.castShadow = true;
  rockInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  rockCoords.forEach(([rx, rz, scale], idx) => {
    const h = 1.6 + (scale - 2.0) * 1.4;
    dummy.position.set(rx, h / 2, rz);
    dummy.rotation.y = (idx * 0.7) % Math.PI;
    dummy.scale.set(scale / 2.2, h / 1.8, scale / 2.2);
    dummy.updateMatrix();
    rockInst.setMatrixAt(idx, dummy.matrix);

    const half = 1.25 * (scale / 2.2);
    boxes.push({ minX: rx - half, maxX: rx + half, minY: 0, maxY: h, minZ: rz - half, maxZ: rz + half });
    minimapWalls.push({ x: rx, z: rz, w: half * 2, d: half * 2, isCover: true });
    coverPoints.push(new THREE.Vector3(rx, 0, rz - 2.2));
    if (idx % 2 === 0) {
      lootPoints.push(new THREE.Vector3(rx + 2.0, 0, rz));
    }
  });
  group.add(rockInst);
  shootableMeshes.push(rockInst);

  // InstancedMesh Perimeter Merlons
  const merlons: [number, number, number][] = [];
  for (let p = -84; p <= 84; p += 6) {
    merlons.push([p, 7.15, arenaHalf + 1.3]);
    merlons.push([p, 7.15, -arenaHalf - 1.3]);
    merlons.push([-arenaHalf - 1.3, 7.15, p]);
    merlons.push([arenaHalf + 1.3, 7.15, p]);
  }
  const merlonInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(2.6, 0.75, 1.3),
    mats.sandstoneDark,
    merlons.length
  );
  merlons.forEach(([x, y, z], i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.y = Math.abs(x) > arenaHalf ? Math.PI / 2 : 0;
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    merlonInst.setMatrixAt(i, dummy.matrix);
  });
  group.add(merlonInst);

  scene.add(group);

  const pois: DesertMapPOI[] = [
    { label: 'SECTOR D2', shortLabel: 'D2', x: 0, z: 0 },
    { label: 'MILITARY OUTPOST', shortLabel: 'OUTPOST', x: -54, z: -48 },
    { label: 'FUEL DEPOT', shortLabel: 'DEPOT', x: 54, z: -48 },
    { label: 'SNIPER RIDGE', shortLabel: 'RIDGE', x: 52, z: 50 },
    { label: 'UNDERPASS', shortLabel: 'TUNNEL', x: -52, z: 50 },
  ];

  return {
    group,
    collision: { boxes, ramps },
    shootableMeshes,
    flares: [],
    entryAlleys: [],
    spawnPoint: new THREE.Vector3(0, 0, 26),
    teamSpawns: {
      red: [new THREE.Vector3(0, 0, -28)],
      green: [new THREE.Vector3(0, 0, 28)],
    },
    coverPoints,
    minimapWalls,
    objectives: [
      { label: 'B', x: -19.5, z: -16 },
      { label: 'A', x: 19.5, z: -16 },
    ],
    lights: { hemi, dir: dirLight, rim: rimLight },
    boundsHalf: arenaHalf + 2,
    lootPoints,
    pois,
  };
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

  const p0 = [minX, yNW, minZ];
  const p1 = [maxX, yNE, minZ];
  const p2 = [maxX, ySE, maxZ];
  const p3 = [minX, ySW, maxZ];

  const b0 = [minX, minY, minZ];
  const b1 = [maxX, minY, minZ];
  const b2 = [maxX, minY, maxZ];
  const b3 = [minX, minY, maxZ];

  const positions: number[] = [];
  const uvs: number[] = [];
  const pushTri = (a: number[], b: number[], c: number[]): void => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    uvs.push(a[0] * 0.25, a[2] * 0.25, b[0] * 0.25, b[2] * 0.25, c[0] * 0.25, c[2] * 0.25);
  };

  pushTri(p0, p3, p2);
  pushTri(p0, p2, p1);
  pushTri(b0, b1, b2);
  pushTri(b0, b2, b3);
  pushTri(b0, p0, p1);
  pushTri(b0, p1, b1);
  pushTri(b3, p2, p3);
  pushTri(b3, b2, p2);
  pushTri(b0, b3, p3);
  pushTri(b0, p3, p0);
  pushTri(b1, p2, b2);
  pushTri(b1, p1, p2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}
