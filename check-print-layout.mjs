import assert from 'node:assert/strict';
import { crc32 as zlibCrc32, inflateSync } from 'node:zlib';
import { createCheckServer } from './check-vite.mjs';

function decodeAndVerifyPng(buf) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual(buf.subarray(0, 8), sig, 'valid PNG signature');

  let offset = 8;
  const chunks = [];
  const idatParts = [];
  let ihdr = null;
  let phys = null;

  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + length);
    const storedCrc = buf.readUInt32BE(offset + 8 + length);
    const computedCrc = zlibCrc32(buf.subarray(offset + 4, offset + 8 + length)) >>> 0;
    assert.equal(storedCrc, computedCrc, `CRC32 valid for ${type} chunk`);
    chunks.push(type);

    if (type === 'IHDR') {
      assert.equal(length, 13);
      ihdr = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        bitDepth: data[8],
        colorType: data[9],
        compression: data[10],
        filter: data[11],
        interlace: data[12],
      };
    } else if (type === 'pHYs') {
      assert.equal(length, 9);
      phys = {
        ppuX: data.readUInt32BE(0),
        ppuY: data.readUInt32BE(4),
        unit: data[8],
      };
    } else if (type === 'IDAT') {
      idatParts.push(data);
    }

    offset += 12 + length;
  }

  assert.equal(chunks[0], 'IHDR', 'IHDR is first chunk');
  assert.equal(chunks[chunks.length - 1], 'IEND', 'IEND is last chunk');
  assert.ok(chunks.indexOf('pHYs') > 0 && chunks.indexOf('pHYs') < chunks.indexOf('IDAT'), 'pHYs precedes IDAT');
  assert.ok(idatParts.length >= 1, 'at least one IDAT chunk');
  assert.ok(ihdr && phys);

  const raw = inflateSync(Buffer.concat(idatParts));
  const bpp = ihdr.colorType === 2 ? 3 : ihdr.colorType === 6 ? 4 : 0;
  assert.ok(bpp === 3 || bpp === 4, 'supported RGB/RGBA colorType');
  const rowBytes = ihdr.width * bpp;
  const stride = rowBytes + 1;
  assert.equal(raw.length, ihdr.height * stride, 'inflated scanline byte count matches dimensions');

  const pixels = new Uint8Array(ihdr.height * rowBytes);
  const filtersUsed = new Set();
  for (let y = 0; y < ihdr.height; y++) {
    const f = raw[y * stride];
    filtersUsed.add(f);
    const srcOff = y * stride + 1;
    const dstOff = y * rowBytes;
    const prevOff = (y - 1) * rowBytes;
    for (let x = 0; x < rowBytes; x++) {
      const filt = raw[srcOff + x];
      if (f === 0) {
        pixels[dstOff + x] = filt;
      } else if (f === 1) {
        const left = x >= bpp ? pixels[dstOff + x - bpp] : 0;
        pixels[dstOff + x] = (filt + left) & 0xff;
      } else if (f === 2) {
        const up = y > 0 ? pixels[prevOff + x] : 0;
        pixels[dstOff + x] = (filt + up) & 0xff;
      } else {
        assert.fail(`unexpected PNG filter type ${f}`);
      }
    }
  }
  return { ihdr, phys, pixels, bpp, filtersUsed };
}

