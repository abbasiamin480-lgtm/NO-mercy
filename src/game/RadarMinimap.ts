import * as THREE from 'three';
import { MinimapRect, ObjectiveZone } from './ArenaMap';
import { DesertMapPOI } from './DesertBRArena';
import { TeamColor } from './SoldierModel';

interface RadarPing {
  x: number;
  z: number;
  age: number;
  lifetime: number;
}

export class RadarMinimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private walls: MinimapRect[] = [];
  private objectives: ObjectiveZone[] = [];
  private pois: DesertMapPOI[] = [];
  private boundsHalf = 29;
  private readonly pings: RadarPing[] = [];
  private drawTimer = 0.08;

  constructor(canvasId = 'minimap-canvas') {
    const el = document.getElementById(canvasId);
    if (!(el instanceof HTMLCanvasElement)) {
      throw new Error(`Missing minimap canvas #${canvasId}`);
    }
    this.canvas = el;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not get 2D context for minimap.');
    }
    this.ctx = ctx;
  }

  public setMapGeometry(
    walls: MinimapRect[],
    objectives: ObjectiveZone[],
    boundsHalf: number,
    pois: DesertMapPOI[] = []
  ): void {
    this.walls = walls;
    this.objectives = objectives;
    this.pois = pois;
    this.boundsHalf = boundsHalf;
    this.pings.length = 0;
  }

  public addEnemyFirePing(x: number, z: number): void {
    this.pings.push({ x, z, age: 0, lifetime: 1.8 });
    if (this.pings.length > 24) {
      this.pings.shift();
    }
  }

  public clearPings(): void {
    this.pings.length = 0;
  }

  public updateAndDraw(
    dt: number,
    playerPos: THREE.Vector3,
    playerYaw: number,
    playerTeam: TeamColor,
    allyPositions: THREE.Vector3[],
    brZone: { centerX: number; centerZ: number; radius: number } | null = null,
    plantedBombPos: { x: number; z: number } | null = null,
    brAirdrop: { x: number; z: number; landed: boolean } | null = null
  ): void {
    for (let i = this.pings.length - 1; i >= 0; i--) {
      this.pings[i].age += dt;
      if (this.pings[i].age >= this.pings[i].lifetime) {
        this.pings.splice(i, 1);
      }
    }

    // Throttle 2D canvas redraws to ~12.5 Hz to reduce mobile UI compositor overhead
    this.drawTimer += dt;
    if (this.drawTimer < 0.08) return;
    this.drawTimer = 0;

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;
    const span = this.boundsHalf * 2;
    const toPx = (wx: number, wz: number): [number, number] => [
      ((wx + this.boundsHalf) / span) * w,
      ((wz + this.boundsHalf) / span) * h,
    ];

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(10, 12, 16, 0.88)';
    ctx.fillRect(0, 0, w, h);

    // Subtle radar grid
    ctx.strokeStyle = 'rgba(141, 146, 154, 0.1)';
    ctx.lineWidth = 1;
    const step = w / 4;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, h);
      ctx.moveTo(0, i * step);
      ctx.lineTo(w, i * step);
      ctx.stroke();
    }

    // Walls & cover
    for (const wall of this.walls) {
      const [cx, cy] = toPx(wall.x, wall.z);
      const pw = Math.max(2, (wall.w / span) * w);
      const pd = Math.max(2, (wall.d / span) * h);
      ctx.fillStyle = wall.isCover
        ? 'rgba(115, 118, 124, 0.55)'
        : 'rgba(165, 162, 154, 0.72)';
      ctx.fillRect(cx - pw / 2, cy - pd / 2, pw, pd);
    }

    // Subtle POI Labels (Battle Royale expanded map)
    if (this.pois.length > 0) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.56)';
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const poi of this.pois) {
        const [px, py] = toPx(poi.x, poi.z);
        ctx.fillText(poi.shortLabel, px, py);
      }
    }

    // Objective Zones (A / B / CTR)
    for (const obj of this.objectives) {
      const [ox, oy] = toPx(obj.x, obj.z);
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.75)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(ox - 8, oy - 8, 16, 16);
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(obj.label, ox, oy + 0.5);
    }

    // Planted Bomb pulse (Search & Destroy)
    if (plantedBombPos) {
      const [bx, by] = toPx(plantedBombPos.x, plantedBombPos.z);
      ctx.fillStyle = '#ff2a38';
      ctx.beginPath();
      ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Battle Royale Toxic Red Smoke Zone Circle
    if (brZone) {
      const [zx, zy] = toPx(brZone.centerX, brZone.centerZ);
      const rPx = (brZone.radius / span) * w;

      // Red toxic overlay outside safe circle
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.arc(zx, zy, rPx, 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(220, 38, 38, 0.25)';
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = '#ff2a38';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(zx, zy, rPx, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Battle Royale Tactical Airdrop Crate Icon
    if (brAirdrop) {
      const [ax, ay] = toPx(brAirdrop.x, brAirdrop.z);
      ctx.save();
      ctx.translate(ax, ay);
      ctx.fillStyle = brAirdrop.landed ? '#ff2a38' : '#fbbf24';
      ctx.fillRect(-4, -4, 8, 8);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(-4, -4, 8, 8);
      ctx.restore();
    }

    // Temporary Enemy Fire Pings
    for (const ping of this.pings) {
      const [px, py] = toPx(ping.x, ping.z);
      const alpha = Math.max(0, 1 - ping.age / ping.lifetime);
      const ringR = 3 + (ping.age / ping.lifetime) * 7;
      ctx.strokeStyle = `rgba(255, 42, 56, ${(alpha * 0.75).toFixed(2)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(px, py, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = `rgba(255, 58, 68, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(px, py, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Allied Teammate Dots
    const allyColor = playerTeam === 'red' ? '#ef4444' : '#22c55e';
    ctx.fillStyle = allyColor;
    for (const allyPos of allyPositions) {
      const [ax, ay] = toPx(allyPos.x, allyPos.z);
      ctx.beginPath();
      ctx.arc(ax, ay, 3.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player View Cone + Arrow
    const [plx, ply] = toPx(playerPos.x, playerPos.z);
    const fx = -Math.sin(playerYaw);
    const fz = -Math.cos(playerYaw);
    const viewAngle = Math.atan2(fz, fx);

    ctx.save();
    ctx.translate(plx, ply);
    ctx.rotate(viewAngle);

    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
    grad.addColorStop(0, playerTeam === 'red' ? 'rgba(248, 113, 113, 0.42)' : 'rgba(74, 222, 128, 0.42)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 24, -0.48, 0.48);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(5.5, 0);
    ctx.lineTo(-3.5, -3.5);
    ctx.lineTo(-2.0, 0);
    ctx.lineTo(-3.5, 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
