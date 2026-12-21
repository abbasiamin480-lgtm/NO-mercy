import * as THREE from 'three';
import type { MinimapRect } from './ArenaMap';

const TRI_FLAG_FLOOR = 1;
const TRI_FLAG_WALL = 2;

const MAX_LEAF_TRIS = 8;
const MAX_BVH_STACK = 64;

interface RawTri {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  nx: number;
  ny: number;
  nz: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  flags: number;
}

class FlatBVH {
  public readonly triData: Float32Array;
  public readonly triNormals: Float32Array;
  public readonly triFlags: Uint8Array;
  public readonly triIndices: Int32Array;
  public readonly nodeBounds: Float32Array;
  public readonly nodeLeftRight: Int32Array;
  public readonly nodeCount: number;
  public readonly triCount: number;

  private readonly bvhStack = new Int32Array(MAX_BVH_STACK);

  constructor(tris: RawTri[]) {
    this.triCount = tris.length;
    this.triData = new Float32Array(this.triCount * 9);
    this.triNormals = new Float32Array(this.triCount * 3);
    this.triFlags = new Uint8Array(this.triCount);
    this.triIndices = new Int32Array(this.triCount);

    const triBounds = new Float32Array(this.triCount * 6);
    const centroids = new Float32Array(this.triCount * 3);

    for (let i = 0; i < this.triCount; i++) {
      const t = tris[i];
      this.triIndices[i] = i;
      this.triFlags[i] = t.flags;

      const dOff = i * 9;
      this.triData[dOff] = t.ax;
      this.triData[dOff + 1] = t.ay;
      this.triData[dOff + 2] = t.az;
      this.triData[dOff + 3] = t.bx;
      this.triData[dOff + 4] = t.by;
      this.triData[dOff + 5] = t.bz;
      this.triData[dOff + 6] = t.cx;
      this.triData[dOff + 7] = t.cy;
      this.triData[dOff + 8] = t.cz;

      const nOff = i * 3;
      this.triNormals[nOff] = t.nx;
      this.triNormals[nOff + 1] = t.ny;
      this.triNormals[nOff + 2] = t.nz;

      const bOff = i * 6;
      triBounds[bOff] = t.minX;
      triBounds[bOff + 1] = t.minY;
      triBounds[bOff + 2] = t.minZ;
      triBounds[bOff + 3] = t.maxX;
      triBounds[bOff + 4] = t.maxY;
      triBounds[bOff + 5] = t.maxZ;

      centroids[nOff] = (t.ax + t.bx + t.cx) / 3;
      centroids[nOff + 1] = (t.ay + t.by + t.cy) / 3;
      centroids[nOff + 2] = (t.az + t.bz + t.cz) / 3;
    }

    const maxNodes = Math.max(1, this.triCount * 2);
    const boundsBuf = new Float32Array(maxNodes * 6);
    const lrBuf = new Int32Array(maxNodes * 2);
    let nextNode = 0;

    const buildNode = (start: number, count: number): number => {
      const nodeIdx = nextNode++;
      let minX = Infinity;
      let minY = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let maxZ = -Infinity;

      let cMinX = Infinity;
      let cMinY = Infinity;
      let cMinZ = Infinity;
      let cMaxX = -Infinity;
      let cMaxY = -Infinity;
      let cMaxZ = -Infinity;

      for (let i = 0; i < count; i++) {
        const ti = this.triIndices[start + i];
        const bOff = ti * 6;
        if (triBounds[bOff] < minX) minX = triBounds[bOff];
        if (triBounds[bOff + 1] < minY) minY = triBounds[bOff + 1];
        if (triBounds[bOff + 2] < minZ) minZ = triBounds[bOff + 2];
        if (triBounds[bOff + 3] > maxX) maxX = triBounds[bOff + 3];
        if (triBounds[bOff + 4] > maxY) maxY = triBounds[bOff + 4];
        if (triBounds[bOff + 5] > maxZ) maxZ = triBounds[bOff + 5];

        const cOff = ti * 3;
        const cx = centroids[cOff];
        const cy = centroids[cOff + 1];
        const cz = centroids[cOff + 2];
        if (cx < cMinX) cMinX = cx;
        if (cy < cMinY) cMinY = cy;
        if (cz < cMinZ) cMinZ = cz;
        if (cx > cMaxX) cMaxX = cx;
        if (cy > cMaxY) cMaxY = cy;
        if (cz > cMaxZ) cMaxZ = cz;
      }

      const nbOff = nodeIdx * 6;
      boundsBuf[nbOff] = minX;
      boundsBuf[nbOff + 1] = minY;
      boundsBuf[nbOff + 2] = minZ;
      boundsBuf[nbOff + 3] = maxX;
      boundsBuf[nbOff + 4] = maxY;
      boundsBuf[nbOff + 5] = maxZ;

      if (count <= MAX_LEAF_TRIS) {
        lrBuf[nodeIdx * 2] = -start - 1;
        lrBuf[nodeIdx * 2 + 1] = count;
        return nodeIdx;
      }

      const extX = cMaxX - cMinX;
      const extY = cMaxY - cMinY;
      const extZ = cMaxZ - cMinZ;
      const axis = extX >= extY && extX >= extZ ? 0 : extY >= extZ ? 1 : 2;
      const splitVal =
        axis === 0 ? (cMinX + cMaxX) * 0.5 : axis === 1 ? (cMinY + cMaxY) * 0.5 : (cMinZ + cMaxZ) * 0.5;

      let left = start;
      let right = start + count - 1;
      while (left <= right) {
        const ti = this.triIndices[left];
        if (centroids[ti * 3 + axis] < splitVal) {
          left++;
        } else {
          this.triIndices[left] = this.triIndices[right];
          this.triIndices[right] = ti;
          right--;
        }
      }

      let leftCount = left - start;
      if (leftCount === 0 || leftCount === count) {
        leftCount = count >> 1;
      }

      const leftChild = buildNode(start, leftCount);
      const rightChild = buildNode(start + leftCount, count - leftCount);
      lrBuf[nodeIdx * 2] = leftChild;
      lrBuf[nodeIdx * 2 + 1] = rightChild;
      return nodeIdx;
    };

    if (this.triCount > 0) {
      buildNode(0, this.triCount);
    }

    this.nodeCount = nextNode;
    this.nodeBounds = boundsBuf.slice(0, nextNode * 6);
    this.nodeLeftRight = lrBuf.slice(0, nextNode * 2);
  }

