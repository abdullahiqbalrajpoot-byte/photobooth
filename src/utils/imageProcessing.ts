import { CaptureFilter } from '../types';

export const SLOT_WIDTH = 672;
export const SLOT_HEIGHT = 600; // 1.12 : 1 landscape-square matching the reference strip

function applyEditorialMonochrome(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  filterMode: CaptureFilter
) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const contrast = filterMode === 'high-contrast' ? 1.28 : 1.14;
  const brightness = filterMode === 'high-contrast' ? 4 : 6;

  for (let i = 0; i < data.length; i += 4) {
    // Rec. 709 luminance
    const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    let v = (lum - 128) * contrast + 128 + brightness;
    v = Math.max(0, Math.min(255, v));
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
  ctx.putImageData(imageData, 0, 0);
}

function drawCoverSource(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  mirror: boolean
) {
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (srcRatio > dstRatio) {
    sw = srcH * dstRatio;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / dstRatio;
    sy = (srcH - sh) / 2;
  }

  ctx.save();
  if (mirror) {
    ctx.translate(dstW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dstW, dstH);
  ctx.restore();
}

export function captureVideoFrame(
  video: HTMLVideoElement,
  filterMode: CaptureFilter = 'normal',
  mirror = true
): string {
  const width = video.videoWidth || SLOT_WIDTH;
  const height = video.videoHeight || SLOT_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = SLOT_WIDTH;
  canvas.height = SLOT_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  drawCoverSource(ctx, video, width, height, SLOT_WIDTH, SLOT_HEIGHT, mirror);
  applyEditorialMonochrome(ctx, SLOT_WIDTH, SLOT_HEIGHT, filterMode);
  return canvas.toDataURL('image/jpeg', 0.9);
}

const VALID_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
]);

export async function processUploadedImageFile(
  file: File,
  filterMode: CaptureFilter = 'normal'
): Promise<string> {
  if (!file.type || !VALID_IMAGE_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Please choose a valid image file (JPEG, PNG, or WebP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Image file is too large (max 15 MB).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode this image file.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = SLOT_WIDTH;
    canvas.height = SLOT_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    drawCoverSource(
      ctx,
      img,
      img.naturalWidth || SLOT_WIDTH,
      img.naturalHeight || SLOT_HEIGHT,
      SLOT_WIDTH,
      SLOT_HEIGHT,
      false
    );
    applyEditorialMonochrome(ctx, SLOT_WIDTH, SLOT_HEIGHT, filterMode);
    return canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load photo: ${src}`));
    img.src = src;
  });
}

export async function renderFinalStripBlob(
  leftPhotos: (string | null)[],
  rightPhotos: (string | null)[],
  options?: { leftCity?: string; rightCity?: string }
): Promise<Blob> {
  const padX = 34;
  const padTop = 34;
  const padBottom = 38;
  const gapX = 18;
  const gapY = 18;
  const cellW = 540;
  const cellH = 482;

  const width = padX * 2 + cellW * 2 + gapX;
  const height = padTop + cellH * 4 + gapY * 3 + padBottom;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // Crisp photographic paper white
  ctx.fillStyle = '#FCFBF9';
  ctx.fillRect(0, 0, width, height);

  // Subtle edge hairline
  ctx.strokeStyle = 'rgba(17, 17, 17, 0.08)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  for (let row = 0; row < 4; row++) {
    const y = padTop + row * (cellH + gapY);
    const cols: [string | null, number][] = [
      [leftPhotos[row] || null, padX],
      [rightPhotos[row] || null, padX + cellW + gapX],
    ];

    for (const [src, x] of cols) {
      if (!src) {
        ctx.fillStyle = '#0B0B0B';
        ctx.fillRect(x, y, cellW, cellH);
        continue;
      }
      const img = await loadImageElement(src);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cellW, cellH);
      ctx.clip();
      const srcRatio = img.naturalWidth / img.naturalHeight;
      const dstRatio = cellW / cellH;
      let dw = cellW;
      let dh = cellH;
      let dx = x;
      let dy = y;
      if (srcRatio > dstRatio) {
        dw = cellH * srcRatio;
        dx = x - (dw - cellW) / 2;
      } else {
        dh = cellW / srcRatio;
        dy = y - (dh - cellH) / 2;
      }
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
    }
  }

  // Optional tiny subtle footer imprint inside bottom margin if cities were set
  const cityLabel = [options?.leftCity?.trim(), options?.rightCity?.trim()]
    .filter(Boolean)
    .join('  ×  ');
  ctx.fillStyle = 'rgba(17, 17, 17, 0.42)';
  ctx.font = '500 14px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(
    cityLabel ? `HALFLIGHT  ·  ${cityLabel.toUpperCase()}` : 'HALFLIGHT  ·  35MM DUO PRINT',
    width / 2,
    height - 13
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('Failed to export image'));
        else resolve(blob);
      },
      'image/png',
      1.0
    );
  });
}
