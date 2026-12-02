import type { EdgeCurvature, GraphicLayer, PatternPiece, Point2D } from '../types/cad';
import { getPatternBounds, PATTERN_UNITS_PER_CM } from './patternGeometry';
import { getFoldBoundary } from './foldGeometry';
import { resolveGraphicAssetDataUrls } from './artworkAssets';

export interface PrintLayoutOptions {
  fabricWidthCm?: number;
  gapCm?: number;
}

export interface PrintPlacement {
  id: string;
  sourcePieceId: string;
  name: string;
  copyIndex: number;
  mirrored: boolean;
  unfolded: boolean;
  rotated90: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  piece: PatternPiece;
}

export interface PrintLayoutResult {
  fabricWidthCm: number;
  gapCm: number;
  totalLengthCm: number;
  sheetWidthUnits: number;
  sheetHeightUnits: number;
  totalCopies: number;
  utilizationPct: number;
  placements: PrintPlacement[];
  warnings: string[];
}

export interface PngExportSize {
  widthPx: number;
  heightPx: number;
  effectiveDpi: number;
  exactDpi: number;
  requestedDpi: number;
  capped: boolean;
  capReason?: string;
  requestedWidthPx: number;
  requestedHeightPx: number;
  stripHeightPx: number;
  stripCount: number;
}

export const MAX_PNG_WIDTH = 16384;
export const MAX_STRIP_PIXELS = 8_000_000;

export function computePngExportSize(widthCm: number, heightCm: number, requestedDpi = 150): PngExportSize {
  const safeW = Math.max(0.1, widthCm);
  const safeH = Math.max(0.1, heightCm);
  const dpi = Math.max(36, Math.min(600, requestedDpi));
  const requestedWidthPx = Math.max(1, Math.round((safeW / 2.54) * dpi));
  const requestedHeightPx = Math.max(1, Math.round((safeH / 2.54) * dpi));

  let widthPx = requestedWidthPx;
  let heightPx = requestedHeightPx;
  let exactDpi = dpi;
  let effectiveDpi = dpi;
  let capped = false;
  let capReason: string | undefined;

  if (requestedWidthPx > MAX_PNG_WIDTH) {
    const scale = MAX_PNG_WIDTH / requestedWidthPx;
    widthPx = MAX_PNG_WIDTH;
    heightPx = Math.max(1, Math.round(requestedHeightPx * scale));
    exactDpi = (widthPx * 2.54) / safeW;
    effectiveDpi = Math.max(1, Math.round(exactDpi));
    capped = true;
    capReason = `Sheet width at ${dpi} DPI (${requestedWidthPx} px) exceeds the ${MAX_PNG_WIDTH} px browser canvas limit. Lowered to ${widthPx} × ${heightPx} px (${effectiveDpi} DPI).`;
  }

  const stripHeightPx = Math.max(
    1,
    Math.min(heightPx, MAX_PNG_WIDTH, Math.floor(MAX_STRIP_PIXELS / Math.max(1, widthPx)))
  );
  const stripCount = Math.ceil(heightPx / stripHeightPx);

  return {
    widthPx,
    heightPx,
    effectiveDpi,
    exactDpi,
    requestedDpi: dpi,
    capped,
    capReason,
    requestedWidthPx,
    requestedHeightPx,
    stripHeightPx,
    stripCount,
  };
}

function reflectAcrossLine(p: { x: number; y: number }, start: { x: number; y: number }, ux: number, uy: number) {
  const rx = p.x - start.x;
  const ry = p.y - start.y;
  const proj = rx * ux + ry * uy;
  const cx = start.x + proj * ux;
  const cy = start.y + proj * uy;
  return { x: 2 * cx - p.x, y: 2 * cy - p.y };
}

