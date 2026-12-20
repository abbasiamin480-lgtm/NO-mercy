import * as THREE from 'three';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D context for procedural texture.');
  }
  return [canvas, ctx];
}

function addGrit(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  alpha = 0.08,
  step = 2
): void {
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const v = Math.floor(Math.random() * 255);
      ctx.fillStyle = `rgba(${v},${v},${v},${alpha})`;
      ctx.fillRect(x, y, step, step);
    }
  }
}

function drawCrackNetwork(
  ctx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D | null,
  count: number,
  width: number,
  height: number,
  stroke = 'rgba(8, 9, 11, 0.72)'
): void {
  for (let i = 0; i < count; i++) {
    let x = Math.random() * width;
    let y = Math.random() * height;
    let angle = Math.random() * Math.PI * 2;
    const segments = 6 + Math.floor(Math.random() * 10);

    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1 + Math.random() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x, y);

    if (bCtx) {
      bCtx.strokeStyle = '#181818';
      bCtx.lineWidth = ctx.lineWidth + 1;
      bCtx.beginPath();
      bCtx.moveTo(x, y);
    }

    for (let s = 0; s < segments; s++) {
      angle += (Math.random() - 0.5) * 1.1;
      const len = 12 + Math.random() * 28;
      x += Math.cos(angle) * len;
      y += Math.sin(angle) * len;
      ctx.lineTo(x, y);
      bCtx?.lineTo(x, y);
    }
    ctx.stroke();
    bCtx?.stroke();
  }
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

export interface WarzoneMaterials {
  asphalt: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  rubble: THREE.MeshStandardMaterial;
  barrier: THREE.MeshStandardMaterial;
  crate: THREE.MeshStandardMaterial;
  rustedMetal: THREE.MeshStandardMaterial;
  tatteredBanner: THREE.MeshStandardMaterial;
  flareBody: THREE.MeshStandardMaterial;
  flareTip: THREE.MeshStandardMaterial;
}

export function createWarzoneMaterials(): WarzoneMaterials {
  return {
    asphalt: createCharredAsphaltMaterial(16, 16),
    concrete: createCrackedConcreteMaterial(2, 2, '#3a3d42'),
    concreteDark: createCrackedConcreteMaterial(3, 2, '#27292e'),
    rubble: createRubbleMaterial(),
    barrier: createJerseyBarrierMaterial(),
    crate: createMilitaryCrateMaterial(),
    rustedMetal: createRustedMetalMaterial(2, 2),
    tatteredBanner: createTatteredBannerMaterial(),
    flareBody: new THREE.MeshStandardMaterial({
      color: 0x3b1214,
      roughness: 0.65,
      metalness: 0.25,
    }),
    flareTip: new THREE.MeshStandardMaterial({
      color: 0xff2a2a,
      emissive: 0xff1a1a,
      emissiveIntensity: 3.4,
      roughness: 0.2,
    }),
  };
}

