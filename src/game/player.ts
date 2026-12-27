import * as THREE from 'three';
import { InputManager } from './input';
import { UpdraftZone } from './world';

export interface PlayerCallbacks {
  onJump?: () => void;
  onGliderToggle?: (open: boolean) => void;
  onRespawn?: (reason: 'fall' | 'manual') => void;
}

function flatMat(color: string | number, roughness = 0.85, metalness = 0.05): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading: true,
  });
}

const SPAWN_POS = new THREE.Vector3(0, 1.0, 6);
const GRAVITY = -24;
const JUMP_VELOCITY = 10.8;
const COYOTE_TIME = 0.14;
const JUMP_BUFFER_TIME = 0.1;
const RESPAWN_Y = -36;

export class PlayerController {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3().copy(SPAWN_POS);
  public readonly velocity = new THREE.Vector3();

  public isGrounded = true;
  public isGliding = false;
  public isInUpdraft = false;
  public horizontalSpeed = 0;

  private readonly bodyTiltGroup = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly capeSegments: THREE.Group[] = [];
  private readonly gliderGroup = new THREE.Group();

  private readonly raycaster = new THREE.Raycaster();
  private readonly downVec = new THREE.Vector3(0, -1, 0);
  private readonly rayOrigin = new THREE.Vector3();
  private readonly footOffsets = [
    [0, 0],
    [0.32, 0],
    [-0.32, 0],
    [0, 0.32],
    [0, -0.32],
  ];

  private readonly camTarget = new THREE.Vector3(0, 2.2, 6);
  private readonly desiredCamPos = new THREE.Vector3();
  private readonly desiredLookAt = new THREE.Vector3();

  private facingYaw = Math.PI; // face Menara Cahaya at -Z
  private bankAngle = 0;
  private divePitch = 0;
  private gliderOpenFactor = 0;
  private walkCycle = 0;
  private coyoteTimer = COYOTE_TIME;
  private jumpBufferTimer = 0;
  private airTime = 0;
  private elapsed = 0;
  private callbacks: PlayerCallbacks;

  constructor(scene: THREE.Scene, callbacks: PlayerCallbacks = {}) {
    this.callbacks = callbacks;
    this.buildCharacterMesh();
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;
    scene.add(this.group);
  }

  public setCallbacks(callbacks: PlayerCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  private buildCharacterMesh(): void {
    this.group.add(this.bodyTiltGroup);

    // Legs
    const legGeo = new THREE.BoxGeometry(0.24, 0.56, 0.24);
    const bootMat = flatMat('#5e402e', 0.9);
    const leftLeg = new THREE.Mesh(legGeo, bootMat);
    leftLeg.position.y = -0.28;
    leftLeg.castShadow = true;
    this.leftLegPivot.position.set(-0.18, 0.56, 0);
    this.leftLegPivot.add(leftLeg);
    this.bodyTiltGroup.add(this.leftLegPivot);

    const rightLeg = new THREE.Mesh(legGeo, bootMat);
    rightLeg.position.y = -0.28;
    rightLeg.castShadow = true;
    this.rightLegPivot.position.set(0.18, 0.56, 0);
    this.rightLegPivot.add(rightLeg);
    this.bodyTiltGroup.add(this.rightLegPivot);

    // Cozy Tunic Torso
    const tunic = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.44, 0.82, 7),
      flatMat('#2a8c8a', 0.86)
    );
    tunic.position.y = 0.92;
    tunic.castShadow = true;
    tunic.receiveShadow = true;
    this.bodyTiltGroup.add(tunic);