export function unfoldPieceForPrint(piece: PatternPiece): { piece: PatternPiece; unfolded: boolean } {
  if (!piece.cutting?.onFold || !piece.cutting.foldEdges?.length) return { piece, unfolded: false };
  const fold = getFoldBoundary(piece);
  if (!fold.line || fold.error) return { piece, unfolded: false };

  const foldEdges = piece.cutting.foldEdges;
  const n = piece.points.length;
  const startIdx = foldEdges[0];
  const endIdx = (foldEdges[foldEdges.length - 1] + 1) % n;
  const { start, end } = fold.line;
  const len = Math.hypot(end.x - start.x, end.y - start.y);
  if (len < 1e-6) return { piece, unfolded: false };
  const ux = (end.x - start.x) / len;
  const uy = (end.y - start.y) / len;
  const theta = Math.atan2(uy, ux);

  const nonFoldEdges: number[] = [];
  let idx = endIdx;
  while (idx !== startIdx) {
    nonFoldEdges.push(idx);
    idx = (idx + 1) % n;
    if (nonFoldEdges.length > n) return { piece, unfolded: false };
  }
  if (nonFoldEdges.length < 2) return { piece, unfolded: false };

  const newPoints: Point2D[] = [];
  const newCurvatures: Record<number, EdgeCurvature> = {};

  for (let i = 0; i < nonFoldEdges.length; i++) {
    const edgeIdx = nonFoldEdges[i];
    const p = piece.points[edgeIdx];
    newPoints.push({ id: `u-a-${i}`, x: p.x, y: p.y });
    const curve = piece.edgeCurvatures?.[edgeIdx];
    if (curve) newCurvatures[i] = { cpx: curve.cpx, cpy: curve.cpy };
  }

  const pStart = piece.points[startIdx];
  newPoints.push({ id: 'u-fold-start', x: pStart.x, y: pStart.y });

  const m = nonFoldEdges.length;
  for (let i = m - 1; i >= 0; i--) {
    const edgeIdx = nonFoldEdges[i];
    const a = piece.points[edgeIdx];
    const b = piece.points[(edgeIdx + 1) % n];
    const outEdgeIndex = m + (m - 1 - i);
    const refB = reflectAcrossLine(b, start, ux, uy);
    const refA = reflectAcrossLine(a, start, ux, uy);
    if (i > 0) {
      newPoints.push({ id: `u-b-${i}`, x: refA.x, y: refA.y });
    }
    const curve = piece.edgeCurvatures?.[edgeIdx];
    if (curve) {
      const cp = { x: (a.x + b.x) / 2 + curve.cpx, y: (a.y + b.y) / 2 + curve.cpy };
      const refCp = reflectAcrossLine(cp, start, ux, uy);
      newCurvatures[outEdgeIndex] = {
        cpx: refCp.x - (refB.x + refA.x) / 2,
        cpy: refCp.y - (refB.y + refA.y) / 2,
      };
    }
  }

  const graphics: GraphicLayer[] | undefined = piece.graphics?.length
    ? [
        ...piece.graphics.map((g) => ({ ...g })),
        ...piece.graphics.map((g, i) => {
          const pos = reflectAcrossLine({ x: g.x, y: g.y }, start, ux, uy);
          return {
            ...g,
            id: `${g.id}-unfold-${i}`,
            x: pos.x,
            y: pos.y,
            rotation: 2 * theta - g.rotation + Math.PI,
            flipX: !g.flipX,
          };
        }),
      ]
    : undefined;

  return {
    unfolded: true,
    piece: {
      ...piece,
      points: newPoints,
      edgeCurvatures: Object.keys(newCurvatures).length ? newCurvatures : undefined,
      graphics,
      cutting: { ...piece.cutting, onFold: false, foldEdges: undefined },
    },
  };
}

function mirrorPieceGeometry(piece: PatternPiece): PatternPiece {
  const bounds = getPatternBounds(piece);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const flip = (x: number) => 2 * cx - x;
  return {
    ...piece,
    points: piece.points.map((pt) => ({ ...pt, x: flip(pt.x) })),
    edgeCurvatures: piece.edgeCurvatures
      ? Object.fromEntries(
          Object.entries(piece.edgeCurvatures).map(([k, c]) => [k, { cpx: -c.cpx, cpy: c.cpy }])
        )
      : undefined,
    graphics: piece.graphics?.map((g) => ({
      ...g,
      x: flip(g.x),
      rotation: -g.rotation,
      flipX: !g.flipX,
    })),
  };
}

