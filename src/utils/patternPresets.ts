import type {
  PatternPiece,
  FabricMaterial,
  GraphicLayer,
  SeamConnection,
  StitchType,
} from '../types/cad';
import { getPatternBounds, PATTERN_UNITS_PER_CM } from './patternGeometry';
import { getGrainlineSegments, getPieceCuttingGeometry } from './cuttingGeometry';
import { resolveGraphicAssetDataUrls } from './artworkAssets';

import { sewChain, type PresetChainRef as ChainRef } from './seamChains';

export interface StitchPreset {
  id: StitchType;
  name: string;
  code: string;
  description: string;
  defaultSpacingMm: number;
  seamAllowanceMm: number;
  defaultStrength: number;
  patternLabel: string;
}

export const STITCH_PRESETS: StitchPreset[] = [
  { id: 'topstitch', name: 'Topstitch', code: 'Topstitch', description: 'Visible stitching along a pocket or finished edge.', defaultSpacingMm: 3, seamAllowanceMm: 6, defaultStrength: 1.2, patternLabel: '— — —' },
  {
    id: 'single-needle',
    name: 'Single Needle Lockstitch',
    code: 'ISO 301',
    description: 'Universal clean straight seam. High tensile strength for wovens and standard seams.',
    defaultSpacingMm: 2.5,
    seamAllowanceMm: 12,
    defaultStrength: 1.0,
    patternLabel: '— — —',
  },
  {
    id: 'double-needle',
    name: 'Double Needle Topstitch',
    code: 'ISO 406',
    description: 'Parallel twin topstitching for denim seams, hems, pocket borders, and outerwear.',
    defaultSpacingMm: 3.0,
    seamAllowanceMm: 15,
    defaultStrength: 1.4,
    patternLabel: '= = =',
  },
  {
    id: 'overlock',
    name: '4-Thread Safety Overlock',
    code: 'ISO 514',
    description: 'Serger stitch that finishes raw fabric edges with knit stretch recovery.',
    defaultSpacingMm: 2.0,
    seamAllowanceMm: 8,
    defaultStrength: 1.1,
    patternLabel: '∿∿∿',
  },
  {
    id: 'flatlock',
    name: 'Flatlock Active Stretch',
    code: 'ISO 607',
    description: 'Zero-bulk flush seam engineered for high-performance athleticwear and swimwear.',
    defaultSpacingMm: 1.8,
    seamAllowanceMm: 0,
    defaultStrength: 1.5,
    patternLabel: '▤▤▤',
  },
  {
    id: 'zigzag',
    name: 'Zigzag Elastic Stitch',
    code: 'ISO 304',
    description: 'Side-to-side flexible stitch optimal for waistband elastics, cuffs, and knit hems.',
    defaultSpacingMm: 2.2,
    seamAllowanceMm: 10,
    defaultStrength: 0.9,
    patternLabel: '╱╲╱╲',
  },
  {
    id: 'saddle',
    name: 'Artisan Saddle Stitch',
    code: 'Saddle 200',
    description: 'Heavy gauge luxury thread with contrast spacing for leather, outerwear, and accents.',
    defaultSpacingMm: 4.0,
    seamAllowanceMm: 14,
    defaultStrength: 1.8,
    patternLabel: '▪ ▪ ▪',
  },
];

export const FABRIC_PRESETS: FabricMaterial[] = [
  {
    id: 'cotton-jersey',
    name: 'Cotton Jersey (T-Shirt)',
    category: 'Knit',
    color: '#e2e8f0',
    density: 180,
    stretchStiffness: 0.85,
    bendingStiffness: 0.15,
    friction: 0.4,
    roughness: 0.7,
    metalness: 0.05,
    patternType: 'solid',
    description: 'Classic lightweight circular knit with natural drape and comfortable softness.',
  },
  {
    id: 'french-terry',
    name: 'Heavy French Terry Fleece',
    category: 'Knit',
    color: '#334155',
    density: 380,
    stretchStiffness: 0.75,
    bendingStiffness: 0.45,
    friction: 0.55,
    roughness: 0.82,
    metalness: 0.02,
    patternType: 'fleece',
    description: 'Substantial looped-back cotton fleece engineered for hoodies and oversized pullovers.',
  },
  {
    id: 'heavy-denim',
    name: 'Raw Heavy Denim 14oz',
    category: 'Denim',
    color: '#1e3a8a',
    density: 450,
    stretchStiffness: 0.98,
    bendingStiffness: 0.75,
    friction: 0.65,
    roughness: 0.85,
    metalness: 0.0,
    patternType: 'denim',
    description: 'Rigid shuttle-loom indigo twill with crisp folding lines and structured silhouettes.',
  },
  {
    id: 'silk-satin',
    name: 'Mulberry Silk Satin',
    category: 'Luxury',
    color: '#fbcfe8',
    density: 90,
    stretchStiffness: 0.95,
    bendingStiffness: 0.02,
    friction: 0.15,
    roughness: 0.25,
    metalness: 0.22,
    patternType: 'solid',
    description: 'High-lustre flowing drape that cascades smoothly across anatomical body curves.',
  },
  {
    id: 'structured-leather',
    name: 'Full-Grain Structured Leather',
    category: 'Leather',
    color: '#18181b',
    density: 520,
    stretchStiffness: 0.99,
    bendingStiffness: 0.85,
    friction: 0.45,
    roughness: 0.42,
    metalness: 0.1,
    patternType: 'solid',
    description: 'Thick calfskin leather with prominent sculptural form and minimal stretch.',
  },
  {
    id: 'linen-blend',
    name: 'Pure Summer Flax Linen',
    category: 'Woven',
    color: '#fef3c7',
    density: 210,
    stretchStiffness: 0.92,
    bendingStiffness: 0.28,
    friction: 0.45,
    roughness: 0.78,
    metalness: 0.0,
    patternType: 'solid',
    description: 'Breathable slub-textured open weave with organic wrinkles and crisp summer folds.',
  },
  {
    id: 'merino-wool',
    name: 'Merino Knit Wool',
    category: 'Knit',
    color: '#b45309',
    density: 280,
    stretchStiffness: 0.65,
    bendingStiffness: 0.35,
    friction: 0.5,
    roughness: 0.8,
    metalness: 0.0,
    patternType: 'rib',
    description: 'Fine-gauge resilient wool with cozy stretch recovery and soft natural volume.',
  },
  {
    id: 'tech-ripstop',
    name: 'Technical Ripstop Nylon',
    category: 'Technical',
    color: '#0284c7',
    density: 120,
    stretchStiffness: 0.99,
    bendingStiffness: 0.22,
    friction: 0.3,
    roughness: 0.38,
    metalness: 0.15,
    patternType: 'grid',
    description: 'Ultralight water-repellent grid-weave shell used for streetwear windbreakers.',
  },
  {
    id: 'crushed-velvet',
    name: 'Luxe Crushed Velvet',
    category: 'Luxury',
    color: '#701a75',
    density: 320,
    stretchStiffness: 0.82,
    bendingStiffness: 0.18,
    friction: 0.6,
    roughness: 0.65,
    metalness: 0.3,
    patternType: 'solid',
    description: 'Plush directional pile reflecting light dynamically across drapery folds.',
  },
  {
    id: 'sheer-chiffon',
    name: 'Ethereal Sheer Chiffon',
    category: 'Luxury',
    color: '#e0e7ff',
    density: 65,
    stretchStiffness: 0.96,
    bendingStiffness: 0.015,
    friction: 0.2,
    roughness: 0.3,
    metalness: 0.05,
    patternType: 'solid',
    description: 'Featherweight transparent plain weave with supreme fluid drapery.',
  },
  {
    id: 'sport-spandex',
    name: 'Performance 4-Way Spandex',
    category: 'Technical',
    color: '#10b981',
    density: 230,
    stretchStiffness: 0.45,
    bendingStiffness: 0.08,
    friction: 0.35,
    roughness: 0.45,
    metalness: 0.1,
    patternType: 'solid',
    description: 'High compression 4-way stretch fabric hugging body contours tightly without sag.',
  },
  {
    id: 'vintage-corduroy',
    name: 'Wide-Wale Vintage Corduroy',
    category: 'Woven',
    color: '#78350f',
    density: 410,
    stretchStiffness: 0.94,
    bendingStiffness: 0.68,
    friction: 0.6,
    roughness: 0.85,
    metalness: 0.0,
    patternType: 'stripes',
    description: 'Distinctive ribbed cut-pile ridges delivering rich tactile depth and structure.',
  },
];

