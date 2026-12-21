import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  ArenaBuildResult,
  EntryAlley,
  FlareSource,
  MapBuildOptions,
  MinimapRect,
} from './ArenaMap';
import { BoxCollider, RampCollider, RampHighEdge } from './CollisionTypes';
import { MeshCollisionWorld } from './MeshCollider';
import { createSectorD2Materials, getSharedGlowTexture } from './ProceduralTextures';

const SECTOR_D2_GLB_URL = './models/sector-d2.glb';
const SECTOR_D2_GLB_SCALE = 1.25;

let cachedSectorD2Gltf: GLTF | null = null;
let sectorD2LoadPromise: Promise<boolean> | null = null;
let sectorD2LoadFailed = false;

export function isSectorD2GLBLoaded(): boolean {
  return cachedSectorD2Gltf !== null;
}

/**
 * Preloads `public/models/sector-d2.glb` via relative path `./models/sector-d2.glb`
 * with progress reporting and graceful fallback on failure.
 */
export function preloadSectorD2GLB(onProgress?: (pct: number) => void): Promise<boolean> {
  if (cachedSectorD2Gltf) {
    onProgress?.(100);
    return Promise.resolve(true);
  }
  if (sectorD2LoadFailed) {
    onProgress?.(100);
    return Promise.resolve(false);
  }
  if (sectorD2LoadPromise) {
    return sectorD2LoadPromise;
  }

  sectorD2LoadPromise = new Promise<boolean>((resolve) => {
    const loader = new GLTFLoader();
    let maxReported = 5;
    onProgress?.(maxReported);

    loader.load(
      SECTOR_D2_GLB_URL,
      (gltf) => {
        cachedSectorD2Gltf = gltf;
        onProgress?.(100);
        resolve(true);
      },
      (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          const pct = Math.min(96, Math.max(maxReported, Math.round((evt.loaded / evt.total) * 95)));
          maxReported = pct;
          onProgress?.(pct);
        } else if (evt.loaded > 0) {
          // Capacitor WebViewAssetLoader may omit Content-Length; estimate against ~1.5MB GLB
          const pct = Math.min(92, Math.max(maxReported, Math.round((evt.loaded / 1_510_000) * 92)));
          maxReported = pct;
          onProgress?.(pct);
        }
      },
      (err) => {
        console.warn('[SectorD2Map] Failed to load GLB, falling back to procedural Sector D2:', err);
        sectorD2LoadFailed = true;
        onProgress?.(100);
        resolve(false);
      }
    );
  });

  return sectorD2LoadPromise;
}

/**
 * Switches imported GLB materials between fast MeshLambertMaterial (mobile LOW/MEDIUM)
 * and MeshStandardMaterial (HIGH), and toggles real-time shadow flags cleanly.
 */
export function applySectorD2Quality(
  group: THREE.Group,
  useLambert: boolean,
  shadowsOn: boolean
): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.userData?.isGlbMapMesh) {
      const targetMat = useLambert
        ? (mesh.userData.lambertMat as THREE.Material | undefined)
        : (mesh.userData.stdMat as THREE.Material | undefined);
      if (targetMat && mesh.material !== targetMat) {
        mesh.material = targetMat;
      }
      mesh.castShadow = shadowsOn;
      mesh.receiveShadow = shadowsOn;
      mesh.frustumCulled = true;
    } else if (!mesh.userData?.nonSolid) {
      mesh.castShadow = shadowsOn;
      mesh.receiveShadow = shadowsOn;
    }
  });
}

export function buildSectorD2Arena(
  scene: THREE.Scene,
  options: MapBuildOptions = {}
): ArenaBuildResult {
  if (cachedSectorD2Gltf) {
    return buildGLBSectorD2Arena(scene, cachedSectorD2Gltf, options);
  }
  return buildProceduralSectorD2Arena(scene, options);
}

function createLambertFromStandard(std: THREE.Material): THREE.MeshLambertMaterial {
  const s = std as THREE.MeshStandardMaterial;
  const lambert = new THREE.MeshLambertMaterial({
    color: s.color ? s.color.clone() : new THREE.Color(0xffffff),
    map: s.map ?? null,
    emissive: s.emissive ? s.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: s.emissiveMap ?? null,
    emissiveIntensity: s.emissiveIntensity ?? 1,
    transparent: s.transparent,
    opacity: s.opacity,
    alphaTest: s.alphaTest,
    side: THREE.DoubleSide,
  });
  lambert.needsUpdate = true;
  return lambert;
}