const server = await createCheckServer('silent');
try {
  const {
    buildPrintLayout,
    exportPrintSheetToSvg,
    computePngExportSize,
    MAX_PNG_WIDTH,
    MAX_STRIP_PIXELS,
  } = await server.ssrLoadModule('/src/utils/printLayout.ts');
  const { encodePngStrips } = await server.ssrLoadModule('/src/utils/pngStream.ts');
  const { resolveGraphicAssetDataUrls } = await server.ssrLoadModule('/src/utils/artworkAssets.ts');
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
  const svgWithCut = await exportPrintSheetToSvg(layout, { includeCutLines: true });
  const widthMm = Number(svgWithCut.match(/width="([\d.]+)mm"/)[1]);
  const heightMm = Number(svgWithCut.match(/height="([\d.]+)mm"/)[1]);
  assert.ok(Math.abs(widthMm - fabricWidthCm * 10) < 0.01, 'SVG width matches fabric width in mm');
  assert.ok(Math.abs(heightMm - (layout.sheetHeightUnits / PATTERN_UNITS_PER_CM) * 10) < 0.1, 'SVG height matches layout length in mm');
  assert.match(svgWithCut, /<clipPath id="print-clip-/, 'print sheet SVG clips artwork');
  assert.match(svgWithCut, /<image href="data:image\/png;base64,/, 'print sheet SVG embeds artwork image');
  assert.match(svgWithCut, /fill="#B1472A"/, 'print sheet SVG includes terracotta base fill');
  assert.match(svgWithCut, /fill="#111111"/, 'print sheet SVG includes black trim fill');
  assert.match(svgWithCut, /data-cut-line="true"/, 'cut line included when toggle is on');

  const svgNoCut = await exportPrintSheetToSvg(layout, { includeCutLines: false });
  assert.doesNotMatch(svgNoCut, /data-cut-line="true"/, 'cut line omitted when toggle is off');

  // 7. PNG export size planning (no 48 MP cap; only cap sheet width at 16384 px)
  const sheet150 = computePngExportSize(150, 320, 150);
  assert.equal(sheet150.capped, false, '150 x 320 cm at 150 DPI must not be capped');
  assert.equal(sheet150.effectiveDpi, 150);
  assert.equal(sheet150.widthPx, Math.round((150 / 2.54) * 150));
  assert.equal(sheet150.heightPx, Math.round((320 / 2.54) * 150));
  assert.equal(sheet150.widthPx, 8858);
  assert.equal(sheet150.heightPx, 18898);
  assert.equal(sheet150.capReason, undefined);
  assert.ok(sheet150.widthPx * sheet150.stripHeightPx <= MAX_STRIP_PIXELS, 'each strip stays within ~8 MP');
  assert.ok(sheet150.stripCount > 1, 'long roll splits into multiple strips');

  const sheet300 = computePngExportSize(150, 320, 300);
  assert.equal(sheet300.capped, true, '150 cm at 300 DPI exceeds 16384 px width and is lowered');
  assert.equal(sheet300.widthPx, MAX_PNG_WIDTH);
  assert.equal(sheet300.requestedWidthPx, Math.round((150 / 2.54) * 300));
  assert.ok(sheet300.effectiveDpi < 300 && sheet300.effectiveDpi > 270);
  assert.ok(sheet300.capReason && sheet300.capReason.includes('16384'), 'width cap produces a user-facing message');
  assert.ok(sheet300.widthPx * sheet300.stripHeightPx <= MAX_STRIP_PIXELS);

  // 8. Streaming PNG encoder multi-strip round-trip (RGB + RGBA + pHYs 150 DPI + CRCs + cancel)
  const synthW = 97;
  const synthH = 65;
  const stripH = 19;
  const synthRgba = new Uint8Array(synthW * synthH * 4);
  for (let y = 0; y < synthH; y++) {
    for (let x = 0; x < synthW; x++) {
      const idx = (y * synthW + x) * 4;
      if (y < 10) {
        synthRgba[idx] = 255;
        synthRgba[idx + 1] = 255;
        synthRgba[idx + 2] = 255;
        synthRgba[idx + 3] = 255;
      } else if (y < 30) {
        synthRgba[idx] = (x * 7) & 0xff;
        synthRgba[idx + 1] = ((x + y) * 3) & 0xff;
        synthRgba[idx + 2] = (y * 11) & 0xff;
        synthRgba[idx + 3] = 255;
      } else if (y < 48) {
        synthRgba[idx] = (x % 9) * 28;
        synthRgba[idx + 1] = 120;
        synthRgba[idx + 2] = 200 - (x % 5) * 35;
        synthRgba[idx + 3] = 255;
      } else {
        const hash = Math.imul(x * 73856093 ^ y * 19349663, 2654435761) >>> 0;
        synthRgba[idx] = hash & 0xff;
        synthRgba[idx + 1] = (hash >>> 8) & 0xff;
        synthRgba[idx + 2] = (hash >>> 16) & 0xff;
        synthRgba[idx + 3] = 200 + (hash % 56);
      }
    }
  }

  let stripCallbacks = 0;
  const encodedRgb = await encodePngStrips({
    width: synthW,
    height: synthH,
    dpi: 150,
    colorType: 'rgb',
    stripHeight: stripH,
    renderStrip: (yStart, h) => synthRgba.subarray(yStart * synthW * 4, (yStart + h) * synthW * 4),
    onProgress: () => { stripCallbacks++; },
  });
  assert.equal(stripCallbacks, Math.ceil(synthH / stripH));

  const pngBuf = Buffer.concat(encodedRgb.chunks);
  assert.equal(pngBuf.length, encodedRgb.byteLength);
  const decodedRgb = decodeAndVerifyPng(pngBuf);
  assert.equal(decodedRgb.ihdr.width, synthW);
  assert.equal(decodedRgb.ihdr.height, synthH);
  assert.equal(decodedRgb.ihdr.colorType, 2);
  assert.equal(decodedRgb.phys.unit, 1);
  assert.equal(decodedRgb.phys.ppuX, Math.round(150 / 0.0254));
  assert.equal(decodedRgb.phys.ppuY, Math.round(150 / 0.0254));
  assert.ok(decodedRgb.filtersUsed.size >= 2, 'adaptive row filtering picks multiple filter types');
  for (let i = 0; i < synthW * synthH; i++) {
    assert.equal(decodedRgb.pixels[i * 3], synthRgba[i * 4], `R mismatch at pixel ${i}`);
    assert.equal(decodedRgb.pixels[i * 3 + 1], synthRgba[i * 4 + 1], `G mismatch at pixel ${i}`);
    assert.equal(decodedRgb.pixels[i * 3 + 2], synthRgba[i * 4 + 2], `B mismatch at pixel ${i}`);
  }

  const encodedRgba = await encodePngStrips({
    width: synthW,
    height: synthH,
    dpi: 150,
    colorType: 'rgba',
    stripHeight: stripH,
    renderStrip: (yStart, h) => synthRgba.subarray(yStart * synthW * 4, (yStart + h) * synthW * 4),
  });
  const decodedRgba = decodeAndVerifyPng(Buffer.concat(encodedRgba.chunks));
  assert.equal(decodedRgba.ihdr.colorType, 6);
  assert.deepEqual(decodedRgba.pixels, synthRgba, 'RGBA multi-strip round-trip preserves all 4 channels');

  const abortController = new AbortController();
  await assert.rejects(
    encodePngStrips({
      width: synthW,
      height: synthH,
      dpi: 150,
      stripHeight: stripH,
      signal: abortController.signal,
      renderStrip: (yStart, h, idx) => {
        if (idx === 1) abortController.abort();
        return synthRgba.subarray(yStart * synthW * 4, (yStart + h) * synthW * 4);
      },
    }),
    (err) => err instanceof Error && err.name === 'AbortError',
    'aborting mid-encode cancels cleanly with AbortError'
  );

  // 9. Full-resolution asset loading and fallback behavior
  const fullResPngBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC',
    'base64'
  );
  const fullResDataUrl = `data:image/png;base64,${fullResPngBytes.toString('base64')}`;
  const assetPieces = pieces.map((p) => (
    p.id === 'front-half'
      ? { ...p, graphics: p.graphics.map((g) => ({ ...g, assetId: 'asset-leaf-hi' })) }
      : p.id === 'sleeve'
        ? { ...p, graphics: p.graphics.map((g) => ({ ...g, assetId: 'asset-missing' })) }
        : p
  ));
  const assetLayout = buildPrintLayout(assetPieces, { fabricWidthCm, gapCm });

  const requestedUrls = [];
  const fakeFetch = async (url, init) => {
    requestedUrls.push({ url, credentials: init?.credentials });
    if (url === '/api/assets/asset-leaf-hi') {
      return new Response(fullResPngBytes, { status: 200, headers: { 'content-type': 'image/png' } });
    }
    return new Response('not found', { status: 404 });
  };

  let fallbackNames = [];
  const svgWithAssets = await exportPrintSheetToSvg(assetLayout, {
    includeCutLines: true,
    fetchImpl: fakeFetch,
    onFallback: (names) => { fallbackNames = names; },
  });
  assert.equal(requestedUrls.filter((r) => r.url === '/api/assets/asset-leaf-hi').length, 1, 'each assetId fetched once even across unfolded copies');
  assert.equal(requestedUrls[0].credentials, 'same-origin');
  assert.ok(svgWithAssets.includes(fullResDataUrl), 'fetched full-resolution asset is inlined into print SVG');
  assert.ok(svgWithAssets.includes(sampleImg), 'failed asset fetch falls back to preview content');
  assert.deepEqual(fallbackNames, ['Brush'], 'failed asset is reported as preview resolution');

  const failingFetch = async () => { throw new Error('network down'); };
  const fallbackResult = await resolveGraphicAssetDataUrls(
    [{ id: 'g1', name: 'Hero Print', type: 'image', content: sampleImg, assetId: 'asset-offline', x: 0, y: 0, scale: 1, rotation: 0, color: '#fff', opacity: 1 }],
    { fetchImpl: failingFetch }
  );
  assert.equal(fallbackResult.dataUrlsByAssetId.size, 0);
  assert.deepEqual(fallbackResult.previewResolutionNames, ['Hero Print']);

  console.log('Print layout checks passed');
} finally {
  await server.close();
}
