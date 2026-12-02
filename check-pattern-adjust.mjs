import assert from 'node:assert/strict';
import { createCheckServer } from './check-vite.mjs';

const server = await createCheckServer();
try {
  const { adjustPattern } = await server.ssrLoadModule('/src/utils/patternAdjust.ts');
  const { getPatternBounds } = await server.ssrLoadModule('/src/utils/patternGeometry.ts');
  const { useCloStore } = await server.ssrLoadModule('/src/store/useCloStore.ts');
  const points = (coords) => coords.map(([x, y], i) => ({ id: String(i), x, y }));
  const piece = { id: 'adjust-piece', name: 'Bodice', position: { x: 0, y: 0 }, rotation: 0,
    points: points([[0, 0], [180, 0], [180, 240], [0, 240]]),
    edgeCurvatures: { 1: { cpx: 20, cpy: 0 } },
    placement: { origin3D: [0, .4, .1], rotation3D: [0, 0, 0] },
    internalLines: [{ id: 'dart', type: 'dart', points: points([[80, 60], [90, 180], [100, 60]]) }],
    cutting: { quantity: 1, onFold: true, foldEdges: [3], grainlineAngle: 0, seamAllowanceMm: 12,
      notches: [{ edgeIndex: 1, param: .75, count: 2 }] } };
  const other = { ...piece, id: 'other', locked: true };
  const seams = [{ id: 'side-seam', edgeA: { pieceId: piece.id, edgeIndex: 1 },
    edgeB: { pieceId: other.id, edgeIndex: 1 }, strength: 1, reversed: true, pairing: 'directed' },
  { id: 'dart-seam', edgeA: { pieceId: piece.id, edgeIndex: 0, internalLineId: 'dart' },
    edgeB: { pieceId: piece.id, edgeIndex: 1, internalLineId: 'dart' }, strength: 1, reversed: true, pairing: 'directed' }];
  const options = { pieceId: piece.id, axis: 'y', lineCm: 20, amountCm: 7, all: true };
  const result = adjustPattern([piece, other], seams, options);
  const [next] = result.pieces;
  assert.equal(result.count, 1);
  assert.equal(result.pieces[1], other);
  assert.equal(getPatternBounds(next).height - getPatternBounds(piece).height, 42);
  assert.equal(next.points.length, 8);
  assert.equal(next.points.find((p) => p.id === '2').y, 282);
  assert.equal(next.points.find((p) => p.id === '1').y, 0);
  assert.equal(Object.keys(next.edgeCurvatures).length, 3);
  assert.deepEqual(next.cutting.foldEdges, [5, 6, 7]);
  assert.equal(next.cutting.notches[0].edgeIndex, 3);
  assert.equal(next.cutting.notches[0].param, .5);
  assert.equal(next.cutting.seamAllowanceMm, 12);
  assert.equal(next.internalLines[0].points.find((p) => p.id === '1').y, 222);
  assert.equal(result.seams.length, 6, 'outline and internal-line seams retain both parameter ranges across splits');
  assert.deepEqual(result.seams.slice(0, 3).map((seam) => seam.reversed), [true, true, true]);
  assert.ok(Math.abs(result.seams[0].edgeB.paramStart - .525) < 1e-8);
  assert.equal(result.seams[0].edgeB.paramEnd, 1);

  const second = { ...piece, id: 'second', position: { x: 300, y: 20 } };
  const far = { ...piece, id: 'far', position: { x: 0, y: 400 } };
  const shortened = adjustPattern([piece, second, far], [], { ...options, amountCm: -7 });
  assert.equal(shortened.count, 2);
  assert.equal(shortened.pieces[2], far);
  assert.equal(getPatternBounds(shortened.pieces[1], true).height, 198);
  const rotated = { ...piece, cutting: undefined, rotation: Math.PI / 2 };
  const widened = adjustPattern([rotated], [], { ...options, axis: 'x', amountCm: 4 });
  assert.ok(Math.abs(getPatternBounds(widened.pieces[0], true).width - getPatternBounds(rotated, true).width - 24) < 1e-8);
  assert.throws(() => adjustPattern([piece], [], { ...options, amountCm: -20 }), /more room/);
  assert.throws(() => adjustPattern([piece], [], { ...options, lineCm: 41 }), /inside/);
  const legacy = { ...piece, cutting: { ...piece.cutting, foldEdges: undefined } };
  assert.equal(adjustPattern([legacy], [], options).pieces[0].cutting.onFold, true);

  useCloStore.setState({ pieces: [piece, other], seams, undoStack: [], redoStack: [], pendingSeamEdge: seams[0].edgeA });
  const iteration = useCloStore.getState().simulationIteration;
  assert.equal(useCloStore.getState().adjustPatternSize(options), 1);
  assert.equal(useCloStore.getState().simulationIteration, iteration + 1);
  assert.equal(useCloStore.getState().pendingSeamEdge, null);
  useCloStore.getState().undo();
  assert.deepEqual(useCloStore.getState().pieces, [piece, other]);
  assert.deepEqual(useCloStore.getState().seams, seams);
  console.log('Pattern adjustment checks passed: signed length/width, rotated pieces, curves, sewing, darts, notches, fold, and undo.');
} finally { await server.close(); }
