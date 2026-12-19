import * as THREE from 'three';
import { ArenaCollisionWorld, BoxCollider, RampCollider, sampleRampHeight } from './CollisionTypes';

export interface PlayerMoveState {
  grounded: boolean;
  sprinting: boolean;
  crouching: boolean;
  horizontalSpeed: number;
  maxSpeed: number;
  lookDeltaX: number;
  lookDeltaY: number;
}

const EPS = 0.001;

export class PlayerController {
  public readonly position = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3();

  public readonly radius = 0.42;
  private readonly standHeight = 1.75;
  private readonly crouchHeight = 1.12;
  private readonly standEyeHeight = 1.56;
  private readonly crouchEyeHeight = 0.98;
  public readonly stepHeight = 0.36;

  private currentHeight = 1.75;
  private currentEyeHeight = 1.56;
  private crouching = false;

  private readonly walkSpeed = 7.2;
  private readonly sprintSpeed = 10.4;
  private readonly crouchSpeed = 4.1;
  private readonly jumpSpeed = 8.2;
  private readonly gravity = 22.0;
  private readonly groundAccel = 56.0;
  private readonly groundFriction = 11.5;
  private readonly airAccel = 18.0;

  private yaw = 0;
  private pitch = 0;
  private grounded = false;
  private sensitivityMultiplier = 1.0;

  private readonly keys = new Set<string>();
  private jumpQueued = false;
  private pendingLookX = 0;
  private pendingLookY = 0;
  private lastFrameLookX = 0;
  private lastFrameLookY = 0;
  private footstepAccum = 0;

  // Touch inputs (combined seamlessly with keyboard)
  private touchMoveRight = 0;
  private touchMoveForward = 0;
  private touchAutoSprint = false;
  private touchCrouchToggle = false;

  private readonly camera: THREE.PerspectiveCamera;
  private collision: ArenaCollisionWorld;
  private readonly onJump: () => void;
  private readonly onLand: (impactSpeed: number) => void;
  private readonly onFootstep: (sprinting: boolean, crouching: boolean) => void;

