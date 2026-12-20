import * as THREE from 'three';
import {
  ArenaBuildResult,
  EntryAlley,
  FlareSource,
  MapBuildOptions,
  MinimapRect,
} from './ArenaMap';
import { BoxCollider, RampCollider, RampHighEdge } from './CollisionTypes';
import { createSectorD2Materials, getSharedGlowTexture } from './ProceduralTextures';

export function buildSectorD2Arena(
  scene: THREE.Scene,
  options: MapBuildOptions = {}
): ArenaBuildResult {
  const dynamicPointLights = options.dynamicPointLights ?? false;
  const group = new THREE.Group();
  const mats = createSectorD2Materials();
  const glowTex = getSharedGlowTexture();
  const boxes: BoxCollider[] = [];
  const ramps: RampCollider[] = [];
  const shootableMeshes: THREE.Object3D[] = [];
  const flares: FlareSource[] = [];
  const entryAlleys: EntryAlley[] = [];
  const minimapWalls: MinimapRect[] = [];

  // Default atmosphere (overridden cleanly by Game.applyWeather)
  scene.background = new THREE.Color(0x1b1f27);
  scene.fog = new THREE.FogExp2(0x181c23, 0.017);

  const hemi = new THREE.HemisphereLight(0x8896a8, 0x2b251d, 1.05);
  hemi.position.set(0, 35, 0);
  scene.add(hemi);

  const dirLight = new THREE.DirectionalLight(0xd4ccb8, 1.8);
  dirLight.position.set(24, 38, 18);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 98;
  const extent = 35;
  dirLight.shadow.camera.left = -extent;
  dirLight.shadow.camera.right = extent;
  dirLight.shadow.camera.top = extent;
  dirLight.shadow.camera.bottom = -extent;
  dirLight.shadow.bias = -0.0005;
  dirLight.shadow.normalBias = 0.03;
  scene.add(dirLight);

  const rimLight = new THREE.DirectionalLight(0x707e94, 0.55);
  rimLight.position.set(-22, 16, -22);
  scene.add(rimLight);

  // Ground Plane (58m x 58m)
  const arenaHalf = 27;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(arenaHalf * 2 + 8, arenaHalf * 2 + 8),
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
    options?: {
      collide?: boolean;
      penetrable?: boolean;
      attenuation?: number;
      materialType?: 'wood' | 'solid';
      hideMinimap?: boolean;
    }
  ): THREE.Mesh => {
    const collide = options?.collide ?? true;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (options?.penetrable) {
      mesh.userData = {
        penetrable: true,
        attenuation: options.attenuation ?? 0.5,
        materialType: options.materialType ?? 'wood',
      };
    }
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
      if (!options?.hideMinimap && cy - h / 2 < 3.6 && cy + h / 2 > 0.5) {
        minimapWalls.push({ x: cx, z: cz, w, d, isCover: cy + h / 2 < 2.2 });
      }
    }
    return mesh;
  };

  const addCrate = (x: number, baseY: number, z: number, size: number, rotY = 0): void => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mats.desertCrate);
    mesh.position.set(x, baseY + size / 2, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    shootableMeshes.push(mesh);

    const half = (size * (Math.abs(Math.cos(rotY)) + Math.abs(Math.sin(rotY)))) * 0.5;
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
    highEdge: RampHighEdge
  ): void => {
    const mesh = createRampMesh(
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
      highEdge,
      mats.dustyConcrete
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    shootableMeshes.push(mesh);
    ramps.push({ minX, maxX, minY, maxY, minZ, maxZ, highEdge });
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

  // ---------------- 1. PERIMETER WALLS & SURVIVAL ENTRY ALLEYS ----------------
  const wallT = 2.0;
  // South boundary solid [-29, +29]
  addBox(0, 3.2, arenaHalf + wallT / 2, arenaHalf * 2 + wallT * 2, 6.4, wallT, mats.sandstone);
  // West boundary solid [-28, +28]
  addBox(-arenaHalf - wallT / 2, 3.2, 0, wallT, 6.4, arenaHalf * 2, mats.sandstone);

  // North boundary segmented for 3 entry alleys: x = -18, x = 0, x = +18 (each 4m wide)
  addBox(-24, 3.2, -arenaHalf - wallT / 2, 8, 6.4, wallT, mats.sandstone);
  addBox(-9, 3.2, -arenaHalf - wallT / 2, 14, 6.4, wallT, mats.sandstone);
  addBox(9, 3.2, -arenaHalf - wallT / 2, 14, 6.4, wallT, mats.sandstone);
  addBox(24, 3.2, -arenaHalf - wallT / 2, 8, 6.4, wallT, mats.sandstone);

  // East boundary segmented for 1 A-Long entry alley at z = +4 (gap z = +2..+6)
  addBox(arenaHalf + wallT / 2, 3.2, -12.5, wallT, 6.4, 29, mats.sandstone);
  addBox(arenaHalf + wallT / 2, 3.2, 16.5, wallT, 6.4, 21, mats.sandstone);

  const addEntryAlley = (cx: number, cz: number, dirX: number, dirZ: number): void => {
    const depth = 4.8;
    const width = 4.0;
    const height = 4.2;
    const ax = cx - dirX * (depth * 0.5);
    const az = cz - dirZ * (depth * 0.5);

    if (dirZ !== 0) {
      addBox(ax, height + 0.3, az, width + 1.6, 0.6, depth, mats.sandstoneDark, { hideMinimap: true });
      addBox(cx - dirX * depth, height / 2, cz - dirZ * depth, width + 1.6, height, 1.0, mats.sandstoneDark);
      addBox(ax - width / 2 - 0.5, height / 2, az, 1.0, height, depth, mats.sandstoneDark);
      addBox(ax + width / 2 + 0.5, height / 2, az, 1.0, height, depth, mats.sandstoneDark);
    } else {
      addBox(ax, height + 0.3, az, depth, 0.6, width + 1.6, mats.sandstoneDark, { hideMinimap: true });
      addBox(cx - dirX * depth, height / 2, cz - dirZ * depth, 1.0, height, width + 1.6, mats.sandstoneDark);
      addBox(ax, height / 2, az - width / 2 - 0.5, depth, height, 1.0, mats.sandstoneDark);
      addBox(ax, height / 2, az + width / 2 + 0.5, depth, height, 1.0, mats.sandstoneDark);
    }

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
      spawnPos: new THREE.Vector3(cx - dirX * 2.5, 0, cz - dirZ * 2.5),
      exitPos: new THREE.Vector3(cx + dirX * 2.5, 0, cz + dirZ * 2.5),
      warningLight,
      glowSprite,
      flarePos,
      warningTimer: 0,
    });
  };

  addEntryAlley(-18, -arenaHalf, 0, 1);
  addEntryAlley(0, -arenaHalf, 0, 1);
  addEntryAlley(18, -arenaHalf, 0, 1);
  addEntryAlley(arenaHalf, 4, -1, 0);

  // ---------------- 2. MID LANE & PENETRABLE DOUBLE WOODEN DOORS ----------------
  // West Mid wall (separates Mid from B Tunnels & B Site)
  addBox(-5.6, 2.6, 12.2, 1.2, 5.2, 8.8, mats.sandstone);  // z: 7.8 .. 16.6 (South B tunnel gap at z > 16.6)
  addBox(-5.6, 2.6, -4.4, 1.2, 5.2, 16.0, mats.sandstone); // z: -12.4 .. +3.6 (Connector gap at z: +3.6..+7.8)
  addBox(-5.6, 2.6, -19.2, 1.2, 5.2, 5.6, mats.sandstone); // z: -22 .. -16.4 (B Window/Door gap at z: -16.4..-12.4)

  // Mid Double Wooden Doors at z = -6.0 (wallbangable 50% damage + wood splinters!)
  // Side door posts
  addBox(-4.6, 2.6, -6.0, 0.9, 5.2, 0.8, mats.sandstoneDark);
  addBox(4.6, 2.6, -6.0, 0.9, 5.2, 0.8, mats.sandstoneDark);
  // Top lintel above doors
  addBox(0, 4.3, -6.0, 8.4, 1.8, 0.8, mats.sandstoneDark, { hideMinimap: true });
  // Left & Right Wooden Door Leaves (leaving 0.92m center tactical slit)
  addBox(-2.32, 1.7, -6.0, 3.72, 3.4, 0.24, mats.timberDoor, {
    penetrable: true,
    attenuation: 0.5,
    materialType: 'wood',
  });
  addBox(2.32, 1.7, -6.0, 3.72, 3.4, 0.24, mats.timberDoor, {
    penetrable: true,
    attenuation: 0.5,
    materialType: 'wood',
  });

  // Mid tactical crates
  addCrate(-2.4, 0, 8.5, 1.35, 0.12);
  addCrate(2.5, 0, 4.2, 1.25, -0.15);
  addCrate(0, 0, -14.5, 1.35, 0.08);

  // ---------------- 3. A SHORT / CATWALK & BOMBSITE A ----------------
  // East Mid wall south of Catwalk ramp
  addBox(5.6, 2.6, 10.0, 1.2, 5.2, 14.0, mats.sandstone); // z: +3 .. +17

  // A Short Ramp (Mid X: 5.5 -> 11.2, Z: -3.2 .. +2.2, Y: 0 -> 2.0m)
  addRamp(5.5, 11.2, 0, 2.0, -3.2, 2.2, 'east');

  // Elevated Catwalk Deck (X: 11.2 -> 14.8, Z: -12.0 .. +2.2, topY = 2.0m)
  addBox(13.0, 1.0, -4.9, 3.6, 2.0, 14.2, mats.sandstoneDark);
  // Catwalk ramp stepping down onto Bombsite A (Y: 2.0 -> 1.2m)
  addRamp(11.2, 14.8, 1.2, 2.0, -16.8, -12.0, 'south');

  // A Long Divider Wall (separates A Long from Catwalk/Mid)
  addBox(14.8, 2.6, 10.0, 1.2, 5.2, 14.0, mats.sandstone);

  // A Long Double Wooden Doorway at z = +8.5 (open wide archway with penetrable wooden leaves)
  addBox(16.6, 2.6, 8.5, 2.4, 5.2, 0.9, mats.sandstoneDark);
  addBox(25.4, 2.6, 8.5, 3.2, 5.2, 0.9, mats.sandstoneDark);
  addBox(21.0, 4.4, 8.5, 6.4, 1.6, 0.9, mats.sandstoneDark, { hideMinimap: true });
  // Angled open wooden doors on A Long (penetrable)
  addBox(18.1, 1.7, 7.6, 0.24, 3.4, 1.8, mats.timberDoor, {
    penetrable: true,
    attenuation: 0.5,
    materialType: 'wood',
  });
  addBox(23.7, 1.7, 7.6, 0.24, 3.4, 1.8, mats.timberDoor, {
    penetrable: true,
    attenuation: 0.5,
    materialType: 'wood',
  });

  // A Long tactical pit/car cover crates
  addCrate(22.2, 0, -0.5, 1.45, 0.15);
  addCrate(18.2, 0, 1.5, 1.25, -0.2);

  // Bombsite A Raised Platform (X: 14.8 -> 27, Z: -25 -> -10, topY = 1.2m)
  addBox(20.9, 0.6, -17.5, 12.2, 1.2, 15.0, mats.dustyConcrete);
  // Wide A Long Ramp onto Bombsite A (Z: -10 -> -4.5, Y: 0 -> 1.2m)
  addRamp(15.5, 25.5, 0, 1.2, -10.0, -4.5, 'north');
  // North drop-off ramp from Site A toward Red Spawn
  addRamp(15.5, 22.0, 0, 1.2, -27.0, -25.0, 'south');

  // Bombsite A Cover Crates & Decal
  addCrate(18.5, 1.2, -15.0, 1.3, 0.05);
  addCrate(19.9, 1.2, -15.0, 1.3, -0.05);
  addCrate(19.2, 2.5, -15.0, 1.2, 0.2);
  addCrate(23.2, 1.2, -19.5, 1.35, -0.18);

  const decalA = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6), mats.siteDecalA);
  decalA.rotation.x = -Math.PI / 2;
  decalA.position.set(21.2, 1.215, -16.2);
  group.add(decalA);

  // ---------------- 4. SEMI-DARK B TUNNELS & BOMBSITE B ----------------
  // East wall of B Tunnels (already has Mid connector gap at z: +3.6..+7.8)
  // Roofed Tunnel Enclosure over X [-27, -13.0], Z [-5.5, +14.5]
  addBox(-20.0, 4.15, 4.5, 14.2, 0.7, 20.0, mats.sandstoneDark, { hideMinimap: true });

  // South entrance archway into B Tunnels (z = +14.5)
  addBox(-24.8, 2.0, 14.5, 4.4, 4.0, 1.2, mats.sandstoneDark);
  addBox(-15.5, 2.0, 14.5, 4.0, 4.0, 1.2, mats.sandstoneDark);

  // North exit archway from B Tunnels into Bombsite B (z = -5.5)
  addBox(-24.8, 2.0, -5.5, 4.4, 4.0, 1.2, mats.sandstoneDark);
  addBox(-15.5, 2.0, -5.5, 4.0, 4.0, 1.2, mats.sandstoneDark);

  // Dim interior tunnel lights / emissive amber beacons (ideal for NVG & Shotgun play)
  const amberGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (const tz of [10.0, 2.0, -2.5]) {
    const amberSprite = new THREE.Sprite(amberGlowMat);
    amberSprite.position.set(-20.0, 3.6, tz);
    amberSprite.scale.setScalar(2.8);
    group.add(amberSprite);
    if (dynamicPointLights) {
      const tLight = new THREE.PointLight(0xd97706, 2.2, 11.5, 1.8);
      tLight.position.set(-20.0, 3.3, tz);
      group.add(tLight);
    }
  }

  // B Tunnels interior cover crate
  addCrate(-21.2, 0, 5.2, 1.35, 0.22);
  addCrate(-17.8, 0, -0.5, 1.25, -0.1);

  // Bombsite B Cover Crates & Decal (X: -27 -> -11.5, Z: -10 -> -25)
  addCrate(-21.5, 0, -15.5, 1.4, 0.1);
  addCrate(-20.0, 0, -15.5, 1.4, -0.08);
  addCrate(-20.75, 1.4, -15.5, 1.25, 0.2);
  addCrate(-15.0, 0, -19.5, 1.35, -0.15);
  addCrate(-24.5, 0, -21.0, 1.4, 0.05);

  const decalB = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6), mats.siteDecalB);
  decalB.rotation.x = -Math.PI / 2;
  decalB.position.set(-18.5, 0.02, -16.8);
  group.add(decalB);

  // ---------------- 5. INSTANCED MESH OPTIMIZATIONS ----------------
  // A) Instanced perimeter sandstone merlons / parapet blocks
  const merlonPositions: [number, number, number][] = [];
  for (let x = -25; x <= 25; x += 4.5) {
    merlonPositions.push([x, 6.75, arenaHalf + 1.0]);
    if (Math.abs(x) > 4 && Math.abs(Math.abs(x) - 18) > 3) {
      merlonPositions.push([x, 6.75, -arenaHalf - 1.0]);
    }
  }
  const merlonGeo = new THREE.BoxGeometry(2.0, 0.7, 1.2);
  const merlonInst = new THREE.InstancedMesh(merlonGeo, mats.sandstoneDark, merlonPositions.length);
  const dummy = new THREE.Object3D();
  merlonPositions.forEach(([mx, my, mz], idx) => {
    dummy.position.set(mx, my, mz);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    merlonInst.setMatrixAt(idx, dummy.matrix);
  });
  merlonInst.castShadow = true;
  merlonInst.receiveShadow = true;
  group.add(merlonInst);

  // B) Instanced B-Tunnel interior concrete pillars + ceiling ribs
  const tunnelPillarCoords: [number, number][] = [
    [-26.2, 11.0],
    [-26.2, 4.0],
    [-26.2, -2.0],
    [-14.3, 11.0],
    [-14.3, -2.0],
  ];
  const pillarGeo = new THREE.BoxGeometry(0.9, 3.8, 0.9);
  const pillarInst = new THREE.InstancedMesh(pillarGeo, mats.dustyConcrete, tunnelPillarCoords.length);
  tunnelPillarCoords.forEach(([px, pz], idx) => {
    dummy.position.set(px, 1.9, pz);
    dummy.updateMatrix();
    pillarInst.setMatrixAt(idx, dummy.matrix);
    boxes.push({
      minX: px - 0.45,
      maxX: px + 0.45,
      minY: 0,
      maxY: 3.8,
      minZ: pz - 0.45,
      maxZ: pz + 0.45,
    });
  });
  pillarInst.castShadow = true;
  pillarInst.receiveShadow = true;
  group.add(pillarInst);

  // C) Instanced concrete bollards in South & North spawn lanes
  const bollardCoords: [number, number][] = [
    [-8.5, 20.5],
    [-6.5, 20.5],
    [6.5, 20.5],
    [8.5, 20.5],
    [-8.5, -22.5],
    [8.5, -22.5],
  ];
  const bollardGeo = new THREE.CylinderGeometry(0.26, 0.3, 1.05, 10);
  const bollardInst = new THREE.InstancedMesh(bollardGeo, mats.dustyConcrete, bollardCoords.length);
  bollardCoords.forEach(([bx, bz], idx) => {
    dummy.position.set(bx, 0.525, bz);
    dummy.updateMatrix();
    bollardInst.setMatrixAt(idx, dummy.matrix);
    boxes.push({
      minX: bx - 0.3,
      maxX: bx + 0.3,
      minY: 0,
      maxY: 1.05,
      minZ: bz - 0.3,
      maxZ: bz + 0.3,
    });
  });
  bollardInst.castShadow = true;
  bollardInst.receiveShadow = true;
  group.add(bollardInst);

  // ---------------- 6. GROUND FLARES ----------------
  addFlare(-20.0, 0, -17.5); // Bombsite B flare
  addFlare(21.2, 1.2, -17.8); // Bombsite A flare
  addFlare(-1.8, 0, 14.5);   // South Mid flare
  addFlare(-18.5, 0, 9.0);   // Inside B Tunnels flare

  scene.add(group);

  const coverPoints: THREE.Vector3[] = [
    new THREE.Vector3(-2.4, 0, 10.2),
    new THREE.Vector3(2.5, 0, 5.8),
    new THREE.Vector3(-2.8, 0, -4.0),
    new THREE.Vector3(2.8, 0, -4.0),
    new THREE.Vector3(0, 0, -16.2),
    new THREE.Vector3(12.8, 2.0, -5.0),
    new THREE.Vector3(22.2, 0, 1.2),
    new THREE.Vector3(18.2, 0, 3.2),
    new THREE.Vector3(19.2, 1.2, -13.2),
    new THREE.Vector3(23.2, 1.2, -21.0),
    new THREE.Vector3(-21.2, 0, 6.8),
    new THREE.Vector3(-17.8, 0, 1.2),
    new THREE.Vector3(-20.8, 0, -13.6),
    new THREE.Vector3(-15.0, 0, -21.0),
  ];

  return {
    group,
    collision: { boxes, ramps },
    shootableMeshes,
    flares,
    entryAlleys,
    spawnPoint: new THREE.Vector3(0, 0, 22),
    teamSpawns: {
      red: [
        new THREE.Vector3(-4, 0, -23),
        new THREE.Vector3(0, 0, -23),
        new THREE.Vector3(5, 0, -23),
      ],
      green: [
        new THREE.Vector3(-5, 0, 22),
        new THREE.Vector3(0, 0, 22),
        new THREE.Vector3(5, 0, 22),
      ],
    },
    coverPoints,
    minimapWalls,
    objectives: [
      { label: 'B', x: -18.5, z: -16.8 },
      { label: 'A', x: 21.2, z: -16.2 },
    ],
    lights: { hemi, dir: dirLight, rim: rimLight },
    boundsHalf: arenaHalf + 2,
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
