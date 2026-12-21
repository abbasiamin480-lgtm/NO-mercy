import type { MeshCollisionWorld } from './MeshCollider';

export interface BoxCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export type RampHighEdge = 'north' | 'south' | 'east' | 'west';

export interface RampCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  highEdge: RampHighEdge;
}

export interface ArenaCollisionWorld {
  boxes: BoxCollider[];
  ramps: RampCollider[];
  meshCollider?: MeshCollisionWorld;
}

/**
 * Computes the height of a ramp surface at world position (x, z).
 * Returns null if (x, z) is outside the padded horizontal footprint.
 */
export function sampleRampHeight(
  ramp: RampCollider,
  x: number,
  z: number,
  pad = 0
): number | null {
  if (
    x < ramp.minX - pad ||
    x > ramp.maxX + pad ||
    z < ramp.minZ - pad ||
    z > ramp.maxZ + pad
  ) {
    return null;
  }

  let t = 0;
  switch (ramp.highEdge) {
    case 'north': {
      // -Z is high, +Z is low
      const span = ramp.maxZ - ramp.minZ;
      t = span > 0 ? (ramp.maxZ - z) / span : 0;
      break;
    }
    case 'south': {
      // +Z is high, -Z is low
      const span = ramp.maxZ - ramp.minZ;
      t = span > 0 ? (z - ramp.minZ) / span : 0;
      break;
    }
    case 'east': {
      // +X is high, -X is low
      const span = ramp.maxX - ramp.minX;
      t = span > 0 ? (x - ramp.minX) / span : 0;
      break;
    }
    case 'west': {
      // -X is high, +X is low
      const span = ramp.maxX - ramp.minX;
      t = span > 0 ? (ramp.maxX - x) / span : 0;
      break;
    }
  }

  const clamped = Math.max(0, Math.min(1, t));
  return ramp.minY + clamped * (ramp.maxY - ramp.minY);
}

/**
 * Samples the highest walkable ground surface at (x, z) at or below maxStepY.
 * Works uniformly for procedural boxes/ramps and BVH triangle-mesh maps.
 */
export function sampleArenaFloorY(
  collision: ArenaCollisionWorld,
  x: number,
  z: number,
  maxStepY: number,
  fallbackY = 0
): number {
  if (collision.meshCollider) {
    const y = collision.meshCollider.sampleFloorHeight(x, z, maxStepY, 0.24);
    if (y !== null) return y;
    const anyY = collision.meshCollider.sampleFloorHeight(x, z, 100, 0.35);
    return anyY !== null ? anyY : fallbackY;
  }

  let highest = 0;
  for (let i = 0; i < collision.boxes.length; i++) {
    const box = collision.boxes[i];
    if (x > box.minX && x < box.maxX && z > box.minZ && z < box.maxZ) {
      if (box.maxY <= maxStepY && box.maxY > highest) {
        highest = box.maxY;
      }
    }
  }
  for (let i = 0; i < collision.ramps.length; i++) {
    const ry = sampleRampHeight(collision.ramps[i], x, z, 0.05);
    if (ry !== null && ry <= maxStepY && ry > highest) {
      highest = ry;
    }
  }
  return highest;
}