// ==========================================
// 1. Classic Crewneck T-Shirt Preset
// ==========================================
export function createTshirtPreset(): { pieces: PatternPiece[]; seams: SeamConnection[] } {
  // Real French curve pattern for front bodice
  const frontPoints = [
    { id: 'f0', x: -135, y: -215 }, // Left shoulder tip
    { id: 'f1', x: -65, y: -245 },  // Left neck
    { id: 'f2', x: -30, y: -225 },  // Front neck curve
    { id: 'f3', x: 0, y: -205 },    // Center neck drop
    { id: 'f4', x: 30, y: -225 },
    { id: 'f5', x: 65, y: -245 },   // Right neck
    { id: 'f6', x: 135, y: -215 },  // Right shoulder tip
    { id: 'f7', x: 145, y: -165 },  // Right armhole curve
    { id: 'f8', x: 128, y: -95 },   // Right armscye base
    { id: 'f9', x: 125, y: 30 },    // Right waist contour
    { id: 'f10', x: 130, y: 180 },  // Right hem
    { id: 'f11', x: -130, y: 180 }, // Left hem
    { id: 'f12', x: -125, y: 30 },  // Left waist contour
    { id: 'f13', x: -128, y: -95 }, // Left armscye base
    { id: 'f14', x: -145, y: -165 }, // Left armhole curve
  ];

  const backPoints = [
    { id: 'b0', x: -135, y: -215 }, // Left shoulder tip
    { id: 'b1', x: -65, y: -245 },  // Left neck
    { id: 'b2', x: 0, y: -238 },    // High back neck curve
    { id: 'b3', x: 65, y: -245 },   // Right neck
    { id: 'b4', x: 135, y: -215 },  // Right shoulder tip
    { id: 'b5', x: 142, y: -165 },  // Right armhole
    { id: 'b6', x: 128, y: -95 },   // Right armscye base
    { id: 'b7', x: 125, y: 30 },    // Right waist contour
    { id: 'b8', x: 130, y: 180 },   // Right hem
    { id: 'b9', x: -130, y: 180 },  // Left hem
    { id: 'b10', x: -125, y: 30 },  // Left waist contour
    { id: 'b11', x: -128, y: -95 }, // Left armscye base
    { id: 'b12', x: -142, y: -165 }, // Left armhole
  ];

  // Anatomical curved short sleeve cap (bell crown)
  const sleeveLPoints = [
    { id: 'sl0', x: -90, y: -15 },  // Underarm left
    { id: 'sl1', x: -80, y: -55 },  // Lower cap curve
    { id: 'sl2', x: -45, y: -85 },  // Upper cap curve
    { id: 'sl3', x: 0, y: -100 },   // Sleeve crown apex (puncak lengan)
    { id: 'sl4', x: 45, y: -85 },   // Upper cap curve
    { id: 'sl5', x: 80, y: -55 },   // Lower cap curve
    { id: 'sl6', x: 90, y: -15 },   // Underarm right
    { id: 'sl7', x: 75, y: 80 },    // Sleeve hem opening right
    { id: 'sl8', x: 0, y: 82 },     // Sleeve hem center
    { id: 'sl9', x: -75, y: 80 },   // Sleeve hem opening left
  ];

  const sleeveRPoints = JSON.parse(JSON.stringify(sleeveLPoints));

  // Ribbed Crewneck Collar Band (Kerah Rib)
  const collarPoints = [
    { id: 'c0', x: -105, y: -12 },
    { id: 'c1', x: 105, y: -12 },
    { id: 'c2', x: 105, y: 12 },
    { id: 'c3', x: -105, y: 12 },
  ];

  const pieces: PatternPiece[] = [
    {
      id: 'piece-front',
      name: 'Front Bodice',
      points: frontPoints,
      position: { x: 170, y: 260 },
      rotation: 0,
      color: '#38bdf8',
      placement: { origin3D: [0, 0.4, 0.16], rotation3D: [0, 0, 0] },
      graphics: [
        {
          id: 'g-logo',
          name: 'Chest Brandmark',
          type: 'text',
          content: 'OPENCLO ATELIER',
          x: 0,
          y: -130,
          scale: 1.0,
          rotation: 0,
          color: '#ffffff',
          fontSize: 11,
          opacity: 0.9,
        },
      ],
    },
    {
      id: 'piece-back',
      name: 'Back Bodice',
      points: backPoints,
      position: { x: 440, y: 260 },
      rotation: 0,
      color: '#818cf8',
      placement: { origin3D: [0, 0.4, -0.10], rotation3D: [0, Math.PI, 0] },
    },
    {
      id: 'piece-sleeve-l',
      name: 'Left Sleeve',
      points: sleeveLPoints,
      position: { x: 700, y: 180 },
      rotation: 0,
      color: '#06b6d4',
      placement: { origin3D: [0.35, 0.35, 0], rotation3D: [0, 0, -Math.PI / 4] },
    },
    {
      id: 'piece-sleeve-r',
      name: 'Right Sleeve',
      points: sleeveRPoints,
      position: { x: 700, y: 390 },
      rotation: 0,
      color: '#06b6d4',
      placement: { origin3D: [-0.35, 0.35, 0], rotation3D: [0, 0, Math.PI / 4] },
    },
    {
      id: 'piece-collar',
      name: 'Ribbed Crewneck Collar',
      points: collarPoints,
      position: { x: 300, y: 530 },
      rotation: 0,
      color: '#e2e8f0',
      placement: { origin3D: [0, 0.55, 0.05], rotation3D: [0, 0, 0] },
    },
  ];

  const F = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-front', points: frontPoints, edgeIndex, reverse });
  const B = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-back', points: backPoints, edgeIndex, reverse });
  const SL = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-sleeve-l', points: sleeveLPoints, edgeIndex, reverse });
  const SR = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-sleeve-r', points: sleeveRPoints, edgeIndex, reverse });
  const CO = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-collar', points: collarPoints, edgeIndex, reverse });

  const seams: SeamConnection[] = [
    ...sewChain('seam-shoulder-l', [F(0)], [B(0)], 'single-needle'),
    ...sewChain('seam-shoulder-r', [F(5)], [B(3)], 'single-needle'),
    ...sewChain('seam-side-r', [F(8), F(9)], [B(6), B(7)]),
    ...sewChain('seam-side-l', [F(11), F(12)], [B(9), B(10)]),
    ...sewChain('seam-armhole-l-front', [SL(3), SL(4), SL(5)], [F(6), F(7)]),
    ...sewChain('seam-armhole-l-back', [SL(2, true), SL(1, true), SL(0, true)], [B(4), B(5)]),
    ...sewChain('seam-armhole-r-front', [SR(3), SR(4), SR(5)], [F(14, true), F(13, true)]),
    ...sewChain('seam-armhole-r-back', [SR(2, true), SR(1, true), SR(0, true)], [B(12, true), B(11, true)]),
    ...sewChain('seam-underarm-l', [SL(6)], [SL(9, true)]),
    ...sewChain('seam-underarm-r', [SR(6)], [SR(9, true)]),
    ...sewChain('seam-collar', [CO(2)], [F(4, true), F(3, true), F(2, true), F(1, true), B(1), B(2)], 'single-needle'),
  ];

  return { pieces, seams };
}

// ==========================================
// 2. Summer A-Line Dress Preset
// ==========================================
export function createDressPreset(): { pieces: PatternPiece[]; seams: SeamConnection[] } {
  // Realistic A-line dress with fitted bodice, flared skirt, and proper neckline curves
  const frontPoints = [
    { id: 'df0', x: -118, y: -225 }, // Left shoulder tip
    { id: 'df1', x: -55, y: -248 },  // Left neck slope
    { id: 'df2', x: -25, y: -228 },  // Left neck curve
    { id: 'df3', x: 0, y: -195 },    // Center front V-neck drop
    { id: 'df4', x: 25, y: -228 },   // Right neck curve
    { id: 'df5', x: 55, y: -248 },   // Right neck slope
    { id: 'df6', x: 118, y: -225 },  // Right shoulder tip
    { id: 'df7', x: 130, y: -170 },  // Right armhole upper
    { id: 'df8', x: 115, y: -95 },   // Right armscye base
    { id: 'df9', x: 110, y: -20 },   // Right waist (fitted)
    { id: 'df10', x: 135, y: 80 },   // Right hip flare start
    { id: 'df11', x: 185, y: 360 },  // Right hem flare
    { id: 'df12', x: -185, y: 360 }, // Left hem flare
    { id: 'df13', x: -135, y: 80 },  // Left hip flare start
    { id: 'df14', x: -110, y: -20 }, // Left waist (fitted)
    { id: 'df15', x: -115, y: -95 }, // Left armscye base
    { id: 'df16', x: -130, y: -170 }, // Left armhole upper
  ];

  const backPoints = [
    { id: 'db0', x: -118, y: -225 },
    { id: 'db1', x: -55, y: -248 },
    { id: 'db2', x: 0, y: -240 },    // High back neck (shallow scoop)
    { id: 'db3', x: 55, y: -248 },
    { id: 'db4', x: 118, y: -225 },
    { id: 'db5', x: 130, y: -170 },
    { id: 'db6', x: 115, y: -95 },
    { id: 'db7', x: 110, y: -20 },
    { id: 'db8', x: 135, y: 80 },
    { id: 'db9', x: 185, y: 360 },
    { id: 'db10', x: -185, y: 360 },
    { id: 'db11', x: -135, y: 80 },
    { id: 'db12', x: -110, y: -20 },
    { id: 'db13', x: -115, y: -95 },
    { id: 'db14', x: -130, y: -170 },
  ];

  const pieces: PatternPiece[] = [
    {
      id: 'piece-front',
      name: 'Dress Front Panel',
      points: frontPoints,
      position: { x: 190, y: 290 },
      rotation: 0,
      color: '#ec4899',
      placement: { origin3D: [0, 0.4, 0.16], rotation3D: [0, 0, 0] },
    },
    {
      id: 'piece-back',
      name: 'Dress Back Panel',
      points: backPoints,
      position: { x: 490, y: 290 },
      rotation: 0,
      color: '#f43f5e',
      placement: { origin3D: [0, 0.4, -0.10], rotation3D: [0, Math.PI, 0] },
    },
  ];

  const seams: SeamConnection[] = [
    {
      id: 'seam-dress-shoulder-l',
      edgeA: { pieceId: 'piece-front', edgeIndex: 0 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 0 },
      strength: 1.0,
      stitchType: 'single-needle',
    },
    {
      id: 'seam-dress-shoulder-r',
      edgeA: { pieceId: 'piece-front', edgeIndex: 5 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 3 },
      strength: 1.0,
      stitchType: 'single-needle',
    },
    {
      id: 'seam-dress-side-r',
      edgeA: { pieceId: 'piece-front', edgeIndex: 10 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 8 },
      strength: 1.0,
      stitchType: 'overlock',
    },
    {
      id: 'seam-dress-side-l',
      edgeA: { pieceId: 'piece-front', edgeIndex: 12 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 10 },
      strength: 1.0,
      stitchType: 'overlock',
    },
  ];

  return { pieces, seams };
}

