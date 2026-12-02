import type { AvatarConfig, InternalLine, PatternPiece } from '../types/cad';
import { arrangePatternPieces, getPatternBounds, getPatternEdgeLength, PATTERN_UNITS_PER_CM } from './patternGeometry';
import { sewChain } from './seamChains';

export interface BunkaMeasurements {
  bust: number;
  waist: number;
  backLength: number;
  sleeveLength: number;
}

export const BUNKA_SIZES = {
  S: { bust: 82, waist: 63, backLength: 36, sleeveLength: 50 },
  M: { bust: 86, waist: 66, backLength: 37, sleeveLength: 52 },
  L: { bust: 92, waist: 72, backLength: 38, sleeveLength: 54 },
} satisfies Record<string, BunkaMeasurements>;

export const BUNKA_MEASUREMENT_FIELDS = [
  ['bust', 'Bust', 60, 150],
  ['waist', 'Waist', 45, 150],
  ['backLength', 'Back length', 28, 60],
  ['sleeveLength', 'Sleeve length', 35, 80],
] as const;

type XY = readonly [number, number];
type Controls = Record<number, XY>;
const points = (coordinates: XY[]) => coordinates.map(([x, y], i) => ({ id: `point-${i}`, x: x * PATTERN_UNITS_PER_CM, y: y * PATTERN_UNITS_PER_CM }));
const mirror = ([x, y]: XY): XY => [-x, y];

function draftPiece(id: string, name: string, role: PatternPiece['role'], coordinates: XY[], controls: Controls,
  origin3D: PatternPiece['placement']['origin3D'], rotation3D: PatternPiece['placement']['rotation3D']): PatternPiece {
  const vertices = points(coordinates);
  return { id, name, role, points: vertices, position: { x: 0, y: 0 }, rotation: 0, placement: { origin3D, rotation3D },
    cutting: { quantity: 1, onFold: false, grainlineAngle: 0, seamAllowanceMm: 0, notches: [] },
    edgeCurvatures: Object.fromEntries(Object.entries(controls).map(([edge, [x, y]]) => {
      const index = Number(edge), a = vertices[index], b = vertices[(index + 1) % vertices.length];
      return [index, { cpx: x * PATTERN_UNITS_PER_CM - (a.x + b.x) / 2, cpy: y * PATTERN_UNITS_PER_CM - (a.y + b.y) / 2 }];
    })),
  };
}