function createCharredAsphaltMaterial(repeatX: number, repeatY: number): THREE.MeshStandardMaterial {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = '#1d1f23';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Soot & scorch patches
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 35 + Math.random() * 90;
    const grad = ctx.createRadialGradient(x, y, 4, x, y, r);
    const dark = Math.random() > 0.4 ? 'rgba(10, 11, 13, 0.52)' : 'rgba(58, 60, 65, 0.2)';
    grad.addColorStop(0, dark);
    grad.addColorStop(1, 'rgba(20, 22, 26, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  // Cracked slab seams
  ctx.strokeStyle = 'rgba(9, 10, 12, 0.65)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  bCtx.strokeStyle = '#303030';
  bCtx.lineWidth = 4;
  bCtx.strokeRect(2, 2, size - 4, size - 4);

  // Fracture cracks
  drawCrackNetwork(ctx, bCtx, 12, size, size, 'rgba(7, 8, 10, 0.8)');

  // Faded weathered ash lane markings
  ctx.fillStyle = 'rgba(128, 132, 138, 0.14)';
  ctx.fillRect(size * 0.48, 24, 14, 120);
  ctx.fillRect(size * 0.48, 210, 14, 120);

  // Coarse gravel speckles
  addGrit(ctx, size, size, 0.085, 2);
  addGrit(bCtx, size, size, 0.14, 2);

  return new THREE.MeshStandardMaterial({
    map: configureTexture(canvas, repeatX, repeatY, true),
    bumpMap: configureTexture(bumpCanvas, repeatX, repeatY, false),
    bumpScale: 0.055,
    roughness: 0.88,
    metalness: 0.08,
  });
}

function createCrackedConcreteMaterial(
  repeatX: number,
  repeatY: number,
  baseHex: string
): THREE.MeshStandardMaterial {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#848484';
  bCtx.fillRect(0, 0, size, size);

  // Cast concrete panels & weathering
  const panels = 2;
  const pSize = size / panels;
  for (let py = 0; py < panels; py++) {
    for (let px = 0; px < panels; px++) {
      const x = px * pSize;
      const y = py * pSize;
      const grad = ctx.createLinearGradient(x, y, x, y + pSize);
      grad.addColorStop(0, 'rgba(255,255,255,0.05)');
      grad.addColorStop(0.65, 'rgba(0,0,0,0.04)');
      grad.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, pSize, pSize);

      ctx.strokeStyle = 'rgba(12, 13, 16, 0.65)';
      ctx.lineWidth = 5;
      ctx.strokeRect(x, y, pSize, pSize);

      bCtx.strokeStyle = '#323232';
      bCtx.lineWidth = 5;
      bCtx.strokeRect(x, y, pSize, pSize);

      // Formwork tie holes
      for (const hx of [x + 36, x + pSize - 36]) {
        for (const hy of [y + 36, y + pSize - 36]) {
          ctx.fillStyle = '#141619';
          ctx.beginPath();
          ctx.arc(hx, hy, 5, 0, Math.PI * 2);
          ctx.fill();

          bCtx.fillStyle = '#242424';
          bCtx.beginPath();
          bCtx.arc(hx, hy, 5, 0, Math.PI * 2);
          bCtx.fill();
        }
      }
    }
  }

  // Soot & vertical rain streaks
  for (let i = 0; i < 26; i++) {
    const sx = Math.random() * size;
    const sw = 6 + Math.random() * 20;
    const sh = 60 + Math.random() * 220;
    const sy = Math.random() * (size - sh * 0.5);
    const streak = ctx.createLinearGradient(sx, sy, sx, sy + sh);
    streak.addColorStop(0, 'rgba(12, 13, 16, 0.35)');
    streak.addColorStop(1, 'rgba(12, 13, 16, 0)');
    ctx.fillStyle = streak;
    ctx.fillRect(sx, sy, sw, sh);
  }

  drawCrackNetwork(ctx, bCtx, 10, size, size, 'rgba(12, 13, 16, 0.78)');
  addGrit(ctx, size, size, 0.06, 2);
  addGrit(bCtx, size, size, 0.1, 2);

  return new THREE.MeshStandardMaterial({
    map: configureTexture(canvas, repeatX, repeatY, true),
    bumpMap: configureTexture(bumpCanvas, repeatX, repeatY, false),
    bumpScale: 0.06,
    roughness: 0.86,
    metalness: 0.06,
  });
}