function rotatePiece90Geometry(piece: PatternPiece): PatternPiece {
  const rot = (x: number, y: number) => ({ x: -y, y: x });
  return {
    ...piece,
    points: piece.points.map((pt) => {
      const r = rot(pt.x, pt.y);
      return { ...pt, x: r.x, y: r.y };
    }),
    edgeCurvatures: piece.edgeCurvatures
      ? Object.fromEntries(
          Object.entries(piece.edgeCurvatures).map(([k, c]) => {
            const r = rot(c.cpx, c.cpy);
            return [k, { cpx: r.x, cpy: r.y }];
          })
        )
      : undefined,
    graphics: piece.graphics?.map((g) => {
      const r = rot(g.x, g.y);
      return { ...g, x: r.x, y: r.y, rotation: g.rotation + Math.PI / 2 };
    }),
  };
}

function normalizePieceOrigin(piece: PatternPiece): { piece: PatternPiece; width: number; height: number } {
  const bounds = getPatternBounds({ ...piece, rotation: 0, position: { x: 0, y: 0 } });
  const dx = -bounds.minX;
  const dy = -bounds.minY;
  return {
    width: bounds.width,
    height: bounds.height,
    piece: {
      ...piece,
      position: { x: 0, y: 0 },
      rotation: 0,
      points: piece.points.map((pt) => ({ ...pt, x: pt.x + dx, y: pt.y + dy })),
      graphics: piece.graphics?.map((g) => ({ ...g, x: g.x + dx, y: g.y + dy })),
    },
  };
}

interface Shelf {
  y: number;
  height: number;
  usedWidth: number;
}

