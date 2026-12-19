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
