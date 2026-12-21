import * as THREE from 'three';
import { ArenaCollisionWorld, BoxCollider, RampCollider, sampleRampHeight } from './CollisionTypes';

export interface PlayerMoveState {
  grounded: boolean;
  sprinting: boolean;
  crouching: boolean;
  sliding: boolean;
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
  private readonly slideEyeHeight = 0.76;
  public readonly stepHeight = 0.44;
  private readonly lastSafePos = new THREE.Vector3();

  private currentHeight = 1.75;
  private currentEyeHeight = 1.56;
  private crouching = false;

  private readonly walkSpeed = 7.2;
  private readonly sprintSpeed = 10.4;
  private readonly crouchSpeed = 4.1;
  private readonly slideDuration = 0.65;
  private readonly slideCooldownDuration = 0.8;
  private readonly slideStartSpeed = 15.08;
  private readonly slideEndSpeed = 4.3;
  private readonly jumpSpeed = 8.2;
  private readonly gravity = 22.0;
  private readonly groundAccel = 56.0;
  private readonly groundFriction = 11.5;
  private readonly airAccel = 18.0;

  private yaw = 0;
  private pitch = 0;
  private grounded = false;
  private lastSprinting = false;
  private sliding = false;
  private slideTimer = 0;
  private slideCooldown = 0;
  private slideTiltRad = 0;
  private readonly slideDir = new THREE.Vector3();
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
  private readonly onSlide?: () => void;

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
      onSlide?: () => void;
    }
  ) {
    this.camera = camera;
    this.collision = collision;
    this.position.copy(spawnPoint);
    this.lastSafePos.copy(spawnPoint);
    this.onJump = callbacks.onJump;
    this.onLand = callbacks.onLand;
    this.onFootstep = callbacks.onFootstep;
    this.onSlide = callbacks.onSlide;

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
    if (this.sliding) {
      return true;
    }
    if (!this.touchCrouchToggle && !this.crouching && this.canTriggerSlide()) {
      if (this.startSlide()) {
        return true;
      }
    }
    if (this.touchCrouchToggle) {
      if (this.canStandUp()) {
        this.touchCrouchToggle = false;
      }
    } else {
      this.touchCrouchToggle = true;
    }
    return this.touchCrouchToggle;
  }

  private canTriggerSlide(): boolean {
    if (!this.grounded || this.sliding || this.slideCooldown > 0) return false;
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (horizSpeed < this.walkSpeed * 0.72) return false;
    const keyForward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const shiftSprinting = this.isShiftHeld() && keyForward > 0;
    const touchSprinting = this.touchAutoSprint && this.touchMoveForward > 0.35;
    return this.lastSprinting || shiftSprinting || touchSprinting;
  }

  private startSlide(): boolean {
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (horizSpeed > 0.8) {
      this.slideDir.set(this.velocity.x / horizSpeed, 0, this.velocity.z / horizSpeed);
    } else {
      this.slideDir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    }
    this.sliding = true;
    this.slideTimer = this.slideDuration;
    this.crouching = true;
    this.touchCrouchToggle = true;
    this.velocity.x = this.slideDir.x * this.slideStartSpeed;
    this.velocity.z = this.slideDir.z * this.slideStartSpeed;
    this.onSlide?.();
    return true;
  }

  public triggerJump(): void {
    this.jumpQueued = true;
  }

  public resetToSpawn(spawnPoint: THREE.Vector3, initialYaw = 0): void {
    this.position.copy(spawnPoint);
    this.lastSafePos.copy(spawnPoint);
    this.velocity.set(0, 0, 0);
    this.yaw = initialYaw;
    this.pitch = 0;
    this.crouching = false;
    this.sliding = false;
    this.slideTimer = 0;
    this.slideCooldown = 0;
    this.slideTiltRad = 0;
    this.lastSprinting = false;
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
    const isFresh = !this.keys.has(code);
    this.keys.add(code);
    if (code === 'Space') {
      this.jumpQueued = true;
    } else if (
      isFresh &&
      (code === 'KeyC' || code === 'ControlLeft' || code === 'ControlRight') &&
      !this.crouching &&
      this.canTriggerSlide()
    ) {
      this.startSlide();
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
    breathPitch = 0,
    extraRoll = 0
  ): PlayerMoveState {
    const clampedDt = Math.min(dt, 0.05);

    this.lastFrameLookX = this.pendingLookX;
    this.lastFrameLookY = this.pendingLookY;
    this.pendingLookX = 0;
    this.pendingLookY = 0;

    if (!active) {
      this.jumpQueued = false;
      this.lastSprinting = false;
      this.sliding = false;
      return {
        grounded: this.grounded,
        sprinting: false,
        crouching: this.crouching,
        sliding: false,
        horizontalSpeed: 0,
        maxSpeed: this.walkSpeed,
        lookDeltaX: 0,
        lookDeltaY: 0,
      };
    }

    if (this.slideCooldown > 0) {
      this.slideCooldown = Math.max(0, this.slideCooldown - clampedDt);
    }

    // Crouch / Slide state with headroom check
    const keyCrouchHeld =
      this.keys.has('KeyC') ||
      this.keys.has('ControlLeft') ||
      this.keys.has('ControlRight');

    // Movement input (keyboard + floating analog joystick)
    const keyForward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const keyRight =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    const moveForward = Math.abs(this.touchMoveForward) > 0.01 ? this.touchMoveForward : keyForward;
    const moveRight = Math.abs(this.touchMoveRight) > 0.01 ? this.touchMoveRight : keyRight;

    const fullForwardInput =
      ((this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && keyForward > 0) ||
      (this.touchAutoSprint && this.touchMoveForward > 0.35);

    if (this.sliding) {
      this.crouching = true;
      if (this.jumpQueued && this.grounded) {
        // Jump cleanly cancels tactical slide
        this.sliding = false;
        this.slideTimer = 0;
        this.slideCooldown = this.slideCooldownDuration;
        if (this.canStandUp()) {
          this.touchCrouchToggle = false;
          this.crouching = false;
        }
      }
    } else {
      const wantsCrouch = this.touchCrouchToggle || keyCrouchHeld;
      if (wantsCrouch) {
        this.crouching = true;
      } else if (this.crouching && this.canStandUp()) {
        this.crouching = false;
      }
    }

    const targetHeight = this.crouching || this.sliding ? this.crouchHeight : this.standHeight;
    const targetEye = this.sliding
      ? this.slideEyeHeight
      : this.crouching
        ? this.crouchEyeHeight
        : this.standEyeHeight;
    const crouchLerp = Math.min(1, clampedDt * (this.sliding ? 18 : 14));
    this.currentHeight = THREE.MathUtils.lerp(this.currentHeight, targetHeight, crouchLerp);
    this.currentEyeHeight = THREE.MathUtils.lerp(this.currentEyeHeight, targetEye, crouchLerp);

    const wantsSprint = !this.crouching && !this.sliding && !aiming && fullForwardInput;
    const maxSpeed = this.sliding
      ? this.slideStartSpeed
      : this.crouching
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

    let slideProgress = 0;
    if (this.sliding) {
      this.slideTimer = Math.max(0, this.slideTimer - clampedDt);
      slideProgress = 1 - this.slideTimer / this.slideDuration;
      const decelEase = 1 - Math.pow(1 - slideProgress, 2);
      const slideSpeed = THREE.MathUtils.lerp(this.slideStartSpeed, this.slideEndSpeed, decelEase);

      // Gentle directional curve with A/D or joystick strafe while sliding
      if (Math.abs(moveRight) > 0.05) {
        this.slideDir.addScaledVector(this.rightVec, moveRight * clampedDt * 1.15).normalize();
      }
      this.velocity.x = this.slideDir.x * slideSpeed;
      this.velocity.z = this.slideDir.z * slideSpeed;
    } else if (this.grounded) {
      if (this.wishDir.lengthSq() > 0) {
        const targetVx = this.wishDir.x * maxSpeed;
        const targetVz = this.wishDir.z * maxSpeed;
        const dvx = targetVx - this.velocity.x;
        const dvz = targetVz - this.velocity.z;
        const dist = Math.hypot(dvx, dvz);
        const maxDelta = this.groundAccel * clampedDt;
        if (dist <= maxDelta || dist < 0.0001) {
          this.velocity.x = targetVx;
          this.velocity.z = targetVz;
        } else {
          const k = maxDelta / dist;
          this.velocity.x += dvx * k;
          this.velocity.z += dvz * k;
        }
      } else {
        const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
        if (horizSpeed > 0.0001) {
          const drop = horizSpeed * this.groundFriction * clampedDt;
          const newSpeed = Math.max(0, horizSpeed - drop);
          const scale = newSpeed / horizSpeed;
          this.velocity.x *= scale;
          this.velocity.z *= scale;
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

    if (this.sliding) {
      // If wall blocked forward motion, glide along tangent or end slide early without sticking
      if (horizontalSpeed > 0.35) {
        this.slideDir.set(this.velocity.x / horizontalSpeed, 0, this.velocity.z / horizontalSpeed);
      }
      const blockedEarly = horizontalSpeed < 1.8 && slideProgress > 0.14;
      if (this.slideTimer <= 0 || blockedEarly) {
        this.sliding = false;
        this.slideTimer = 0;
        this.slideCooldown = this.slideCooldownDuration;
        if (fullForwardInput && !keyCrouchHeld && this.canStandUp()) {
          this.touchCrouchToggle = false;
          this.crouching = false;
        } else {
          this.crouching = true;
          this.touchCrouchToggle = !keyCrouchHeld || this.touchAutoSprint;
        }
      }
    }

    const targetSlideTilt = this.sliding && !aiming ? 0.055 : 0;
    this.slideTiltRad = THREE.MathUtils.lerp(
      this.slideTiltRad,
      targetSlideTilt,
      Math.min(1, clampedDt * 12)
    );

    const isSprinting = wantsSprint && horizontalSpeed > this.walkSpeed * 0.9;
    this.lastSprinting = isSprinting;

    // Footstep cadence (suppressed during continuous slide)
    if (this.grounded && !this.sliding && horizontalSpeed > 0.8) {
      this.footstepAccum += horizontalSpeed * clampedDt;
      const stepStride = isSprinting ? 2.15 : this.crouching ? 1.35 : 1.75;
      if (this.footstepAccum >= stepStride) {
        this.footstepAccum -= stepStride;
        this.onFootstep(isSprinting, this.crouching);
      }
    } else if (!this.sliding) {
      this.footstepAccum = 0.6;
    }

    this.syncCamera(
      clampedDt,
      isSprinting,
      this.sliding,
      adsTargetFov,
      breathYaw,
      breathPitch,
      extraRoll + this.slideTiltRad
    );

    return {
      grounded: this.grounded,
      sprinting: isSprinting,
      crouching: this.crouching,
      sliding: this.sliding,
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

    this.syncCamera(clampedDt, false, false, null, 0, 0, 0);
    return false;
  }

  private canStandUp(): boolean {
    if (this.collision.meshCollider) {
      return this.collision.meshCollider.hasHeadroom(
        this.position.x,
        this.position.y,
        this.position.z,
        this.radius,
        this.standHeight
      );
    }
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
    const meshCol = this.collision.meshCollider;

    if (meshCol) {
      this.position.x += this.velocity.x * dt;
      this.position.z += this.velocity.z * dt;
      meshCol.resolveCylinderHorizontal(
        this.position,
        this.velocity,
        this.radius,
        this.currentHeight,
        this.stepHeight
      );

      this.velocity.y -= this.gravity * dt;
      this.position.y += this.velocity.y * dt;

      if (this.velocity.y > 0) {
        meshCol.clampCeiling(
          this.position,
          this.velocity,
          this.radius,
          prevY + this.currentHeight,
          this.currentHeight
        );
      }

      const maxStepUp = wasGrounded ? this.stepHeight : 0.14;
      let supportY = meshCol.sampleFloorHeight(
        this.position.x,
        this.position.z,
        prevY + maxStepUp,
        0.26
      );
      if (supportY === null) {
        supportY = meshCol.sampleFloorHeight(
          this.position.x,
          this.position.z,
          prevY + 1.2,
          0.42
        );
      }

      if (supportY !== null) {
        if (this.velocity.y <= 0) {
          const snapDown = wasGrounded ? 0.34 : 0.02;
          if (this.position.y <= supportY + snapDown && this.position.y >= supportY - 0.85) {
            const impactSpeed = -this.velocity.y;
            this.position.y = supportY;
            this.velocity.y = 0;
            this.grounded = true;
            this.lastSafePos.copy(this.position);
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
          this.lastSafePos.copy(this.position);
          if (!wasGrounded && impactSpeed > 3.2) {
            this.onLand(Math.min(1, impactSpeed / 12));
          }
          return;
        }
      } else if (this.position.y < meshCol.minY - 4.0) {
        // Safety recovery: prevent falling below static mesh bounds
        this.position.copy(this.lastSafePos);
        this.velocity.set(0, 0, 0);
        this.grounded = true;
        return;
      }

      this.grounded = false;
      return;
    }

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
    sliding = false,
    adsTargetFov: number | null = null,
    breathYaw = 0,
    breathPitch = 0,
    cameraRoll = 0
  ): void {
    this.camera.position.set(
      this.position.x,
      this.position.y + this.currentEyeHeight,
      this.position.z
    );
    this.camera.rotation.y = this.yaw + breathYaw;
    this.camera.rotation.x = this.pitch + breathPitch;
    this.camera.rotation.z = cameraRoll;

    const targetFov =
      adsTargetFov !== null
        ? adsTargetFov
        : sliding
          ? this.sprintFov + 2
          : sprinting
            ? this.sprintFov
            : this.baseFov;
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