type Dart = { id: string; shape: XY[] };
function bodiceSide(front: boolean, measurements: BunkaMeasurements) {
  const { bust, waist, backLength } = measurements;
  // Dasar Pola II, pp. 175–179. The printed BL diagram reads B/12.
  const total = bust / 2 + 6, bustLine = bust / 12 + 13.7;
  const backGuide = bust / 8 + 7.4, frontGuide = bust / 8 + 6.2;
  const f = total - frontGuide - bust / 32;
  const backWidth = (backGuide + f) / 2;
  const width = front ? total - backWidth : backWidth;
  const intake = total - (waist / 2 + 3);
  const waistSide = width - intake * .11 / 2;
  const frontNeck = bust / 24 + 3.4;
  const neck = front ? frontNeck : frontNeck + .2;
  const neckTop = front ? bustLine - (bust / 5 + 8.3) : -neck / 3;
  const neckDepth = front ? frontNeck + .5 : neck / 3;
  const frontShoulderRun = frontGuide + 1.8 - frontNeck;
  const shoulderLength = frontShoulderRun / Math.cos(22 * Math.PI / 180);
  const slope = (front ? 22 : 18) * Math.PI / 180;
  const rawShoulder = shoulderLength + (front ? 0 : bust / 32 - .8);
  const shoulder = neck + rawShoulder * Math.cos(slope);
  const shoulderY = neckTop + rawShoulder * Math.sin(slope);
  const guideX = (front ? frontGuide + bust / 32 : backGuide);
  const guideY = (bustLine + 8) / 2 + .5;
  const waistY = backLength;
  const coordinates: XY[] = [[0, neckTop + neckDepth], [neck, neckTop], [shoulder, shoulderY],
    [guideX, guideY], [width, bustLine], [waistSide, waistY], [0, waistY]];
  const controls: Controls = { 0: [neck, neckTop + neckDepth], 2: [guideX - .3, (shoulderY + guideY) / 2],
    3: [guideX - .4, bustLine] };
  const waistDart = (id: string, x: number, fraction: number, tip: number): Dart => ({
    id, shape: [[x - intake * fraction / 2, waistY], [x, tip], [x + intake * fraction / 2, waistY]],
  });
  const bp = frontGuide / 2 + .7;
  const darts = front ? [
    waistDart('waist-inner', bp, .14, bustLine + 2.5),
    waistDart('waist-outer', guideX - 1.5, .15, guideY + 3),
  ] : [
    waistDart('waist-inner', backGuide / 2 + .5, .18 + .07, bustLine - 2),
    waistDart('waist-outer', backGuide - 1, .35, guideY + 1),
  ];
  if (front) {
    const angle = (bust / 4 - 2.5) * Math.PI / 180;
    const dx = guideX - bp, dy = guideY - bustLine, length = Math.hypot(dx, dy);
    darts.push({ id: 'bust', shape: [[guideX, guideY], [bp + 2.5 * dx / length, bustLine + 2.5 * dy / length],
      [bp + dx * Math.cos(angle) + dy * Math.sin(angle), bustLine - dx * Math.sin(angle) + dy * Math.cos(angle)]] });
  } else {
    const center = neck + (shoulder - neck) * .44, y = neckTop + (shoulderY - neckTop) * .44;
    const spread = (bust / 32 - .8) / 2;
    darts.push({ id: 'shoulder', shape: [[center - spread, y - spread * Math.tan(slope)], [center - .8, 8],
      [center + spread, y + spread * Math.tan(slope)]] });
  }
  if (bustLine >= waistY - 4 || intake <= 0 || waistSide <= 1 || shoulderY >= guideY || guideX >= width
    || darts.some((dart) => dart.id.startsWith('waist') && (dart.shape[0][0] <= 0 || dart.shape[2][0] >= waistSide))) {
    throw new Error('These measurements do not form a usable Bunka block. Check the bust, waist and back length.');
  }
  return { coordinates, controls, darts, width, bustLine };
}

function sleeveSideLength(piece: PatternPiece, back: boolean) {
  const start = back ? 0 : 2;
  return getPatternEdgeLength(piece, start) + getPatternEdgeLength(piece, start + 1);
}