  private readonly baseFov = 75;
  private readonly sprintFov = 82;
  private currentFov = 75;

  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly wishDir = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    collision: ArenaCollisionWorld,
    spawnPoint: THREE.Vector3,
    callbacks: {
      onJump: () => void;
      onLand: (impactSpeed: number) => void;
      onFootstep: (sprinting: boolean, crouching: boolean) => void;
    }
  ) {
    this.camera = camera;
    this.collision = collision;
    this.position.copy(spawnPoint);
    this.onJump = callbacks.onJump;
    this.onLand = callbacks.onLand;
    this.onFootstep = callbacks.onFootstep;

    this.camera.rotation.order = 'YXZ';
    this.syncCameraImmediate();
  }

  public setSensitivityMultiplier(mult: number): void {
    this.sensitivityMultiplier = Math.max(0.1, Math.min(4.0, mult));
  }

  public setCollision(collision: ArenaCollisionWorld): void {
    this.collision = collision;
  }

  public getYaw(): number {
    return this.yaw;
  }

  public getPitch(): number {
    return this.pitch;
  }

  public isCrouching(): boolean {
    return this.crouching;
  }

  public nudgeAim(deltaYaw: number, deltaPitch: number): void {
    this.yaw += deltaYaw;
    const maxPitch = Math.PI / 2 - 0.03;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch + deltaPitch));
  }

  public setTouchMove(moveRight: number, moveForward: number, autoSprint: boolean): void {
    this.touchMoveRight = Math.max(-1, Math.min(1, moveRight));
    this.touchMoveForward = Math.max(-1, Math.min(1, moveForward));
    this.touchAutoSprint = autoSprint;
  }

  public toggleTouchCrouch(): boolean {
    if (this.touchCrouchToggle) {
      if (this.canStandUp()) {
        this.touchCrouchToggle = false;
      }
    } else {
      this.touchCrouchToggle = true;
    }
    return this.touchCrouchToggle;
  }

  public triggerJump(): void {
    this.jumpQueued = true;
  }

  public resetToSpawn(spawnPoint: THREE.Vector3, initialYaw = 0): void {
    this.position.copy(spawnPoint);
    this.velocity.set(0, 0, 0);
    this.yaw = initialYaw;
    this.pitch = 0;
    this.crouching = false;
    this.currentHeight = this.standHeight;
    this.currentEyeHeight = this.standEyeHeight;
    this.currentFov = this.baseFov;
    this.grounded = false;
    this.clearInputs();
    this.syncCameraImmediate();
  }

  public syncCameraImmediate(): void {
    this.camera.position.set(
      this.position.x,
      this.position.y + this.currentEyeHeight,
      this.position.z
    );
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
  }

  public handleKeyDown(code: string): void {
    this.keys.add(code);
    if (code === 'Space') {
      this.jumpQueued = true;
    }
  }

  public handleKeyUp(code: string): void {
    this.keys.delete(code);
  }

  public clearInputs(): void {
    this.keys.clear();
    this.jumpQueued = false;
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    this.touchMoveRight = 0;
    this.touchMoveForward = 0;
    this.touchAutoSprint = false;
    this.touchCrouchToggle = false;
  }

  public isShiftHeld(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  public handleMouseMove(movementX: number, movementY: number, baseSens = 0.0021): void {
    const zoomScale = this.currentFov / this.baseFov;
    const sens = baseSens * this.sensitivityMultiplier * zoomScale;
    this.yaw -= movementX * sens;
    this.pitch -= movementY * sens;
    const maxPitch = Math.PI / 2 - 0.03;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch));

    this.pendingLookX += movementX;
    this.pendingLookY += movementY;
  }

  public update(
    dt: number,
    active: boolean,
    aiming = false,
    adsTargetFov: number | null = null,
    breathYaw = 0,
    breathPitch = 0
  ): PlayerMoveState {
    const clampedDt = Math.min(dt, 0.05);

    this.lastFrameLookX = this.pendingLookX;
    this.lastFrameLookY = this.pendingLookY;
    this.pendingLookX = 0;
    this.pendingLookY = 0;

    if (!active) {
      this.jumpQueued = false;
      return {
        grounded: this.grounded,
        sprinting: false,
        crouching: this.crouching,
        horizontalSpeed: 0,
        maxSpeed: this.walkSpeed,
        lookDeltaX: 0,
        lookDeltaY: 0,
      };
    }

    // Crouch state with headroom check
    const wantsCrouch =
      this.touchCrouchToggle ||
      this.keys.has('KeyC') ||
      this.keys.has('ControlLeft') ||
      this.keys.has('ControlRight');
    if (wantsCrouch) {
      this.crouching = true;
    } else if (this.crouching && this.canStandUp()) {
      this.crouching = false;
    }

    const targetHeight = this.crouching ? this.crouchHeight : this.standHeight;
    const targetEye = this.crouching ? this.crouchEyeHeight : this.standEyeHeight;
    const crouchLerp = Math.min(1, clampedDt * 14);
    this.currentHeight = THREE.MathUtils.lerp(this.currentHeight, targetHeight, crouchLerp);
    this.currentEyeHeight = THREE.MathUtils.lerp(this.currentEyeHeight, targetEye, crouchLerp);

    // Movement input (keyboard + floating analog joystick)
    const keyForward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const keyRight =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    const moveForward = Math.abs(this.touchMoveForward) > 0.01 ? this.touchMoveForward : keyForward;
    const moveRight = Math.abs(this.touchMoveRight) > 0.01 ? this.touchMoveRight : keyRight;

    const wantsSprint =
      !this.crouching &&
      !aiming &&
      (((this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && keyForward > 0) ||
        (this.touchAutoSprint && this.touchMoveForward > 0.35));
    const maxSpeed = this.crouching
      ? this.crouchSpeed
      : aiming
        ? this.walkSpeed * 0.65
        : wantsSprint
          ? this.sprintSpeed
          : this.walkSpeed;

    this.forwardVec.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.rightVec.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this.wishDir.set(0, 0, 0);
    this.wishDir.addScaledVector(this.forwardVec, moveForward);
    this.wishDir.addScaledVector(this.rightVec, moveRight);
    if (this.wishDir.lengthSq() > 0) {
      this.wishDir.normalize();
    }

    if (this.grounded) {
      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      if (horizSpeed > 0.0001) {
        const drop = horizSpeed * this.groundFriction * clampedDt;
        const newSpeed = Math.max(0, horizSpeed - drop);
        const scale = newSpeed / horizSpeed;
        this.velocity.x *= scale;
        this.velocity.z *= scale;
      }

      if (this.wishDir.lengthSq() > 0) {
        const accel = this.groundAccel * clampedDt;
        this.velocity.x += this.wishDir.x * accel;
        this.velocity.z += this.wishDir.z * accel;
        const speed = Math.hypot(this.velocity.x, this.velocity.z);
        if (speed > maxSpeed) {
          const clampScale = maxSpeed / speed;
          this.velocity.x *= clampScale;
          this.velocity.z *= clampScale;
        }
      }
    } else if (this.wishDir.lengthSq() > 0) {
      const accel = this.airAccel * clampedDt;
      this.velocity.x += this.wishDir.x * accel;
      this.velocity.z += this.wishDir.z * accel;
      const speed = Math.hypot(this.velocity.x, this.velocity.z);
      if (speed > maxSpeed * 1.05) {
        const clampScale = (maxSpeed * 1.05) / speed;
        this.velocity.x *= clampScale;
        this.velocity.z *= clampScale;
      }
    }

    if (this.jumpQueued) {
      this.jumpQueued = false;
      if (this.grounded) {
        this.velocity.y = this.crouching ? this.jumpSpeed * 0.82 : this.jumpSpeed;
        this.grounded = false;
        this.onJump();
      }
    }

    // Sub-stepped physics & collision
    const subSteps = Math.max(1, Math.ceil(clampedDt / (1 / 120)));
    const subDt = clampedDt / subSteps;
    for (let i = 0; i < subSteps; i++) {
      this.stepPhysics(subDt);
    }

    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const isSprinting = wantsSprint && horizontalSpeed > this.walkSpeed * 0.9;

    // Footstep cadence
    if (this.grounded && horizontalSpeed > 0.8) {
      this.footstepAccum += horizontalSpeed * clampedDt;
      const stepStride = isSprinting ? 2.15 : this.crouching ? 1.35 : 1.75;
      if (this.footstepAccum >= stepStride) {
        this.footstepAccum -= stepStride;
        this.onFootstep(isSprinting, this.crouching);
      }
    } else {
      this.footstepAccum = 0.6;
    }

    this.syncCamera(clampedDt, isSprinting, adsTargetFov, breathYaw, breathPitch);

    return {
      grounded: this.grounded,
      sprinting: isSprinting,
      crouching: this.crouching,
      horizontalSpeed,
      maxSpeed,
      lookDeltaX: this.lastFrameLookX,
      lookDeltaY: this.lastFrameLookY,
    };
  }

  /** Smooth parachute glide across expanded BR map with support height landing check */
  public updateParachuteGlide(dt: number, descentSpeed = 6.6, glideSpeed = 14.5): boolean {
    const clampedDt = Math.min(dt, 0.05);

    const keyForward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const keyRight =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    const moveForward = Math.abs(this.touchMoveForward) > 0.01 ? this.touchMoveForward : keyForward;
    const moveRight = Math.abs(this.touchMoveRight) > 0.01 ? this.touchMoveRight : keyRight;

    this.forwardVec.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.rightVec.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.wishDir.set(0, 0, 0);
    this.wishDir.addScaledVector(this.forwardVec, moveForward);
    this.wishDir.addScaledVector(this.rightVec, moveRight);
    if (this.wishDir.lengthSq() > 0) this.wishDir.normalize();

    this.velocity.x = THREE.MathUtils.lerp(
      this.velocity.x,
      this.wishDir.x * glideSpeed,
      Math.min(1, clampedDt * 5.5)
    );
    this.velocity.z = THREE.MathUtils.lerp(
      this.velocity.z,
      this.wishDir.z * glideSpeed,
      Math.min(1, clampedDt * 5.5)
    );
    this.velocity.y = -descentSpeed;

    const dx = this.velocity.x * clampedDt;
    this.position.x += dx;
    this.resolveHorizontalAxis('x', dx);
    const dz = this.velocity.z * clampedDt;
    this.position.z += dz;
    this.resolveHorizontalAxis('z', dz);

    this.position.y += this.velocity.y * clampedDt;
    const supportY = this.findSupportHeight(this.position.y + 0.6);
    if (this.position.y <= supportY + 0.08) {
      this.position.y = supportY;
      this.velocity.set(0, 0, 0);
      this.grounded = true;
      this.syncCameraImmediate();
      return true; // Landed cleanly
    }

    this.syncCamera(clampedDt, false, null, 0, 0);
    return false;
  }

  private canStandUp(): boolean {
    const feetY = this.position.y;
    const neededTop = feetY + this.standHeight;
    for (const box of this.collision.boxes) {
      if (!this.overlapsXZ(box, this.radius * 0.92)) continue;
      if (box.minY > feetY + 0.2 && box.minY < neededTop) {
        return false;
      }
    }
    return true;
  }

  private stepPhysics(dt: number): void {
    const wasGrounded = this.grounded;
    const prevY = this.position.y;

    const dx = this.velocity.x * dt;
    this.position.x += dx;
    this.resolveHorizontalAxis('x', dx);

    const dz = this.velocity.z * dt;
    this.position.z += dz;
    this.resolveHorizontalAxis('z', dz);

    this.velocity.y -= this.gravity * dt;
    this.position.y += this.velocity.y * dt;

    if (this.velocity.y > 0) {
      for (const box of this.collision.boxes) {
        if (!this.overlapsXZ(box, this.radius * 0.9)) continue;
        if (
          prevY + this.currentHeight <= box.minY + 0.08 &&
          this.position.y + this.currentHeight > box.minY
        ) {
          this.position.y = box.minY - this.currentHeight - EPS;
          this.velocity.y = 0;
        }
      }
    }

    const maxStepUp = wasGrounded ? this.stepHeight : 0.12;
    const supportY = this.findSupportHeight(prevY + maxStepUp);

    if (this.velocity.y <= 0) {
      const snapDown = wasGrounded ? 0.28 : 0.02;
      if (this.position.y <= supportY + snapDown && this.position.y >= supportY - 0.8) {
        const impactSpeed = -this.velocity.y;
        this.position.y = supportY;
        this.velocity.y = 0;
        this.grounded = true;
        if (!wasGrounded && impactSpeed > 3.2) {
          this.onLand(Math.min(1, impactSpeed / 12));
        }
        return;
      }
    }

    if (this.position.y <= supportY) {
      const impactSpeed = -this.velocity.y;
      this.position.y = supportY;
      this.velocity.y = 0;
      this.grounded = true;
      if (!wasGrounded && impactSpeed > 3.2) {
        this.onLand(Math.min(1, impactSpeed / 12));
      }
    } else {
      this.grounded = false;
    }
  }

  private resolveHorizontalAxis(axis: 'x' | 'z', delta: number): void {
    const r = this.radius;
    const feetY = this.position.y;
    const headY = this.position.y + this.currentHeight;
    const stepCutoff = feetY + this.stepHeight;

    for (const box of this.collision.boxes) {
      if (box.maxY <= stepCutoff || box.minY >= headY - 0.05) continue;

      if (axis === 'x') {
        if (this.position.z + r <= box.minZ || this.position.z - r >= box.maxZ) continue;
        if (this.position.x + r > box.minX && this.position.x - r < box.maxX) {
          if (delta > 0 || (delta === 0 && this.position.x < (box.minX + box.maxX) * 0.5)) {
            this.position.x = box.minX - r - EPS;
          } else {
            this.position.x = box.maxX + r + EPS;
          }
          this.velocity.x = 0;
        }
      } else {
        if (this.position.x + r <= box.minX || this.position.x - r >= box.maxX) continue;
        if (this.position.z + r > box.minZ && this.position.z - r < box.maxZ) {
          if (delta > 0 || (delta === 0 && this.position.z < (box.minZ + box.maxZ) * 0.5)) {
            this.position.z = box.minZ - r - EPS;
          } else {
            this.position.z = box.maxZ + r + EPS;
          }
          this.velocity.z = 0;
        }
      }
    }

    for (const ramp of this.collision.ramps) {
      if (ramp.minY >= headY - 0.05 || ramp.maxY <= stepCutoff) continue;
      const overlapX = this.position.x + r > ramp.minX && this.position.x - r < ramp.maxX;
      const overlapZ = this.position.z + r > ramp.minZ && this.position.z - r < ramp.maxZ;
      if (!overlapX || !overlapZ) continue;

      const clampedX = Math.max(ramp.minX, Math.min(ramp.maxX, this.position.x));
      const clampedZ = Math.max(ramp.minZ, Math.min(ramp.maxZ, this.position.z));
      const rampSurfaceY = sampleRampHeight(ramp, clampedX, clampedZ, 0.01);

      if (rampSurfaceY !== null && rampSurfaceY > stepCutoff) {
        if (axis === 'x') {
          if (delta > 0 || (delta === 0 && this.position.x < (ramp.minX + ramp.maxX) * 0.5)) {
            this.position.x = ramp.minX - r - EPS;
          } else {
            this.position.x = ramp.maxX + r + EPS;
          }
          this.velocity.x = 0;
        } else {
          if (delta > 0 || (delta === 0 && this.position.z < (ramp.minZ + ramp.maxZ) * 0.5)) {
            this.position.z = ramp.minZ - r - EPS;
          } else {
            this.position.z = ramp.maxZ + r + EPS;
          }
          this.velocity.z = 0;
        }
      }
    }
  }

  private findSupportHeight(maxReachableY: number): number {
    let highest = 0;
    const footR = this.radius * 0.85;

    for (const box of this.collision.boxes) {
      if (!this.overlapsXZ(box, footR)) continue;
      if (box.maxY <= maxReachableY && box.maxY > highest) {
        highest = box.maxY;
      }
    }

    for (const ramp of this.collision.ramps) {
      const samplePoints: [number, number][] = [
        [this.position.x, this.position.z],
        [this.position.x - footR, this.position.z],
        [this.position.x + footR, this.position.z],
        [this.position.x, this.position.z - footR],
        [this.position.x, this.position.z + footR],
      ];

      for (const [sx, sz] of samplePoints) {
        const y = sampleRampHeight(ramp, sx, sz, 0.02);
        if (y !== null && y <= maxReachableY && y > highest) {
          highest = y;
        }
      }
    }

    return highest;
  }

  private overlapsXZ(box: BoxCollider | RampCollider, r: number): boolean {
    return (
      this.position.x + r > box.minX &&
      this.position.x - r < box.maxX &&
      this.position.z + r > box.minZ &&
      this.position.z - r < box.maxZ
    );
  }

  private syncCamera(
    dt: number,
    sprinting: boolean,
    adsTargetFov: number | null = null,
    breathYaw = 0,
    breathPitch = 0
  ): void {
    this.camera.position.set(
      this.position.x,
      this.position.y + this.currentEyeHeight,
      this.position.z
    );
    this.camera.rotation.y = this.yaw + breathYaw;
    this.camera.rotation.x = this.pitch + breathPitch;

    const targetFov = adsTargetFov !== null ? adsTargetFov : sprinting ? this.sprintFov : this.baseFov;
    if (dt > 0 && Math.abs(this.currentFov - targetFov) > 0.01) {
      this.currentFov = THREE.MathUtils.lerp(
        this.currentFov,
        targetFov,
        Math.min(1, dt * (adsTargetFov !== null ? 14 : 11))
      );
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }
}