function buildGLBSectorD2Arena(
  scene: THREE.Scene,
  gltf: GLTF,
  options: MapBuildOptions
): ArenaBuildResult {
  const dynamicPointLights = options.dynamicPointLights ?? false;
  const group = new THREE.Group();
  const glowTex = getSharedGlowTexture();
  const shootableMeshes: THREE.Object3D[] = [];
  const flares: FlareSource[] = [];
  const entryAlleys: EntryAlley[] = [];

  scene.background = new THREE.Color(0x1b1f27);
  scene.fog = new THREE.FogExp2(0x181c23, 0.017);

  const hemi = new THREE.HemisphereLight(0x8896a8, 0x2b251d, 1.05);
  hemi.position.set(0, 42, 0);
  scene.add(hemi);

  const dirLight = new THREE.DirectionalLight(0xd4ccb8, 1.8);
  dirLight.position.set(28, 44, 22);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 115;
  const extent = 46;
  dirLight.shadow.camera.left = -extent;
  dirLight.shadow.camera.right = extent;
  dirLight.shadow.camera.top = extent;
  dirLight.shadow.camera.bottom = -extent;
  dirLight.shadow.bias = -0.0005;
  dirLight.shadow.normalBias = 0.03;
  scene.add(dirLight);

  const rimLight = new THREE.DirectionalLight(0x707e94, 0.55);
  rimLight.position.set(-26, 20, -26);
  scene.add(rimLight);

  // Clone and calibrate GLB map so doorways/ceilings fit 1.75m player / 1.56m eye height
  const modelRoot = gltf.scene.clone(true);
  modelRoot.scale.setScalar(SECTOR_D2_GLB_SCALE);
  modelRoot.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(modelRoot);
  const center = new THREE.Vector3();
  rawBox.getCenter(center);
  modelRoot.position.set(-center.x, -rawBox.min.y, -center.z);
  modelRoot.updateMatrixWorld(true);

  // Configure materials, backface culling safety, frustum culling, and wooden door penetration
  modelRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    mesh.frustumCulled = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    const origMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    let stdMat: THREE.Material;
    if (origMat) {
      origMat.side = THREE.DoubleSide;
      origMat.needsUpdate = true;
      stdMat = origMat;
    } else {
      stdMat = new THREE.MeshStandardMaterial({
        color: 0xc2a984,
        roughness: 0.9,
        side: THREE.DoubleSide,
      });
    }
    const lambertMat = createLambertFromStandard(stdMat);

    // Preserve wall penetration on wooden doors (B door Object_18, A Long door Object_21, Mid door Object_15)
    const isWoodDoor = /^(Object_18|Object_21|Object_15)$/i.test(mesh.name) || /door/i.test(mesh.name);
    mesh.userData = {
      isGlbMapMesh: true,
      sharedAsset: true,
      stdMat,
      lambertMat,
      ...(isWoodDoor
        ? {
            penetrable: true,
            attenuation: 0.5,
            materialType: 'wood',
          }
        : {}),
    };
    mesh.material = lambertMat;
    shootableMeshes.push(mesh);
  });

  group.add(modelRoot);

  // Build fast BVH collision & O(log N) raycast acceleration
  const meshCollider = new MeshCollisionWorld(modelRoot, true);
  const boundsHalf = 45;
  const minimapWalls = meshCollider.generateMinimapWalls(boundsHalf);

  const snapFloor = (x: number, z: number, approxY: number): number => {
    const y = meshCollider.sampleFloorHeight(x, z, approxY + 1.5, 0.25);
    return y !== null ? y : approxY;
  };

  // Subtle non-solid S&D site ring beacons at exact A and B decal platforms
  const siteRingGeo = new THREE.RingGeometry(1.45, 1.75, 24);
  const makeSiteMarker = (x: number, y: number, z: number, colorHex: number): void => {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(siteRingGeo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, y + 0.035, z);
    ring.userData = { nonSolid: true };
    group.add(ring);
  };

  const siteAy = snapFloor(22.5, -24.5, 4.8);
  const siteBy = snapFloor(-21.3, -26.1, 3.2);
  makeSiteMarker(22.5, siteAy, -24.5, 0xef4444);
  makeSiteMarker(-21.3, siteBy, -26.1, 0xef4444);

  // Ground Flares (on verified walkable floors)
  const flareBodyMat = new THREE.MeshLambertMaterial({ color: 0x3b1214 });
  const flareTipMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  const flareGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xff2a2a,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const addFlare = (x: number, approxY: number, z: number): void => {
    const y = snapFloor(x, z, approxY);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.34, 6), flareBodyMat);
    body.position.set(x, y + 0.07, z);
    body.rotation.z = 1.25;
    body.userData = { nonSolid: true };
    group.add(body);

    const tipPos = new THREE.Vector3(x - 0.14, y + 0.13, z);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), flareTipMat);
    tip.position.copy(tipPos);
    tip.userData = { nonSolid: true };
    group.add(tip);

    const glowSprite = new THREE.Sprite(flareGlowMat.clone());
    glowSprite.position.set(tipPos.x, tipPos.y + 0.18, tipPos.z);
    glowSprite.scale.setScalar(2.6);
    glowSprite.userData = { nonSolid: true };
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

  addFlare(-24.5, 3.73, -24.0); // Bombsite B platform
  addFlare(23.0, 4.8, -24.0);   // Bombsite A
  addFlare(0.0, 3.2, 10.5);     // Top Mid
  addFlare(-24.0, 3.73, -2.0);  // Upper B Tunnels

  // Survival Entry Alleys (verified walkable perimeter spawn -> exit pairs)
  const addEntryAlley = (
    sx: number,
    syApprox: number,
    sz: number,
    ex: number,
    eyApprox: number,
    ez: number
  ): void => {
    const sy = snapFloor(sx, sz, syApprox);
    const ey = snapFloor(ex, ez, eyApprox);
    const flarePos = new THREE.Vector3(sx, sy + 0.14, sz);

    const flareBulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), flareTipMat);
    flareBulb.position.copy(flarePos);
    flareBulb.userData = { nonSolid: true };
    group.add(flareBulb);

    const glowSprite = new THREE.Sprite(flareGlowMat.clone());
    glowSprite.position.set(flarePos.x, sy + 0.65, flarePos.z);
    glowSprite.scale.setScalar(2.0);
    glowSprite.userData = { nonSolid: true };
    group.add(glowSprite);

    let warningLight: THREE.PointLight | null = null;
    if (dynamicPointLights) {
      warningLight = new THREE.PointLight(0xff1e28, 1.4, 12, 1.8);
      warningLight.position.set(flarePos.x, sy + 1.4, flarePos.z);
      group.add(warningLight);
    }

    entryAlleys.push({
      spawnPos: new THREE.Vector3(sx, sy, sz),
      exitPos: new THREE.Vector3(ex, ey, ez),
      warningLight,
      glowSprite,
      flarePos,
      warningTimer: 0,
    });
  };

  addEntryAlley(-27.5, 5.33, 31.5, -22.0, 5.33, 30.5);
  addEntryAlley(7.5, 3.2, 31.5, 10.0, 3.2, 24.0);
  addEntryAlley(32.0, 3.47, -14.0, 28.0, 3.2, -14.0);
  addEntryAlley(-27.0, 3.2, -19.0, -22.5, 3.2, -19.0);

  scene.add(group);

  const mkPt = (x: number, approxY: number, z: number): THREE.Vector3 =>
    new THREE.Vector3(x, snapFloor(x, z, approxY), z);

  const redSpawns = [
    mkPt(-6.0, 1.07, -19.0),
    mkPt(-2.5, 1.1, -20.0),
    mkPt(-4.5, 1.16, -20.5),
  ];
  const greenSpawns = [
    mkPt(-21.0, 5.33, 31.0),
    mkPt(-16.5, 5.33, 31.0),
    mkPt(-12.0, 5.33, 31.0),
  ];

  const coverPoints: THREE.Vector3[] = [
    mkPt(-2.0, 3.2, 11.0),
    mkPt(2.0, 3.2, 11.0),
    mkPt(0.0, 1.07, -13.0),
    mkPt(-5.0, 1.07, -18.0),
    mkPt(6.0, 3.2, -6.0),
    mkPt(15.5, 3.2, 10.5),
    mkPt(24.0, 3.2, 2.0),
    mkPt(29.5, 3.2, -11.0),
    mkPt(23.0, 4.8, -24.0),
    mkPt(-24.5, 3.73, -25.5),
    mkPt(-19.0, 3.2, -17.0),
    mkPt(-23.5, 3.73, -2.0),
    mkPt(-24.0, 3.2, 14.0),
    mkPt(-6.0, 5.33, 31.0),
  ];

  return {
    group,
    collision: { boxes: [], ramps: [], meshCollider },
    shootableMeshes,
    flares,
    entryAlleys,
    spawnPoint: greenSpawns[1].clone(),
    teamSpawns: {
      red: redSpawns,
      green: greenSpawns,
    },
    coverPoints,
    minimapWalls,
    objectives: [
      { label: 'B', x: -21.3, z: -26.1 },
      { label: 'A', x: 22.5, z: -24.5 },
    ],
    lights: { hemi, dir: dirLight, rim: rimLight },
    boundsHalf,
  };
}

