import type { GraphicLayer, PatternPiece } from '../../types/cad';
import { getPatternBounds } from '../../utils/patternGeometry';
import { localPoint } from '../../utils/canvasInteraction';
import { workspaceRequest } from '../../store/useWorkspaceStore';
import {
  ARTWORK_ASSET_ID, MAX_ARTWORK_ASSET_BYTES, MAX_ARTWORK_ASSET_PIXELS, MAX_ARTWORK_PREVIEW_CHARS,
} from '../../utils/artworkAssetLimits';

export const MAX_ARTWORK_LONGEST_SIDE = 3000;
export const MAX_ARTWORK_DATA_URL_CHARS = 1_200_000;

export interface PreparedArtwork {
  name: string;
  dataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode this image file.'));
    img.src = src;
  });
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read file contents.'));
    };
    reader.onerror = () => reject(new Error('Could not read file contents.'));
    reader.readAsDataURL(file);
  });
}

function hasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const stepX = Math.max(1, Math.floor(width / 64));
    const stepY = Math.max(1, Math.floor(height / 64));
    const data = ctx.getImageData(0, 0, width, height).data;
    for (let y = 0; y < height; y += stepY) {
      for (let x = 0; x < width; x += stepX) {
        if (data[(y * width + x) * 4 + 3] < 250) return true;
      }
    }
  } catch {
    return true;
  }
  return false;
}

function rasterizeAndCompress(img: HTMLImageElement, maxSide: number): string {
  const srcW = img.naturalWidth || img.width || 512;
  const srcH = img.naturalHeight || img.height || 512;
  const ratio = Math.min(1, maxSide / Math.max(srcW, srcH, 1));
  let targetW = Math.max(1, Math.round(srcW * ratio));
  let targetH = Math.max(1, Math.round(srcH * ratio));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  canvas.width = targetW;
  canvas.height = targetH;
  ctx.drawImage(img, 0, 0, targetW, targetH);
  const alpha = hasTransparency(ctx, targetW, targetH);

  let dataUrl = alpha ? canvas.toDataURL('image/webp', 0.9) : canvas.toDataURL('image/jpeg', 0.88);
  if (!dataUrl.startsWith('data:image/webp') && alpha) {
    dataUrl = canvas.toDataURL('image/png');
  }

  let quality = 0.82;
  while (dataUrl.length > MAX_ARTWORK_DATA_URL_CHARS && (targetW > 512 || targetH > 512 || quality > 0.5)) {
    if (quality > 0.52 && !dataUrl.startsWith('data:image/png')) {
      quality = Math.max(0.5, quality - 0.12);
      dataUrl = alpha ? canvas.toDataURL('image/webp', quality) : canvas.toDataURL('image/jpeg', quality);
    } else {
      targetW = Math.max(256, Math.round(targetW * 0.78));
      targetH = Math.max(256, Math.round(targetH * 0.78));
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);
      dataUrl = alpha
        ? (canvas.toDataURL('image/webp', quality).startsWith('data:image/webp')
          ? canvas.toDataURL('image/webp', quality)
          : canvas.toDataURL('image/png'))
        : canvas.toDataURL('image/jpeg', quality);
    }
  }
  return dataUrl;
}

async function readArtwork<T>(
  file: File,
  process: (img: HTMLImageElement, artwork: Omit<PreparedArtwork, 'dataUrl'>, isSvg: boolean) => Promise<T>,
): Promise<T> {
  const mime = file.type.toLowerCase();
  const isSvg = mime === 'image/svg+xml' || /\.svg$/i.test(file.name);
  const isAllowed = isSvg || /^image\/(png|jpeg|jpg|webp|gif)$/i.test(mime) || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
  if (!isAllowed) throw new Error('Choose a PNG, JPG, WebP, GIF, or SVG image.');
  const source = URL.createObjectURL(isSvg ? file.slice(0, file.size, 'image/svg+xml') : file);
  try {
    const img = await loadImage(source);
    const name = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 80) || 'Artwork';
    return await process(img, { name, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight }, isSvg);
  } finally { URL.revokeObjectURL(source); }
}