// ==========================================
// 3. Urban Streetwear Hoodie Preset
// ==========================================
export function createHoodiePreset(): { pieces: PatternPiece[]; seams: SeamConnection[] } {
  const frontPoints = [
    { id: 'hf0', x: -160, y: -230 }, // Left drop shoulder
    { id: 'hf1', x: -70, y: -250 },  // Left neck
    { id: 'hf2', x: -30, y: -225 },
    { id: 'hf3', x: 0, y: -195 },    // Center neck
    { id: 'hf4', x: 30, y: -225 },
    { id: 'hf5', x: 70, y: -250 },   // Right neck
    { id: 'hf6', x: 160, y: -230 },  // Right drop shoulder
    { id: 'hf7', x: 168, y: -165 },  // Right armhole
    { id: 'hf8', x: 155, y: -80 },   // Armhole base
    { id: 'hf9', x: 155, y: 220 },   // Right hem
    { id: 'hf10', x: -155, y: 220 }, // Left hem
    { id: 'hf11', x: -155, y: -80 },
    { id: 'hf12', x: -168, y: -165 },
  ];

  const backPoints = [
    { id: 'hb0', x: -160, y: -230 },
    { id: 'hb1', x: -70, y: -250 },
    { id: 'hb2', x: 0, y: -240 },
    { id: 'hb3', x: 70, y: -250 },
    { id: 'hb4', x: 160, y: -230 },
    { id: 'hb5', x: 168, y: -165 },
    { id: 'hb6', x: 155, y: -80 },
    { id: 'hb7', x: 155, y: 220 },
    { id: 'hb8', x: -155, y: 220 },
    { id: 'hb9', x: -155, y: -80 },
    { id: 'hb10', x: -168, y: -165 },
  ];

  const pocketPoints = [
    { id: 'pk0', x: -75, y: -30 },  // Top edge
    { id: 'pk1', x: 75, y: -30 },
    { id: 'pk2', x: 115, y: 40 },  // Angled pocket hand opening
    { id: 'pk3', x: 115, y: 110 }, // Bottom side
    { id: 'pk4', x: -115, y: 110 },
    { id: 'pk5', x: -115, y: 40 },
  ];

  const hoodPoints = [
    { id: 'hd0', x: -80, y: -150 },
    { id: 'hd1', x: 45, y: -150 },
    { id: 'hd2', x: 90, y: -70 },
    { id: 'hd3', x: 90, y: 55 },
    { id: 'hd4', x: -85, y: 65 },
    { id: 'hd5', x: -100, y: -55 },
  ];
  const pocketPlacement = pocketPoints.map((point, index) => ({ ...point, id: `pocket-mark-${index}`, y: point.y + 90 }));
  pocketPlacement.push({ ...pocketPlacement[0], id: 'pocket-mark-close' });

  const sleeveLPoints = [
    { id: 'hsl0', x: -105, y: -20 },
    { id: 'hsl1', x: -90, y: -65 },
    { id: 'hsl2', x: 0, y: -90 },
    { id: 'hsl3', x: 90, y: -65 },
    { id: 'hsl4', x: 105, y: -20 },
    { id: 'hsl5', x: 65, y: 160 }, // Long sleeve wrist cuff
    { id: 'hsl6', x: -65, y: 160 },
  ];

  const sleeveRPoints = JSON.parse(JSON.stringify(sleeveLPoints));

  const pieces: PatternPiece[] = [
    {
      id: 'piece-front',
      name: 'Hoodie Front Torso',
      points: frontPoints,
      position: { x: 180, y: 260 },
      rotation: 0,
      color: '#475569',
      placement: { origin3D: [0, 0.4, 0.17], rotation3D: [0, 0, 0] },
      internalLines: [{ id: 'pocket-placement', type: 'pocket', points: pocketPlacement }],
      graphics: [
        {
          id: 'h-print',
          name: 'Box Logo',
          type: 'text',
          content: 'CLO // STUDIO 2026',
          x: 0,
          y: -110,
          scale: 1.1,
          rotation: 0,
          color: '#f8fafc',
          fontSize: 12,
          opacity: 0.95,
        },
      ],
    },
    {
      id: 'piece-back',
      name: 'Hoodie Back Torso',
      points: backPoints,
      position: { x: 480, y: 260 },
      rotation: 0,
      color: '#334155',
      placement: { origin3D: [0, 0.4, -0.11], rotation3D: [0, Math.PI, 0] },
    },
    {
      id: 'piece-pocket',
      name: 'Kangaroo Pocket',
      points: pocketPoints,
      position: { x: 180, y: 440 },
      rotation: 0,
      color: '#64748b',
      placement: { origin3D: [0, 0.2, 0.18], rotation3D: [0, 0, 0] },
    },
    {
      id: 'piece-hood-l',
      name: 'Left Hood Side',
      points: hoodPoints,
      position: { x: 330, y: 90 },
      rotation: 0,
      color: '#94a3b8',
      placement: { origin3D: [0.11, 0.6, 0.0], rotation3D: [0, 0, 0], surface: 'hood' },
    },
    {
      id: 'piece-hood-r',
      name: 'Right Hood Side',
      points: hoodPoints.map((point) => ({ ...point })),
      position: { x: 560, y: 90 },
      rotation: 0,
      color: '#94a3b8',
      placement: { origin3D: [-0.11, 0.6, 0.0], rotation3D: [0, 0, 0], surface: 'hood' },
    },
    {
      id: 'piece-sleeve-l',
      name: 'Left Long Sleeve',
      points: sleeveLPoints,
      position: { x: 740, y: 190 },
      rotation: 0,
      color: '#475569',
      placement: { origin3D: [0.42, 0.3, 0], rotation3D: [0, 0, -Math.PI / 4] },
    },
    {
      id: 'piece-sleeve-r',
      name: 'Right Long Sleeve',
      points: sleeveRPoints,
      position: { x: 740, y: 430 },
      rotation: 0,
      color: '#475569',
      placement: { origin3D: [-0.42, 0.3, 0], rotation3D: [0, 0, Math.PI / 4] },
    },
  ];

  const F = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-front', points: frontPoints, edgeIndex, reverse });
  const B = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-back', points: backPoints, edgeIndex, reverse });
  const SL = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-sleeve-l', points: sleeveLPoints, edgeIndex, reverse });
  const SR = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-sleeve-r', points: sleeveRPoints, edgeIndex, reverse });
  const PK = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-pocket', points: pocketPoints, edgeIndex, reverse });
  const HD = (side: 'l' | 'r', edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: `piece-hood-${side}`, points: hoodPoints, edgeIndex, reverse });
  const PA = (edgeIndex: number): ChainRef => ({ pieceId: 'piece-front', points: pocketPlacement, edgeIndex, internalLineId: 'pocket-placement' });

  const seams: SeamConnection[] = [
    ...sewChain('seam-hoodie-sh-l', [F(0)], [B(0)], 'double-needle', 1.2),
    ...sewChain('seam-hoodie-sh-r', [F(5)], [B(3)], 'double-needle', 1.2),
    ...sewChain('seam-hoodie-sd-r', [F(8)], [B(6)], 'overlock', 1.2),
    ...sewChain('seam-hoodie-sd-l', [F(10)], [B(8)], 'overlock', 1.2),
    ...sewChain('seam-hoodie-armhole-l-front', [SL(2), SL(3)], [F(6), F(7)]),
    ...sewChain('seam-hoodie-armhole-l-back', [SL(1, true), SL(0, true)], [B(4), B(5)]),
    ...sewChain('seam-hoodie-armhole-r-front', [SR(2), SR(3)], [F(12, true), F(11, true)]),
    ...sewChain('seam-hoodie-armhole-r-back', [SR(1, true), SR(0, true)], [B(10, true), B(9, true)]),
    ...sewChain('seam-hoodie-underarm-l', [SL(4)], [SL(6, true)]),
    ...sewChain('seam-hoodie-underarm-r', [SR(4)], [SR(6, true)]),
    ...sewChain('seam-hoodie-hood-l', [HD('l', 3)], [B(2), F(4, true), F(3, true)], 'double-needle', 1.2),
    ...sewChain('seam-hoodie-hood-r', [HD('r', 3)], [B(1, true), F(1), F(2)], 'double-needle', 1.2),
    ...[0, 1, 2].flatMap((edge) => sewChain(`seam-hoodie-center-${edge}`, [HD('l', edge)], [HD('r', edge)], 'double-needle', 1.2)),
    ...[0, 2, 3, 4].flatMap((edge) => sewChain(`seam-hoodie-pocket-${edge}`, [PK(edge)], [PA(edge)], 'topstitch', 1.2)),
  ];

  return { pieces, seams };
}

