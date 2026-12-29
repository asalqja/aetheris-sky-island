export interface InputCallbacks {
  onFirstInteract?: () => void;
  onRespawn?: () => void;
  onToggleBuild?: () => void;
  onRotate?: () => void;
  onSkill?: () => void;
  onInteract?: () => void;
  onToggleMap?: () => void;
  onEscape?: () => void;
  onTogglePhotoMode?: () => void;
  onSelectToolIndex?: (index: number) => void;
  onCanvasClick?: (clientX: number, clientY: number) => void;
  onPointerMove?: (clientX: number, clientY: number) => void;
}

export class InputManager {
  private readonly keys = new Set<string>();
  private readonly canvas: HTMLCanvasElement;
  private callbacks: InputCallbacks;

  public cameraYaw = 0.0;
  public cameraPitch = 0.44;
  public cameraDistance = 12.0;

  public jumpHeld = false;
  public jumpJustPressed = false;
  public sprintHeld = false;

  public readonly moveVec = { x: 0, y: 0 };
  public readonly virtualStick = { x: 0, y: 0 };
  public readonly pointerNDC = { x: 0, y: 0, active: false };
  public isTouchDevice = false;
  public isEnabled = true;

  private isDragging = false;
  private activePointerId: number | null = null;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private dragDistance = 0;
  private interacted = false;

  private readonly minPitch = 0.12;
  private readonly maxPitch = 1.32;
  private readonly minDistance = 6.0;
  private readonly maxDistance = 24.0;
  private readonly dragThreshold = 6;

  constructor(canvas: HTMLCanvasElement, callbacks: InputCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.isTouchDevice =
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia?.('(pointer: coarse)').matches === true;

    this.bindEvents();
  }

  public setCallbacks(callbacks: InputCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  public setVirtualStick(x: number, y: number): void {
    this.virtualStick.x = Math.max(-1, Math.min(1, x));
    this.virtualStick.y = Math.max(-1, Math.min(1, y));
  }

  public triggerMobileJumpDown(): void {
    this.notifyInteract();
    this.jumpHeld = true;
    this.jumpJustPressed = true;
  }

  public triggerMobileJumpUp(): void {
    this.jumpHeld = false;
  }

  public resetTransient(): void {
    this.jumpJustPressed = false;
  }

  public updateMoveVector(): void {
    if (!this.isEnabled) {
      this.moveVec.x = 0;
      this.moveVec.y = 0;
      this.sprintHeld = false;
      return;
    }

    let kx = 0;
    let ky = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ky += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ky -= 1;

    let x = kx + this.virtualStick.x;
    let y = ky + this.virtualStick.y;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }

    this.moveVec.x = x;
    this.moveVec.y = y;
    this.sprintHeld =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  private isTypingElement(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable
    );
  }

  private notifyInteract(): void {
    if (!this.interacted) {
      this.interacted = true;
      this.callbacks.onFirstInteract?.();
    }
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);

    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);

    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('wheel', this.handleWheel);
  }

  private handleBlur = (): void => {
    this.keys.clear();
    this.jumpHeld = false;
    this.isDragging = false;
    this.activePointerId = null;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.notifyInteract();

    if (this.isTypingElement(document.activeElement) || this.isTypingElement(e.target)) {
      return;
    }

    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (!this.isEnabled) return;

    const wasDown = this.keys.has(e.code);
    this.keys.add(e.code);

    if (e.code === 'Space') {
      this.jumpHeld = true;
      if (!wasDown) {
        this.jumpJustPressed = true;
      }
    }

    if (wasDown) return;

    switch (e.code) {
      case 'KeyR':
        this.callbacks.onRespawn?.();
        break;
      case 'KeyB':
        this.callbacks.onToggleBuild?.();
        break;
      case 'KeyQ':
        this.callbacks.onRotate?.();
        break;
      case 'KeyE':
        this.callbacks.onSkill?.();
        break;
      case 'KeyF':
        this.callbacks.onInteract?.();
        break;
      case 'KeyM':
        this.callbacks.onToggleMap?.();
        break;
      case 'Escape':
        this.callbacks.onEscape?.();
        break;
      case 'KeyP':
        this.callbacks.onTogglePhotoMode?.();
        break;
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
      case 'Digit4':
      case 'Digit5':
      case 'Digit6':
      case 'Digit7':
      case 'Digit8':
      case 'Digit9':
        this.callbacks.onSelectToolIndex?.(parseInt(e.code.slice(5), 10) - 1);
        break;
      case 'Digit0':
        this.callbacks.onSelectToolIndex?.(9);
        break;
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'Space') {
      this.jumpHeld = false;
    }
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.notifyInteract();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.activePointerId !== null) return;

    this.activePointerId = e.pointerId;
    this.isDragging = true;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.dragDistance = 0;

    this.updatePointerNDC(e.clientX, e.clientY);
  };

  private handlePointerMove = (e: PointerEvent): void => {
    this.updatePointerNDC(e.clientX, e.clientY);
    this.callbacks.onPointerMove?.(e.clientX, e.clientY);

    if (!this.isDragging || e.pointerId !== this.activePointerId) return;

    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.dragDistance += Math.hypot(dx, dy);

    const sensitivity = e.pointerType === 'touch' ? 0.0068 : 0.0056;
    this.cameraYaw -= dx * sensitivity;
    this.cameraPitch = Math.max(
      this.minPitch,
      Math.min(this.maxPitch, this.cameraPitch + dy * sensitivity)
    );
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointerId) return;

    const totalDist = Math.max(
      this.dragDistance,
      Math.hypot(e.clientX - this.dragStartX, e.clientY - this.dragStartY)
    );

    this.isDragging = false;
    this.activePointerId = null;

    if (totalDist <= this.dragThreshold && this.isEnabled && e.target === this.canvas) {
      this.updatePointerNDC(e.clientX, e.clientY);
      this.callbacks.onCanvasClick?.(e.clientX, e.clientY);
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.notifyInteract();
    this.cameraDistance = Math.max(
      this.minDistance,
      Math.min(this.maxDistance, this.cameraDistance + e.deltaY * 0.011)
    );
  };

  private updatePointerNDC(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerNDC.active = true;
  }
}
