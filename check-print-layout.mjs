import assert from 'node:assert/strict';
import { createCheckServer } from './check-vite.mjs';

const server = await createCheckServer('silent');
try {
  const {
    buildPrintLayout,
    exportPrintSheetToSvg,
    computePngExportSize,
    MAX_PNG_DIMENSION,
    MAX_PNG_PIXELS,
  } = await server.ssrLoadModule('/src/utils/printLayout.ts');
  const { PATTERN_UNITS_PER_CM } = await server.ssrLoadModule('/src/utils/patternGeometry.ts');

  const sampleImg = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  const pieces = [
    {
      id: 'front-half',
      name: 'Front On Fold',
      rotation: 0,
      position: { x: 0, y: 0 },
      fillColor: '#B1472A',
      placement: { origin3D: [0, 1, 0.15], rotation3D: [0, 0, 0] },
      points: [
        { id: 'f0', x: 0, y: -150 },
        { id: 'f1', x: 120, y: -150 },
        { id: 'f2', x: 140, y: 150 },
        { id: 'f3', x: 0, y: 150 },
      ],
      edgeCurvatures: { 0: { cpx: 0, cpy: -18 } },
      cutting: { quantity: 1, onFold: true, foldEdges: [3], grainlineAngle: 0, seamAllowanceMm: 10, notches: [] },
      graphics: [{
        id: 'g-motif', name: 'Leaf Motif', type: 'image', content: sampleImg,
        x: 60, y: 0, width: 80, height: 80, scale: 1, rotation: 0.25, color: '#ffffff', opacity: 1,
      }],
    },
    {
      id: 'sleeve',
      name: 'Long Sleeve',
      rotation: 0,
      position: { x: 200, y: 0 },
      fillColor: '#B1472A',
      placement: { origin3D: [0.35, 1, 0], rotation3D: [0, 0, 0] },
      points: [
        { id: 's0', x: -90, y: -180 },
        { id: 's1', x: 110, y: -160 },
        { id: 's2', x: 80, y: 180 },
        { id: 's3', x: -80, y: 180 },
      ],
      edgeCurvatures: { 0: { cpx: 10, cpy: -25 } },
      cutting: { quantity: 2, onFold: false, grainlineAngle: 0, seamAllowanceMm: 10, notches: [] },
      graphics: [{
        id: 'g-slv', name: 'Brush', type: 'image', content: sampleImg,
        x: 20, y: -20, width: 70, height: 70, scale: 1, rotation: 0.4, color: '#ffffff', opacity: 1,
      }],
    },
    {
      id: 'trim',
      name: 'Black Binding',
      rotation: 0,
      position: { x: 400, y: 0 },
      fillColor: '#111111',
      placement: { origin3D: [0, 1, 0.1], rotation3D: [0, 0, 0] },
      points: [
        { id: 't0', x: -180, y: -15 },
        { id: 't1', x: 180, y: -15 },
        { id: 't2', x: 180, y: 15 },
        { id: 't3', x: -180, y: 15 },
      ],
      cutting: { quantity: 4, onFold: false, grainlineAngle: 0, seamAllowanceMm: 0, notches: [] },
    },
    {
      id: 'pocket',
      name: 'Patch Pocket',
      rotation: 0,
      position: { x: 600, y: 0 },
      placement: { origin3D: [0, 1, 0.1], rotation3D: [0, 0, 0] },
      points: [
        { id: 'p0', x: -45, y: -50 },
        { id: 'p1', x: 45, y: -50 },
        { id: 'p2', x: 45, y: 50 },
        { id: 'p3', x: -45, y: 50 },
      ],
    },
  ];

  const fabricWidthCm = 150;
  const gapCm = 1;
  const layout = buildPrintLayout(pieces, { fabricWidthCm, gapCm });

  // 1. Copy count equals sum of quantities (1 + 2 + 4 + 1 default = 8)
  assert.equal(layout.totalCopies, 8, 'total copies equals sum of cutting quantities');
  assert.equal(layout.placements.length, 8);
  assert.equal(layout.warnings.length, 0);

  // 2. Fold piece unfolded to double width (140 * 2 = 280 units) and mirrored artwork across fold
  const frontPlacement = layout.placements.find((p) => p.sourcePieceId === 'front-half');
  assert.ok(frontPlacement?.unfolded, 'onFold piece is unfolded for print sheet');
  const frontDims = [frontPlacement.width, frontPlacement.height].sort((a, b) => a - b);
  assert.ok(Math.abs(frontDims[0] - 280) < 0.5, `unfolded front width expected ~280, got ${frontDims[0]}`);
  assert.equal(frontPlacement.piece.graphics.length, 2, 'unfolded piece duplicates artwork symmetrically across fold');

  // 3. Even quantities produce mirrored pairs
  const sleeves = layout.placements.filter((p) => p.sourcePieceId === 'sleeve');
  assert.equal(sleeves.length, 2);
  assert.equal(sleeves.filter((s) => s.mirrored).length, 1, 'quantity 2 mirrors half (1 of 2)');
  assert.equal(sleeves.filter((s) => !s.mirrored).length, 1);
  const normalSleeve = sleeves.find((s) => !s.mirrored);
  const mirroredSleeve = sleeves.find((s) => s.mirrored);
  assert.equal(Boolean(normalSleeve.piece.graphics[0].flipX), false);
  assert.equal(Boolean(mirroredSleeve.piece.graphics[0].flipX), true, 'mirrored copy flips clipped artwork');

  const trims = layout.placements.filter((p) => p.sourcePieceId === 'trim');
  assert.equal(trims.filter((t) => t.mirrored).length, 2, 'quantity 4 mirrors 2 copies');
  assert.equal(trims.filter((t) => !t.mirrored).length, 2);

  const pockets = layout.placements.filter((p) => p.sourcePieceId === 'pocket');
  assert.equal(pockets.length, 1);
  assert.equal(pockets[0].mirrored, false, 'odd quantity is not mirrored');

  // 4. Everything stays within fabric width & positive coordinates
  const fabricWidthUnits = fabricWidthCm * PATTERN_UNITS_PER_CM;
  const gapUnits = gapCm * PATTERN_UNITS_PER_CM;
  for (const pl of layout.placements) {
    assert.ok(pl.x >= -1e-6, `${pl.id} x >= 0`);
    assert.ok(pl.y >= -1e-6, `${pl.id} y >= 0`);
    assert.ok(pl.x + pl.width <= fabricWidthUnits + 1e-4, `${pl.id} fits within fabric width`);
    assert.ok(pl.y + pl.height <= layout.sheetHeightUnits + 1e-4, `${pl.id} fits within sheet height`);
  }

  // 5. Zero overlap (and respects gap between pieces)
  for (let i = 0; i < layout.placements.length; i++) {
    for (let j = i + 1; j < layout.placements.length; j++) {
      const a = layout.placements[i];
      const b = layout.placements[j];
      const separatedX = a.x + a.width + gapUnits - 1e-4 <= b.x || b.x + b.width + gapUnits - 1e-4 <= a.x;
      const separatedY = a.y + a.height + gapUnits - 1e-4 <= b.y || b.y + b.height + gapUnits - 1e-4 <= a.y;
      assert.ok(separatedX || separatedY, `placements ${a.id} and ${b.id} do not overlap and keep gap`);
    }
  }

  // 6. SVG export checks (true scale, base fill, clipPath + image, cut line toggle)
  const svgWithCut = exportPrintSheetToSvg(layout, { includeCutLines: true });
  const widthMm = Number(svgWithCut.match(/width="([\d.]+)mm"/)[1]);
  const heightMm = Number(svgWithCut.match(/height="([\d.]+)mm"/)[1]);
  assert.ok(Math.abs(widthMm - fabricWidthCm * 10) < 0.01, 'SVG width matches fabric width in mm');
  assert.ok(Math.abs(heightMm - (layout.sheetHeightUnits / PATTERN_UNITS_PER_CM) * 10) < 0.1, 'SVG height matches layout length in mm');
  assert.match(svgWithCut, /<clipPath id="print-clip-/, 'print sheet SVG clips artwork');
  assert.match(svgWithCut, /<image href="data:image\/png;base64,/, 'print sheet SVG embeds artwork image');
  assert.match(svgWithCut, /fill="#B1472A"/, 'print sheet SVG includes terracotta base fill');
  assert.match(svgWithCut, /fill="#111111"/, 'print sheet SVG includes black trim fill');
  assert.match(svgWithCut, /data-cut-line="true"/, 'cut line included when toggle is on');

  const svgNoCut = exportPrintSheetToSvg(layout, { includeCutLines: false });
  assert.doesNotMatch(svgNoCut, /data-cut-line="true"/, 'cut line omitted when toggle is off');

  // 7. PNG export size cap
  const normalPng = computePngExportSize(150, 100, 72);
  assert.equal(normalPng.capped, false);
  assert.equal(normalPng.effectiveDpi, 72);

  const hugePng = computePngExportSize(150, 300, 300);
  assert.equal(hugePng.capped, true, 'huge 300 DPI roll is capped safely');
  assert.ok(hugePng.widthPx <= MAX_PNG_DIMENSION && hugePng.heightPx <= MAX_PNG_DIMENSION);
  assert.ok(hugePng.widthPx * hugePng.heightPx <= MAX_PNG_PIXELS);
  assert.ok(hugePng.effectiveDpi < 300);

  console.log('Print layout checks passed');
} finally {
  await server.close();
}