  public queryBox(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    visitor: (triIndex: number) => void
  ): void {
    if (this.nodeCount === 0) return;

    let sp = 0;
    this.bvhStack[sp++] = 0;

    while (sp > 0) {
      const nodeIdx = this.bvhStack[--sp];
      const bOff = nodeIdx * 6;
      if (
        this.nodeBounds[bOff + 3] < minX ||
        this.nodeBounds[bOff] > maxX ||
        this.nodeBounds[bOff + 4] < minY ||
        this.nodeBounds[bOff + 1] > maxY ||
        this.nodeBounds[bOff + 5] < minZ ||
        this.nodeBounds[bOff + 2] > maxZ
      ) {
        continue;
      }

      const left = this.nodeLeftRight[nodeIdx * 2];
      const right = this.nodeLeftRight[nodeIdx * 2 + 1];
      if (left < 0) {
        const start = -left - 1;
        for (let i = 0; i < right; i++) {
          visitor(this.triIndices[start + i]);
        }
      } else {
        if (sp + 2 <= MAX_BVH_STACK) {
          this.bvhStack[sp++] = left;
          this.bvhStack[sp++] = right;
        }
      }
    }
  }

  public raycastClosest(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number
  ): { distance: number; triIndex: number; nx: number; ny: number; nz: number } | null {
    if (this.nodeCount === 0) return null;

    const invX = dx !== 0 ? 1 / dx : 1e30;
    const invY = dy !== 0 ? 1 / dy : 1e30;
    const invZ = dz !== 0 ? 1 / dz : 1e30;

    let bestDist = maxDist;
    let bestTri = -1;

    let sp = 0;
    this.bvhStack[sp++] = 0;

    while (sp > 0) {
      const nodeIdx = this.bvhStack[--sp];
      const bOff = nodeIdx * 6;

      // Slab AABB intersection
      const tx1 = (this.nodeBounds[bOff] - ox) * invX;
      const tx2 = (this.nodeBounds[bOff + 3] - ox) * invX;
      let tmin = tx1 < tx2 ? tx1 : tx2;
      let tmax = tx1 > tx2 ? tx1 : tx2;

      const ty1 = (this.nodeBounds[bOff + 1] - oy) * invY;
      const ty2 = (this.nodeBounds[bOff + 4] - oy) * invY;
      const tymin = ty1 < ty2 ? ty1 : ty2;
      const tymax = ty1 > ty2 ? ty1 : ty2;
      if (tymin > tmin) tmin = tymin;
      if (tymax < tmax) tmax = tymax;

      const tz1 = (this.nodeBounds[bOff + 2] - oz) * invZ;
      const tz2 = (this.nodeBounds[bOff + 5] - oz) * invZ;
      const tzmin = tz1 < tz2 ? tz1 : tz2;
      const tzmax = tz1 > tz2 ? tz1 : tz2;
      if (tzmin > tmin) tmin = tzmin;
      if (tzmax < tmax) tmax = tzmax;

      if (tmax < 0 || tmin > tmax || tmin > bestDist) continue;

      const left = this.nodeLeftRight[nodeIdx * 2];
      const right = this.nodeLeftRight[nodeIdx * 2 + 1];
      if (left < 0) {
        const start = -left - 1;
        for (let i = 0; i < right; i++) {
          const ti = this.triIndices[start + i];
          const t = intersectRayTriangleDoubleSided(ox, oy, oz, dx, dy, dz, this.triData, ti * 9);
          if (t >= 0 && t < bestDist) {
            bestDist = t;
            bestTri = ti;
          }
        }
      } else {
        if (sp + 2 <= MAX_BVH_STACK) {
          this.bvhStack[sp++] = left;
          this.bvhStack[sp++] = right;
        }
      }
    }

    if (bestTri < 0) return null;
    const nOff = bestTri * 3;
    return {
      distance: bestDist,
      triIndex: bestTri,
      nx: this.triNormals[nOff],
      ny: this.triNormals[nOff + 1],
      nz: this.triNormals[nOff + 2],
    };
  }

