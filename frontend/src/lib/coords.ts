import type { Point2D } from '../types/model';

/**
 * Converts BuildingModel coordinates (mm, X-Y floor plane, Z-up)
 * to Three.js world coordinates (m, X-Z floor plane, Y-up).
 */
export function toThree(xMm: number, yMm: number, zMm = 0): [number, number, number] {
  return [xMm / 1000, zMm / 1000, -yMm / 1000];
}

export function polygonAreaM2(points: Point2D[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2 / 1_000_000;
}

export function polygonCenter(points: Point2D[]): Point2D {
  if (points.length === 0) return [0, 0];
  let sx = 0;
  let sy = 0;
  for (const [x, y] of points) {
    sx += x;
    sy += y;
  }
  return [sx / points.length, sy / points.length];
}

export function m2ToJo(areaM2: number): number {
  // 標準的な1畳 ≒ 1.62㎡（参考換算）
  return areaM2 / 1.62;
}

export function m2ToTsubo(areaM2: number): number {
  return areaM2 / 3.305785;
}
