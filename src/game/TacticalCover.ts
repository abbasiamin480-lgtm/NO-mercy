import * as THREE from 'three';

/** Tactical cover positions tucked behind courtyard Jersey barriers, crates, and rubble */
export const COURTYARD_COVER_POINTS: THREE.Vector3[] = [
  new THREE.Vector3(-3.6, 0, 15.0),
  new THREE.Vector3(3.6, 0, 15.0),
  new THREE.Vector3(-7.4, 0, 13.8),
  new THREE.Vector3(7.2, 0, 13.4),
  new THREE.Vector3(-10.1, 0, 6.2),
  new THREE.Vector3(10.1, 0, 6.2),
  new THREE.Vector3(-6.9, 0, 6.2),
  new THREE.Vector3(6.9, 0, 6.2),
  new THREE.Vector3(-10.1, 0, -6.2),
  new THREE.Vector3(10.1, 0, -6.2),
  new THREE.Vector3(-6.9, 0, -6.2),
  new THREE.Vector3(6.9, 0, -6.2),
  new THREE.Vector3(0, 0, -15.2),
  new THREE.Vector3(-3.8, 0, -15.8),
  new THREE.Vector3(3.8, 0, -15.8),
  new THREE.Vector3(-13.5, 0, 1.5),
  new THREE.Vector3(13.5, 0, -1.5),
  new THREE.Vector3(0, 1.6, -1.2), // Center platform cover behind barrier
];

/** Safe team spawn points around South (allied) and North (enemy) sides */
export const TEAM_SPAWN_POINTS: THREE.Vector3[] = [
  new THREE.Vector3(0, 0, 21),
  new THREE.Vector3(-9, 0, 20),
  new THREE.Vector3(9, 0, 20),
  new THREE.Vector3(-18, 0, 18),
  new THREE.Vector3(18, 0, 18),
  new THREE.Vector3(-18, 0, -18),
  new THREE.Vector3(18, 0, -18),
  new THREE.Vector3(0, 0, -21),
];

export function pickSafeSpawnPoint(
  threatPositions: THREE.Vector3[],
  spawnPool: THREE.Vector3[] = TEAM_SPAWN_POINTS
): THREE.Vector3 {
  let bestPoint = spawnPool[0];
  let bestMinDistSq = -1;

  for (const pt of spawnPool) {
    let minDistSq = Infinity;
    for (const t of threatPositions) {
      const dSq = pt.distanceToSquared(t);
      if (dSq < minDistSq) minDistSq = dSq;
    }
    if (minDistSq > bestMinDistSq) {
      bestMinDistSq = minDistSq;
      bestPoint = pt;
    }
  }
  return bestPoint.clone();
}

export function pickCoverPoint(
  botPos: THREE.Vector3,
  threatPos: THREE.Vector3,
  desiredMinDist: number,
  desiredMaxDist: number,
  coverPool: THREE.Vector3[] = COURTYARD_COVER_POINTS
): THREE.Vector3 {
  let best = coverPool[0];
  let bestScore = -Infinity;

  for (const pt of coverPool) {
    const distThreat = pt.distanceTo(threatPos);
    const distBot = pt.distanceTo(botPos);
    if (distBot < 1.2) continue;

    let score = 0;
    if (distThreat >= desiredMinDist && distThreat <= desiredMaxDist) {
      score += 35;
    } else {
      score -= Math.abs(distThreat - (desiredMinDist + desiredMaxDist) * 0.5) * 1.4;
    }
    score -= distBot * 0.6;
    score += Math.random() * 8;

    if (score > bestScore) {
      bestScore = score;
      best = pt;
    }
  }

  return best.clone();
}

export function hasTacticalLineOfSight(
  raycaster: THREE.Raycaster,
  fromPos: THREE.Vector3,
  toPos: THREE.Vector3,
  arenaShootables: THREE.Object3D[],
  isSmokeBlocked?: (a: THREE.Vector3, b: THREE.Vector3) => boolean
): boolean {
  const start = new THREE.Vector3(fromPos.x, fromPos.y + 1.45, fromPos.z);
  const target = new THREE.Vector3(toPos.x, toPos.y + 1.25, toPos.z);

  if (isSmokeBlocked && isSmokeBlocked(start, target)) {
    return false;
  }

  const dir = new THREE.Vector3().subVectors(target, start);
  const dist = dir.length();
  if (dist < 0.1) return true;
  dir.divideScalar(dist);

  raycaster.set(start, dir);
  raycaster.far = dist;
  return raycaster.intersectObjects(arenaShootables, false).length === 0;
}