export function buildPrintLayout(pieces: PatternPiece[], options: PrintLayoutOptions = {}): PrintLayoutResult {
  const fabricWidthCm = Math.max(20, Math.min(500, options.fabricWidthCm ?? 150));
  const gapCm = Math.max(0, Math.min(20, options.gapCm ?? 1));
  const sheetWidthUnits = fabricWidthCm * PATTERN_UNITS_PER_CM;
  const gapUnits = gapCm * PATTERN_UNITS_PER_CM;

  const visible = pieces.filter((piece) => piece.visible !== false && piece.points.length >= 3);
  const warnings: string[] = [];

  interface CopyItem {
    id: string;
    sourcePieceId: string;
    name: string;
    copyIndex: number;
    mirrored: boolean;
    unfolded: boolean;
    piece0: PatternPiece;
    w0: number;
    h0: number;
    piece90: PatternPiece;
    w90: number;
    h90: number;
  }

  const copies: CopyItem[] = [];
  for (const raw of visible) {
    const { piece: basePiece, unfolded } = unfoldPieceForPrint(raw);
    const quantity = Math.max(1, Math.round(raw.cutting?.quantity ?? 1));
    const mirrorHalf = quantity % 2 === 0;
    for (let i = 0; i < quantity; i++) {
      const mirrored = mirrorHalf && i >= quantity / 2;
      const oriented = mirrored ? mirrorPieceGeometry(basePiece) : basePiece;
      const norm0 = normalizePieceOrigin(oriented);
      const norm90 = normalizePieceOrigin(rotatePiece90Geometry(oriented));
      copies.push({
        id: `${raw.id}-copy-${i}`,
        sourcePieceId: raw.id,
        name: raw.name,
        copyIndex: i,
        mirrored,
        unfolded,
        piece0: norm0.piece,
        w0: norm0.width,
        h0: norm0.height,
        piece90: norm90.piece,
        w90: norm90.width,
        h90: norm90.height,
      });
    }
  }

  // Sort largest-first for compact shelf packing
  copies.sort((a, b) => Math.max(b.w0, b.h0) - Math.max(a.w0, a.h0) || (b.w0 * b.h0) - (a.w0 * a.h0));

  const shelves: Shelf[] = [];
  const placements: PrintPlacement[] = [];

  for (const item of copies) {
    const candidates: { rotated90: boolean; w: number; h: number; piece: PatternPiece }[] = [
      { rotated90: false, w: item.w0, h: item.h0, piece: item.piece0 },
      { rotated90: true, w: item.w90, h: item.h90, piece: item.piece90 },
    ];

    let bestShelfIdx = -1;
    let bestCand = candidates[0];
    let bestScore = Infinity;

    for (const cand of candidates) {
      if (cand.w > sheetWidthUnits + 1e-6) continue;
      for (let sIdx = 0; sIdx < shelves.length; sIdx++) {
        const shelf = shelves[sIdx];
        const nextX = shelf.usedWidth > 0 ? shelf.usedWidth + gapUnits : 0;
        if (nextX + cand.w <= sheetWidthUnits + 1e-6 && cand.h <= shelf.height + 1e-6) {
          const heightWaste = shelf.height - cand.h;
          const score = heightWaste * 1000 + shelf.y;
          if (score < bestScore) {
            bestScore = score;
            bestShelfIdx = sIdx;
            bestCand = cand;
          }
        }
      }
    }

    if (bestShelfIdx !== -1) {
      const shelf = shelves[bestShelfIdx];
      const x = shelf.usedWidth > 0 ? shelf.usedWidth + gapUnits : 0;
      shelf.usedWidth = x + bestCand.w;
      placements.push({
        id: item.id,
        sourcePieceId: item.sourcePieceId,
        name: item.name,
        copyIndex: item.copyIndex,
        mirrored: item.mirrored,
        unfolded: item.unfolded,
        rotated90: bestCand.rotated90,
        x,
        y: shelf.y,
        width: bestCand.w,
        height: bestCand.h,
        piece: bestCand.piece,
      });
    } else {
      // Open a new shelf choosing the orientation that fits fabric width and minimizes shelf height
      const fitting = candidates.filter((c) => c.w <= sheetWidthUnits + 1e-6);
      let chosen: typeof candidates[0];
      if (fitting.length > 0) {
        chosen = fitting.reduce((a, b) => (a.h <= b.h ? a : b));
      } else {
        chosen = candidates.reduce((a, b) => (a.w <= b.w ? a : b));
        warnings.push(`${item.name} (${(chosen.w / PATTERN_UNITS_PER_CM).toFixed(1)} cm) exceeds the ${fabricWidthCm} cm fabric width.`);
      }
      const lastShelf = shelves[shelves.length - 1];
      const y = lastShelf ? lastShelf.y + lastShelf.height + gapUnits : 0;
      shelves.push({ y, height: chosen.h, usedWidth: chosen.w });
      placements.push({
        id: item.id,
        sourcePieceId: item.sourcePieceId,
        name: item.name,
        copyIndex: item.copyIndex,
        mirrored: item.mirrored,
        unfolded: item.unfolded,
        rotated90: chosen.rotated90,
        x: 0,
        y,
        width: chosen.w,
        height: chosen.h,
        piece: chosen.piece,
      });
    }
  }

  const sheetHeightUnits = shelves.length
    ? shelves[shelves.length - 1].y + shelves[shelves.length - 1].height
    : 0;
  const totalLengthCm = Number((sheetHeightUnits / PATTERN_UNITS_PER_CM).toFixed(1));
  const usedArea = placements.reduce((sum, p) => sum + p.width * p.height, 0);
  const sheetArea = Math.max(1, sheetWidthUnits * sheetHeightUnits);
  const utilizationPct = sheetHeightUnits > 0 ? Math.min(100, Math.round((usedArea / sheetArea) * 100)) : 0;

  return {
    fabricWidthCm,
    gapCm,
    totalLengthCm,
    sheetWidthUnits,
    sheetHeightUnits,
    totalCopies: placements.length,
    utilizationPct,
    placements,
    warnings: [...new Set(warnings)],
  };
}