async function inlineArtwork(file: File, img: HTMLImageElement, isSvg: boolean): Promise<string> {
  const fitsInline = Math.max(img.naturalWidth, img.naturalHeight) <= MAX_ARTWORK_LONGEST_SIDE;
  if ((isSvg || fitsInline) && file.size <= Math.floor(MAX_ARTWORK_DATA_URL_CHARS * (isSvg ? 0.75 : 0.72))) {
    const original = await readAsDataUrl(file);
    if (/^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/i.test(original) && original.length <= MAX_ARTWORK_DATA_URL_CHARS) return original;
  }
  return rasterizeAndCompress(img, MAX_ARTWORK_LONGEST_SIDE);
}

export function prepareArtworkFile(file: File): Promise<PreparedArtwork> {
  return readArtwork(file, async (img, artwork, isSvg) => ({
    ...artwork, dataUrl: await inlineArtwork(file, img, isSvg),
  }));
}

async function encodeArtwork(img: HTMLImageElement, isSvg: boolean, isPhoto: boolean): Promise<Blob> {
  const maxSide = isSvg ? 8000 : 16000;
  const { naturalWidth: width, naturalHeight: height } = img;
  let ratio = Math.min(maxSide / Math.max(width, height), Math.sqrt(MAX_ARTWORK_ASSET_PIXELS / (width * height)), isSvg ? Infinity : 1);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare full-resolution artwork.');
  const mime = isSvg ? 'image/png' : isPhoto ? 'image/jpeg' : 'image/webp';
  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      canvas.width = Math.max(1, Math.floor(width * ratio));
      canvas.height = Math.max(1, Math.floor(height * ratio));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.92));
      if (blob && blob.size <= MAX_ARTWORK_ASSET_BYTES) return blob;
      ratio *= 0.75;
    }
    throw new Error(`Could not fit the artwork within the ${MAX_ARTWORK_ASSET_BYTES / 2 ** 20} MB upload limit.`);
  } finally { canvas.width = canvas.height = 1; }
}

function artworkPreview(img: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare the artwork preview.');
  const { naturalWidth: width, naturalHeight: height } = img;
  let ratio = Math.min(1, 1024 / Math.max(width, height));
  while (true) {
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const preview = canvas.toDataURL('image/webp', 0.85);
    if (preview.length <= MAX_ARTWORK_PREVIEW_CHARS && preview !== 'data:,') return preview;
    if (canvas.width === 1 && canvas.height === 1) throw new Error('Could not encode the artwork preview.');
    ratio *= 0.75;
  }
}

interface PlacedArtwork extends PreparedArtwork {
  assetId?: string;
  notice?: string;
}

export function uploadPieceArtwork(file: File, onUpload: () => void): Promise<PlacedArtwork> {
  return readArtwork(file, async (img, artwork, isSvg) => {
    const isGif = !isSvg && (file.type === 'image/gif' || /\.gif$/i.test(file.name));
    if (isGif) {
      return { ...artwork, dataUrl: await inlineArtwork(file, img, false), notice: 'GIF artwork is preview resolution only.' };
    }
    try {
      const sizeLimited = file.size > MAX_ARTWORK_ASSET_BYTES;
      const pixelLimited = img.naturalWidth * img.naturalHeight > MAX_ARTWORK_ASSET_PIXELS;
      const isPhoto = /^image\/(jpeg|jpg)$/i.test(file.type) || /\.jpe?g$/i.test(file.name);
      const original = isSvg || sizeLimited || pixelLimited ? await encodeArtwork(img, isSvg, isPhoto) : file;
      const dataUrl = artworkPreview(img);
      onUpload();
      const { id } = await workspaceRequest<{ id: string }>('/assets', 'POST', original);
      if (typeof id !== 'string' || !ARTWORK_ASSET_ID.test(id)) throw new Error('The server did not confirm the artwork upload.');
      const limit = sizeLimited ? `${MAX_ARTWORK_ASSET_BYTES / 2 ** 20} MB` : '64 megapixels';
      const notice = sizeLimited || pixelLimited ? `Artwork was re-encoded to fit the ${limit} upload limit.` : undefined;
      return { ...artwork, dataUrl, assetId: id, notice };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Could not upload the original image.';
      return { ...artwork, dataUrl: await inlineArtwork(file, img, isSvg), notice: `Placed at preview resolution only. ${reason}` };
    }
  });
}

