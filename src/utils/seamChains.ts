import type { PatternPiece, SeamConnection, SeamEdge, StitchType } from '../types/cad';
import { getPatternEdgeLength, PATTERN_UNITS_PER_CM } from './patternGeometry';

export interface BoundarySelection {
  pieceId: string;
  startEdge: number;
  endEdge: number;
  direction: 'forward' | 'backward';
  startParam?: number;
  endParam?: number;
}

export interface ChainSegment {
  edge: SeamEdge;
  lengthCm: number;
  parameterAt: (fraction: number) => number;
}

type SeamSettings = Pick<SeamConnection, 'stitchType' | 'strength' | 'threadColor' | 'seamAllowanceMm' | 'reversed' | 'pairing'>;
const EPSILON = 1e-12;
const MAX_SEAMS = 2048;

// Each chain is traversed once; normalized boundary endpoints split the opposing edge.
export function matchSeamChains(idPrefix: string, chainA: ChainSegment[], chainB: ChainSegment[], settings: SeamSettings): SeamConnection[] {
  const totalA = chainA.reduce((total, segment) => total + segment.lengthCm, 0);
  const totalB = chainB.reduce((total, segment) => total + segment.lengthCm, 0);
  if (!chainA.length || !chainB.length || !Number.isFinite(totalA) || !Number.isFinite(totalB) || totalA <= 0 || totalB <= 0
    || [...chainA, ...chainB].some((segment) => !Number.isFinite(segment.lengthCm) || segment.lengthCm <= 0)) {
    throw new Error('Choose boundaries with a nonzero length.');
  }
  let indexA = 0, indexB = 0, startA = 0, startB = 0, position = 0, mark = 0;
  let endA = chainA[0].lengthCm / totalA, endB = chainB[0].lengthCm / totalB;
  const seams: SeamConnection[] = [];
  const slice = (segment: ChainSegment, start: number, end: number, from: number, to: number): SeamEdge => ({
    ...segment.edge, paramStart: segment.parameterAt(Math.max(0, Math.min(1, (from - start) / (end - start)))),
    paramEnd: segment.parameterAt(Math.max(0, Math.min(1, (to - start) / (end - start)))),
  });
  while (indexA < chainA.length && indexB < chainB.length) {
    const next = Math.min(endA, endB, 1);
    if (next - position >= 1e-6) {
      seams.push({ id: `${idPrefix}-${mark}`, edgeA: slice(chainA[indexA], startA, endA, position, next),
        edgeB: slice(chainB[indexB], startB, endB, position, next), ...settings });
      if (seams.length > MAX_SEAMS) throw new Error('A design can contain up to 2048 sewing connections.');
    }
    position = next; mark++;
    if (endA <= next + EPSILON) {
      startA = endA; indexA++;
      endA = indexA === chainA.length - 1 ? 1 : startA + (chainA[indexA]?.lengthCm || 0) / totalA;
    }
    if (endB <= next + EPSILON) {
      startB = endB; indexB++;
      endB = indexB === chainB.length - 1 ? 1 : startB + (chainB[indexB]?.lengthCm || 0) / totalB;
    }
  }
  return seams;
}