export function buildPiecePathD(piece: PatternPiece): string {
  if (!piece.points.length) return '';
  let d = `M ${piece.points[0].x} ${piece.points[0].y}`;
  for (let i = 0; i < piece.points.length; i++) {
    const a = piece.points[i];
    const b = piece.points[(i + 1) % piece.points.length];
    const curve = piece.edgeCurvatures?.[i];
    if (curve) {
      d += ` Q ${(a.x + b.x) / 2 + curve.cpx} ${(a.y + b.y) / 2 + curve.cpy} ${b.x} ${b.y}`;
    } else {
      d += ` L ${b.x} ${b.y}`;
    }
  }
  return `${d} Z`;
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]!
  );
}

export interface ExportPrintSheetSvgOptions {
  includeCutLines?: boolean;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onFallback?: (previewResolutionNames: string[]) => void;
}

export async function exportPrintSheetToSvg(
  layout: PrintLayoutResult,
  options: ExportPrintSheetSvgOptions = {}
): Promise<string> {
  const includeCutLines = options.includeCutLines !== false;
  const w = Math.max(1, layout.sheetWidthUnits);
  const h = Math.max(1, layout.sheetHeightUnits);
  const widthMm = ((w / PATTERN_UNITS_PER_CM) * 10).toFixed(3);
  const heightMm = ((h / PATTERN_UNITS_PER_CM) * 10).toFixed(3);

  const allGraphics: GraphicLayer[] = [];
  for (const pl of layout.placements) {
    if (pl.piece.graphics?.length) allGraphics.push(...pl.piece.graphics);
  }
  const resolved = await resolveGraphicAssetDataUrls(allGraphics, {
    fetchImpl: options.fetchImpl,
    signal: options.signal,
  });
  options.onFallback?.(resolved.previewResolutionNames);

  const items = layout.placements.map((pl, index) => {
    const d = buildPiecePathD(pl.piece);
    const clipId = `print-clip-${index}`;
    const baseFill = pl.piece.fillColor || '#ffffff';
    const graphics = pl.piece.graphics || [];
    const graphicsMarkup = graphics.map((g) => {
      const deg = (g.rotation * 180) / Math.PI;
      const flip = g.flipX ? ' scale(-1 1)' : '';
      if (g.type === 'image') {
        const gw = (g.width ?? 180) * g.scale;
        const gh = (g.height ?? 180) * g.scale;
        const href = (g.assetId && resolved.dataUrlsByAssetId.get(g.assetId)) || g.content;
        return `<image href="${escapeXml(href)}" x="${-gw / 2}" y="${-gh / 2}" width="${gw}" height="${gh}" preserveAspectRatio="none" transform="translate(${g.x} ${g.y}) rotate(${deg})${flip}" opacity="${g.opacity}" />`;
      }
      return `<text x="0" y="0" transform="translate(${g.x} ${g.y}) rotate(${deg})${flip}" font-size="${(g.fontSize || 12) * g.scale}" fill="${escapeXml(g.color)}" text-anchor="middle" dominant-baseline="central" opacity="${g.opacity}">${escapeXml(g.content)}</text>`;
    }).join('\n      ');

    const clippedGroup = graphics.length
      ? `<defs><clipPath id="${clipId}"><path d="${d}" /></clipPath></defs>\n    <g clip-path="url(#${clipId})">\n      ${graphicsMarkup}\n    </g>`
      : '';

    const cutLine = includeCutLines
      ? `<path data-cut-line="true" d="${d}" fill="none" stroke="#1e293b" stroke-width="0.4" stroke-linejoin="round" />`
      : '';

    return `  <g id="${escapeXml(pl.id)}" data-piece="${escapeXml(pl.name)}" data-mirrored="${pl.mirrored}" data-unfolded="${pl.unfolded}" transform="translate(${pl.x} ${pl.y})">
    <path data-base-fill="true" d="${d}" fill="${escapeXml(baseFill)}" stroke="none" />
    ${clippedGroup}
    ${cutLine}
  </g>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${widthMm}mm" height="${heightMm}mm">
  <title>OpenCLO sublimation print layout (${layout.fabricWidthCm} cm × ${layout.totalLengthCm} cm)</title>
  <rect data-export-background="true" x="0" y="0" width="${w}" height="${h}" fill="#ffffff" />
${items}
</svg>`;
}
