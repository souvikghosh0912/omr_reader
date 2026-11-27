import type { GrayImage, Point } from './image.js';

/** A 3x3 homography stored in row-major order. */
export type Matrix3 = Float64Array;

export function createMatrix3(): Matrix3 {
  const matrix = new Float64Array(9);
  matrix[0] = 1;
  matrix[4] = 1;
  matrix[8] = 1;
  return matrix;
}

/**
 * Solves the 8x8 system that maps four source points onto four destination
 * points.
 *
 * Each correspondence contributes two rows:
 *   x*h0 + y*h1 + h2 - x'*h6*x - x'*h7*y = x'
 *   x*h3 + y*h4 + h5 - y'*h6*x - y'*h7*y = y'
 */
export function computeHomography(
  source: readonly Point[],
  destination: readonly Point[],
): Matrix3 | null {
  if (source.length !== 4 || destination.length !== 4) return null;

  const rows: number[][] = [];
  const values: number[] = [];

  for (let index = 0; index < 4; index += 1) {
    const s = source[index] as Point;
    const d = destination[index] as Point;

    rows.push([s.x, s.y, 1, 0, 0, 0, -s.x * d.x, -s.y * d.x]);
    values.push(d.x);

    rows.push([0, 0, 0, s.x, s.y, 1, -s.x * d.y, -s.y * d.y]);
    values.push(d.y);
  }

  const solution = solveLinearSystem(rows, values);
  if (!solution) return null;

  const matrix = new Float64Array(9);
  for (let index = 0; index < 8; index += 1) matrix[index] = solution[index] as number;
  matrix[8] = 1;
  return matrix;
}

/**
 * Gaussian elimination with partial pivoting for a square system.
 * Returns `null` when the matrix is singular.
 */
export function solveLinearSystem(
  matrix: number[][],
  values: number[],
): number[] | null {
  const n = values.length;
  const augmented = matrix.map((row, index) => [...row, values[index] as number]);

  for (let column = 0; column < n; column += 1) {
    let pivotRow = column;
    let pivotValue = Math.abs(augmented[column]?.[column] ?? 0);

    for (let row = column + 1; row < n; row += 1) {
      const value = Math.abs(augmented[row]?.[column] ?? 0);
      if (value > pivotValue) {
        pivotValue = value;
        pivotRow = row;
      }
    }

    if (pivotValue < 1e-12) return null;

    if (pivotRow !== column) {
      const temp = augmented[column] as number[];
      augmented[column] = augmented[pivotRow] as number[];
      augmented[pivotRow] = temp;
    }

    const pivot = augmented[column] as number[];
    const pivotEntry = pivot[column] as number;
    for (let index = column; index <= n; index += 1) {
      pivot[index] = (pivot[index] as number) / pivotEntry;
    }

    for (let row = 0; row < n; row += 1) {
      if (row === column) continue;
      const target = augmented[row] as number[];
      const factor = target[column] as number;
      if (factor === 0) continue;
      for (let index = column; index <= n; index += 1) {
        target[index] = (target[index] as number) - factor * (pivot[index] as number);
      }
    }
  }

  return augmented.map((row) => row[n] as number);
}

/** Inverts a 3x3 matrix, or returns `null` when it is singular. */
export function invertMatrix3(matrix: Matrix3): Matrix3 | null {
  const [a, b, c, d, e, f, g, h, i] = Array.from(matrix) as [
    number, number, number, number, number, number, number, number, number,
  ];

  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const determinant = a * A + b * B + c * C;

  if (Math.abs(determinant) < 1e-12) return null;

  const inverse = new Float64Array(9);
  inverse[0] = A / determinant;
  inverse[1] = -(b * i - c * h) / determinant;
  inverse[2] = (b * f - c * e) / determinant;
  inverse[3] = B / determinant;
  inverse[4] = (a * i - c * g) / determinant;
  inverse[5] = -(a * f - c * d) / determinant;
  inverse[6] = C / determinant;
  inverse[7] = -(a * h - b * g) / determinant;
  inverse[8] = (a * e - b * d) / determinant;

  return inverse;
}

/** Applies a 3x3 matrix to a point (assuming w = 1). */
export function transformPoint(matrix: Matrix3, point: Point): Point {
  const x = matrix[0]! * point.x + matrix[1]! * point.y + matrix[2]!;
  const y = matrix[3]! * point.x + matrix[4]! * point.y + matrix[5]!;
  const w = matrix[6]! * point.x + matrix[7]! * point.y + matrix[8]!;
  if (Math.abs(w) < 1e-12) return { x, y };
  return { x: x / w, y: y / w };
}

/**
 * Warps an image through a homography using inverse mapping with bilinear
 * sampling.
 *
 * Inverse mapping (rather than forward scattering) is what keeps the output
 * free of holes — every destination pixel is guaranteed to be filled.
 */
export function warpImage(
  image: GrayImage,
  homography: Matrix3,
  outputWidth: number,
  outputHeight: number,
): GrayImage {
  const output = new Uint8Array(outputWidth * outputHeight);
  const inverse = invertMatrix3(homography);
  if (!inverse) return { data: output, width: outputWidth, height: outputHeight };

  for (let y = 0; y < outputHeight; y += 1) {
    const sourceY = y + 0.5;
    for (let x = 0; x < outputWidth; x += 1) {
      const sourceX = x + 0.5;

      const nx = inverse[0]! * sourceX + inverse[1]! * sourceY + inverse[2]!;
      const ny = inverse[3]! * sourceX + inverse[4]! * sourceY + inverse[5]!;
      const nw = inverse[6]! * sourceX + inverse[7]! * sourceY + inverse[8]!;
      if (Math.abs(nw) < 1e-12) continue;

      const px = nx / nw - 0.5;
      const py = ny / nw - 0.5;

      if (px < -1 || py < -1 || px > image.width || py > image.height) continue;

      output[y * outputWidth + x] = sampleBilinear(image, px, py);
    }
  }

  return { data: output, width: outputWidth, height: outputHeight };
}

/** Bilinear sample of an image, clamping at the borders. */
export function sampleBilinear(image: GrayImage, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = x0 + 1;
  const y1 = y0 + 1;
  const dx = x - x0;
  const dy = y - y0;

  const clampX = (value: number): number => Math.max(0, Math.min(image.width - 1, value));
  const clampY = (value: number): number => Math.max(0, Math.min(image.height - 1, value));

  const v00 = image.data[clampY(y0) * image.width + clampX(x0)] ?? 0;
  const v10 = image.data[clampY(y0) * image.width + clampX(x1)] ?? 0;
  const v01 = image.data[clampY(y1) * image.width + clampX(x0)] ?? 0;
  const v11 = image.data[clampY(y1) * image.width + clampX(x1)] ?? 0;

  const top = v00 + (v10 - v00) * dx;
  const bottom = v01 + (v11 - v01) * dx;
  return Math.round(top + (bottom - top) * dy);
}