function createRubbleMaterial(): THREE.MeshStandardMaterial {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = '#2b2d32';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, size, size);

  // Jagged broken chunks
  for (let i = 0; i < 65; i++) {
    const cx = Math.random() * size;
    const cy = Math.random() * size;
    const r = 10 + Math.random() * 24;
    const shade = 34 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgb(${shade},${shade + 1},${shade + 3})`;
    bCtx.fillStyle = `rgb(${110 + Math.floor(Math.random() * 110)},${110 + Math.floor(Math.random() * 110)},${110 + Math.floor(Math.random() * 110)})`;

    ctx.beginPath();
    bCtx.beginPath();
    const verts = 5 + Math.floor(Math.random() * 3);
    for (let v = 0; v < verts; v++) {
      const ang = (v / verts) * Math.PI * 2 + Math.random() * 0.3;
      const rad = r * (0.65 + Math.random() * 0.45);
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      if (v === 0) {
        ctx.moveTo(px, py);
        bCtx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
        bCtx.lineTo(px, py);
      }
    }
    ctx.closePath();
    bCtx.closePath();
    ctx.fill();
    bCtx.fill();
    ctx.strokeStyle = 'rgba(10, 10, 12, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  addGrit(ctx, size, size, 0.08, 2);

  return new THREE.MeshStandardMaterial({
    map: configureTexture(canvas, 2, 2, true),
    bumpMap: configureTexture(bumpCanvas, 2, 2, false),
    bumpScale: 0.09,
    roughness: 0.92,
    metalness: 0.05,
  });
}

function createJerseyBarrierMaterial(): THREE.MeshStandardMaterial {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = '#3b3e44';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Scuffed concrete gradient
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, 'rgba(255,255,255,0.06)');
  grad.addColorStop(0.7, 'rgba(0,0,0,0.12)');
  grad.addColorStop(1, 'rgba(8,9,11,0.45)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Faded crimson warning stripe band
  ctx.fillStyle = 'rgba(165, 28, 28, 0.75)';
  ctx.fillRect(0, 56, size, 22);
  ctx.fillStyle = 'rgba(24, 26, 30, 0.55)';
  for (let x = 0; x < size; x += 34) {
    ctx.fillRect(x, 56, 14, 22);
  }

  drawCrackNetwork(ctx, bCtx, 6, size, size, 'rgba(15, 16, 19, 0.75)');
  addGrit(ctx, size, size, 0.075, 2);

  return new THREE.MeshStandardMaterial({
    map: configureTexture(canvas, 1, 1, true),
    bumpMap: configureTexture(bumpCanvas, 1, 1, false),
    bumpScale: 0.05,
    roughness: 0.88,
    metalness: 0.05,
  });
}

function createMilitaryCrateMaterial(): THREE.MeshStandardMaterial {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  // Dark tactical charcoal-olive steel
  ctx.fillStyle = '#252826';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, size, size);

  // Heavy perimeter frame
  ctx.strokeStyle = '#141615';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, size - 22, size - 22);
  bCtx.strokeStyle = '#cccccc';
  bCtx.lineWidth = 20;
  bCtx.strokeRect(11, 11, size - 22, size - 22);

  // Slatted ribs
  for (let y = 44; y < size - 44; y += 34) {
    ctx.fillStyle = '#1a1c1b';
    ctx.fillRect(28, y, size - 56, 8);
    bCtx.fillStyle = '#484848';
    bCtx.fillRect(28, y, size - 56, 8);
  }

  // Crimson military stencil accent
  ctx.fillStyle = 'rgba(185, 28, 28, 0.85)';
  ctx.fillRect(36, size / 2 - 14, 14, 28);
  ctx.fillStyle = 'rgba(210, 214, 220, 0.65)';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('NM-04', 60, size / 2 + 7);

  // Rust/wear corners
  for (const [rx, ry] of [
    [18, 18],
    [size - 34, 18],
    [18, size - 34],
    [size - 34, size - 34],
  ]) {
    ctx.fillStyle = 'rgba(82, 42, 26, 0.45)';
    ctx.fillRect(rx, ry, 16, 16);
  }

  addGrit(ctx, size, size, 0.06, 2);

  return new THREE.MeshStandardMaterial({
    map: configureTexture(canvas, 1, 1, true),
    bumpMap: configureTexture(bumpCanvas, 1, 1, false),
    bumpScale: 0.05,
    roughness: 0.68,
    metalness: 0.42,
  });
}

function createRustedMetalMaterial(repeatX: number, repeatY: number): THREE.MeshStandardMaterial {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = '#242529';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Corrugated / plate seams
  for (let y = 0; y < size; y += 32) {
    ctx.fillStyle = '#17181b';
    ctx.fillRect(0, y, size, 5);
    bCtx.fillStyle = '#383838';
    bCtx.fillRect(0, y, size, 5);
  }

  // Oxidized rust patches
  for (let i = 0; i < 20; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 16 + Math.random() * 44;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, 'rgba(78, 36, 24, 0.55)');
    grad.addColorStop(1, 'rgba(40, 26, 22, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  addGrit(ctx, size, size, 0.075, 2);

  return new THREE.MeshStandardMaterial({
    map: configureTexture(canvas, repeatX, repeatY, true),
    bumpMap: configureTexture(bumpCanvas, repeatX, repeatY, false),
    bumpScale: 0.055,
    roughness: 0.72,
    metalness: 0.55,
  });
}

function createTatteredBannerMaterial(): THREE.MeshStandardMaterial {
  const w = 512;
  const h = 768;
  const [canvas, ctx] = makeCanvas(w, h);

  ctx.clearRect(0, 0, w, h);

  // Draw tattered fabric silhouette
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(w - 16, 0);

  // Right tattered edge
  for (let y = 0; y <= h - 90; y += 32) {
    const notch = Math.random() > 0.72 ? 22 + Math.random() * 28 : Math.random() * 8;
    ctx.lineTo(w - 14 - notch, y);
  }

  // Jagged torn bottom edge
  const bottomSteps = 18;
  for (let i = bottomSteps; i >= 0; i--) {
    const x = (i / bottomSteps) * (w - 32) + 16;
    const tearY = h - (i % 2 === 0 ? 15 + Math.random() * 45 : 70 + Math.random() * 95);
    ctx.lineTo(x, tearY);
  }

  // Left tattered edge
  for (let y = h - 90; y >= 0; y -= 32) {
    const notch = Math.random() > 0.72 ? 22 + Math.random() * 28 : Math.random() * 8;
    ctx.lineTo(14 + notch, y);
  }
  ctx.closePath();

  // Fill weathered dark fabric
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#18191d');
  bg.addColorStop(0.6, '#131418');
  bg.addColorStop(1, '#0c0d10');
  ctx.fillStyle = bg;
  ctx.fill();

  ctx.save();
  ctx.clip();

  // Crimson vertical border bars
  ctx.fillStyle = '#991b1b';
  ctx.fillRect(36, 0, 14, h);
  ctx.fillRect(w - 50, 0, 14, h);

  // Central tactical shield / chevron emblem
  const cx = w / 2;
  const cy = 285;
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(cx - 115, cy - 110);
  ctx.lineTo(cx + 115, cy - 110);
  ctx.lineTo(cx + 115, cy + 55);
  ctx.lineTo(cx, cy + 140);
  ctx.lineTo(cx - 115, cy + 55);
  ctx.closePath();
  ctx.stroke();

  // Crisp White/Red "NM" Emblem
  ctx.fillStyle = '#e5e7eb';
  ctx.font = '900 112px Impact, Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NM', cx, cy + 6);

  // Slash through emblem in crimson
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(cx - 95, cy + 88);
  ctx.lineTo(cx + 95, cy - 75);
  ctx.stroke();

  // Bottom stencil text
  ctx.fillStyle = 'rgba(209, 213, 219, 0.72)';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('NO MERCY', cx, 495);

  // Grime / bullet holes / weathering
  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = 'rgba(8, 9, 11, 0.55)';
    ctx.beginPath();
    ctx.arc(Math.random() * w, Math.random() * h, 6 + Math.random() * 24, 0, Math.PI * 2);
    ctx.fill();
  }
  addGrit(ctx, w, h, 0.08, 3);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;

  return new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0.04,
  });
}

export interface SectorD2Materials {
  ground: THREE.MeshStandardMaterial;
  sandstone: THREE.MeshStandardMaterial;
  sandstoneDark: THREE.MeshStandardMaterial;
  dustyConcrete: THREE.MeshStandardMaterial;
  timberDoor: THREE.MeshStandardMaterial;
  desertCrate: THREE.MeshStandardMaterial;
  siteDecalA: THREE.MeshStandardMaterial;
  siteDecalB: THREE.MeshStandardMaterial;
  flareBody: THREE.MeshStandardMaterial;
  flareTip: THREE.MeshStandardMaterial;
}

export function createSectorD2Materials(): SectorD2Materials {
  return {
    ground: createDesertGroundMaterial(14, 14),
    sandstone: createSandstoneMaterial(2, 2, '#9a8466'),
    sandstoneDark: createSandstoneMaterial(2, 2, '#6b5a45'),
    dustyConcrete: createCrackedConcreteMaterial(2, 2, '#6d675e'),
    timberDoor: createTimberDoorMaterial(),
    desertCrate: createDesertCrateMaterial(),
    siteDecalA: createBombsiteDecalMaterial('A'),
    siteDecalB: createBombsiteDecalMaterial('B'),
    flareBody: new THREE.MeshStandardMaterial({ color: 0x3b1214, roughness: 0.65 }),
    flareTip: new THREE.MeshStandardMaterial({
      color: 0xff2a2a,
      emissive: 0xff1a1a,
      emissiveIntensity: 3.4,
      roughness: 0.2,
    }),
  };
}

function createDesertGroundMaterial(repeatX: number, repeatY: number): THREE.MeshStandardMaterial {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = '#5c5245';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Dusty sand drifts & cracked asphalt patches
  for (let i = 0; i < 18; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 40 + Math.random() * 95;
    const grad = ctx.createRadialGradient(x, y, 4, x, y, r);
    const tint = Math.random() > 0.45 ? 'rgba(138, 118, 90, 0.36)' : 'rgba(54, 49, 44, 0.38)';
    grad.addColorStop(0, tint);
    grad.addColorStop(1, 'rgba(90, 80, 68, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  drawCrackNetwork(ctx, bCtx, 10, size, size, 'rgba(28, 24, 20, 0.62)');
  addGrit(ctx, size, size, 0.08, 2);
  addGrit(bCtx, size, size, 0.12, 2);

  return new THREE.MeshStandardMaterial({
    map: configureTexture(canvas, repeatX, repeatY, true),
    bumpMap: configureTexture(bumpCanvas, repeatX, repeatY, false),
    bumpScale: 0.05,
    roughness: 0.92,
    metalness: 0.04,
  });
}

function createSandstoneMaterial(
  repeatX: number,
  repeatY: number,
  baseHex: string
): THREE.MeshStandardMaterial {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#848484';
  bCtx.fillRect(0, 0, size, size);

  // Masonry courses & weathered plaster patches
  const rows = 4;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    ctx.fillStyle = 'rgba(28, 22, 16, 0.32)';
    ctx.fillRect(0, y, size, 4);
    bCtx.fillStyle = '#383838';
    bCtx.fillRect(0, y, size, 4);

    const cols = 3;
    const colW = size / cols;
    const offset = (r % 2) * (colW * 0.5);
    for (let c = 0; c <= cols; c++) {
      const vx = (c * colW + offset) % size;
      ctx.fillRect(vx, y, 4, rowH);
      bCtx.fillRect(vx, y, 4, rowH);
    }
  }

  // Sun-bleached horizontal wear & base dust
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, 'rgba(255, 240, 210, 0.08)');
  grad.addColorStop(0.75, 'rgba(0, 0, 0, 0.04)');
  grad.addColorStop(1, 'rgba(40, 32, 24, 0.28)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  drawCrackNetwork(ctx, bCtx, 7, size, size, 'rgba(36, 28, 20, 0.58)');
  addGrit(ctx, size, size, 0.075, 2);
  addGrit(bCtx, size, size, 0.11, 2);

  return new THREE.MeshStandardMaterial({
    map: configureTexture(canvas, repeatX, repeatY, true),
    bumpMap: configureTexture(bumpCanvas, repeatX, repeatY, false),
    bumpScale: 0.065,
    roughness: 0.88,
    metalness: 0.04,
  });
}

function createTimberDoorMaterial(): THREE.MeshStandardMaterial {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = '#5a3d28';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Vertical wood planks
  const planks = 6;
  const pw = size / planks;
  for (let i = 0; i < planks; i++) {
    const x = i * pw;
    const tone = i % 2 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,210,160,0.06)';
    ctx.fillStyle = tone;
    ctx.fillRect(x, 0, pw, size);

    // Grain streaks
    for (let g = 0; g < 14; g++) {
      ctx.fillStyle = 'rgba(30, 18, 10, 0.18)';
      ctx.fillRect(x + Math.random() * (pw - 6), 0, 2 + Math.random() * 2, size);
    }

    // Plank gap
    ctx.fillStyle = '#24160d';
    ctx.fillRect(x, 0, 4, size);
    bCtx.fillStyle = '#222222';
    bCtx.fillRect(x, 0, 4, size);
  }

  // Heavy iron cross straps & rivets
  for (const hy of [76, 250, 424]) {
    ctx.fillStyle = '#232428';
    ctx.fillRect(0, hy, size, 24);
    bCtx.fillStyle = '#c8c8c8';
    bCtx.fillRect(0, hy, size, 24);

    for (let rx = 26; rx < size; rx += 54) {
      ctx.fillStyle = '#40434a';
      ctx.beginPath();
      ctx.arc(rx, hy + 12, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  addGrit(ctx, size, size, 0.06, 2);

  return new THREE.MeshStandardMaterial({
    map: configureTexture(canvas, 1, 1, true),
    bumpMap: configureTexture(bumpCanvas, 1, 1, false),
    bumpScale: 0.06,
    roughness: 0.78,
    metalness: 0.12,
  });
}

function createDesertCrateMaterial(): THREE.MeshStandardMaterial {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = '#6d624d';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#3d362b';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, size - 22, size - 22);
  bCtx.strokeStyle = '#cccccc';
  bCtx.lineWidth = 20;
  bCtx.strokeRect(11, 11, size - 22, size - 22);

  for (let y = 46; y < size - 46; y += 34) {
    ctx.fillStyle = '#4d4435';
    ctx.fillRect(28, y, size - 56, 8);
    bCtx.fillStyle = '#484848';
    bCtx.fillRect(28, y, size - 56, 8);
  }

  // Crimson stencil
  ctx.fillStyle = 'rgba(185, 28, 28, 0.85)';
  ctx.fillRect(36, size / 2 - 14, 14, 28);
  ctx.fillStyle = 'rgba(28, 26, 22, 0.8)';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('SD-02', 58, size / 2 + 7);

  addGrit(ctx, size, size, 0.06, 2);

  return new THREE.MeshStandardMaterial({
    map: configureTexture(canvas, 1, 1, true),
    bumpMap: configureTexture(bumpCanvas, 1, 1, false),
    bumpScale: 0.05,
    roughness: 0.72,
    metalness: 0.25,
  });
}

function createBombsiteDecalMaterial(letter: 'A' | 'B'): THREE.MeshStandardMaterial {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(220, 38, 38, 0.75)';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, size - 36, size - 36);

  ctx.fillStyle = 'rgba(220, 38, 38, 0.78)';
  ctx.font = '900 132px Impact, Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(letter, size / 2, size / 2 + 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
}

let cachedGlowTexture: THREE.CanvasTexture | null = null;
export function getSharedGlowTexture(): THREE.CanvasTexture {
  if (cachedGlowTexture) return cachedGlowTexture;
  const size = 64;
  const [canvas, ctx] = makeCanvas(size, size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.65, 'rgba(255, 255, 255, 0.18)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  cachedGlowTexture = new THREE.CanvasTexture(canvas);
  cachedGlowTexture.colorSpace = THREE.SRGBColorSpace;
  return cachedGlowTexture;
}

let cachedShadowTexture: THREE.CanvasTexture | null = null;
export function getSharedContactShadowTexture(): THREE.CanvasTexture {
  if (cachedShadowTexture) return cachedShadowTexture;
  const size = 64;
  const [canvas, ctx] = makeCanvas(size, size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  cachedShadowTexture = new THREE.CanvasTexture(canvas);
  cachedShadowTexture.colorSpace = THREE.SRGBColorSpace;
  return cachedShadowTexture;
}