// ==========================================
// 4. Zip Bomber Jacket Preset
// ==========================================
export function createBomberJacketPreset(): { pieces: PatternPiece[]; seams: SeamConnection[] } {
  const frontLeft = [
    { id: 'bl0', x: -140, y: -220 },
    { id: 'bl1', x: -60, y: -245 },
    { id: 'bl2', x: 0, y: -215 },
    { id: 'bl3', x: 0, y: 190 },
    { id: 'bl4', x: -140, y: 190 },
    { id: 'bl5', x: -135, y: -90 },
  ];

  const frontRight = [
    { id: 'br0', x: 0, y: -215 },
    { id: 'br1', x: 60, y: -245 },
    { id: 'br2', x: 140, y: -220 },
    { id: 'br3', x: 135, y: -90 },
    { id: 'br4', x: 140, y: 190 },
    { id: 'br5', x: 0, y: 190 },
  ];

  const backPoints = [
    { id: 'bb0', x: -140, y: -220 },
    { id: 'bb1', x: -60, y: -245 },
    { id: 'bb2', x: 0, y: -235 },
    { id: 'bb3', x: 60, y: -245 },
    { id: 'bb4', x: 140, y: -220 },
    { id: 'bb5', x: 135, y: -90 },
    { id: 'bb6', x: 140, y: 190 },
    { id: 'bb7', x: -140, y: 190 },
    { id: 'bb8', x: -135, y: -90 },
  ];

  const sleeveLPoints = [
    { id: 'bms0', x: -105, y: -20 },
    { id: 'bms1', x: -90, y: -65 },
    { id: 'bms2', x: 0, y: -90 },
    { id: 'bms3', x: 90, y: -65 },
    { id: 'bms4', x: 105, y: -20 },
    { id: 'bms5', x: 65, y: 160 },
    { id: 'bms6', x: -65, y: 160 },
  ];
  const sleeveRPoints = JSON.parse(JSON.stringify(sleeveLPoints));

  const collarPoints = [
    { id: 'bmc0', x: -95, y: -15 },
    { id: 'bmc1', x: 95, y: -15 },
    { id: 'bmc2', x: 95, y: 15 },
    { id: 'bmc3', x: -95, y: 15 },
  ];

  const pieces: PatternPiece[] = [
    {
      id: 'piece-bomber-front-l',
      name: 'Bomber Left Front Panel',
      points: frontLeft,
      position: { x: 140, y: 260 },
      rotation: 0,
      color: '#0f766e',
      placement: { origin3D: [-0.08, 0.4, 0.16], rotation3D: [0, 0, 0] },
    },
    {
      id: 'piece-bomber-front-r',
      name: 'Bomber Right Front Panel',
      points: frontRight,
      position: { x: 300, y: 260 },
      rotation: 0,
      color: '#0d9488',
      placement: { origin3D: [0.08, 0.4, 0.16], rotation3D: [0, 0, 0] },
    },
    {
      id: 'piece-bomber-back',
      name: 'Bomber Back Panel',
      points: backPoints,
      position: { x: 510, y: 260 },
      rotation: 0,
      color: '#115e59',
      placement: { origin3D: [0, 0.4, -0.11], rotation3D: [0, Math.PI, 0] },
    },
    {
      id: 'piece-bomber-sleeve-l',
      name: 'Bomber Left Long Sleeve',
      points: sleeveLPoints,
      position: { x: 740, y: 190 },
      rotation: 0,
      color: '#0f766e',
      placement: { origin3D: [0.42, 0.3, 0], rotation3D: [0, 0, -Math.PI / 4] },
    },
    {
      id: 'piece-bomber-sleeve-r',
      name: 'Bomber Right Long Sleeve',
      points: sleeveRPoints,
      position: { x: 740, y: 430 },
      rotation: 0,
      color: '#0f766e',
      placement: { origin3D: [-0.42, 0.3, 0], rotation3D: [0, 0, Math.PI / 4] },
    },
    {
      id: 'piece-bomber-collar',
      name: 'Bomber Ribbed Baseball Collar',
      points: collarPoints,
      position: { x: 320, y: 80 },
      rotation: 0,
      color: '#134e4a',
      placement: { origin3D: [0, 0.55, 0.05], rotation3D: [0, 0, 0] },
    },
  ];

  const FL = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-bomber-front-l', points: frontLeft, edgeIndex, reverse });
  const FR = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-bomber-front-r', points: frontRight, edgeIndex, reverse });
  const BK = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-bomber-back', points: backPoints, edgeIndex, reverse });
  const SL = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-bomber-sleeve-l', points: sleeveLPoints, edgeIndex, reverse });
  const SR = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-bomber-sleeve-r', points: sleeveRPoints, edgeIndex, reverse });
  const CO = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-bomber-collar', points: collarPoints, edgeIndex, reverse });

  const seams: SeamConnection[] = [
    ...sewChain('seam-bomber-zipper', [FL(2)], [FR(5)], 'double-needle', 1.5),
    ...sewChain('seam-bomber-sh-l', [FL(0)], [BK(0)], 'double-needle', 1.3),
    ...sewChain('seam-bomber-sh-r', [FR(1)], [BK(3)], 'double-needle', 1.3),
    ...sewChain('seam-bomber-sd-l', [FL(4)], [BK(7)], 'single-needle', 1.2),
    ...sewChain('seam-bomber-sd-r', [FR(3)], [BK(5)], 'single-needle', 1.2),
    ...sewChain('seam-bomber-armhole-l-front', [SL(2), SL(3)], [FR(2)]),
    ...sewChain('seam-bomber-armhole-l-back', [SL(1, true), SL(0, true)], [BK(4)]),
    ...sewChain('seam-bomber-armhole-r-front', [SR(2), SR(3)], [FL(5, true)]),
    ...sewChain('seam-bomber-armhole-r-back', [SR(1, true), SR(0, true)], [BK(8, true)]),
    ...sewChain('seam-bomber-underarm-l', [SL(4)], [SL(6, true)]),
    ...sewChain('seam-bomber-underarm-r', [SR(4)], [SR(6, true)]),
    ...sewChain('seam-bomber-collar', [CO(2)], [FR(0, true), FL(1, true), BK(1), BK(2)], 'single-needle', 1.2),
  ];

  return { pieces, seams };
}

// ==========================================
// 5. Fitted Athletic Tank Top Preset
// ==========================================
export function createTankTopPreset(): { pieces: PatternPiece[]; seams: SeamConnection[] } {
  const frontPoints = [
    { id: 'tf0', x: -85, y: -220 },
    { id: 'tf1', x: -45, y: -240 },
    { id: 'tf2', x: 0, y: -160 },
    { id: 'tf3', x: 45, y: -240 },
    { id: 'tf4', x: 85, y: -220 },
    { id: 'tf5', x: 125, y: -80 },
    { id: 'tf6', x: 120, y: 140 },
    { id: 'tf7', x: -120, y: 140 },
    { id: 'tf8', x: -125, y: -80 },
  ];

  const backPoints = [
    { id: 'tb0', x: -85, y: -220 },
    { id: 'tb1', x: -45, y: -240 },
    { id: 'tb2', x: 0, y: -210 },
    { id: 'tb3', x: 45, y: -240 },
    { id: 'tb4', x: 85, y: -220 },
    { id: 'tb5', x: 125, y: -80 },
    { id: 'tb6', x: 120, y: 140 },
    { id: 'tb7', x: -120, y: 140 },
    { id: 'tb8', x: -125, y: -80 },
  ];

  const pieces: PatternPiece[] = [
    {
      id: 'piece-front',
      name: 'Tank Front',
      points: frontPoints,
      position: { x: 160, y: 250 },
      rotation: 0,
      color: '#06b6d4',
      placement: { origin3D: [0, 0.4, 0.16], rotation3D: [0, 0, 0] },
    },
    {
      id: 'piece-back',
      name: 'Tank Back',
      points: backPoints,
      position: { x: 420, y: 250 },
      rotation: 0,
      color: '#0284c7',
      placement: { origin3D: [0, 0.4, -0.10], rotation3D: [0, Math.PI, 0] },
    },
  ];

  const seams: SeamConnection[] = [
    {
      id: 'seam-tank-shoulder-l',
      edgeA: { pieceId: 'piece-front', edgeIndex: 0 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 0 },
      strength: 1.0,
      stitchType: 'flatlock',
    },
    {
      id: 'seam-tank-shoulder-r',
      edgeA: { pieceId: 'piece-front', edgeIndex: 3 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 3 },
      strength: 1.0,
      stitchType: 'flatlock',
    },
    {
      id: 'seam-tank-side-r',
      edgeA: { pieceId: 'piece-front', edgeIndex: 5 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 5 },
      strength: 1.0,
      stitchType: 'flatlock',
    },
    {
      id: 'seam-tank-side-l',
      edgeA: { pieceId: 'piece-front', edgeIndex: 7 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 7 },
      strength: 1.0,
      stitchType: 'flatlock',
    },
  ];

  return { pieces, seams };
}

// ==========================================
// 6. Trendy Cropped Top Preset
// ==========================================
export function createCropTopPreset(): { pieces: PatternPiece[]; seams: SeamConnection[] } {
  const frontPoints = [
    { id: 'cf0', x: -130, y: -220 },
    { id: 'cf1', x: -55, y: -250 },
    { id: 'cf2', x: 0, y: -190 },
    { id: 'cf3', x: 55, y: -250 },
    { id: 'cf4', x: 130, y: -220 },
    { id: 'cf5', x: 120, y: -100 },
    { id: 'cf6', x: 115, y: 30 },
    { id: 'cf7', x: -115, y: 30 },
    { id: 'cf8', x: -120, y: -100 },
  ];

  const backPoints = [
    { id: 'cb0', x: -130, y: -220 },
    { id: 'cb1', x: -55, y: -250 },
    { id: 'cb2', x: 0, y: -230 },
    { id: 'cb3', x: 55, y: -250 },
    { id: 'cb4', x: 130, y: -220 },
    { id: 'cb5', x: 120, y: -100 },
    { id: 'cb6', x: 115, y: 30 },
    { id: 'cb7', x: -115, y: 30 },
    { id: 'cb8', x: -120, y: -100 },
  ];

  const pieces: PatternPiece[] = [
    {
      id: 'piece-front',
      name: 'Crop Top Front',
      points: frontPoints,
      position: { x: 160, y: 240 },
      rotation: 0,
      color: '#a855f7',
      placement: { origin3D: [0, 0.4, 0.16], rotation3D: [0, 0, 0] },
    },
    {
      id: 'piece-back',
      name: 'Crop Top Back',
      points: backPoints,
      position: { x: 420, y: 240 },
      rotation: 0,
      color: '#9333ea',
      placement: { origin3D: [0, 0.4, -0.10], rotation3D: [0, Math.PI, 0] },
    },
  ];

  const seams: SeamConnection[] = [
    {
      id: 'seam-crop-shoulder-l',
      edgeA: { pieceId: 'piece-front', edgeIndex: 0 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 0 },
      strength: 1.0,
      stitchType: 'overlock',
    },
    {
      id: 'seam-crop-shoulder-r',
      edgeA: { pieceId: 'piece-front', edgeIndex: 3 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 3 },
      strength: 1.0,
      stitchType: 'overlock',
    },
    {
      id: 'seam-crop-side-r',
      edgeA: { pieceId: 'piece-front', edgeIndex: 5 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 5 },
      strength: 1.0,
      stitchType: 'overlock',
    },
    {
      id: 'seam-crop-side-l',
      edgeA: { pieceId: 'piece-front', edgeIndex: 7 },
      edgeB: { pieceId: 'piece-back', edgeIndex: 7 },
      strength: 1.0,
      stitchType: 'overlock',
    },
  ];

  return { pieces, seams };
}