export function fitArtworkToPiece(
  piece: PatternPiece,
  naturalWidth: number,
  naturalHeight: number,
  dropLocal?: { x: number; y: number }
): { x: number; y: number; width: number; height: number } {
  const bounds = getPatternBounds(piece);
  const aspect = Math.max(0.05, Math.min(20, naturalWidth / Math.max(1, naturalHeight)));
  const targetW = Math.max(24, bounds.width * 0.85);
  const targetH = Math.max(24, bounds.height * 0.85);
  let width = targetW;
  let height = width / aspect;
  if (height > targetH) {
    height = targetH;
    width = height * aspect;
  }
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return {
    x: dropLocal ? dropLocal.x : cx,
    y: dropLocal ? dropLocal.y : cy,
    width: Math.round(width * 10) / 10,
    height: Math.round(height * 10) / 10,
  };
}

export function getGraphicDimensions(g: GraphicLayer): { width: number; height: number } {
  const w = (g.width ?? 180) * g.scale;
  const h = (g.height ?? 180) * g.scale;
  return { width: w, height: h };
}

export function isPointInPieceGraphic(piece: PatternPiece, graphic: GraphicLayer, world: { x: number; y: number }): boolean {
  const pieceLocal = localPoint(world, piece.position, piece.rotation);
  const gLocal = localPoint(pieceLocal, { x: graphic.x, y: graphic.y }, graphic.rotation);
  const { width, height } = getGraphicDimensions(graphic);
  return Math.abs(gLocal.x) <= width / 2 && Math.abs(gLocal.y) <= height / 2;
}

export function findPieceGraphicHandle(
  piece: PatternPiece,
  graphic: GraphicLayer,
  world: { x: number; y: number },
  viewScale: number
): 'nw' | 'ne' | 'se' | 'sw' | 'rot' | null {
  const pieceLocal = localPoint(world, piece.position, piece.rotation);
  const gLocal = localPoint(pieceLocal, { x: graphic.x, y: graphic.y }, graphic.rotation);
  const { width, height } = getGraphicDimensions(graphic);
  const hw = width / 2;
  const hh = height / 2;
  const radius = 14 / viewScale;
  const handles: { id: 'nw' | 'ne' | 'se' | 'sw' | 'rot'; x: number; y: number }[] = [
    { id: 'rot', x: 0, y: -hh - 28 / viewScale },
    { id: 'nw', x: -hw, y: -hh },
    { id: 'ne', x: hw, y: -hh },
    { id: 'se', x: hw, y: hh },
    { id: 'sw', x: -hw, y: hh },
  ];
  for (const h of handles) {
    if (Math.hypot(gLocal.x - h.x, gLocal.y - h.y) <= radius) return h.id;
  }
  return null;
}

export function isDarkHex(hex?: string): boolean {
  if (!hex || !/^#[\da-f]{6}$/i.test(hex)) return false;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 145;
}

export const PIECE_BASE_COLOR_SWATCHES = [
  { name: 'Terracotta', hex: '#B1472A' },
  { name: 'Forest Green', hex: '#2E6F40' },
  { name: 'Jet Black', hex: '#111111' },
  { name: 'Off-White', hex: '#F4F1EA' },
  { name: 'Deep Navy', hex: '#1E3A5F' },
  { name: 'Sand', hex: '#C2A68C' },
  { name: 'Burgundy', hex: '#6B2235' },
  { name: 'Sage', hex: '#7A9175' },
];