  public raycastAll(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    nearDist: number,
    farDist: number,
    onHit: (distance: number, triIndex: number) => void
  ): void {
    if (this.nodeCount === 0) return;

    const invX = dx !== 0 ? 1 / dx : 1e30;
    const invY = dy !== 0 ? 1 / dy : 1e30;
    const invZ = dz !== 0 ? 1 / dz : 1e30;

    let sp = 0;
    this.bvhStack[sp++] = 0;

    while (sp > 0) {
      const nodeIdx = this.bvhStack[--sp];
      const bOff = nodeIdx * 6;

      const tx1 = (this.nodeBounds[bOff] - ox) * invX;
      const tx2 = (this.nodeBounds[bOff + 3] - ox) * invX;
      let tmin = tx1 < tx2 ? tx1 : tx2;
      let tmax = tx1 > tx2 ? tx1 : tx2;

      const ty1 = (this.nodeBounds[bOff + 1] - oy) * invY;
      const ty2 = (this.nodeBounds[bOff + 4] - oy) * invY;
      const tymin = ty1 < ty2 ? ty1 : ty2;
      const tymax = ty1 > ty2 ? ty1 : ty2;
      if (tymin > tmin) tmin = tymin;
      if (tymax < tmax) tmax = tymax;

      const tz1 = (this.nodeBounds[bOff + 2] - oz) * invZ;
      const tz2 = (this.nodeBounds[bOff + 5] - oz) * invZ;
      const tzmin = tz1 < tz2 ? tz1 : tz2;
      const tzmax = tz1 > tz2 ? tz1 : tz2;
      if (tzmin > tmin) tmin = tzmin;
      if (tzmax < tmax) tmax = tzmax;

      if (tmax < nearDist || tmin > tmax || tmin > farDist) continue;

      const left = this.nodeLeftRight[nodeIdx * 2];
      const right = this.nodeLeftRight[nodeIdx * 2 + 1];
      if (left < 0) {
        const start = -left - 1;
        for (let i = 0; i < right; i++) {
          const ti = this.triIndices[start + i];
          const t = intersectRayTriangleDoubleSided(ox, oy, oz, dx, dy, dz, this.triData, ti * 9);
          if (t >= nearDist && t <= farDist) {
            onHit(t, ti);
          }
        }
      } else {
        if (sp + 2 <= MAX_BVH_STACK) {
          this.bvhStack[sp++] = left;
          this.bvhStack[sp++] = right;
        }
      }
    }
  }
}

function intersectRayTriangleDoubleSided(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  data: Float32Array,
  off: number
): number {
  const ax = data[off];
  const ay = data[off + 1];
  const az = data[off + 2];
  const e1x = data[off + 3] - ax;
  const e1y = data[off + 4] - ay;
  const e1z = data[off + 5] - az;
  const e2x = data[off + 6] - ax;
  const e2y = data[off + 7] - ay;
  const e2z = data[off + 8] - az;

  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;

  const det = e1x * px + e1y * py + e1z * pz;
  if (det > -1e-7 && det < 1e-7) return -1;

  const invDet = 1 / det;
  const tx = ox - ax;
  const ty = oy - ay;
  const tz = oz - az;

  const u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < 0 || u > 1) return -1;

  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;

  const v = (dx * qx + dy * qy + dz * qz) * invDet;
  if (v < 0 || u + v > 1) return -1;

  const dist = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return dist >= 0 ? dist : -1;
}

/**
 * Closest point on 2D triangle (ax,az)-(bx,bz)-(cx,cz) to (px,pz),
 * plus barycentric weights (w0, w1, w2) for interpolating Y.
 */
function closestPointOnTriXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  out: Float64Array
): void {
  const abx = bx - ax;
  const abz = bz - az;
  const acx = cx - ax;
  const acz = cz - az;
  const apx = px - ax;
  const apz = pz - az;

  const d1 = abx * apx + abz * apz;
  const d2 = acx * apx + acz * apz;
  if (d1 <= 0 && d2 <= 0) {
    out[0] = ax;
    out[1] = az;
    out[2] = 1;
    out[3] = 0;
    out[4] = 0;
    return;
  }

  const bpx = px - bx;
  const bpz = pz - bz;
  const d3 = abx * bpx + abz * bpz;
  const d4 = acx * bpx + acz * bpz;
  if (d3 >= 0 && d4 <= d3) {
    out[0] = bx;
    out[1] = bz;
    out[2] = 0;
    out[3] = 1;
    out[4] = 0;
    return;
  }

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0 && d1 - d3 > 1e-12) {
    const v = d1 / (d1 - d3);
    out[0] = ax + v * abx;
    out[1] = az + v * abz;
    out[2] = 1 - v;
    out[3] = v;
    out[4] = 0;
    return;
  }

  const cpx = px - cx;
  const cpz = pz - cz;
  const d5 = abx * cpx + abz * cpz;
  const d6 = acx * cpx + acz * cpz;
  if (d6 >= 0 && d5 <= d6) {
    out[0] = cx;
    out[1] = cz;
    out[2] = 0;
    out[3] = 0;
    out[4] = 1;
    return;
  }

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0 && d2 - d6 > 1e-12) {
    const w = d2 / (d2 - d6);
    out[0] = ax + w * acx;
    out[1] = az + w * acz;
    out[2] = 1 - w;
    out[3] = 0;
    out[4] = w;
    return;
  }

  const va = d3 * d6 - d5 * d4;
  const bcDen = d4 - d3 + (d5 - d6);
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0 && bcDen > 1e-12) {
    const w = (d4 - d3) / bcDen;
    out[0] = bx + w * (cx - bx);
    out[1] = bz + w * (cz - bz);
    out[2] = 0;
    out[3] = 1 - w;
    out[4] = w;
    return;
  }

  const sum = va + vb + vc;
  if (sum <= 1e-10) {
    // Degenerate (collinear / vertical wall) triangle in XZ: pick closest point on segments AB, BC, CA
    let bestDSq = Infinity;
    let bestX = ax;
    let bestZ = az;
    let bu = 1;
    let bv = 0;
    let bw = 0;

    const testSeg = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      u0: number,
      v0: number,
      w0: number,
      u1: number,
      v1: number,
      w1: number
    ): void => {
      const sx = x1 - x0;
      const sz = z1 - z0;
      const lenSq = sx * sx + sz * sz;
      const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, ((px - x0) * sx + (pz - z0) * sz) / lenSq)) : 0;
      const qx = x0 + sx * t;
      const qz = z0 + sz * t;
      const dSq = (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
      if (dSq < bestDSq) {
        bestDSq = dSq;
        bestX = qx;
        bestZ = qz;
        bu = u0 + (u1 - u0) * t;
        bv = v0 + (v1 - v0) * t;
        bw = w0 + (w1 - w0) * t;
      }
    };

    testSeg(ax, az, bx, bz, 1, 0, 0, 0, 1, 0);
    testSeg(bx, bz, cx, cz, 0, 1, 0, 0, 0, 1);
    testSeg(cx, cz, ax, az, 0, 0, 1, 1, 0, 0);

    out[0] = bestX;
    out[1] = bestZ;
    out[2] = bu;
    out[3] = bv;
    out[4] = bw;
    return;
  }

  const denom = 1 / sum;
  const v = vb * denom;
  const w = vc * denom;
  const u = 1 - v - w;
  out[0] = ax * u + bx * v + cx * w;
  out[1] = az * u + bz * v + cz * w;
  out[2] = u;
  out[3] = v;
  out[4] = w;
}