// ==========================================
// 7. Streetwear Boxy Oversized Tee Preset
// ==========================================
export function createOversizedTeePreset(): { pieces: PatternPiece[]; seams: SeamConnection[] } {
  const frontPoints = [
    { id: 'of0', x: -165, y: -215 }, // Left drop shoulder
    { id: 'of1', x: -70, y: -245 },  // Left neck
    { id: 'of2', x: -30, y: -225 },
    { id: 'of3', x: 0, y: -205 },    // Center neck
    { id: 'of4', x: 30, y: -225 },
    { id: 'of5', x: 70, y: -245 },   // Right neck
    { id: 'of6', x: 165, y: -215 },  // Right drop shoulder
    { id: 'of7', x: 175, y: -160 },  // Dropped armhole
    { id: 'of8', x: 155, y: -80 },   // Armhole bottom
    { id: 'of9', x: 160, y: 220 },   // Wide hem
    { id: 'of10', x: -160, y: 220 },
    { id: 'of11', x: -155, y: -80 },
    { id: 'of12', x: -175, y: -160 },
  ];

  const backPoints = [
    { id: 'ob0', x: -165, y: -215 },
    { id: 'ob1', x: -70, y: -245 },
    { id: 'ob2', x: 0, y: -238 },
    { id: 'ob3', x: 70, y: -245 },
    { id: 'ob4', x: 165, y: -215 },
    { id: 'ob5', x: 175, y: -160 },
    { id: 'ob6', x: 155, y: -80 },
    { id: 'ob7', x: 160, y: 220 },
    { id: 'ob8', x: -160, y: 220 },
    { id: 'ob9', x: -155, y: -80 },
    { id: 'ob10', x: -175, y: -160 },
  ];

  const sleeveLPoints = [
    { id: 'osl0', x: -110, y: -20 },
    { id: 'osl1', x: -95, y: -65 },
    { id: 'osl2', x: 0, y: -90 }, // Flatter dropped cap
    { id: 'osl3', x: 95, y: -65 },
    { id: 'osl4', x: 110, y: -20 },
    { id: 'osl5', x: 95, y: 100 },
    { id: 'osl6', x: -95, y: 100 },
  ];

  const sleeveRPoints = JSON.parse(JSON.stringify(sleeveLPoints));

  const collarPoints = [
    { id: 'oc0', x: -115, y: -15 },
    { id: 'oc1', x: 115, y: -15 },
    { id: 'oc2', x: 115, y: 15 },
    { id: 'oc3', x: -115, y: 15 },
  ];

  const pieces: PatternPiece[] = [
    {
      id: 'piece-front',
      name: 'Oversized Front',
      points: frontPoints,
      edgeCurvatures: { 2: { cpx: 0, cpy: 10 }, 3: { cpx: 0, cpy: 10 } },
      position: { x: 190, y: 270 },
      rotation: 0,
      color: '#10b981',
      placement: { origin3D: [0, 0.4, 0.17], rotation3D: [0, 0, 0] },
    },
    {
      id: 'piece-back',
      name: 'Oversized Back',
      points: backPoints,
      position: { x: 480, y: 270 },
      rotation: 0,
      color: '#059669',
      placement: { origin3D: [0, 0.4, -0.11], rotation3D: [0, Math.PI, 0] },
    },
    {
      id: 'piece-sleeve-l',
      name: 'Left Dropped Sleeve',
      points: sleeveLPoints,
      position: { x: 740, y: 190 },
      rotation: 0,
      color: '#34d399',
      placement: { origin3D: [0.38, 0.32, 0], rotation3D: [0, 0, -Math.PI / 4] },
    },
    {
      id: 'piece-sleeve-r',
      name: 'Right Dropped Sleeve',
      points: sleeveRPoints,
      position: { x: 740, y: 400 },
      rotation: 0,
      color: '#34d399',
      placement: { origin3D: [-0.38, 0.32, 0], rotation3D: [0, 0, Math.PI / 4] },
    },
    {
      id: 'piece-collar',
      name: 'Ribbed Collar Band',
      points: collarPoints,
      position: { x: 330, y: 540 },
      rotation: 0,
      color: '#d1fae5',
      placement: { origin3D: [0, 0.55, 0.05], rotation3D: [0, 0, 0] },
    },
  ];

  const F = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-front', points: frontPoints, edgeIndex, reverse });
  const B = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-back', points: backPoints, edgeIndex, reverse });
  const SL = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-sleeve-l', points: sleeveLPoints, edgeIndex, reverse });
  const SR = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-sleeve-r', points: sleeveRPoints, edgeIndex, reverse });
  const CO = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-collar', points: collarPoints, edgeIndex, reverse });

  const seams: SeamConnection[] = [
    ...sewChain('seam-over-shoulder-l', [F(0)], [B(0)], 'single-needle'),
    ...sewChain('seam-over-shoulder-r', [F(5)], [B(3)], 'single-needle'),
    ...sewChain('seam-over-side-r', [F(8)], [B(6)]),
    ...sewChain('seam-over-side-l', [F(10)], [B(8)]),
    ...sewChain('seam-over-armhole-l-front', [SL(2), SL(3)], [F(6), F(7)]),
    ...sewChain('seam-over-armhole-l-back', [SL(1, true), SL(0, true)], [B(4), B(5)]),
    ...sewChain('seam-over-armhole-r-front', [SR(2), SR(3)], [F(12, true), F(11, true)]),
    ...sewChain('seam-over-armhole-r-back', [SR(1, true), SR(0, true)], [B(10, true), B(9, true)]),
    ...sewChain('seam-over-underarm-l', [SL(4)], [SL(6, true)]),
    ...sewChain('seam-over-underarm-r', [SR(4)], [SR(6, true)]),
    ...sewChain('seam-over-collar', [CO(2)], [F(4, true), F(3, true), F(2, true), F(1, true), B(1), B(2)], 'single-needle'),
  ];

  return { pieces, seams };
}

// ==========================================
// 8. Flared A-Line Skirt Preset
// ==========================================
export function createSkirtPreset(): { pieces: PatternPiece[]; seams: SeamConnection[] } {
  const frontPoints = [
    { id: 'sf0', x: -125, y: -100 },
    { id: 'sf1', x: 0, y: -90 },
    { id: 'sf2', x: 125, y: -100 },
    { id: 'sf3', x: 210, y: 220 },
    { id: 'sf4', x: 0, y: 240 },
    { id: 'sf5', x: -210, y: 220 },
  ];

  const backPoints = [
    { id: 'sb0', x: -125, y: -100 },
    { id: 'sb1', x: 0, y: -95 },
    { id: 'sb2', x: 125, y: -100 },
    { id: 'sb3', x: 210, y: 220 },
    { id: 'sb4', x: 0, y: 240 },
    { id: 'sb5', x: -210, y: 220 },
  ];

  const pieces: PatternPiece[] = [
    {
      id: 'piece-front-skirt',
      name: 'Skirt Front',
      points: frontPoints,
      position: { x: 180, y: 250 },
      rotation: 0,
      color: '#f59e0b',
      placement: { origin3D: [0, 0.0, 0.14], rotation3D: [0, 0, 0], anchorY: 1.06 },
    },
    {
      id: 'piece-back-skirt',
      name: 'Skirt Back',
      points: backPoints,
      position: { x: 460, y: 250 },
      rotation: 0,
      color: '#d97706',
      placement: { origin3D: [0, 0.0, -0.10], rotation3D: [0, Math.PI, 0], anchorY: 1.06 },
    },
  ];

  const seams: SeamConnection[] = [
    {
      id: 'seam-skirt-r',
      edgeA: { pieceId: 'piece-front-skirt', edgeIndex: 2 },
      edgeB: { pieceId: 'piece-back-skirt', edgeIndex: 2 },
      strength: 1.0,
      stitchType: 'single-needle',
    },
    {
      id: 'seam-skirt-l',
      edgeA: { pieceId: 'piece-front-skirt', edgeIndex: 5 },
      edgeB: { pieceId: 'piece-back-skirt', edgeIndex: 5 },
      strength: 1.0,
      stitchType: 'single-needle',
    },
  ];

  return { pieces, seams };
}