function buildProceduralSectorD2Arena(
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
  addBox(0, 3.2, arenaHalf + wallT / 2, arenaHalf * 2 + wallT * 2, 6.4, wallT, mats.sandstone);
  addBox(-arenaHalf - wallT / 2, 3.2, 0, wallT, 6.4, arenaHalf * 2, mats.sandstone);

  addBox(-24, 3.2, -arenaHalf - wallT / 2, 8, 6.4, wallT, mats.sandstone);
  addBox(-9, 3.2, -arenaHalf - wallT / 2, 14, 6.4, wallT, mats.sandstone);
  addBox(9, 3.2, -arenaHalf - wallT / 2, 14, 6.4, wallT, mats.sandstone);
  addBox(24, 3.2, -arenaHalf - wallT / 2, 8, 6.4, wallT, mats.sandstone);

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
  addBox(-5.6, 2.6, 12.2, 1.2, 5.2, 8.8, mats.sandstone);
  addBox(-5.6, 2.6, -4.4, 1.2, 5.2, 16.0, mats.sandstone);
  addBox(-5.6, 2.6, -19.2, 1.2, 5.2, 5.6, mats.sandstone);

  addBox(-4.6, 2.6, -6.0, 0.9, 5.2, 0.8, mats.sandstoneDark);
  addBox(4.6, 2.6, -6.0, 0.9, 5.2, 0.8, mats.sandstoneDark);
  addBox(0, 4.3, -6.0, 8.4, 1.8, 0.8, mats.sandstoneDark, { hideMinimap: true });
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

  addCrate(-2.4, 0, 8.5, 1.35, 0.12);
  addCrate(2.5, 0, 4.2, 1.25, -0.15);
  addCrate(0, 0, -14.5, 1.35, 0.08);

  // ---------------- 3. A SHORT / CATWALK & BOMBSITE A ----------------
  addBox(5.6, 2.6, 10.0, 1.2, 5.2, 14.0, mats.sandstone);
  addRamp(5.5, 11.2, 0, 2.0, -3.2, 2.2, 'east');
  addBox(13.0, 1.0, -4.9, 3.6, 2.0, 14.2, mats.sandstoneDark);
  addRamp(11.2, 14.8, 1.2, 2.0, -16.8, -12.0, 'south');
  addBox(14.8, 2.6, 10.0, 1.2, 5.2, 14.0, mats.sandstone);

  addBox(16.6, 2.6, 8.5, 2.4, 5.2, 0.9, mats.sandstoneDark);
  addBox(25.4, 2.6, 8.5, 3.2, 5.2, 0.9, mats.sandstoneDark);
  addBox(21.0, 4.4, 8.5, 6.4, 1.6, 0.9, mats.sandstoneDark, { hideMinimap: true });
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

  addCrate(22.2, 0, -0.5, 1.45, 0.15);
  addCrate(18.2, 0, 1.5, 1.25, -0.2);

  addBox(20.9, 0.6, -17.5, 12.2, 1.2, 15.0, mats.dustyConcrete);
  addRamp(15.5, 25.5, 0, 1.2, -10.0, -4.5, 'north');
  addRamp(15.5, 22.0, 0, 1.2, -27.0, -25.0, 'south');

  addCrate(18.5, 1.2, -15.0, 1.3, 0.05);
  addCrate(19.9, 1.2, -15.0, 1.3, -0.05);
  addCrate(19.2, 2.5, -15.0, 1.2, 0.2);
  addCrate(23.2, 1.2, -19.5, 1.35, -0.18);

  const decalA = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6), mats.siteDecalA);
  decalA.rotation.x = -Math.PI / 2;
  decalA.position.set(21.2, 1.215, -16.2);
  group.add(decalA);

  // ---------------- 4. SEMI-DARK B TUNNELS & BOMBSITE B ----------------
  addBox(-20.0, 4.15, 4.5, 14.2, 0.7, 20.0, mats.sandstoneDark, { hideMinimap: true });
  addBox(-24.8, 2.0, 14.5, 4.4, 4.0, 1.2, mats.sandstoneDark);
  addBox(-15.5, 2.0, 14.5, 4.0, 4.0, 1.2, mats.sandstoneDark);
  addBox(-24.8, 2.0, -5.5, 4.4, 4.0, 1.2, mats.sandstoneDark);
  addBox(-15.5, 2.0, -5.5, 4.0, 4.0, 1.2, mats.sandstoneDark);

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

  addCrate(-21.2, 0, 5.2, 1.35, 0.22);
  addCrate(-17.8, 0, -0.5, 1.25, -0.1);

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
  addFlare(-20.0, 0, -17.5);
  addFlare(21.2, 1.2, -17.8);
  addFlare(-1.8, 0, 14.5);
  addFlare(-18.5, 0, 9.0);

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