/**
 * Closest point on 3D triangle (A, B, C) to point P (px, py, pz).
 */
function closestPointOnTri3D(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  out: Float64Array
): void {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const acx = cx - ax;
  const acy = cy - ay;
  const acz = cz - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;

  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) {
    out[0] = ax;
    out[1] = ay;
    out[2] = az;
    return;
  }

  const bpx = px - bx;
  const bpy = py - by;
  const bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) {
    out[0] = bx;
    out[1] = by;
    out[2] = bz;
    return;
  }

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0 && d1 - d3 > 1e-12) {
    const v = d1 / (d1 - d3);
    out[0] = ax + v * abx;
    out[1] = ay + v * aby;
    out[2] = az + v * abz;
    return;
  }

  const cpx = px - cx;
  const cpy = py - cy;
  const cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) {
    out[0] = cx;
    out[1] = cy;
    out[2] = cz;
    return;
  }

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0 && d2 - d6 > 1e-12) {
    const w = d2 / (d2 - d6);
    out[0] = ax + w * acx;
    out[1] = ay + w * acy;
    out[2] = az + w * acz;
    return;
  }

  const va = d3 * d6 - d5 * d4;
  const bcDen = d4 - d3 + (d5 - d6);
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0 && bcDen > 1e-12) {
    const w = (d4 - d3) / bcDen;
    out[0] = bx + w * (cx - bx);
    out[1] = by + w * (cy - by);
    out[2] = bz + w * (cz - bz);
    return;
  }

  const sum = va + vb + vc;
  if (sum <= 1e-12) {
    out[0] = ax;
    out[1] = ay;
    out[2] = az;
    return;
  }
  const denom = 1 / sum;
  const v = vb * denom;
  const w = vc * denom;
  out[0] = ax + abx * v + acx * w;
  out[1] = ay + aby * v + acy * w;
  out[2] = az + abz * v + acz * w;
}

/**
 * Clips a triangle against y >= minY and y <= maxY into outPoly (x, z pairs) and returns vertex count.
 */
function clipTriYToXZPoly(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  minY: number,
  maxY: number,
  bufA: Float64Array,
  bufB: Float64Array
): number {
  bufA[0] = ax;
  bufA[1] = ay;
  bufA[2] = az;
  bufA[3] = bx;
  bufA[4] = by;
  bufA[5] = bz;
  bufA[6] = cx;
  bufA[7] = cy;
  bufA[8] = cz;
  let count = 3;

  // Clip against y >= minY
  let outCount = 0;
  for (let i = 0; i < count; i++) {
    const prev = (i + count - 1) % count;
    const x0 = bufA[prev * 3];
    const y0 = bufA[prev * 3 + 1];
    const z0 = bufA[prev * 3 + 2];
    const x1 = bufA[i * 3];
    const y1 = bufA[i * 3 + 1];
    const z1 = bufA[i * 3 + 2];
    const in0 = y0 >= minY;
    const in1 = y1 >= minY;
    if (in1) {
      if (!in0) {
        const t = (minY - y0) / (y1 - y0 || 1e-8);
        bufB[outCount * 3] = x0 + (x1 - x0) * t;
        bufB[outCount * 3 + 1] = minY;
        bufB[outCount * 3 + 2] = z0 + (z1 - z0) * t;
        outCount++;
      }
      bufB[outCount * 3] = x1;
      bufB[outCount * 3 + 1] = y1;
      bufB[outCount * 3 + 2] = z1;
      outCount++;
    } else if (in0) {
      const t = (minY - y0) / (y1 - y0 || 1e-8);
      bufB[outCount * 3] = x0 + (x1 - x0) * t;
      bufB[outCount * 3 + 1] = minY;
      bufB[outCount * 3 + 2] = z0 + (z1 - z0) * t;
      outCount++;
    }
  }
  if (outCount < 3) return 0;

  // Clip against y <= maxY
  count = outCount;
  outCount = 0;
  for (let i = 0; i < count; i++) {
    const prev = (i + count - 1) % count;
    const x0 = bufB[prev * 3];
    const y0 = bufB[prev * 3 + 1];
    const z0 = bufB[prev * 3 + 2];
    const x1 = bufB[i * 3];
    const y1 = bufB[i * 3 + 1];
    const z1 = bufB[i * 3 + 2];
    const in0 = y0 <= maxY;
    const in1 = y1 <= maxY;
    if (in1) {
      if (!in0) {
        const t = (maxY - y0) / (y1 - y0 || 1e-8);
        bufA[outCount * 3] = x0 + (x1 - x0) * t;
        bufA[outCount * 3 + 1] = maxY;
        bufA[outCount * 3 + 2] = z0 + (z1 - z0) * t;
        outCount++;
      }
      bufA[outCount * 3] = x1;
      bufA[outCount * 3 + 1] = y1;
      bufA[outCount * 3 + 2] = z1;
      outCount++;
    } else if (in0) {
      const t = (maxY - y0) / (y1 - y0 || 1e-8);
      bufA[outCount * 3] = x0 + (x1 - x0) * t;
      bufA[outCount * 3 + 1] = maxY;
      bufA[outCount * 3 + 2] = z0 + (z1 - z0) * t;
      outCount++;
    }
  }
  return outCount >= 3 ? outCount : 0;
}

