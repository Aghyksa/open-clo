import type { PatternPiece } from '../types/cad';

type XY = { x: number; y: number };
export interface FoldBoundary {
  line?: { start: XY; end: XY };
  interiorSide?: number;
  error?: string;
}
const TOLERANCE = .00006;

export function isFoldEdgeChain(edges: number[], count: number): boolean {
  return new Set(edges).size === edges.length && edges.every((edge, i) => Number.isInteger(edge) && edge >= 0 && edge < count
    && (i === 0 || edge === (edges[i - 1] + 1) % count));
}

export function getFoldBoundary(piece: Pick<PatternPiece, 'points' | 'edgeCurvatures' | 'cutting'>): FoldBoundary {
  const edges = piece.cutting?.foldEdges, count = piece.points.length;
  if (!edges?.length) return { error: 'Choose the full straight fold boundary.' };
  if (!isFoldEdgeChain(edges, count)) return { error: 'Choose consecutive fold edges from this panel.' };
  const first = piece.points[edges[0]], last = piece.points[(edges.at(-1)! + 1) % count];
  const dx = last.x - first.x, dy = last.y - first.y, length = Math.hypot(dx, dy);
  if (length < TOLERANCE) return { error: 'The fold boundary needs a nonzero straight length.' };
  const along = (p: XY) => ((p.x - first.x) * dx + (p.y - first.y) * dy) / length;
  const signed = (p: XY) => (dx * (p.y - first.y) - dy * (p.x - first.x)) / length;
  const selected = new Set(edges);
  let min = 0, max = 0;
  for (let i = 0; i < count; i++) {
    const a = piece.points[i], b = piece.points[(i + 1) % count], curve = piece.edgeCurvatures?.[i];
    const c = { x: (a.x + b.x) / 2 + (curve?.cpx ?? 0), y: (a.y + b.y) / 2 + (curve?.cpy ?? 0) };
    const sa = signed(a), sb = signed(b), sc = signed(c);
    if (![sa, sb, sc].every(Number.isFinite)) return { error: 'The fold boundary contains invalid coordinates.' };
    if (selected.has(i)) {
      if (Math.max(Math.abs(sa), Math.abs(sb), Math.abs(sc)) > TOLERANCE || along(b) - along(a) <= TOLERANCE
        || along(c) < along(a) - TOLERANCE || along(c) > along(b) + TOLERANCE) {
        return { error: 'All fold edges must follow one straight line without curves or retracing.' };
      }
    } else if (Math.max(Math.abs(sa), Math.abs(sb), Math.abs(sc)) <= TOLERANCE && Math.hypot(b.x - a.x, b.y - a.y) > TOLERANCE) {
      return { error: 'Choose every edge on the whole straight fold boundary.' };
    }
    min = Math.min(min, sa, sb); max = Math.max(max, sa, sb);
    const denominator = sa - 2 * sc + sb, t = denominator ? (sa - sc) / denominator : -1;
    if (t > 0 && t < 1) {
      const value = (1 - t) ** 2 * sa + 2 * (1 - t) * t * sc + t * t * sb;
      min = Math.min(min, value); max = Math.max(max, value);
    }
  }
  if (min < -TOLERANCE && max > TOLERANCE) return { error: 'The panel crosses the fold line. Choose an outer straight boundary.' };
  if (max - min <= TOLERANCE) return { error: 'The panel has no usable area beside the fold.' };
  return { line: { start: { x: first.x, y: first.y }, end: { x: last.x, y: last.y } }, interiorSide: max > TOLERANCE ? 1 : -1 };
}