// ==========================================
// 9. Classic Pique Polo Shirt Preset
// ==========================================
export function createPoloPreset(): { pieces: PatternPiece[]; seams: SeamConnection[] } {
  const frontPoints = [
    { id: 'pf0', x: -140, y: -220 },
    { id: 'pf1', x: -60, y: -248 },
    { id: 'pf2', x: -15, y: -160 }, // Left Placket notch
    { id: 'pf3', x: 15, y: -160 },  // Right Placket notch
    { id: 'pf4', x: 60, y: -248 },
    { id: 'pf5', x: 140, y: -220 },
    { id: 'pf6', x: 125, y: -100 },
    { id: 'pf7', x: 130, y: 190 },
    { id: 'pf8', x: -130, y: 190 },
    { id: 'pf9', x: -125, y: -100 },
  ];

  const backPoints = [
    { id: 'pb0', x: -140, y: -220 },
    { id: 'pb1', x: -60, y: -248 },
    { id: 'pb2', x: 0, y: -240 },
    { id: 'pb3', x: 60, y: -248 },
    { id: 'pb4', x: 140, y: -220 },
    { id: 'pb5', x: 125, y: -100 },
    { id: 'pb6', x: 130, y: 195 },
    { id: 'pb7', x: -130, y: 195 },
    { id: 'pb8', x: -125, y: -100 },
  ];

  const collarPoints = [
    { id: 'pc0', x: -90, y: -30 },
    { id: 'pc1', x: 90, y: -30 },
    { id: 'pc2', x: 110, y: 25 },
    { id: 'pc3', x: -110, y: 25 },
  ];

  const sleeveLPoints = [
    { id: 'psl0', x: -90, y: -15 },
    { id: 'psl1', x: -75, y: -55 },
    { id: 'psl2', x: 0, y: -95 },
    { id: 'psl3', x: 75, y: -55 },
    { id: 'psl4', x: 90, y: -15 },
    { id: 'psl5', x: 75, y: 75 },
    { id: 'psl6', x: -75, y: 75 },
  ];

  const sleeveRPoints = JSON.parse(JSON.stringify(sleeveLPoints));

  const pieces: PatternPiece[] = [
    {
      id: 'piece-front',
      name: 'Polo Front Bodice',
      points: frontPoints,
      position: { x: 180, y: 260 },
      rotation: 0,
      color: '#1e40af',
      placement: { origin3D: [0, 0.4, 0.16], rotation3D: [0, 0, 0] },
    },
    {
      id: 'piece-back',
      name: 'Polo Back Bodice',
      points: backPoints,
      position: { x: 460, y: 260 },
      rotation: 0,
      color: '#1d4ed8',
      placement: { origin3D: [0, 0.4, -0.10], rotation3D: [0, Math.PI, 0] },
    },
    {
      id: 'piece-collar',
      name: 'Ribbed Knit Collar',
      points: collarPoints,
      position: { x: 320, y: 70 },
      rotation: 0,
      color: '#e2e8f0',
      placement: { origin3D: [0, 0.55, 0.05], rotation3D: [0, 0, 0] },
    },
    {
      id: 'piece-sleeve-l',
      name: 'Left Sleeve',
      points: sleeveLPoints,
      position: { x: 720, y: 180 },
      rotation: 0,
      color: '#2563eb',
      placement: { origin3D: [0.35, 0.35, 0], rotation3D: [0, 0, -Math.PI / 4] },
    },
    {
      id: 'piece-sleeve-r',
      name: 'Right Sleeve',
      points: sleeveRPoints,
      position: { x: 720, y: 380 },
      rotation: 0,
      color: '#2563eb',
      placement: { origin3D: [-0.35, 0.35, 0], rotation3D: [0, 0, Math.PI / 4] },
    },
  ];

  const F = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-front', points: frontPoints, edgeIndex, reverse });
  const B = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-back', points: backPoints, edgeIndex, reverse });
  const SL = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-sleeve-l', points: sleeveLPoints, edgeIndex, reverse });
  const SR = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-sleeve-r', points: sleeveRPoints, edgeIndex, reverse });
  const CO = (edgeIndex: number, reverse?: boolean): ChainRef => ({ pieceId: 'piece-collar', points: collarPoints, edgeIndex, reverse });

  const seams: SeamConnection[] = [
    ...sewChain('seam-polo-sh-l', [F(0)], [B(0)], 'single-needle'),
    ...sewChain('seam-polo-sh-r', [F(4)], [B(3)], 'single-needle'),
    ...sewChain('seam-polo-sd-r', [F(6)], [B(5)]),
    ...sewChain('seam-polo-sd-l', [F(8)], [B(7)]),
    ...sewChain('seam-polo-armhole-l-front', [SL(2), SL(3)], [F(5)]),
    ...sewChain('seam-polo-armhole-l-back', [SL(1, true), SL(0, true)], [B(4)]),
    ...sewChain('seam-polo-armhole-r-front', [SR(2), SR(3)], [F(9, true)]),
    ...sewChain('seam-polo-armhole-r-back', [SR(1, true), SR(0, true)], [B(8, true)]),
    ...sewChain('seam-polo-underarm-l', [SL(4)], [SL(6, true)]),
    ...sewChain('seam-polo-underarm-r', [SR(4)], [SR(6, true)]),
    ...sewChain('seam-polo-collar', [CO(2)], [F(3, true), F(2, true), F(1, true), B(1), B(2)], 'double-needle', 1.2),
  ];

  return { pieces, seams };
}

// ==========================================
// Garment Template Library Descriptor
// ==========================================
export interface GarmentTemplate {
  id: string;
  name: string;
  category: 'Tops' | 'Outerwear' | 'Dresses' | 'Skirts' | 'Bottoms';
  description: string;
  piecesCount: number;
  icon: string;
  recommendedFabric: string;
  recommendedColor: string;
  brandInspiration?: string;
  silhouetteType?: 'oversized' | 'relaxed' | 'regular' | 'tailored';
  generator: () => { pieces: PatternPiece[]; seams: SeamConnection[] };
}

export const GARMENT_TEMPLATES: GarmentTemplate[] = [
  {
    id: 'uniqlo-u-boxy-tee',
    name: 'Oversized T-shirt',
    category: 'Tops',
    icon: '👕',
    description: 'Iconic streetwear cut inspired by Christophe Lemaire: dropped shoulders, wide sleeves hitting the elbow, and tight 1.25" thick knit ribbed collar.',
    piecesCount: 5,
    recommendedFabric: 'cotton-jersey',
    recommendedColor: '#262626',
    brandInspiration: 'Uniqlo U LifeWear',
    silhouetteType: 'oversized',
    generator: createOversizedTeePreset,
  },
  {
    id: 'heavyweight-hoodie',
    name: 'Pullover hoodie',
    category: 'Outerwear',
    icon: '🧥',
    description: 'French Terry pullover with a sewn two-panel hood, kangaroo pocket and long tapered sleeves.',
    piecesCount: 7,
    recommendedFabric: 'french-terry',
    recommendedColor: '#3d4a3e',
    brandInspiration: 'GU Heavyweight 400gsm',
    silhouetteType: 'oversized',
    generator: createHoodiePreset,
  },
  {
    id: 'full-zip-hoodie',
    name: 'Pullover hoodie · grey',
    category: 'Outerwear',
    icon: '🧥',
    description: 'Pullover hoodie pattern in grey with a hood and long sleeves.',
    piecesCount: 7,
    recommendedFabric: 'french-terry',
    recommendedColor: '#949ba4',
    brandInspiration: 'Uniqlo LifeWear Sweat',
    silhouetteType: 'relaxed',
    generator: createHoodiePreset,
  },
  {
    id: 'coach-jacket',
    name: 'Bomber jacket',
    category: 'Outerwear',
    icon: '🧥',
    description: 'Minimalist street workwear jacket featuring a classic pointed turn-down collar, snap-button / zip placket, welt hand pockets, and straight hem.',
    piecesCount: 6,
    recommendedFabric: 'heavy-denim',
    recommendedColor: '#1a2332',
    brandInspiration: 'Uniqlo Utility Workwear',
    silhouetteType: 'relaxed',
    generator: createBomberJacketPreset,
  },
  {
    id: 'pique-polo',
    name: 'Polo shirt',
    category: 'Tops',
    icon: '👔',
    description: 'Polo pattern with a ribbed collar, front neckline opening and short sleeves.',
    piecesCount: 5,
    recommendedFabric: 'cotton-jersey',
    recommendedColor: '#f4f1ea',
    brandInspiration: 'Uniqlo Dry-EX Pique',
    silhouetteType: 'regular',
    generator: createPoloPreset,
  },
  {
    id: 'camp-shirt',
    name: 'Crewneck T-shirt · sand',
    category: 'Tops',
    icon: '👔',
    description: 'Classic crewneck T-shirt pattern in a warm sand color.',
    piecesCount: 5,
    recommendedFabric: 'cotton-jersey',
    recommendedColor: '#c2a68c',
    brandInspiration: 'Uniqlo Open Collar Broadcloth',
    silhouetteType: 'relaxed',
    generator: createTshirtPreset,
  },
  {
    id: 'tshirt',
    name: 'Classic T-shirt',
    category: 'Tops',
    icon: '👕',
    description: 'Everyday staple classic fit crewneck t-shirt with tailored shoulder line, neat armhole drape, and single-needle finish.',
    piecesCount: 5,
    recommendedFabric: 'cotton-jersey',
    recommendedColor: '#ffffff',
    brandInspiration: 'Uniqlo Supima Cotton',
    silhouetteType: 'regular',
    generator: createTshirtPreset,
  },
  {
    id: 'cargo-pants',
    name: 'A-line skirt',
    category: 'Skirts',
    icon: '👗',
    description: 'Two-panel flared skirt, sewn along the sides and supported at the waist.',
    piecesCount: 2,
    recommendedFabric: 'heavy-denim',
    recommendedColor: '#262626',
    brandInspiration: 'GU Utility Parachute',
    silhouetteType: 'oversized',
    generator: createSkirtPreset,
  },
];

