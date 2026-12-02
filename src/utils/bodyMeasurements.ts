import type { AvatarConfig } from '../types/cad';

// Raw mannequin references: bust girth at y=1.22, body height in cm, and neck-base height in meters.
const REF_BUST_CM = 78.9;
const REF_HEIGHT_CM = 165;
const NECK_Y = 1.43;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export interface BodyScale {
  x: number;
  y: number;
  z: number;
  waist: number;
  hips: number;
  shoulder: number;
}

function girthCm(halfWidth: number, halfDepth: number): number {
  const h = ((halfWidth - halfDepth) / (halfWidth + halfDepth)) ** 2;
  return Math.PI * (halfWidth + halfDepth) * (1 + 3 * h / (10 + Math.sqrt(4 - 3 * h))) * 100;
}

const REF_WAIST_CM = girthCm(0.112, 0.080);
const REF_HIPS_CM = girthCm(0.170, 0.107);

/** Independent girths shape each body zone; shoulders also set the arm roots. */
export function getBodyScale(avatar: AvatarConfig): BodyScale {
  const measured = (value: number | undefined, fallback: number) => Number.isFinite(value) ? value! : fallback;
  const girth = clamp(measured(avatar.chestCircumference, 92), 30, 220) / REF_BUST_CM;
  const height = clamp(measured(avatar.height, 175), 80, 230) / REF_HEIGHT_CM;
  return { x: girth, y: height, z: girth,
    waist: clamp(measured(avatar.waistCircumference, 68), 25, 220) / REF_WAIST_CM,
    hips: clamp(measured(avatar.hipsCircumference, 96), 35, 240) / REF_HIPS_CM,
    shoulder: clamp(measured(avatar.shoulderWidth, 40), 15, 75) / 42 };
}

/** World Y of the neck base, where the topmost pattern point is anchored. */
export function getNeckY(scale: BodyScale): number {
  return NECK_Y * scale.y;
}