/**
 * Fast, zero-GC static triangle BVH collision world for GLB maps.
 * Handles player/bot capsule sliding, stair/ramp climbing, ceiling clamping,
 * throwable bouncing, and O(log N) Three.js mesh raycasts.
 */
export class MeshCollisionWorld {
  private readonly bvh: FlatBVH;
  public readonly minY: number;
  public readonly maxY: number;
  public readonly boundsHalf: number;

  // Scratch buffers (zero per-frame GC)
  private readonly triHitScratch = new Float64Array(6);
  private readonly clipBufA = new Float64Array(24);
  private readonly clipBufB = new Float64Array(24);
  private readonly candTris: number[] = [];

  constructor(root: THREE.Object3D, attachMeshRaycast = true) {
    root.updateMatrixWorld(true);

    const rawTris: RawTri[] = [];
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const norm = new THREE.Vector3();

    let minY = Infinity;
    let maxY = -Infinity;
    let maxHoriz = 10;

    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry || mesh.userData?.nonSolid) return;

      const geo = mesh.geometry as THREE.BufferGeometry;
      const pos = geo.getAttribute('position');
      if (!pos) return;

      const index = geo.getIndex();
      const matWorld = mesh.matrixWorld;
      const localTris: RawTri[] = [];
      const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);

      for (let i = 0; i < triCount; i++) {
        const i0 = index ? index.getX(i * 3) : i * 3;
        const i1 = index ? index.getX(i * 3 + 1) : i * 3 + 1;
        const i2 = index ? index.getX(i * 3 + 2) : i * 3 + 2;

        vA.fromBufferAttribute(pos, i0).applyMatrix4(matWorld);
        vB.fromBufferAttribute(pos, i1).applyMatrix4(matWorld);
        vC.fromBufferAttribute(pos, i2).applyMatrix4(matWorld);

        e1.subVectors(vB, vA);
        e2.subVectors(vC, vA);
        norm.crossVectors(e1, e2);
        const len = norm.length();
        if (len < 1e-7) continue;
        norm.divideScalar(len);

        const absNy = Math.abs(norm.y);
        let flags = 0;
        if (absNy >= 0.52) flags |= TRI_FLAG_FLOOR;
        if (absNy < 0.72) flags |= TRI_FLAG_WALL;

        const tMinX = Math.min(vA.x, vB.x, vC.x);
        const tMaxX = Math.max(vA.x, vB.x, vC.x);
        const tMinY = Math.min(vA.y, vB.y, vC.y);
        const tMaxY = Math.max(vA.y, vB.y, vC.y);
        const tMinZ = Math.min(vA.z, vB.z, vC.z);
        const tMaxZ = Math.max(vA.z, vB.z, vC.z);

        if (tMinY < minY) minY = tMinY;
        if (tMaxY > maxY) maxY = tMaxY;
        maxHoriz = Math.max(
          maxHoriz,
          Math.abs(tMinX),
          Math.abs(tMaxX),
          Math.abs(tMinZ),
          Math.abs(tMaxZ)
        );

        const tri: RawTri = {
          ax: vA.x,
          ay: vA.y,
          az: vA.z,
          bx: vB.x,
          by: vB.y,
          bz: vB.z,
          cx: vC.x,
          cy: vC.y,
          cz: vC.z,
          nx: norm.x,
          ny: norm.y,
          nz: norm.z,
          minX: tMinX,
          minY: tMinY,
          minZ: tMinZ,
          maxX: tMaxX,
          maxY: tMaxY,
          maxZ: tMaxZ,
          flags,
        };
        rawTris.push(tri);
        if (attachMeshRaycast) {
          // Local-space triangle for Three.js Raycaster override
          vA.fromBufferAttribute(pos, i0);
          vB.fromBufferAttribute(pos, i1);
          vC.fromBufferAttribute(pos, i2);
          e1.subVectors(vB, vA);
          e2.subVectors(vC, vA);
          norm.crossVectors(e1, e2).normalize();
          localTris.push({
            ax: vA.x,
            ay: vA.y,
            az: vA.z,
            bx: vB.x,
            by: vB.y,
            bz: vB.z,
            cx: vC.x,
            cy: vC.y,
            cz: vC.z,
            nx: norm.x,
            ny: norm.y,
            nz: norm.z,
            minX: Math.min(vA.x, vB.x, vC.x),
            minY: Math.min(vA.y, vB.y, vC.y),
            minZ: Math.min(vA.z, vB.z, vC.z),
            maxX: Math.max(vA.x, vB.x, vC.x),
            maxY: Math.max(vA.y, vB.y, vC.y),
            maxZ: Math.max(vA.z, vB.z, vC.z),
            flags: 0,
          });
        }
      }

      if (attachMeshRaycast && localTris.length > 0) {
        const meshBvh = new FlatBVH(localTris);
        attachLocalBVHRaycast(mesh, meshBvh);
      }
    });

    this.bvh = new FlatBVH(rawTris);
    this.minY = Number.isFinite(minY) ? minY : 0;
    this.maxY = Number.isFinite(maxY) ? maxY : 10;
    this.boundsHalf = Math.ceil(maxHoriz + 1);
  }

  /**
   * Finds the highest walkable triangle surface within `footRadius` of (x, z)
   * whose height at that point is <= maxReachableY.
   */
  public sampleFloorHeight(
    x: number,
    z: number,
    maxReachableY: number,
    footRadius = 0.24
  ): number | null {
    let bestY = -Infinity;
    const rSq = footRadius * footRadius;
    const out = this.triHitScratch;
    const data = this.bvh.triData;
    const flags = this.bvh.triFlags;

    this.bvh.queryBox(
      x - footRadius,
      this.minY - 0.5,
      z - footRadius,
      x + footRadius,
      maxReachableY + 0.35,
      z + footRadius,
      (ti) => {
        if ((flags[ti] & TRI_FLAG_FLOOR) === 0) return;
        const off = ti * 9;
        const ax = data[off];
        const ay = data[off + 1];
        const az = data[off + 2];
        const bx = data[off + 3];
        const by = data[off + 4];
        const bz = data[off + 5];
        const cx = data[off + 6];
        const cy = data[off + 7];
        const cz = data[off + 8];

        closestPointOnTriXZ(x, z, ax, az, bx, bz, cx, cz, out);
        const dx = x - out[0];
        const dz = z - out[1];
        if (dx * dx + dz * dz > rSq) return;

        const hitY = ay * out[2] + by * out[3] + cy * out[4];
        if (hitY <= maxReachableY && hitY > bestY) {
          bestY = hitY;
        }
      }
    );

    return bestY > -Infinity ? bestY : null;
  }

  /**
   * Resolves horizontal cylinder collisions against static map geometry with smooth wall sliding.
   */
  public resolveCylinderHorizontal(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    radius: number,
    height: number,
    stepHeight: number
  ): void {
    const minY = pos.y + stepHeight;
    const maxY = pos.y + height - 0.06;
    if (maxY <= minY) return;

    const cand = this.candTris;
    cand.length = 0;
    const flags = this.bvh.triFlags;

    const padR = radius + 0.12;
    this.bvh.queryBox(
      pos.x - padR,
      minY,
      pos.z - padR,
      pos.x + padR,
      maxY,
      pos.z + padR,
      (ti) => {
        if ((flags[ti] & TRI_FLAG_WALL) !== 0) {
          cand.push(ti);
        }
      }
    );
    if (cand.length === 0) return;

    const data = this.bvh.triData;
    const out = this.triHitScratch;
    const rSq = radius * radius;

    for (let iter = 0; iter < 3; iter++) {
      let pushed = false;
      for (let i = 0; i < cand.length; i++) {
        const off = cand[i] * 9;
        const ax = data[off];
        const ay = data[off + 1];
        const az = data[off + 2];
        const bx = data[off + 3];
        const by = data[off + 4];
        const bz = data[off + 5];
        const cx = data[off + 6];
        const cy = data[off + 7];
        const cz = data[off + 8];

        const polyVerts = clipTriYToXZPoly(
          ax,
          ay,
          az,
          bx,
          by,
          bz,
          cx,
          cy,
          cz,
          minY,
          maxY,
          this.clipBufA,
          this.clipBufB
        );
        if (polyVerts < 3) continue;

        // Triangle-fan the clipped polygon (3..5 vertices)
        for (let k = 1; k < polyVerts - 1; k++) {
          closestPointOnTriXZ(
            pos.x,
            pos.z,
            this.clipBufA[0],
            this.clipBufA[2],
            this.clipBufA[k * 3],
            this.clipBufA[k * 3 + 2],
            this.clipBufA[(k + 1) * 3],
            this.clipBufA[(k + 1) * 3 + 2],
            out
          );

          const dx = pos.x - out[0];
          const dz = pos.z - out[1];
          const distSq = dx * dx + dz * dz;
          if (distSq >= rSq) continue;

          let nx: number;
          let nz: number;
          let pen: number;

          if (distSq > 1e-10) {
            const dist = Math.sqrt(distSq);
            nx = dx / dist;
            nz = dz / dist;
            pen = radius - dist;
          } else {
            // Center lies on triangle; push along triangle's horizontal normal
            const nOff = cand[i] * 3;
            const hnx = this.bvh.triNormals[nOff];
            const hnz = this.bvh.triNormals[nOff + 2];
            const hLen = Math.hypot(hnx, hnz);
            if (hLen < 1e-5) continue;
            nx = hnx / hLen;
            nz = hnz / hLen;
            // Ensure normal points toward current velocity/outside
            if (nx * vel.x + nz * vel.z > 0) {
              nx = -nx;
              nz = -nz;
            }
            pen = radius;
          }

          pos.x += nx * (pen + 0.001);
          pos.z += nz * (pen + 0.001);
          const vn = vel.x * nx + vel.z * nz;
          if (vn < 0) {
            vel.x -= nx * vn;
            vel.z -= nz * vn;
          }
          pushed = true;
        }
      }
      if (!pushed) break;
    }
  }

  /**
   * Clamps upward jump motion against tunnel ceilings/overhangs.
   */
  public clampCeiling(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    radius: number,
    prevHeadY: number,
    currentHeight: number
  ): void {
    const currHeadY = pos.y + currentHeight;
    if (currHeadY <= prevHeadY) return;

    const r = radius * 0.88;
    const rSq = r * r;
    const data = this.bvh.triData;
    const flags = this.bvh.triFlags;
    const out = this.triHitScratch;
    let minCeilY = Infinity;

    this.bvh.queryBox(
      pos.x - r,
      prevHeadY - 0.08,
      pos.z - r,
      pos.x + r,
      currHeadY + 0.08,
      pos.z + r,
      (ti) => {
        if ((flags[ti] & TRI_FLAG_FLOOR) === 0) return;
        const off = ti * 9;
        closestPointOnTriXZ(
          pos.x,
          pos.z,
          data[off],
          data[off + 2],
          data[off + 3],
          data[off + 5],
          data[off + 6],
          data[off + 8],
          out
        );
        const dx = pos.x - out[0];
        const dz = pos.z - out[1];
        if (dx * dx + dz * dz > rSq) return;

        const hitY = data[off + 1] * out[2] + data[off + 4] * out[3] + data[off + 7] * out[4];
        if (hitY >= prevHeadY - 0.08 && hitY < currHeadY && hitY < minCeilY) {
          minCeilY = hitY;
        }
      }
    );

    if (minCeilY < Infinity) {
      pos.y = minCeilY - currentHeight - 0.002;
      if (vel.y > 0) vel.y = 0;
    }
  }

  /**
   * Checks if there is headroom to stand up from crouch without intersecting a ceiling.
   */
  public hasHeadroom(x: number, feetY: number, z: number, radius: number, standHeight: number): boolean {
    const r = radius * 0.88;
    const rSq = r * r;
    const data = this.bvh.triData;
    const flags = this.bvh.triFlags;
    const out = this.triHitScratch;
    let blocked = false;

    this.bvh.queryBox(
      x - r,
      feetY + 0.3,
      z - r,
      x + r,
      feetY + standHeight,
      z + r,
      (ti) => {
        if (blocked || (flags[ti] & TRI_FLAG_FLOOR) === 0) return;
        const off = ti * 9;
        closestPointOnTriXZ(
          x,
          z,
          data[off],
          data[off + 2],
          data[off + 3],
          data[off + 5],
          data[off + 6],
          data[off + 8],
          out
        );
        const dx = x - out[0];
        const dz = z - out[1];
        if (dx * dx + dz * dz > rSq) return;

        const hitY = data[off + 1] * out[2] + data[off + 4] * out[3] + data[off + 7] * out[4];
        if (hitY > feetY + 0.3 && hitY < feetY + standHeight) {
          blocked = true;
        }
      }
    );

    return !blocked;
  }

  /**
   * Bounces a sphere projectile (frag/smoke/flare) against static map triangles.
   * Returns true if any bounce occurred.
   */
  public resolveSphereBounce(pos: THREE.Vector3, vel: THREE.Vector3, radius: number): boolean {
    let bounced = false;
    const rSq = radius * radius;
    const data = this.bvh.triData;
    const out = this.triHitScratch;

    this.bvh.queryBox(
      pos.x - radius,
      pos.y - radius,
      pos.z - radius,
      pos.x + radius,
      pos.y + radius,
      pos.z + radius,
      (ti) => {
        const off = ti * 9;
        closestPointOnTri3D(
          pos.x,
          pos.y,
          pos.z,
          data[off],
          data[off + 1],
          data[off + 2],
          data[off + 3],
          data[off + 4],
          data[off + 5],
          data[off + 6],
          data[off + 7],
          data[off + 8],
          out
        );
        const dx = pos.x - out[0];
        const dy = pos.y - out[1];
        const dz = pos.z - out[2];
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq >= rSq || distSq < 1e-12) return;

        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;
        const pen = radius - dist;

        pos.x += nx * (pen + 0.002);
        pos.y += ny * (pen + 0.002);
        pos.z += nz * (pen + 0.002);

        const vn = vel.x * nx + vel.y * ny + vel.z * nz;
        if (vn < 0) {
          const restitution = Math.abs(ny) > 0.6 ? 0.42 : 0.48;
          vel.x -= (1 + restitution) * vn * nx;
          vel.y -= (1 + restitution) * vn * ny;
          vel.z -= (1 + restitution) * vn * nz;
          if (Math.abs(ny) > 0.6) {
            vel.x *= 0.74;
            vel.z *= 0.74;
          }
          bounced = true;
        }
      }
    );

    return bounced;
  }

  /**
   * Fast horizontal probe for AI obstacle avoidance. Returns hit normal if blocked within maxDist.
   */
  public probeHorizontal(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number
  ): { nx: number; nz: number } | null {
    const hit = this.bvh.raycastClosest(ox, oy, oz, dx, 0, dz, maxDist);
    if (!hit) return null;
    const len = Math.hypot(hit.nx, hit.nz);
    if (len < 1e-4) return null;
    let nx = hit.nx / len;
    let nz = hit.nz / len;
    if (nx * dx + nz * dz > 0) {
      nx = -nx;
      nz = -nz;
    }
    return { nx, nz };
  }

  /**
   * Extracts a clean top-down minimap wall/cover layout directly from the GLB triangles.
   */
  public generateMinimapWalls(spanHalf = 45): MinimapRect[] {
    const cols = 64;
    const rows = 64;
    const cellW = (spanHalf * 2) / cols;
    const cellD = (spanHalf * 2) / rows;
    const grid = new Uint8Array(cols * rows); // 0=empty/void, 1=walkable, 2=wall, 3=cover

    for (let r = 0; r < rows; r++) {
      const z = -spanHalf + (r + 0.5) * cellD;
      for (let c = 0; c < cols; c++) {
        const x = -spanHalf + (c + 0.5) * cellW;
        const fy = this.sampleFloorHeight(x, z, 20, cellW * 0.45);
        if (fy === null) {
          grid[r * cols + c] = 0;
          continue;
        }
        let hasHighWall = false;
        let hasLowCover = false;
        this.bvh.queryBox(
          x - cellW * 0.35,
          fy + 0.35,
          z - cellD * 0.35,
          x + cellW * 0.35,
          fy + 3.6,
          z + cellD * 0.35,
          (ti) => {
            if ((this.bvh.triFlags[ti] & TRI_FLAG_WALL) === 0) return;
            const dOff = ti * 9;
            const maxTriY = Math.max(
              this.bvh.triData[dOff + 1],
              this.bvh.triData[dOff + 4],
              this.bvh.triData[dOff + 7]
            );
            if (maxTriY > fy + 2.35) {
              hasHighWall = true;
            } else if (maxTriY > fy + 0.45) {
              hasLowCover = true;
            }
          }
        );
        grid[r * cols + c] = hasHighWall ? 2 : hasLowCover ? 3 : 1;
      }
    }

    // Mark void cells adjacent to walkable floor as perimeter walls
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        if (grid[idx] !== 0) continue;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
              if (grid[nr * cols + nc] === 1 || grid[nr * cols + nc] === 3) {
                grid[idx] = 2;
                break;
              }
            }
          }
          if (grid[idx] === 2) break;
        }
      }
    }

    // Merge horizontal runs per row into compact MinimapRects
    const rects: MinimapRect[] = [];
    for (let r = 0; r < rows; r++) {
      const z = -spanHalf + (r + 0.5) * cellD;
      let c = 0;
      while (c < cols) {
        const kind = grid[r * cols + c];
        if (kind !== 2 && kind !== 3) {
          c++;
          continue;
        }
        let endC = c + 1;
        while (endC < cols && grid[r * cols + endC] === kind) {
          endC++;
        }
        const runLen = endC - c;
        const centerX = -spanHalf + ((c + endC) * 0.5) * cellW;
        rects.push({
          x: centerX,
          z,
          w: runLen * cellW,
          d: cellD,
          isCover: kind === 3,
        });
        c = endC;
      }
    }
    return rects;
  }
}