    // Belt
    const belt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.39, 0.41, 0.12, 7),
      flatMat('#69452c', 0.9)
    );
    belt.position.y = 0.72;
    this.bodyTiltGroup.add(belt);

    // Scarf collar
    const scarf = new THREE.Mesh(
      new THREE.TorusGeometry(0.29, 0.085, 6, 10),
      flatMat('#e88a4a', 0.85)
    );
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 1.32;
    this.bodyTiltGroup.add(scarf);

    // Small backpack
    const pack = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.52, 0.24),
      flatMat('#94623e', 0.9)
    );
    pack.position.set(0, 0.98, -0.34);
    pack.castShadow = true;
    this.bodyTiltGroup.add(pack);

    // Arms
    const armGeo = new THREE.BoxGeometry(0.18, 0.52, 0.18);
    const armMat = flatMat('#369e9c', 0.85);
    const leftArm = new THREE.Mesh(armGeo, armMat);
    leftArm.position.y = -0.22;
    leftArm.castShadow = true;
    this.leftArmPivot.position.set(-0.42, 1.22, 0);
    this.leftArmPivot.add(leftArm);
    this.bodyTiltGroup.add(this.leftArmPivot);

    const rightArm = new THREE.Mesh(armGeo, armMat);
    rightArm.position.y = -0.22;
    rightArm.castShadow = true;
    this.rightArmPivot.position.set(0.42, 1.22, 0);
    this.rightArmPivot.add(rightArm);
    this.bodyTiltGroup.add(this.rightArmPivot);

    // Head
    const head = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.32, 1),
      flatMat('#f5d0b5', 0.82)
    );
    head.position.y = 1.56;
    head.castShadow = true;
    this.bodyTiltGroup.add(head);

    // Eyes (facing +Z local forward)
    const eyeMat = flatMat('#1e293b', 0.4);
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.05), eyeMat);
    eyeL.position.set(-0.11, 1.58, 0.29);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.11;
    this.bodyTiltGroup.add(eyeL, eyeR);

    // Wide-brimmed explorer hat
    const brim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.66, 0.72, 0.07, 9),
      flatMat('#c9954c', 0.88)
    );
    brim.position.y = 1.79;
    brim.castShadow = true;
    this.bodyTiltGroup.add(brim);

    const crown = new THREE.Mesh(
      new THREE.ConeGeometry(0.34, 0.46, 8),
      flatMat('#b8813b', 0.88)
    );
    crown.position.y = 2.02;
    crown.castShadow = true;
    this.bodyTiltGroup.add(crown);

    const hatBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.33, 0.35, 0.08, 8),
      flatMat('#e88a4a', 0.8)
    );
    hatBand.position.y = 1.84;
    this.bodyTiltGroup.add(hatBand);

    // 3-segment hinged flowing cape behind shoulders
    const capeMat = new THREE.MeshStandardMaterial({
      color: '#e07a5f',
      roughness: 0.88,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    let parentObj: THREE.Object3D = this.bodyTiltGroup;
    for (let i = 0; i < 3; i++) {
      const segPivot = new THREE.Group();
      if (i === 0) {
        segPivot.position.set(0, 1.3, -0.25);
      } else {
        segPivot.position.set(0, -0.34, 0);
      }
      const width = 0.56 + i * 0.12;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(width, 0.36, 0.04), capeMat);
      seg.position.y = -0.18;
      seg.castShadow = true;
      segPivot.add(seg);
      parentObj.add(segPivot);
      this.capeSegments.push(segPivot);
      parentObj = segPivot;
    }

    // Fabric Glider Canopy + wooden frame
    this.gliderGroup.position.set(0, 2.38, 0.08);
    this.gliderGroup.scale.set(0.01, 0.01, 0.01);
    this.gliderGroup.visible = false;

    const wingMat = new THREE.MeshStandardMaterial({
      color: '#fff4de',
      roughness: 0.72,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    const wingAccentMat = new THREE.MeshStandardMaterial({
      color: '#e07a5f',
      roughness: 0.72,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    const woodMat = flatMat('#754d30', 0.9);

    // Center spine
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 1.9), woodMat);
    this.gliderGroup.add(spine);

    // Crossbar
    const spar = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.07, 0.08), woodMat);
    spar.position.z = 0.25;
    this.gliderGroup.add(spar);

    // Triangular left & right wings
    const leftWingShape = new THREE.Shape();
    leftWingShape.moveTo(0, 0.85);
    leftWingShape.lineTo(-2.15, -0.2);
    leftWingShape.lineTo(-1.35, -0.85);
    leftWingShape.lineTo(0, -0.55);
    leftWingShape.closePath();
    const leftWingGeo = new THREE.ShapeGeometry(leftWingShape);
    leftWingGeo.rotateX(Math.PI / 2);
    const leftWing = new THREE.Mesh(leftWingGeo, wingMat);
    leftWing.position.y = 0.04;
    leftWing.rotation.z = -0.1;
    leftWing.castShadow = true;
    this.gliderGroup.add(leftWing);

    const rightWingShape = new THREE.Shape();
    rightWingShape.moveTo(0, 0.85);
    rightWingShape.lineTo(2.15, -0.2);
    rightWingShape.lineTo(1.35, -0.85);
    rightWingShape.lineTo(0, -0.55);
    rightWingShape.closePath();
    const rightWingGeo = new THREE.ShapeGeometry(rightWingShape);
    rightWingGeo.rotateX(Math.PI / 2);
    const rightWing = new THREE.Mesh(rightWingGeo, wingMat);
    rightWing.position.y = 0.04;
    rightWing.rotation.z = 0.1;
    rightWing.castShadow = true;
    this.gliderGroup.add(rightWing);

    // Decorative stripe across center
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.04, 1.45), wingAccentMat);
    stripe.position.set(0, 0.06, 0.05);
    this.gliderGroup.add(stripe);

    // Struts down to hands
    const strutGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.15, 5);
    const strutL = new THREE.Mesh(strutGeo, woodMat);
    strutL.position.set(-0.34, -0.52, 0.08);
    strutL.rotation.z = -0.35;
    const strutR = new THREE.Mesh(strutGeo, woodMat);
    strutR.position.set(0.34, -0.52, 0.08);
    strutR.rotation.z = 0.35;
    this.gliderGroup.add(strutL, strutR);

    this.bodyTiltGroup.add(this.gliderGroup);
  }

  public getForwardDirection(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw)).normalize();
  }

  public respawn(reason: 'fall' | 'manual' = 'manual'): void {
    this.position.copy(SPAWN_POS);
    this.velocity.set(0, 0, 0);
    this.isGrounded = false;
    this.setGliding(false, false);
    this.isInUpdraft = false;
    this.coyoteTimer = COYOTE_TIME;
    this.airTime = 0;
    this.facingYaw = Math.PI;
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;
    this.callbacks.onRespawn?.(reason);
  }

  private setGliding(next: boolean, notify = true): void {
    if (this.isGliding === next) return;
    this.isGliding = next;
    if (notify) {
      this.callbacks.onGliderToggle?.(next);
    }
  }

  public update(
    dt: number,
    input: InputManager,
    walkableMeshes: THREE.Object3D[],
    updrafts: UpdraftZone[]
  ): void {
    this.elapsed += dt;
    input.updateMoveVector();

    if (input.jumpJustPressed) {
      this.jumpBufferTimer = JUMP_BUFFER_TIME;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    // Track coyote time & air time
    if (this.isGrounded) {
      this.coyoteTimer = COYOTE_TIME;
      this.airTime = 0;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
      this.airTime += dt;
    }

    // Jump check (with coyote time + jump buffer)
    let consumedJump = false;
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.velocity.y = JUMP_VELOCITY;
      this.isGrounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.airTime = 0.01;
      consumedJump = true;
      this.setGliding(false, false);
      this.callbacks.onJump?.();
    }

    // Glider toggle / hold-to-open in mid-air
    if (!this.isGrounded && !consumedJump) {
      if (input.jumpJustPressed && this.airTime > 0.14) {
        this.setGliding(!this.isGliding, true);
      } else if (
        input.jumpHeld &&
        !this.isGliding &&
        this.velocity.y < 1.5 &&
        this.airTime > 0.22
      ) {
        this.setGliding(true, true);
      }
    }

    // Camera-relative horizontal input
    const forwardX = -Math.sin(input.cameraYaw);
    const forwardZ = -Math.cos(input.cameraYaw);
    const rightX = Math.cos(input.cameraYaw);
    const rightZ = -Math.sin(input.cameraYaw);

    let desiredDirX = rightX * input.moveVec.x + forwardX * input.moveVec.y;
    let desiredDirZ = rightZ * input.moveVec.x + forwardZ * input.moveVec.y;
    const inputLen = Math.hypot(desiredDirX, desiredDirZ);
    if (inputLen > 0.001) {
      desiredDirX /= inputLen;
      desiredDirZ /= inputLen;
    }

    const maxSpeed = this.isGliding
      ? input.sprintHeld
        ? 15.5
        : 11.2
      : input.sprintHeld
        ? 10.6
        : 6.8;

    const accel = this.isGrounded ? 14.0 : this.isGliding ? 4.2 : 6.0;
    const targetVx = desiredDirX * maxSpeed * Math.min(inputLen, 1);
    const targetVz = desiredDirZ * maxSpeed * Math.min(inputLen, 1);

    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVx, 1 - Math.exp(-accel * dt));
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVz, 1 - Math.exp(-accel * dt));

    this.horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);

    // Check updraft zones
    let insideUpdraft = false;
    for (const u of updrafts) {
      const dx = this.position.x - u.position.x;
      const dz = this.position.z - u.position.z;
      if (
        dx * dx + dz * dz <= u.radius * u.radius &&
        this.position.y >= u.position.y - 2 &&
        this.position.y <= u.position.y + u.height + 2.5
      ) {
        insideUpdraft = true;
        break;
      }
    }
    this.isInUpdraft = insideUpdraft;

    // Vertical physics
    if (insideUpdraft && !this.isGrounded) {
      const liftTarget = this.isGliding ? 9.5 : 3.0;
      this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, liftTarget, 1 - Math.exp(-4.8 * dt));
    } else if (this.isGliding) {
      const sinkTarget = input.sprintHeld ? -5.8 : -2.1;
      this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, sinkTarget, 1 - Math.exp(-6.0 * dt));
    } else {
      this.velocity.y += GRAVITY * dt;
      if (this.velocity.y < -36) this.velocity.y = -36;
    }

    const prevY = this.position.y;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.y += this.velocity.y * dt;

    // Swept ground detection against walkableMeshes (prevents tunneling through thin bridges)
    let highestHitY: number | null = null;
    if (this.velocity.y <= 0.1) {
      const rayStartY = prevY + 1.05;
      const rayMaxDist = Math.max(2.2, rayStartY - this.position.y + 0.35);

      for (const [ox, oz] of this.footOffsets) {
        this.rayOrigin.set(this.position.x + ox, rayStartY, this.position.z + oz);
        this.raycaster.set(this.rayOrigin, this.downVec);
        this.raycaster.near = 0;
        this.raycaster.far = rayMaxDist;

        const hits = this.raycaster.intersectObjects(walkableMeshes, false);
        if (hits.length > 0) {
          const hitY = hits[0].point.y;
          // Ensure player feet were at or above surface (plus small step-up tolerance)
          if (prevY >= hitY - 0.65 && (highestHitY === null || hitY > highestHitY)) {
            highestHitY = hitY;
          }
        }
        // Center ray hit is enough unless on ledge
        if (ox === 0 && oz === 0 && highestHitY !== null) break;
      }
    }

    if (highestHitY !== null && this.position.y <= highestHitY + 0.08) {
      this.position.y = highestHitY;
      this.velocity.y = 0;
      this.isGrounded = true;
      if (this.isGliding) {
        this.setGliding(false, true);
      }
    } else {
      this.isGrounded = false;
    }

    // Fall respawn
    if (this.position.y < RESPAWN_Y) {
      this.respawn('fall');
    }

    // Facing rotation & banking tilt
    let turnDiff = 0;
    if (this.horizontalSpeed > 0.35) {
      const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
      turnDiff = Math.atan2(
        Math.sin(targetYaw - this.facingYaw),
        Math.cos(targetYaw - this.facingYaw)
      );
      const turnRate = this.isGliding ? 5.8 : 11.5;
      this.facingYaw += turnDiff * Math.min(1, turnRate * dt);
    }

    const targetBank = this.isGliding
      ? THREE.MathUtils.clamp(-turnDiff * 0.65, -0.45, 0.45)
      : 0;
    this.bankAngle = THREE.MathUtils.lerp(this.bankAngle, targetBank, 1 - Math.exp(-8 * dt));

    const targetPitch = this.isGliding
      ? input.sprintHeld
        ? 0.28
        : 0.08
      : this.isGrounded
        ? Math.min(this.horizontalSpeed * 0.012, 0.08)
        : 0;
    this.divePitch = THREE.MathUtils.lerp(this.divePitch, targetPitch, 1 - Math.exp(-8 * dt));

    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;
    this.bodyTiltGroup.rotation.z = this.bankAngle;
    this.bodyTiltGroup.rotation.x = this.divePitch;

    this.animateCharacter(dt);
  }

  private animateCharacter(dt: number): void {
    // Legs & arms swing
    if (this.isGrounded && this.horizontalSpeed > 0.3) {
      this.walkCycle += dt * (this.horizontalSpeed * 1.65);
      const swing = Math.sin(this.walkCycle) * Math.min(this.horizontalSpeed / 7, 1) * 0.62;
      this.leftLegPivot.rotation.x = swing;
      this.rightLegPivot.rotation.x = -swing;
      this.leftArmPivot.rotation.x = -swing * 0.72;
      this.rightArmPivot.rotation.x = swing * 0.72;
    } else if (this.isGliding) {
      this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, 0.38, dt * 8);
      this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, 0.48, dt * 8);
      this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(this.leftArmPivot.rotation.x, -2.5, dt * 9);
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(this.rightArmPivot.rotation.x, -2.5, dt * 9);
    } else if (!this.isGrounded) {
      this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, 0.35, dt * 8);
      this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, -0.25, dt * 8);
      this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(this.leftArmPivot.rotation.x, -0.6, dt * 8);
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(this.rightArmPivot.rotation.x, -0.6, dt * 8);
    } else {
      this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, 0, dt * 10);
      this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, 0, dt * 10);
      this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(this.leftArmPivot.rotation.x, 0, dt * 10);
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(this.rightArmPivot.rotation.x, 0, dt * 10);
    }

    // Flowing cape flutter
    const windSpeed = this.horizontalSpeed + (this.isGliding ? 8 : 0) + (this.isInUpdraft ? 6 : 0);
    const capeAngleBase = THREE.MathUtils.clamp(0.14 + windSpeed * 0.055, 0.14, 1.15);
    this.capeSegments.forEach((seg, idx) => {
      const flutter = Math.sin(this.elapsed * (6 + windSpeed * 0.45) - idx * 1.15) * (0.08 + windSpeed * 0.012);
      seg.rotation.x = idx === 0 ? capeAngleBase + flutter : flutter * 1.4;
    });

    // Glider unfold animation
    const targetOpen = this.isGliding ? 1 : 0;
    this.gliderOpenFactor = THREE.MathUtils.lerp(
      this.gliderOpenFactor,
      targetOpen,
      1 - Math.exp(-12 * dt)
    );
    if (this.gliderOpenFactor > 0.015) {
      this.gliderGroup.visible = true;
      const elastic = targetOpen === 1
        ? this.gliderOpenFactor + Math.sin(this.gliderOpenFactor * Math.PI) * 0.08
        : this.gliderOpenFactor;
      this.gliderGroup.scale.set(elastic, elastic, elastic);
    } else {
      this.gliderGroup.visible = false;
    }
  }

  public updateCamera(dt: number, camera: THREE.PerspectiveCamera, input: InputManager, idleOrbit = false): void {
    if (idleOrbit) {
      const angle = this.elapsed * 0.14 + 0.6;
      this.desiredCamPos.set(
        Math.cos(angle) * 32,
        15.5 + Math.sin(angle * 0.7) * 2.5,
        Math.sin(angle) * 32 - 3
      );
      this.desiredLookAt.set(0, 2.5, -5);
      camera.position.lerp(this.desiredCamPos, 1 - Math.exp(-2.8 * dt));
      this.camTarget.lerp(this.desiredLookAt, 1 - Math.exp(-2.8 * dt));
      camera.lookAt(this.camTarget);
      return;
    }

    const focusY = this.position.y + 1.65;
    this.desiredLookAt.set(this.position.x, focusY, this.position.z);

    const cosP = Math.cos(input.cameraPitch);
    const sinP = Math.sin(input.cameraPitch);
    this.desiredCamPos.set(
      this.desiredLookAt.x + Math.sin(input.cameraYaw) * cosP * input.cameraDistance,
      Math.max(this.desiredLookAt.y + sinP * input.cameraDistance, -28),
      this.desiredLookAt.z + Math.cos(input.cameraYaw) * cosP * input.cameraDistance
    );

    const smooth = 1 - Math.exp(-9.5 * dt);
    camera.position.lerp(this.desiredCamPos, smooth);
    this.camTarget.lerp(this.desiredLookAt, smooth);
    camera.lookAt(this.camTarget);
  }
}
