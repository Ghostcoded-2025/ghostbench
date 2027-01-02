import cloneUrl from '../../../assets/clone.png';

export const DEFAULT_CLONE_TINT = '#ffffff';
const CLONE_TINT_KEY = 'clonewars_clone_tint';
const CLONE_HUE_KEY = 'clonewars_clone_hue';

const cloneImg = new Image();
cloneImg.src = cloneUrl;

let tintCanvas: HTMLCanvasElement | null = null;
let tintCtx: CanvasRenderingContext2D | null = null;

function getTintCanvas(size: number): CanvasRenderingContext2D {
  const px = Math.ceil(size);
  if (!tintCanvas || tintCanvas.width < px) {
    tintCanvas = document.createElement('canvas');
    tintCanvas.width = tintCanvas.height = px;
    tintCtx = tintCanvas.getContext('2d')!;
  }
  return tintCtx!;
}

function parseHexRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

/** Recolor grayscale clone pixels; near-black pixels become transparent. */
function tintClonePixels(ctx: CanvasRenderingContext2D, size: number, tint: string): void {
  const imageData = ctx.getImageData(0, 0, size, size);
  const data = imageData.data;
  const [tr, tg, tb] = parseHexRgb(tint);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (lum < 20) {
      data[i + 3] = 0;
      continue;
    }
    const factor = lum / 255;
    data[i] = Math.min(255, tr * factor);
    data[i + 1] = Math.min(255, tg * factor);
    data[i + 2] = Math.min(255, tb * factor);
  }
  ctx.putImageData(imageData, 0, 0);
}

function hslToHex(h: number, s: number, l: number): string {
  const sat = s / 100;
  const light = l / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = light - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function getCloneTintColor(): string {
  const tint = localStorage.getItem(CLONE_TINT_KEY);
  if (tint && /^#[0-9a-fA-F]{6}$/.test(tint)) return tint.toLowerCase();
  const hue = localStorage.getItem(CLONE_HUE_KEY);
  const n = Number(hue);
  if (Number.isFinite(n)) return hslToHex(Math.max(0, Math.min(360, n)), 70, 55);
  return DEFAULT_CLONE_TINT;
}

export function setCloneTintColor(color: string): void {
  localStorage.setItem(CLONE_TINT_KEY, color.toLowerCase());
}

export function drawTintedClone(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  diameter: number,
  tint: string,
  angle = 0,
): boolean {
  if (!img.complete || img.naturalWidth === 0) return false;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (tint === DEFAULT_CLONE_TINT) {
    ctx.drawImage(img, -diameter / 2, -diameter / 2, diameter, diameter);
  } else {
    const octx = getTintCanvas(diameter);
    octx.clearRect(0, 0, diameter, diameter);
    octx.drawImage(img, 0, 0, diameter, diameter);
    tintClonePixels(octx, diameter, tint);
    ctx.drawImage(octx.canvas, 0, 0, diameter, diameter, -diameter / 2, -diameter / 2, diameter, diameter);
  }
  ctx.restore();
  return true;
}

export function drawClonePreview(canvas: HTMLCanvasElement, tint: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#2e2218';
  ctx.fillRect(0, 0, size, size);
  if (!drawTintedClone(ctx, cloneImg, size / 2, size / 2, size * 0.85, tint)) {
    if (cloneImg.complete) drawTintedClone(ctx, cloneImg, size / 2, size / 2, size * 0.85, tint);
    else cloneImg.onload = () => drawClonePreview(canvas, tint);
  }
}
