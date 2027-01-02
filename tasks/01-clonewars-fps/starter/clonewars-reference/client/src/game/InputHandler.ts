import { WEAPON_ORDER, type PlayerInput, type WeaponType } from '@clonewars/shared';

const WEAPON_BY_CODE: Record<string, WeaponType> = {
  Digit1: 'blaster',
  Digit2: 'shotgun',
  Digit3: 'sniper',
  Digit4: 'dual',
  Digit5: 'rocket',
};

/** Keys that must not stick in the held set (Caps Lock has no reliable keyup). */
const IGNORED_CODES = new Set(['CapsLock']);

export class InputHandler {
  private keys = new Set<string>();
  private mouseX = 0;
  private mouseY = 0;
  private mouseDown = false;
  private aimAngle = 0;
  private weapon: WeaponType = 'blaster';
  private weaponsUnlocked: Record<WeaponType, boolean> = {
    blaster: true,
    shotgun: false,
    sniper: false,
    dual: false,
    rocket: false,
  };
  private grenadePressed = false;
  private reloadPressed = false;
  private useShieldPressed = false;
  private dropItemPressed = false;
  private cycleDropSlotPressed = false;
  private pausePressed = false;
  private spectatePrevPressed = false;
  private spectateNextPressed = false;
  private canvas: HTMLCanvasElement;
  onPause?: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('mousedown', () => { this.mouseDown = true; });
    canvas.addEventListener('mouseup', () => { this.mouseDown = false; });
    canvas.addEventListener('mouseleave', () => { this.mouseDown = false; });
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }

  setWeaponsUnlocked(unlocked: Record<WeaponType, boolean>): void {
    this.weaponsUnlocked = { ...unlocked };
    if (!this.weaponsUnlocked[this.weapon]) {
      this.weapon = 'blaster';
    }
  }

  setAimFromWorld(playerX: number, playerY: number, cameraX: number, cameraY: number): void {
    const worldX = this.mouseX + cameraX;
    const worldY = this.mouseY + cameraY;
    this.aimAngle = Math.atan2(worldY - playerY, worldX - playerX);
  }

  getInput(): PlayerInput {
    return {
      up: this.keys.has('ArrowUp') || this.keys.has('KeyW'),
      down: this.keys.has('ArrowDown') || this.keys.has('KeyS'),
      left: this.keys.has('ArrowLeft') || this.keys.has('KeyA'),
      right: this.keys.has('ArrowRight') || this.keys.has('KeyD'),
      aimAngle: this.aimAngle,
      shoot: this.mouseDown,
      weapon: this.weapon,
      grenade: this.grenadePressed,
      dash: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      reload: this.reloadPressed,
      useShield: this.useShieldPressed,
      dropItem: this.dropItemPressed,
      cycleDropSlot: this.cycleDropSlotPressed,
    };
  }

  hasPendingEdge(): boolean {
    return this.grenadePressed || this.reloadPressed || this.useShieldPressed
      || this.dropItemPressed || this.cycleDropSlotPressed;
  }

  clearOneShots(): void {
    this.grenadePressed = false;
    this.reloadPressed = false;
    this.useShieldPressed = false;
    this.dropItemPressed = false;
    this.cycleDropSlotPressed = false;
    this.pausePressed = false;
    this.spectatePrevPressed = false;
    this.spectateNextPressed = false;
  }

  consumeSpectatePrev(): boolean {
    const pressed = this.spectatePrevPressed;
    this.spectatePrevPressed = false;
    return pressed;
  }

  consumeSpectateNext(): boolean {
    const pressed = this.spectateNextPressed;
    this.spectateNextPressed = false;
    return pressed;
  }

  private trySwitchWeapon(code: string): void {
    const w = WEAPON_BY_CODE[code];
    if (w && this.weaponsUnlocked[w]) this.weapon = w;
  }

  private cycleWeapon(): void {
    const startIdx = WEAPON_ORDER.indexOf(this.weapon);
    for (let i = 1; i <= WEAPON_ORDER.length; i++) {
      const next = WEAPON_ORDER[(startIdx + i) % WEAPON_ORDER.length];
      if (this.weaponsUnlocked[next]) {
        this.weapon = next;
        return;
      }
    }
  }

  private trackKey(code: string): void {
    if (IGNORED_CODES.has(code)) return;
    this.keys.add(code);
  }

  private untrackKey(code: string): void {
    this.keys.delete(code);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape') {
      this.pausePressed = true;
      this.onPause?.();
      return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      this.cycleWeapon();
      return;
    }
    this.trackKey(e.code);
    this.trySwitchWeapon(e.code);
    if (e.code === 'Space') {
      e.preventDefault();
      this.grenadePressed = true;
    }
    if (e.code === 'KeyR') this.reloadPressed = true;
    if (e.code === 'KeyF') this.useShieldPressed = true;
    if (e.code === 'KeyG') this.dropItemPressed = true;
    if (e.code === 'KeyV') this.cycleDropSlotPressed = true;
    if (e.code === 'KeyQ') this.spectatePrevPressed = true;
    if (e.code === 'KeyE') this.spectateNextPressed = true;
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.untrackKey(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.mouseDown = false;
  };

  private onMouseMove = (e: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    this.mouseX = (e.clientX - rect.left) * scaleX;
    this.mouseY = (e.clientY - rect.top) * scaleY;
  };
}