const _invMat = new THREE.Matrix4();
const _localRay = new THREE.Ray();
const _localHit = new THREE.Vector3();
const _worldHit = new THREE.Vector3();
const _worldEnd = new THREE.Vector3();
const _localEnd = new THREE.Vector3();

function attachLocalBVHRaycast(mesh: THREE.Mesh, localBvh: FlatBVH): void {
  mesh.raycast = function bvhRaycast(
    raycaster: THREE.Raycaster,
    intersects: THREE.Intersection[]
  ): void {
    if (!this.visible) return;

    _invMat.copy(this.matrixWorld).invert();
    _localRay.copy(raycaster.ray).applyMatrix4(_invMat);

    const farWorld = raycaster.far === Infinity ? 1e5 : raycaster.far;
    _worldEnd.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, farWorld);
    _localEnd.copy(_worldEnd).applyMatrix4(_invMat);
    const farLocal = _localRay.origin.distanceTo(_localEnd);

    let nearLocal = 0;
    if (raycaster.near > 0) {
      _worldEnd.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, raycaster.near);
      _localEnd.copy(_worldEnd).applyMatrix4(_invMat);
      nearLocal = _localRay.origin.distanceTo(_localEnd);
    }

    localBvh.raycastAll(
      _localRay.origin.x,
      _localRay.origin.y,
      _localRay.origin.z,
      _localRay.direction.x,
      _localRay.direction.y,
      _localRay.direction.z,
      nearLocal,
      farLocal,
      (distLocal, triIndex) => {
        _localHit
          .copy(_localRay.origin)
          .addScaledVector(_localRay.direction, distLocal);
        _worldHit.copy(_localHit).applyMatrix4(this.matrixWorld);

        const worldDist = raycaster.ray.origin.distanceTo(_worldHit);
        if (worldDist < raycaster.near || worldDist > raycaster.far) return;

        const nOff = triIndex * 3;
        const normal = new THREE.Vector3(
          localBvh.triNormals[nOff],
          localBvh.triNormals[nOff + 1],
          localBvh.triNormals[nOff + 2]
        );
        if (normal.dot(_localRay.direction) > 0) {
          normal.negate();
        }

        intersects.push({
          distance: worldDist,
          point: _worldHit.clone(),
          object: this,
          face: {
            a: 0,
            b: 0,
            c: 0,
            normal,
            materialIndex: 0,
          },
        });
      }
    );
  };
}
