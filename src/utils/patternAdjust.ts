import type { PatternPiece, SeamConnection, SeamEdge, Point2D, EdgeCurvature } from '../types/cad';
import { getFoldBoundary } from './foldGeometry';
import { getPatternBounds, PATTERN_UNITS_PER_CM } from './patternGeometry';
import { normalizePatternPiece } from './projectData';

export interface PatternAdjustment {
  pieceId: string;
  axis: 'x' | 'y';
  lineCm: number;
  amountCm: number;
  all: boolean;
}

type Span = { edgeIndex: number; from: number; to: number };
const EPSILON = 1e-8;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function intersections(a: number, c: number, b: number, line: number) {
  const quadratic = a - 2 * c + b, linear = 2 * (c - a), constant = a - line;
  if (Math.abs(quadratic) < EPSILON) return Math.abs(linear) < EPSILON ? [] : [-constant / linear];
  const discriminant = linear * linear - 4 * quadratic * constant;
  if (discriminant <= 0) return [];
  const root = Math.sqrt(discriminant);
  const stable = -(linear + (linear < 0 ? -root : root)) / 2;
  return [stable / quadratic, constant / stable];
}

export function adjustPattern(pieces: PatternPiece[], seams: SeamConnection[], options: PatternAdjustment) {
  const { axis, pieceId, amountCm, lineCm, all } = options;
  if (!Number.isFinite(amountCm) || !amountCm || !Number.isFinite(lineCm)) {
    throw new Error('Enter a nonzero adjustment and a valid line position.');
  }
  const reference = pieces.find((piece) => piece.id === pieceId);
  if (!reference || reference.locked) throw new Error('Select an unlocked piece.');
  const range = (piece: PatternPiece) => {
    const box = getPatternBounds(piece, true);
    return axis === 'x' ? [box.minX, box.maxX] : [box.minY, box.maxY];
  };
  const [origin, end] = range(reference);
  const line = origin + lineCm * PATTERN_UNITS_PER_CM;
  if (line <= origin + EPSILON || line >= end - EPSILON) throw new Error('Place the line inside the selected piece.');
  const amount = amountCm * PATTERN_UNITS_PER_CM;
  const remaps = new Map<string, Map<string, Span[][]>>();

  const adjusted = pieces.map((piece) => {
    if (piece.id !== pieceId && (!all || piece.locked || piece.visible === false)) return piece;
    const [min, max] = range(piece);
    if (line <= min + EPSILON || line >= max - EPSILON) return piece;
    const space = line - min;
    if (amount < 0 && space + amount <= EPSILON) throw new Error(`${piece.name} needs more room above or left of the adjustment line.`);
    // A monotonic strip ending at the cut line keeps sewn edges continuous during overlap.
    const width = amount > 0 ? Math.min(PATTERN_UNITS_PER_CM, space / 2)
      : Math.min(-2 * amount, (space - amount) / 2);
    const start = line - width, scale = 1 + amount / width;
    const cos = Math.cos(piece.rotation), sin = Math.sin(piece.rotation);
    const vx = axis === 'x' ? cos : sin, vy = axis === 'x' ? -sin : cos;
    const project = (p: { x: number; y: number }) => p.x * vx + p.y * vy + piece.position[axis];
    const deform = <T extends { x: number; y: number }>(point: T, region = project(point)): T => {
      const delta = region >= line ? amount : region <= start ? 0 : (project(point) - start) * (scale - 1);
      return { ...point, x: point.x + delta * vx, y: point.y + delta * vy };
    };
    const mapSegments = (points: Point2D[], curves?: Record<number, EdgeCurvature>, closed = false) => {
      const nextPoints: Point2D[] = [], nextCurves: Record<number, EdgeCurvature> = {}, edges: Span[][] = [];
      for (let i = 0; i < points.length - Number(!closed); i += 1) {
        const a = points[i], b = points[(i + 1) % points.length], curve = curves?.[i];
        const c = { x: (a.x + b.x) / 2 + (curve?.cpx ?? 0), y: (a.y + b.y) / 2 + (curve?.cpy ?? 0) };
        const roots = [start, line].flatMap((cut) => intersections(project(a), project(c), project(b), cut))
          .filter((t) => t > EPSILON && t < 1 - EPSILON).sort((first, second) => first - second);
        const cuts = [0, ...roots.filter((t, index) => !index || t - roots[index - 1] > EPSILON), 1];
        const at = (t: number) => ({
          x: mix(mix(a.x, c.x, t), mix(c.x, b.x, t), t),
          y: mix(mix(a.y, c.y, t), mix(c.y, b.y, t), t),
        });
        const spans: Span[] = [];
        for (let part = 0; part < cuts.length - 1; part += 1) {
          const from = cuts[part], to = cuts[part + 1], edgeIndex = nextPoints.length, split = at(from);
          const p = deform(part === 0 ? a : { ...split, id: crypto.randomUUID() });
          nextPoints.push(p);
          spans.push({ edgeIndex, from, to });
          if (!curve) continue;
          const q = deform(at(to));
          const control = deform({
            x: split.x + (to - from) * mix(c.x - a.x, b.x - c.x, from),
            y: split.y + (to - from) * mix(c.y - a.y, b.y - c.y, from),
          }, project(at((from + to) / 2)));
          nextCurves[edgeIndex] = { cpx: control.x - (p.x + q.x) / 2, cpy: control.y - (p.y + q.y) / 2 };
        }
        edges.push(spans);
      }
      if (!closed) nextPoints.push(deform(points.at(-1)!));
      return { nextPoints, nextCurves, edges };
    };

    const outline = mapSegments(piece.points, piece.edgeCurvatures, true);
    const byLine = new Map<string, Span[][]>([['', outline.edges]]);
    remaps.set(piece.id, byLine);
    const internalLines = piece.internalLines?.map((line) => {
      const mapped = mapSegments(line.points);
      byLine.set(line.id, mapped.edges);
      return { ...line, points: mapped.nextPoints };
    });
    const cutting = piece.cutting && {
      ...piece.cutting,
      foldEdges: piece.cutting.foldEdges?.flatMap((edge) => outline.edges[edge].map((span) => span.edgeIndex)),
      notches: piece.cutting.notches.map((notch) => {
        const spans = outline.edges[notch.edgeIndex];
        const span = spans.find((part) => notch.param < part.to) ?? spans.at(-1)!;
        return { ...notch, edgeIndex: span.edgeIndex, param: (notch.param - span.from) / (span.to - span.from) };
      }),
    };
    const geometry = { ...piece, points: outline.nextPoints, edgeCurvatures: outline.nextCurves, internalLines, cutting,
      graphics: piece.graphics?.map((graphic) => deform(graphic)) };
    normalizePatternPiece(geometry);
    if (cutting?.onFold && !getFoldBoundary(piece).error && getFoldBoundary(geometry).error) {
      throw new Error(`This adjustment would bend the fold edge on ${piece.name}.`);
    }
    return geometry;
  });

  const mappedSeams = seams.flatMap((seam) => {
    const ends = [seam.edgeA, seam.edgeB].map((edge, index) => {
      const reversed = index === 1 && seam.reversed;
      const start = edge.paramStart ?? 0, end = edge.paramEnd ?? 1;
      const spans = remaps.get(edge.pieceId)?.get(edge.internalLineId ?? '')?.[edge.edgeIndex];
      return { edge, start, end, reversed, spans };
    });
    if (ends.every((end) => !end.spans)) return [seam];
    const cuts = [0, 1];
    for (const { spans, start, end, reversed } of ends) {
      for (const span of spans ?? []) {
        const t = (span.to - start) / (end - start);
        if (t > EPSILON && t < 1 - EPSILON) cuts.push(reversed ? 1 - t : t);
      }
    }
    const sorted = cuts.sort((a, b) => a - b).filter((t, index) => !index || t - cuts[index - 1] > EPSILON);
    const remap = ({ edge, start, end, reversed, spans }: typeof ends[number], from: number, to: number): SeamEdge => {
      const a = mix(start, end, reversed ? 1 - to : from), b = mix(start, end, reversed ? 1 - from : to);
      const span = spans?.find((candidate) => (a + b) / 2 < candidate.to) ?? spans?.at(-1);
      if (!span) return { ...edge, paramStart: a, paramEnd: b };
      const param = (t: number) => Math.min(1, Math.max(0, (t - span.from) / (span.to - span.from)));
      return { ...edge, edgeIndex: span.edgeIndex, paramStart: param(a), paramEnd: param(b) };
    };
    return sorted.slice(1).map((to, i) => ({ ...seam, id: i ? crypto.randomUUID() : seam.id,
      edgeA: remap(ends[0], sorted[i], to), edgeB: remap(ends[1], sorted[i], to) }));
  });
  if (mappedSeams.length > 2048) throw new Error('This adjustment would exceed the project sewing limit.');
  return { pieces: adjusted, seams: mappedSeams, count: remaps.size };
}
