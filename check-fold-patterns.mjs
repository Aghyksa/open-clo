import assert from 'node:assert/strict';
import { createCheckServer } from './check-vite.mjs';

const storage = new Map();
globalThis.localStorage = { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) };
const vite = await createCheckServer('silent');
const panel = {
  id: 'half-front', name: 'Half front', position: { x: 0, y: 0 }, rotation: 0,
  placement: { origin3D: [0, .4, .2], rotation3D: [0, 0, 0] },
  points: [[-60,-90],[60,-90],[60,90],[-60,90]].map(([x,y],i) => ({ id: `p${i}`, x, y })),
  cutting: { quantity: 1, onFold: true, foldEdges: [3], grainlineAngle: 0, seamAllowanceMm: 10, notches: [] },
};
try {
  const { getPieceCuttingGeometry } = await vite.ssrLoadModule('/src/utils/cuttingGeometry.ts');
  const { normalizePatternPiece, normalizeProject, createDefaultProject } = await vite.ssrLoadModule('/src/utils/projectData.ts');
  const { splitPatternEdge } = await vite.ssrLoadModule('/src/utils/patternTopology.ts');
  const { cutPattern } = await vite.ssrLoadModule('/src/utils/patternCut.ts');
  const { rotatePatternOutline, scalePatternPiece } = await vite.ssrLoadModule('/src/utils/patternGeometry.ts');
  const { exportPatternsToSvg } = await vite.ssrLoadModule('/src/utils/patternPresets.ts');
  const { parsePatternSvg } = await vite.ssrLoadModule('/src/utils/patternImport.ts');
  const geometry = getPieceCuttingGeometry(panel);
  assert.ok(geometry.cutOutline, 'a specified straight fold gets a real cut outline');
  assert.deepEqual(geometry.foldLine, { start: { x: -60, y: 90 }, end: { x: -60, y: -90 } });
  const bounds = (points) => ({ minX: Math.min(...points.map((p)=>p.x)), maxX: Math.max(...points.map((p)=>p.x)),
    minY: Math.min(...points.map((p)=>p.y)), maxY: Math.max(...points.map((p)=>p.y)) });
  assert.deepEqual(bounds(geometry.cutOutline), { minX:-60, maxX:66, minY:-96, maxY:96 },
    'fold boundary stays at 0 mm while the other three edges get 10 mm');
  assert.match(geometry.allowanceMessage, /0 mm.*fold/i);
  assert.deepEqual(normalizePatternPiece(panel).cutting.foldEdges, [3]);
  const saved = normalizeProject(JSON.parse(JSON.stringify({ ...createDefaultProject(), pieces:[panel], seams:[] })));
  assert.deepEqual(saved.pieces[0].cutting.foldEdges, [3], 'fold selection survives project serialization');
  for (const foldEdges of [[4], [-1], [1.5], [3,3], [3,1]]) {
    assert.throws(() => normalizePatternPiece({ ...panel, cutting:{...panel.cutting,foldEdges} }), /fold/i);
  }
  const unknown = {...panel,cutting:{...panel.cutting,foldEdges:undefined}};
  assert.equal(getPieceCuttingGeometry(unknown).cutOutline, undefined, 'legacy on-fold flags never guess a fold edge');
  assert.equal(getPieceCuttingGeometry({...panel,cutting:{...panel.cutting,onFold:false}}).foldLine, undefined);
  const backward = {...panel,points:[...panel.points].reverse()};
  assert.deepEqual(bounds(getPieceCuttingGeometry(backward).cutOutline),bounds(geometry.cutOutline),'fold allowance supports either winding');
  const mirrored = {...panel,points:panel.points.map((point)=>({...point,x:-point.x}))};
  assert.deepEqual(bounds(getPieceCuttingGeometry(mirrored).cutOutline),{minX:-66,maxX:60,minY:-96,maxY:96});
  const turned = rotatePatternOutline(panel,27), turnedGeometry = getPieceCuttingGeometry(turned);
  assert.ok(turnedGeometry.cutOutline);
  const a = turnedGeometry.foldLine.start, b = turnedGeometry.foldLine.end;
  const signed = (p) => ((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x))/Math.hypot(b.x-a.x,b.y-a.y);
  assert.ok(turnedGeometry.cutOutline.every((p)=>signed(p)>-.0002),'rotated cut outlines stay on the fabric side of the fold');
  assert.ok(turnedGeometry.cutOutline.filter((p)=>Math.abs(signed(p))<.0002).length>=2);
  const curved = {...panel,edgeCurvatures:{0:{cpx:0,cpy:-30}}};
  assert.ok(getPieceCuttingGeometry(curved).cutOutline.length>4,'a curved neckline can share a straight fold boundary');
  const bentFold = getPieceCuttingGeometry({...panel,edgeCurvatures:{3:{cpx:-10,cpy:0}}});
  assert.equal(bentFold.cutOutline, undefined); assert.match(bentFold.allowanceMessage,/straight|curve/i);
  const crossingCurve=getPieceCuttingGeometry({...panel,edgeCurvatures:{1:{cpx:-300,cpy:0}}});
  assert.equal(crossingCurve.cutOutline,undefined,'curves that cross the fold between their endpoints are rejected');
  assert.match(crossingCurve.allowanceMessage,/cross/i);
  const zeroAllowance=getPieceCuttingGeometry({...panel,cutting:{...panel.cutting,seamAllowanceMm:0}});
  assert.ok(zeroAllowance.foldLine); assert.equal(zeroAllowance.cutOutline,undefined);
  assert.doesNotMatch(zeroAllowance.allowanceMessage,/recorded only/i);
  assert.equal(getPieceCuttingGeometry({...panel,cutting:{...panel.cutting,foldEdges:[0,1,2,3]}}).cutOutline,undefined);
  const concave = {...panel,points:[[0,0],[60,0],[60,20],[20,20],[20,60],[0,60]].map(([x,y],i)=>({id:`c${i}`,x,y}))};
  const crossing = getPieceCuttingGeometry(concave);
  assert.equal(crossing.cutOutline,undefined); assert.match(crossing.allowanceMessage,/cross|outer/i);
  const split = splitPatternEdge(panel,3,{id:'mid',x:-60,y:0},.5);
  assert.deepEqual(split.cutting.foldEdges,[3,4],'inserting a point splits the complete fold selection');
  assert.deepEqual(bounds(getPieceCuttingGeometry(split).cutOutline),bounds(geometry.cutOutline));
  const partial = getPieceCuttingGeometry({...split,cutting:{...split.cutting,foldEdges:[3]}});
  assert.equal(partial.cutOutline,undefined); assert.match(partial.allowanceMessage,/whole|every/i);
  const wrap = {...split,points:[...split.points.slice(4),...split.points.slice(0,4)],cutting:{...split.cutting,foldEdges:[4,0]}};
  assert.ok(getPieceCuttingGeometry(wrap).cutOutline,'fold chains may wrap across the outline start');
  assert.deepEqual(splitPatternEdge(panel,0,{id:'top-mid',x:0,y:-90},.5).cutting.foldEdges,[4]);
  assert.deepEqual(scalePatternPiece(panel,2,.5).cutting.foldEdges,[3]);
  const { useCloStore:store } = await vite.ssrLoadModule('/src/store/useCloStore.ts');
  store.setState({pieces:[split],seams:[],undoStack:[],redoStack:[]});
  store.getState().deleteVertex(panel.id,4);
  assert.deepEqual(store.getState().pieces[0].cutting.foldEdges,[3],'deleting an interior fold point merges both fold segments');
  assert.ok(getPieceCuttingGeometry(store.getState().pieces[0]).cutOutline);
  store.getState().undo(); assert.deepEqual(store.getState().pieces[0].cutting.foldEdges,[3,4]);
  store.setState({pieces:[panel],seams:[],undoStack:[],redoStack:[]});
  store.getState().deleteVertex(panel.id,0);
  assert.deepEqual(store.getState().pieces[0].cutting.foldEdges,[],'deleting a fold endpoint does not move its marker onto a diagonal');
  assert.equal(getPieceCuttingGeometry(store.getState().pieces[0]).cutOutline,undefined);
  store.getState().undo(); assert.deepEqual(store.getState().pieces[0].cutting.foldEdges,[3]);
  const cut = cutPattern(panel,[],{id:'',x:-100,y:0},{id:'',x:100,y:0});
  assert.equal(cut.pieces.length,2);
  for (const piece of cut.pieces) {
    const g = getPieceCuttingGeometry(normalizePatternPiece(piece));
    assert.ok(g.cutOutline && g.foldLine,'cut halves retain their own portion of the fold');
    assert.equal(Math.abs(g.foldLine.end.y-g.foldLine.start.y),90);
    assert.equal(bounds(g.cutOutline).minX,-60);
  }
  const parallel = cutPattern(panel,[],{id:'',x:0,y:-200},{id:'',x:0,y:200});
  const detached = parallel.pieces.find((piece)=>piece.cutting.foldEdges.length===0);
  assert.ok(detached); assert.equal(detached.cutting.onFold,true);
  assert.equal(getPieceCuttingGeometry(detached).cutOutline,undefined,'a detached part requires reviewing its original cut-on-fold instruction');
  const svg=exportPatternsToSvg([split]);
  assert.match(svg,/data-fold-boundary="3,4"/); assert.match(svg,/0 mm.*fold|fold.*0 mm/i);
  assert.equal(parsePatternSvg(svg).candidates.length,1,'fold guides do not become extra panels on SVG reimport');
  assert.match(svg,/data-calibration-mm="100"/);
  console.log('Fold checks passed: zero fold allowance, curved neighbors, direction, validation, split/delete/cut remapping, undo, persistence and full-scale export');
} finally { await vite.close(); }
