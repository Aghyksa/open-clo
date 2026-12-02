import assert from 'node:assert/strict';
import { createCheckServer } from './check-vite.mjs';

const server = await createCheckServer();
try {
  const { BUNKA_SIZES, draftBunkaBlock, exportBunkaGradingSvg } = await server.ssrLoadModule('/src/utils/patternDrafting.ts');
  const { ClothSimulator } = await server.ssrLoadModule('/src/utils/clothSimulation.ts');
  const { FABRIC_PRESETS } = await server.ssrLoadModule('/src/utils/patternPresets.ts');
  const { getBodyCrossSection, getBodyScale } = await server.ssrLoadModule('/src/utils/avatarBody.ts');
  const { getPatternBounds, getPatternEdgeLength } = await server.ssrLoadModule('/src/utils/patternGeometry.ts');
  const { parsePatternSvg } = await server.ssrLoadModule('/src/utils/patternImport.ts');
  const tolerates = (actual, expected, tolerance = .001) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≈ ${expected}`);
  const block = draftBunkaBlock(BUNKA_SIZES.M);
  const [front, back, sleeve] = block.pieces;
  assert.equal(block.pieces.length, 4);
  tolerates((getPatternBounds(front).width + getPatternBounds(back).width) / 12, 49);
  tolerates(block.dimensions.bustDepth, 86 / 12 + 13.7);
  tolerates(getPatternBounds(sleeve).height / 6, 52);
  tolerates(block.dimensions.capHeight, (block.dimensions.frontArmhole + block.dimensions.backArmhole) / 4 + 2.5);
  tolerates(getPatternEdgeLength(sleeve, 0) + getPatternEdgeLength(sleeve, 1), block.dimensions.backArmhole + 1);
  tolerates(getPatternEdgeLength(sleeve, 2) + getPatternEdgeLength(sleeve, 3), block.dimensions.frontArmhole);
  assert.equal(front.internalLines.filter((line) => line.type === 'dart').length, 6);
  assert.equal(back.internalLines.filter((line) => line.type === 'dart').length, 6);
  for (const measurement of Object.values(BUNKA_SIZES)) assert.equal(draftBunkaBlock(measurement).pieces.length, 4);
  assert.throws(() => draftBunkaBlock({ ...BUNKA_SIZES.M, waist: 130 }), /usable Bunka block/);
  const svg = exportBunkaGradingSvg({ ...BUNKA_SIZES.M, sleeveLength: 56 });
  const imported = parsePatternSvg(svg);
  assert.equal(imported.candidates.length, 12);
  assert.ok(imported.hasPhysicalScale);
  tolerates(imported.candidates.at(-1).heightCm, 56, .01);
  assert.match(svg, /id="size-Custom"/);

  const sim = ClothSimulator.create(block.pieces, block.seams, FABRIC_PRESETS[0], block.avatar);
  assert.ok(sim?.mesh.vertexCount > 1500);
  const { a, b } = sim.mesh.seams;
  assert.ok(a.length > 50);
  sim.assemble();
  assert.equal(sim.isSettled(), false);
  const meanGap = () => {
    let total = 0;
    for (let i = 0; i < a.length; i += 1) {
      const first = a[i] * 3, second = b[i] * 3, p = sim.positions;
      total += Math.hypot(p[first] - p[second], p[first + 1] - p[second + 1], p[first + 2] - p[second + 2]);
    }
    return total / a.length;
  };
  const stitched = meanGap();
  assert.ok(stitched < .005, `stitch gap ${stitched * 1000} mm < 5 mm`);
  const maxY = () => Math.max(...sim.positions.filter((_, index) => index % 3 === 1));
  const hung = maxY();
  for (let i = 0; i < 320; i += 1) sim.step(1 / 60);
  assert.ok(maxY() > hung - .12, 'draped block remains on the avatar');
  const scale = getBodyScale(block.avatar);
  let worst = 0;
  for (let i = 0; i < sim.positions.length; i += 3) {
    const [x, y, z] = sim.positions.subarray(i, i + 3);
    assert.ok([x, y, z].every(Number.isFinite), 'finite cloth coordinates');
    if (y < .32 * scale.y || y > 1.42 * scale.y) continue;
    const section = getBodyCrossSection(y, scale);
    worst = Math.max(worst, 1 - Math.hypot(x / section.halfWidth, (z - section.zCenter) / section.halfDepth));
  }
  assert.ok(worst < .12, `body penetration ${(worst * 100).toFixed(1)}% < 12%`);
  console.log(`Bunka draft checks passed: S/M/L + custom grading at 1:1, M mesh with ${a.length} stitches, ${(stitched * 1000).toFixed(1)} mm gap, ${(worst * 100).toFixed(1)}% penetration.`);
} finally { await server.close(); }