function curveSegment(piece: PatternPiece, edgeIndex: number, from: number, to: number, budget: { samples: number }, lengthTolerance: number): ChainSegment {
  const edge: SeamEdge = { pieceId: piece.id, edgeIndex, paramStart: from, paramEnd: to };
  const curvature = piece.edgeCurvatures?.[edgeIndex];
  if (!curvature) return { edge, lengthCm: getPatternEdgeLength(piece, edgeIndex, from, to), parameterAt: (u) => from + (to - from) * u };
  const first = piece.points[edgeIndex], last = piece.points[(edgeIndex + 1) % piece.points.length];
  const control = { x: (first.x + last.x) / 2 + curvature.cpx, y: (first.y + last.y) / 2 + curvature.cpy };
  const point = (t: number) => ({ x: (1 - t) ** 2 * first.x + 2 * (1 - t) * t * control.x + t * t * last.x,
    y: (1 - t) ** 2 * first.y + 2 * (1 - t) * t * control.y + t * t * last.y });
  const a = point(from), b = point(to), span = to - from;
  const c = { x: a.x + span * ((1 - from) * (control.x - first.x) + from * (last.x - control.x)),
    y: a.y + span * ((1 - from) * (control.y - first.y) + from * (last.y - control.y)) };
  const table = [{ param: from, distance: 0 }];
  let previous = a, length = 0;
  const mid = (p: { x: number; y: number }, q: { x: number; y: number }) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const append = (p0: typeof a, p1: typeof a, p2: typeof a, t0: number, t1: number, lengthError: number, depth: number) => {
    const ac = mid(p0, p1), cb = mid(p1, p2), center = mid(ac, cb), chordCenter = mid(p0, p2);
    const polygonLength = Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const chordLength = Math.hypot(p2.x - p0.x, p2.y - p0.y);
    if (!Number.isFinite(polygonLength)) throw new Error('This boundary contains invalid curve coordinates.');
    if (polygonLength - chordLength > lengthError || Math.hypot(center.x - chordCenter.x, center.y - chordCenter.y) > .12) {
      if (depth >= 18) throw new Error('This curve is too complex to sew accurately. Simplify its outline first.');
      append(p0, ac, center, t0, (t0 + t1) / 2, lengthError / 2, depth + 1);
      append(center, cb, p2, (t0 + t1) / 2, t1, lengthError / 2, depth + 1);
    } else {
      if (++budget.samples > 65536) throw new Error('These curves are too complex to sew accurately. Simplify their outlines first.');
      length += Math.hypot(p2.x - previous.x, p2.y - previous.y);
      table.push({ param: t1, distance: length }); previous = p2;
    }
  };
  append(a, c, b, from, to, lengthTolerance, 0);
  return { edge, lengthCm: length / PATTERN_UNITS_PER_CM, parameterAt: (fraction) => {
    if (fraction <= 0) return from;
    if (fraction >= 1) return to;
    const target = fraction * length;
    let lower = 0, upper = table.length - 1;
    while (lower + 1 < upper) { const at = (lower + upper) >>> 1; if (table[at].distance < target) lower = at; else upper = at; }
    const left = table[lower], right = table[upper];
    return left.param + (right.param - left.param) * (target - left.distance) / (right.distance - left.distance);
  } };
}

export function getBoundaryChain(piece: PatternPiece, selection: BoundarySelection, budget = { samples: 0 }) {
  if (piece.id !== selection.pieceId) throw new Error('Choose a panel that exists in this design.');
  if (piece.locked) throw new Error(`${piece.name} is locked. Unlock it before sewing.`);
  const count = piece.points.length;
  if (count < 3 || count > 512 || ![selection.startEdge, selection.endEdge].every((edge) => Number.isInteger(edge) && edge >= 0 && edge < count)
    || !['forward', 'backward'].includes(selection.direction)) throw new Error('Choose valid start and end edge numbers.');
  const forward = selection.direction === 'forward';
  const from = selection.startParam ?? (forward ? 0 : 1), to = selection.endParam ?? (forward ? 1 : 0);
  if (![from, to].every((param) => Number.isFinite(param) && param >= 0 && param <= 1)) throw new Error('Boundary positions must be between 0% and 100%.');
  if (selection.startEdge === selection.endEdge && (forward ? from >= to : from <= to)) throw new Error('Choose a nonzero boundary length in the selected direction.');
  const segments: ChainSegment[] = [];
  const selectedCount = (forward ? (selection.endEdge - selection.startEdge + count) % count
    : (selection.startEdge - selection.endEdge + count) % count) + 1;
  let edgeIndex = selection.startEdge;
  for (let traversed = 0; traversed < count; traversed++) {
    const segment = curveSegment(piece, edgeIndex, traversed === 0 ? from : forward ? 0 : 1,
      edgeIndex === selection.endEdge ? to : forward ? 1 : 0, budget, .06 / selectedCount);
    if (!Number.isFinite(segment.lengthCm) || segment.lengthCm <= 1e-9) throw new Error('This boundary includes an edge with zero length. Choose a nonzero range.');
    segments.push(segment);
    if (edgeIndex === selection.endEdge) break;
    edgeIndex = (edgeIndex + (forward ? 1 : count - 1)) % count;
  }
  return { segments, lengthCm: segments.reduce((sum, segment) => sum + segment.lengthCm, 0) };
}

export function buildBoundarySeams(pieces: PatternPiece[], selectionA: BoundarySelection, selectionB: BoundarySelection,
  idPrefix: string, settings: Partial<SeamSettings> = {}) {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  const pieceA = byId.get(selectionA.pieceId), pieceB = byId.get(selectionB.pieceId);
  if (!pieceA || !pieceB) throw new Error('Choose both panels from this design.');
  const budget = { samples: 0 };
  const chainA = getBoundaryChain(pieceA, selectionA, budget), chainB = getBoundaryChain(pieceB, selectionB, budget);
  if (pieceA.id === pieceB.id) {
    const ranges = new Map(chainA.segments.map(({ edge }) => [edge.edgeIndex, [Math.min(edge.paramStart!, edge.paramEnd!), Math.max(edge.paramStart!, edge.paramEnd!)]]));
    for (const { edge } of chainB.segments) {
      const range = ranges.get(edge.edgeIndex);
      if (range && Math.min(range[1], Math.max(edge.paramStart!, edge.paramEnd!)) - Math.max(range[0], Math.min(edge.paramStart!, edge.paramEnd!)) > EPSILON) {
        throw new Error('These boundaries overlap on the same panel. Choose separate edges to sew.');
      }
    }
  }
  return { seams: matchSeamChains(idPrefix, chainA.segments, chainB.segments,
    { strength: 1, stitchType: 'single-needle', reversed: false, pairing: 'directed', ...settings }), lengthA: chainA.lengthCm, lengthB: chainB.lengthCm };
}