export function draftBunkaBlock(measurements: BunkaMeasurements) {
  for (const [key, label, min, max] of BUNKA_MEASUREMENT_FIELDS) {
    const value = measurements[key];
    if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${label} must be ${min}–${max} cm.`);
  }
  const sides = [bodiceSide(true, measurements), bodiceSide(false, measurements)];
  const [front, back] = sides.map(({ coordinates, controls, darts }, index) => {
    const full = [...coordinates, ...coordinates.slice(1, -1).reverse().map(mirror)];
    const fullControls = { ...controls };
    for (const [i, control] of Object.entries(controls)) fullControls[full.length - 1 - Number(i)] = mirror(control);
    const isFront = index === 0;
    const piece = draftPiece(isFront ? 'bunka-front' : 'bunka-back', isFront ? 'Front bodice' : 'Back bodice', isFront ? 'front' : 'back',
      full, fullControls, [0, .4, isFront ? .10 : -.10], [0, isFront ? 0 : Math.PI, 0]);
    piece.internalLines = darts.flatMap(({ id, shape }): InternalLine[] => [
      { id: `${id}-left`, type: 'dart', points: points(shape) },
      { id: `${id}-right`, type: 'dart', points: points(shape.map(mirror)) },
    ]);
    return piece;
  });
  const armhole = (piece: PatternPiece) => getPatternEdgeLength(piece, 2) + getPatternEdgeLength(piece, 3);
  const frontLength = armhole(front), backLength = armhole(back);
  // Use the cap-height formula on p. 189 and walk both cap curves to the measured armholes.
  const cap = (frontLength + backLength) / 4 + 2.5;
  const length = measurements.sleeveLength;
  const makeSleeve = (backWidth: number, frontWidth: number, left: boolean) => {
    const cuff = Math.min(backWidth, frontWidth) * .58;
    const coordinates: XY[] = [[-backWidth, cap], [-backWidth * .48, cap * .29], [0, 0],
      [frontWidth * .51, cap * .42], [frontWidth, cap], [frontWidth - cuff, length], [-backWidth + cuff, length]];
    const controls: Controls = { 0: [-backWidth * .78, cap * .94], 1: [-backWidth * .22, 0],
      2: [frontWidth * .25, 0], 3: [frontWidth * .78, cap * .93] };
    return draftPiece(left ? 'bunka-sleeve-l' : 'bunka-sleeve-r', left ? 'Left sleeve' : 'Right sleeve',
      left ? 'leftSleeve' : 'rightSleeve', coordinates, controls, [left ? .35 : -.35, .35, 0], [0, 0, left ? -Math.PI / 4 : Math.PI / 4]);
  };
  const fit = (target: number, back: boolean) => {
    if (target <= cap + .6) throw new Error('The armhole is too short for this sleeve cap.');
    let min = 1, max = target;
    for (let i = 0; i < 25; i += 1) {
      const width = (min + max) / 2;
      const trial = back ? makeSleeve(width, 10, true) : makeSleeve(10, width, true);
      if (sleeveSideLength(trial, back) < target) min = width;
      else max = width;
    }
    return (min + max) / 2;
  };
  const backWidth = fit(backLength + 1, true), frontWidth = fit(frontLength, false);
  const sleeves = [makeSleeve(backWidth, frontWidth, true), makeSleeve(backWidth, frontWidth, false)];
  const refs = (piece: PatternPiece, edges: number[], reverse = false) =>
    edges.map((edgeIndex) => ({ pieceId: piece.id, points: piece.points, edgeIndex, reverse }));
  const mirrorEdge = (piece: PatternPiece, edge: number) => piece.points.length - 1 - edge;
  const seams = sleeves.flatMap((sleeve, side) => {
    const bodice = (piece: PatternPiece, edges: number[]) => refs(piece, side ? edges.map((edge) => mirrorEdge(piece, edge)) : edges, !!side);
    return [
      ...sewChain(`shoulder-${side}`, bodice(front, [1]), bodice(back, [1])),
      ...sewChain(`side-${side}`, bodice(front, [4]), bodice(back, [4])),
      ...sewChain(`front-cap-${side}`, refs(sleeve, [2, 3]), bodice(front, [2, 3])),
      ...sewChain(`back-cap-${side}`, refs(sleeve, [1, 0], true), bodice(back, [2, 3])),
      ...sewChain(`underarm-${side}`, refs(sleeve, [4]), refs(sleeve, [6], true)),
    ];
  });
  const avatar = { gender: 'female', height: 164, chestCircumference: measurements.bust, waistCircumference: measurements.waist,
    hipsCircumference: Math.max(90, measurements.waist + 20), shoulderWidth: 38, showSkin: true } satisfies AvatarConfig;
  return { pieces: arrangePatternPieces([front, back, ...sleeves]), seams, avatar, sides, sleeve: sleeves[0],
    dimensions: { halfBust: measurements.bust / 2 + 6, bustDepth: sides[0].bustLine, capHeight: cap, frontArmhole: frontLength, backArmhole: backLength } };
}

export function exportBunkaGradingSvg(custom?: BunkaMeasurements) {
  const entries = Object.entries(BUNKA_SIZES).map(([size, measurements]) => ({ size, measurements }));
  if (custom) entries.push({ size: 'Custom', measurements: custom });
  const blocks = entries.map(({ size, measurements }, index) =>
    ({ size, color: ['#11604b', '#2356a0', '#a73727', '#714684'][index], block: draftBunkaBlock(measurements) }));
  const fmt = (value: number) => Number(value.toFixed(4));
  const path = (coords: XY[], controls: Controls) => coords.map(([x, y], index) => {
    if (!index) return `M${fmt(x)} ${fmt(y)}`;
    const control = controls[index - 1];
    return control ? `Q${fmt(control[0])} ${fmt(control[1])} ${fmt(x)} ${fmt(y)}` : `L${fmt(x)} ${fmt(y)}`;
  }).join(' ') + ' Z';
  const max = (measure: (block: ReturnType<typeof draftBunkaBlock>) => number) => Math.max(...blocks.map(({ block }) => measure(block)));
  const backWidth = max((block) => Math.max(...block.sides[1].coordinates.map(([x]) => x)));
  const frontWidth = max((block) => Math.max(...block.sides[0].coordinates.map(([x]) => x)));
  const sleeveWidth = max(({ sleeve }) => getPatternBounds(sleeve).width / PATTERN_UNITS_PER_CM);
  const bodiceHeight = max((block) => block.sides[1].coordinates[6][1] - Math.min(...block.sides.flatMap(({ coordinates }) => coordinates.map(([, y]) => y))));
  const baseline = 5 + Math.max(bodiceHeight, ...entries.map(({ measurements }) => measurements.sleeveLength));
  const frontX = 5 + backWidth + 4 + frontWidth, sleeveX = frontX + 6 + sleeveWidth / 2;
  const width = sleeveX + sleeveWidth / 2 + 6, height = baseline + 6;
  const lines = blocks.map(({ size, color, block }, index) => {
    const [front, back] = block.sides;
    const sleeve = block.sleeve;
    const sleeveCoords: XY[] = sleeve.points.map((p) => [p.x / PATTERN_UNITS_PER_CM, p.y / PATTERN_UNITS_PER_CM]);
    const sleeveControls = Object.fromEntries<XY>(Object.entries(sleeve.edgeCurvatures ?? {}).map(([edge, curve]) => {
      const index = Number(edge), a = sleeveCoords[index], b = sleeveCoords[(index + 1) % sleeveCoords.length];
      return [index, [(a[0] + b[0]) / 2 + curve.cpx / PATTERN_UNITS_PER_CM, (a[1] + b[1]) / 2 + curve.cpy / PATTERN_UNITS_PER_CM]];
    }));
    const outline = (d: string, transform: string) => `<path transform="${transform}" d="${d}"/>`;
    return `<g id="size-${size}" fill="none" stroke="${color}" stroke-width=".055">`
      + outline(path(back.coordinates, back.controls), `translate(5 ${fmt(baseline - back.coordinates[6][1])})`)
      + outline(path(front.coordinates, front.controls), `translate(${fmt(frontX)} ${fmt(baseline - front.coordinates[6][1])}) scale(-1 1)`)
      + outline(path(sleeveCoords, sleeveControls), `translate(${fmt(sleeveX)} ${fmt(baseline - sleeveCoords[5][1])})`)
      + `<text x="${5 + index * 4}" y="3" stroke="none" fill="${color}" font-size=".75">${size}</text></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(width * 10)}mm" height="${fmt(height * 10)}mm" viewBox="0 0 ${fmt(width)} ${fmt(height)}">`
    + lines.join('') + `<g font-family="sans-serif" font-size=".75" fill="#111827"><text x="5" y="${baseline + 2}">Back bodice</text>`
    + `<text x="${frontX - frontWidth}" y="${baseline + 2}">Front bodice</text><text x="${sleeveX}" y="${baseline + 2}">Sleeve</text></g></svg>`;
}