// ==========================================
// SVG Production Export
// ==========================================
export function exportPatternsToSvg(
  pieces: PatternPiece[],
  resolvedAssets?: ReadonlyMap<string, string>
): string {
  const valid = pieces.filter((piece) => piece.points.length >= 3);
  const cutting = valid.map(getPieceCuttingGeometry);
  const padding = 12;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const include = (point: { x: number; y: number }) => {
    minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
  };
  valid.forEach((piece, index) => {
    const bounds = getPatternBounds(piece, true), local = getPatternBounds(piece);
    include({ x: bounds.minX, y: bounds.minY }); include({ x: bounds.maxX, y: bounds.maxY });
    const cos = Math.cos(piece.rotation), sin = Math.sin(piece.rotation);
    const world = (p: { x: number; y: number }) => ({ x: piece.position.x + p.x * cos - p.y * sin,
      y: piece.position.y + p.x * sin + p.y * cos });
    cutting[index].cutOutline?.forEach((point) => include(world(point)));
    cutting[index].notches.forEach((line) => { include(world(line.start)); include(world(line.end)); });
    const center = (local.minX + local.maxX) / 2;
    const labelWidth = Math.max(piece.name.length, ...cutting[index].labels.map((label) => label.length)) * 3;
    for (const x of [center - labelWidth / 2, center + labelWidth / 2]) {
      include(world({ x, y: local.minY }));
      include(world({ x, y: local.maxY + 8 + cutting[index].labels.length * 4 }));
    }
  });
  if (!valid.length) minX = minY = maxX = maxY = 0;
  const calibrationX = minX, calibrationY = maxY + 12;
  const width = Math.max(360, maxX - minX) + padding * 2;
  const height = calibrationY + 76 - minY + padding * 2;
  const viewBox = `${minX - padding} ${minY - padding} ${width} ${height}`;
  const escape = (text: string) => text.replace(/[&<>"']/g, (char) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);
  const isDarkFill = (hex?: string) => {
    if (!hex || !/^#[\da-f]{6}$/i.test(hex)) return false;
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return 0.299 * r + 0.587 * g + 0.114 * b < 145;
  };
  const paths = valid.map((piece, index) => {
    let d = `M ${piece.points[0].x} ${piece.points[0].y}`;
    for (let i = 0; i < piece.points.length; i++) {
      const a = piece.points[i], b = piece.points[(i + 1) % piece.points.length];
      const curve = piece.edgeCurvatures?.[i];
      d += curve ? ` Q ${(a.x + b.x) / 2 + curve.cpx} ${(a.y + b.y) / 2 + curve.cpy} ${b.x} ${b.y}`
        : ` L ${b.x} ${b.y}`;
    }
    d += ' Z';
    const clipId = `clip-piece-${index}`;
    const baseFillSvg = piece.fillColor
      ? `<path data-export-background="true" data-base-fill="true" d="${d}" fill="${escape(piece.fillColor)}" stroke="none" />`
      : '';
    const graphicsList = piece.graphics || [];
    const graphicsItems = graphicsList.map((g) => {
      const deg = g.rotation * 180 / Math.PI;
      const flip = g.flipX ? ' scale(-1 1)' : '';
      if (g.type === 'image') {
        const w = (g.width ?? 180) * g.scale;
        const h = (g.height ?? 180) * g.scale;
        const href = (g.assetId && resolvedAssets?.get(g.assetId)) || g.content;
        return `<image href="${escape(href)}" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" preserveAspectRatio="none" transform="translate(${g.x} ${g.y}) rotate(${deg})${flip}" opacity="${g.opacity}" />`;
      }
      return `<text x="0" y="0" transform="translate(${g.x} ${g.y}) rotate(${deg})${flip}" font-size="${(g.fontSize || 12) * g.scale}" fill="${escape(g.color)}" text-anchor="middle" dominant-baseline="central" opacity="${g.opacity}">${escape(g.content)}</text>`;
    }).join('\n');
    const graphicsSvg = graphicsList.length
      ? `<defs><clipPath id="${clipId}"><path d="${d}" /></clipPath></defs>\n      <g clip-path="url(#${clipId})">${graphicsItems}</g>`
      : '';
    const internalSvg = (piece.internalLines || []).filter((line) => line.points.length > 1).map((line) =>
      `<polyline data-line="${escape(line.id)}" points="${line.points.map((point) => `${point.x},${point.y}`).join(' ')}" fill="none" stroke="#64748b" stroke-width="0.3" stroke-dasharray="2 2" />`).join('\n');
    const local = getPatternBounds(piece);
    const centerX = (local.minX + local.maxX) / 2;
    const centerY = (local.minY + local.maxY) / 2;
    const marks = cutting[index];
    const linePath = (lines: { start: { x: number; y: number }; end: { x: number; y: number } }[]) =>
      lines.map((line) => `M ${line.start.x} ${line.start.y} L ${line.end.x} ${line.end.y}`).join(' ');
    const grainlineSvg = marks.grainline ? `<path data-grainline="${piece.cutting?.grainlineAngle}" d="${linePath(getGrainlineSegments(marks.grainline))}" fill="none" stroke="#166534" stroke-width="0.4" />` : '';
    const foldSvg = marks.foldLine ? `<path data-fold-boundary="${piece.cutting!.foldEdges!.join(',')}" d="${linePath([marks.foldLine])}" fill="none" stroke="#9333ea" stroke-width="0.6" stroke-dasharray="3 2" />` : '';
    const notchesSvg = marks.notches.length ? `<path data-notch="registration" d="${linePath(marks.notches)}" fill="none" stroke="#1e293b" stroke-width="0.4" />` : '';
    const cutSvg = marks.cutOutline ? `<polygon data-cut-outline="allowance-added" points="${marks.cutOutline.map((p) => `${p.x},${p.y}`).join(' ')}" fill="none" stroke="#ec4899" stroke-width="0.35" />` : '';
    const centerTextColor = isDarkFill(piece.fillColor) ? '#ffffff' : '#1e293b';
    const qtySvg = piece.cutting
      ? `<text data-cut-quantity="${piece.cutting.quantity}" x="${centerX}" y="${centerY + 4.5}" font-family="sans-serif" font-size="3" fill="${centerTextColor}" text-anchor="middle">${piece.cutting.quantity} x</text>`
      : '';
    const labelsSvg = marks.labels.map((label, i) => `<text x="${centerX}" y="${local.maxY + 6 + i * 4}" font-family="sans-serif" font-size="3" fill="#1e293b" text-anchor="middle">${escape(label)}</text>`).join('\n');
    return `
    <g id="${escape(piece.id)}" transform="translate(${piece.position.x} ${piece.position.y}) rotate(${piece.rotation * 180 / Math.PI})">
      <title>${escape(piece.name)}: ${escape(marks.allowanceMessage)}</title>
      ${baseFillSvg}
      ${graphicsSvg}
      <path data-pattern-outline="allowance-basis" d="${d}" fill="none" stroke="#1e293b" stroke-width="0.4" stroke-linejoin="round" />
      <text data-piece-label="true" x="${centerX}" y="${piece.cutting ? centerY - 1 : centerY}" font-family="sans-serif" font-size="3.5" font-weight="600" fill="${centerTextColor}" text-anchor="middle">${escape(piece.name)}</text>
      ${qtySvg}
      ${internalSvg}
      ${cutSvg}
      ${grainlineSvg}
      ${foldSvg}
      ${notchesSvg}
      ${labelsSvg}
    </g>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${(width / PATTERN_UNITS_PER_CM * 10).toFixed(3)}mm" height="${(height / PATTERN_UNITS_PER_CM * 10).toFixed(3)}mm">
  <title>OpenCLO true-scale pattern export</title>
  <rect data-export-background="true" x="${minX - padding}" y="${minY - padding}" width="${width}" height="${height}" fill="#ffffff" />
  ${paths}
  <rect data-calibration="true" data-calibration-mm="100" x="${calibrationX}" y="${calibrationY}" width="60" height="60" fill="none" stroke="#1e293b" stroke-width="0.4" />
  <g font-family="sans-serif" font-size="3" fill="#1e293b">
    <text x="${calibrationX}" y="${calibrationY + 66}">100 × 100 mm calibration</text>
    <text x="${calibrationX + 72}" y="${calibrationY + 5}">Print at 100% / actual size. Disable fit to page.</text>
    <text x="${calibrationX + 72}" y="${calibrationY + 12}">Measure the square before cutting.</text>
    <text x="${calibrationX + 72}" y="${calibrationY + 24}">Black: original outline. Pink: generated seam allowance.</text>
    <text x="${calibrationX + 72}" y="${calibrationY + 31}">Green: recorded grainline. Short ticks: notch registration.</text>
    <text x="${calibrationX + 72}" y="${calibrationY + 43}">Check that the original outline is the sewing line</text>
    <text x="${calibrationX + 72}" y="${calibrationY + 50}">before adding allowance. Verify fold edges and cut quantities.</text>
    <text x="${calibrationX + 72}" y="${calibrationY + 62}">Purple dashed: place on fabric fold; 0 mm allowance.</text>
    <text x="${calibrationX + 72}" y="${calibrationY + 69}">Recorded only: allowance is not added; review cut lines.</text>
  </g>
</svg>`;
}

export async function exportPatternsToSvgWithAssets(
  pieces: PatternPiece[],
  options: {
    fetchImpl?: typeof fetch;
    signal?: AbortSignal;
    onFallback?: (previewResolutionNames: string[]) => void;
  } = {}
): Promise<string> {
  const graphics: GraphicLayer[] = [];
  for (const piece of pieces) {
    if (piece.points.length >= 3 && piece.graphics?.length) {
      graphics.push(...piece.graphics);
    }
  }
  const resolved = await resolveGraphicAssetDataUrls(graphics, {
    fetchImpl: options.fetchImpl,
    signal: options.signal,
  });
  options.onFallback?.(resolved.previewResolutionNames);
  return exportPatternsToSvg(pieces, resolved.dataUrlsByAssetId);
}

// ==========================================
// Curated Fashion Color Palettes (Uniqlo/Streetwear Standard)
// ==========================================
export interface FashionColorSwatch {
  id: string;
  name: string;
  hex: string;
  pantoneRef: string;
}

export const FASHION_COLOR_PALETTES: FashionColorSwatch[] = [
  { id: 'washed-charcoal', name: 'Washed Charcoal', hex: '#262626', pantoneRef: '19-3908 TCX' },
  { id: 'vintage-offwhite', name: 'Vintage Off-White', hex: '#f4f1ea', pantoneRef: '11-0601 TCX' },
  { id: 'airism-white', name: 'AIRism Pure White', hex: '#ffffff', pantoneRef: '11-0602 TCX' },
  { id: 'deep-navy', name: 'Deep Indigo Navy', hex: '#1a2332', pantoneRef: '19-3921 TCX' },
  { id: 'olive-drab', name: 'Military Olive Drab', hex: '#3d4a3e', pantoneRef: '18-0527 TCX' },
  { id: 'earth-sand', name: 'Earth Clay Sand', hex: '#c2a68c', pantoneRef: '16-1324 TCX' },
  { id: 'terracotta-rust', name: 'Terracotta Rust', hex: '#9e4732', pantoneRef: '18-1442 TCX' },
  { id: 'sage-green', name: 'Muted Sage Green', hex: '#8b9d83', pantoneRef: '16-0213 TCX' },
  { id: 'heather-grey', name: 'Melange Heather Grey', hex: '#949ba4', pantoneRef: '16-3850 TCX' },
  { id: 'pitch-black', name: 'Pitch Pure Black', hex: '#0f1014', pantoneRef: '19-4004 TCX' },
  { id: 'butter-cream', name: 'Butter Cream Yellow', hex: '#f6e7c1', pantoneRef: '12-0720 TCX' },
  { id: 'burgundy-wine', name: 'Vintage Burgundy', hex: '#5c1d2e', pantoneRef: '19-1725 TCX' },
];

// ==========================================
// Curated Fashion Typography & Fonts
// ==========================================
export interface FashionFontItem {
  id: string;
  name: string;
  family: string;
  category: string;
  previewText: string;
}

export const FASHION_FONTS: FashionFontItem[] = [
  { id: 'gothic-streetwear', name: 'Streetwear Heavy Gothic', family: '"Impact", "Arial Black", sans-serif', category: 'Streetwear Gothic', previewText: 'TOKYO OVERSIZED' },
  { id: 'swiss-sans', name: 'Swiss Minimalist Sans', family: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', category: 'Swiss Sans', previewText: 'LIFEWEAR ARCHIVE 2026' },
  { id: 'varsity-block', name: 'Athletic Varsity Block', family: '"Trebuchet MS", "Impact", sans-serif', category: 'Varsity Block', previewText: 'STATE ATHLETICS 98' },
  { id: 'vintage-serif', name: 'Editorial Serif Luxury', family: '"Georgia", "Times New Roman", serif', category: 'Editorial Serif', previewText: 'Atelier de Couture' },
  { id: 'tech-stencil', name: 'Industrial Tech Stencil', family: '"Courier New", monospace', category: 'Tech Stencil', previewText: 'SPEC // 04-240-GSM' },
];

// ==========================================
// Streetwear Graphic & Decal Library
// ==========================================
export interface GraphicPresetItem {
  id: string;
  name: string;
  category: 'streetwear' | 'vintage' | 'minimal' | 'label';
  svg: string;
  defaultWidth: number;
  defaultHeight: number;
}

export const GRAPHIC_PRESETS: GraphicPresetItem[] = [
  {
    id: 'tokyo-box-logo',
    name: 'Tokyo Minimalist Box Stamp',
    category: 'streetwear',
    svg: `<svg viewBox="0 0 200 60" xmlns="http://www.w3.org/2000/svg"><rect x="2" y="2" width="196" height="56" fill="#000000" stroke="#ffffff" stroke-width="2"/><text x="100" y="38" fill="#ffffff" font-family="sans-serif" font-size="18" font-weight="900" text-anchor="middle" textLength="176" lengthAdjust="spacingAndGlyphs">TOKYO / ARCHIVE</text></svg>`,
    defaultWidth: 160,
    defaultHeight: 48,
  },
  {
    id: 'care-label-barcode',
    name: 'Industrial Care Label & Barcode',
    category: 'label',
    svg: `<svg viewBox="0 0 160 120" xmlns="http://www.w3.org/2000/svg"><rect width="160" height="120" fill="#ffffff" stroke="#111111" stroke-width="2"/><text x="12" y="22" fill="#111111" font-family="monospace" font-size="10" font-weight="700">100% HEAVY COTTON</text><text x="12" y="38" fill="#111111" font-family="monospace" font-size="8">MADE IN JAPAN // DRY CLEAN</text><rect x="12" y="50" width="4" height="42" fill="#111111"/><rect x="19" y="50" width="2" height="42" fill="#111111"/><rect x="25" y="50" width="6" height="42" fill="#111111"/><rect x="35" y="50" width="2" height="42" fill="#111111"/><rect x="41" y="50" width="5" height="42" fill="#111111"/><rect x="50" y="50" width="3" height="42" fill="#111111"/><rect x="57" y="50" width="7" height="42" fill="#111111"/><rect x="68" y="50" width="2" height="42" fill="#111111"/><rect x="74" y="50" width="4" height="42" fill="#111111"/><rect x="82" y="50" width="6" height="42" fill="#111111"/><rect x="92" y="50" width="3" height="42" fill="#111111"/><rect x="99" y="50" width="5" height="42" fill="#111111"/><rect x="108" y="50" width="2" height="42" fill="#111111"/><rect x="114" y="50" width="6" height="42" fill="#111111"/><rect x="124" y="50" width="4" height="42" fill="#111111"/><rect x="132" y="50" width="3" height="42" fill="#111111"/><rect x="139" y="50" width="6" height="42" fill="#111111"/><text x="80" y="108" fill="#111111" font-family="monospace" font-size="9" text-anchor="middle">2 0 2 6 9 8 7 4 1 0</text></svg>`,
    defaultWidth: 130,
    defaultHeight: 95,
  },
  {
    id: 'vintage-athletics-crest',
    name: 'Varsity Athletics Oval Emblem',
    category: 'vintage',
    svg: `<svg viewBox="0 0 160 160" xmlns="http://www.w3.org/2000/svg"><circle cx="80" cy="80" r="74" fill="none" stroke="#222222" stroke-width="5" stroke-dasharray="4,3"/><circle cx="80" cy="80" r="64" fill="none" stroke="#222222" stroke-width="2"/><text x="80" y="70" fill="#222222" font-family="sans-serif" font-size="28" font-weight="900" text-anchor="middle">98</text><text x="80" y="92" fill="#222222" font-family="sans-serif" font-size="11" font-weight="800" text-anchor="middle" letter-spacing="3">VARSITY</text><text x="80" y="108" fill="#222222" font-family="sans-serif" font-size="8" font-weight="600" text-anchor="middle">ATHLETIC DEPT.</text></svg>`,
    defaultWidth: 120,
    defaultHeight: 120,
  },
  {
    id: 'sun-minimalist',
    name: 'Sol Horizon Geometric Mark',
    category: 'minimal',
    svg: `<svg viewBox="0 0 140 140" xmlns="http://www.w3.org/2000/svg"><path d="M 20 80 A 50 50 0 0 1 120 80 Z" fill="#222222"/><line x1="10" y1="90" x2="130" y2="90" stroke="#222222" stroke-width="3"/><line x1="25" y1="100" x2="115" y2="100" stroke="#222222" stroke-width="2"/><line x1="40" y1="110" x2="100" y2="110" stroke="#222222" stroke-width="2"/></svg>`,
    defaultWidth: 100,
    defaultHeight: 100,
  },
  {
    id: 'cyber-barcode-stamp',
    name: 'Cyberpunk Industrial Serial Tag',
    category: 'streetwear',
    svg: `<svg viewBox="0 0 180 50" xmlns="http://www.w3.org/2000/svg"><rect width="180" height="50" fill="none" stroke="#222222" stroke-width="2"/><text x="10" y="22" fill="#222222" font-family="monospace" font-size="12" font-weight="900">PROJECT: OVERSIZE</text><text x="10" y="38" fill="#555555" font-family="monospace" font-size="9">SERIES 01 // AUTUMN 26</text><text x="165" y="32" fill="#222222" font-family="sans-serif" font-size="18" font-weight="900" text-anchor="end">[*]</text></svg>`,
    defaultWidth: 150,
    defaultHeight: 45,
  },
];

// ==========================================
// Assembled Garment Flat Sketch Definitions
// ==========================================
export interface AssembledGarmentSpec {
  templateId: string;
  name: string;
  hasKangarooPocket?: boolean;
  hasChestPocket?: boolean;
  hasHood?: boolean;
  hasZipper?: boolean;
  hasPoloCollar?: boolean;
  hasCampCollar?: boolean;
  isPants?: boolean;
  halfChestCm: number;
  bodyLengthCm: number;
  shoulderDropCm: number;
  sleeveLengthCm: number;
}

export const ASSEMBLED_GARMENT_SPECS: Record<string, AssembledGarmentSpec> = {
  'uniqlo-u-boxy-tee': {
    templateId: 'uniqlo-u-boxy-tee',
    name: 'Oversized T-shirt',
    halfChestCm: 62,
    bodyLengthCm: 74,
    shoulderDropCm: 56,
    sleeveLengthCm: 26,
  },
  'heavyweight-hoodie': {
    templateId: 'heavyweight-hoodie',
    name: 'Pullover hoodie',
    hasKangarooPocket: true,
    hasHood: true,
    halfChestCm: 64,
    bodyLengthCm: 72,
    shoulderDropCm: 58,
    sleeveLengthCm: 62,
  },
  'full-zip-hoodie': {
    templateId: 'full-zip-hoodie',
    name: 'Pullover hoodie · grey',
    hasKangarooPocket: true,
    hasHood: true,
    halfChestCm: 63,
    bodyLengthCm: 71,
    shoulderDropCm: 57,
    sleeveLengthCm: 61,
  },
  'coach-jacket': {
    templateId: 'coach-jacket',
    name: 'Bomber jacket',
    hasCampCollar: true,
    hasZipper: true,
    hasChestPocket: true,
    halfChestCm: 61,
    bodyLengthCm: 73,
    shoulderDropCm: 53,
    sleeveLengthCm: 63,
  },
  'pique-polo': {
    templateId: 'pique-polo',
    name: 'Polo shirt',
    hasPoloCollar: true,
    halfChestCm: 54,
    bodyLengthCm: 71,
    shoulderDropCm: 46,
    sleeveLengthCm: 23,
  },
  'camp-shirt': {
    templateId: 'camp-shirt',
    name: 'Crewneck T-shirt · sand',
    halfChestCm: 59,
    bodyLengthCm: 72,
    shoulderDropCm: 51,
    sleeveLengthCm: 25,
  },
  'tshirt': {
    templateId: 'tshirt',
    name: 'Classic T-shirt',
    halfChestCm: 53,
    bodyLengthCm: 70,
    shoulderDropCm: 45,
    sleeveLengthCm: 22,
  },
  'cargo-pants': {
    templateId: 'cargo-pants',
    name: 'A-line skirt',
    isPants: false,
    halfChestCm: 42, // waist half width
    bodyLengthCm: 104, // outseam length
    shoulderDropCm: 32, // leg opening
    sleeveLengthCm: 76, // inseam length
  },
};

export function getAssembledSpec(templateId: string, pieces?: PatternPiece[]): AssembledGarmentSpec {
  const base = ASSEMBLED_GARMENT_SPECS[templateId] || ASSEMBLED_GARMENT_SPECS['uniqlo-u-boxy-tee'];
  if (!pieces?.length) return base;
  const body = pieces.find((piece) => piece.id === 'piece-front')
    || pieces.find((piece) => piece.id.includes('back')) || pieces[0];
  const bounds = getPatternBounds(body);
  const sleeve = pieces.find((piece) => piece.id.includes('sleeve'));
  return { ...base, halfChestCm: Number((bounds.width / PATTERN_UNITS_PER_CM).toFixed(1)),
    bodyLengthCm: Number((bounds.height / PATTERN_UNITS_PER_CM).toFixed(1)),
    sleeveLengthCm: sleeve ? Number((getPatternBounds(sleeve).height / PATTERN_UNITS_PER_CM).toFixed(1)) : 0 };
}