const edgeScopeKey = (edge: SeamEdge) => JSON.stringify([edge.pieceId, edge.internalLineId || '', edge.edgeIndex]);
const edgeRange = (edge: SeamEdge) => ({ low: Math.min(edge.paramStart ?? 0, edge.paramEnd ?? 1),
  high: Math.max(edge.paramStart ?? 0, edge.paramEnd ?? 1) });
const edgeKey = (edge: SeamEdge) => {
  const { low, high } = edgeRange(edge);
  // Ignore traversal and arc-split floating point noise when identifying the physical range.
  return `${edgeScopeKey(edge)}:${Number(low.toFixed(12))},${Number(high.toFixed(12))}`;
};
export const getSeamKey = (seam: SeamConnection) => {
  const a = edgeKey(seam.edgeA), b = edgeKey(seam.edgeB);
  return a < b ? `${a}|${b}` : `${b}|${a}`;
};

export function upsertSeamBatch(existing: SeamConnection[], incoming: SeamConnection[]): SeamConnection[] {
  const replacements = new Set(incoming.map(getSeamKey));
  const intervals = new Map<string, { previous: ReturnType<typeof edgeRange>[]; next: ReturnType<typeof edgeRange>[] }>();
  const register = (edge: SeamEdge, type: 'previous' | 'next') => {
    const scope = edgeScopeKey(edge);
    let group = intervals.get(scope);
    if (!group) { group = { previous: [], next: [] }; intervals.set(scope, group); }
    group[type].push(edgeRange(edge));
  };
  for (const seam of existing) {
    if (replacements.has(getSeamKey(seam))) continue;
    register(seam.edgeA, 'previous'); register(seam.edgeB, 'previous');
  }
  for (const seam of incoming) { register(seam.edgeA, 'next'); register(seam.edgeB, 'next'); }
  for (const { previous, next } of intervals.values()) {
    if (!previous.length || !next.length) continue;
    previous.sort((a, b) => a.low - b.low); next.sort((a, b) => a.low - b.low);
    let before = 0, after = 0;
    while (before < previous.length && after < next.length) {
      const a = previous[before], b = next[after];
      if (Math.min(a.high, b.high) - Math.max(a.low, b.low) > EPSILON) {
        throw new Error('Part of this boundary is already sewn. Remove the overlapping connection in Edit seams before sewing this range.');
      }
      if (a.high <= b.high) before++; else after++;
    }
  }
  const merged: SeamConnection[] = [];
  const indices = new Map<string, number>();
  for (const seam of existing) {
    const key = getSeamKey(seam);
    if (replacements.has(key) && indices.has(key)) continue;
    indices.set(key, merged.length); merged.push(seam);
  }
  for (const seam of incoming) {
    const key = getSeamKey(seam), index = indices.get(key);
    if (index !== undefined) merged[index] = { ...merged[index], ...seam, id: merged[index].id };
    else { indices.set(key, merged.length); merged.push(seam); }
    if (merged.length > MAX_SEAMS) throw new Error('A design can contain up to 2048 sewing connections. Remove unused seams first.');
  }
  return merged;
}

export interface PresetChainRef {
  pieceId: string;
  points: { x: number; y: number }[];
  edgeIndex: number;
  reverse?: boolean;
  internalLineId?: string;
}

export function sewChain(idPrefix: string, chainA: PresetChainRef[], chainB: PresetChainRef[], stitchType: StitchType = 'overlock', strength = 1): SeamConnection[] {
  const convert = (chain: PresetChainRef[]): ChainSegment[] => chain.map((ref) => {
    const first = ref.points[ref.edgeIndex], last = ref.points[(ref.edgeIndex + 1) % ref.points.length];
    return { edge: { pieceId: ref.pieceId, edgeIndex: ref.edgeIndex, ...(ref.internalLineId ? { internalLineId: ref.internalLineId } : {}) },
      lengthCm: Math.hypot(last.x - first.x, last.y - first.y) / PATTERN_UNITS_PER_CM,
      parameterAt: (u) => ref.reverse ? 1 - u : u };
  });
  return matchSeamChains(idPrefix, convert(chainA), convert(chainB), { stitchType, strength });
}
