import { grayStats, IntegralImage, type GrayImage } from './image.js';

/** Quality problems that can stop an automatic capture. */
export type QualityIssue =
  | 'too_dark'
  | 'too_bright'
  | 'blurry'
  | 'low_contrast'
  | 'overexposed'
  | 'underexposed'
  | 'too_small';

export interface ImageQuality {
  /** Mean luminance, 0..255. */
  brightness: number;
  /** Luminance standard deviation, 0..255. */
  contrast: number;
  /** Variance of the Laplacian — the standard focus measure. */
  sharpness: number;
  /**
   * The mean gradient across the strongest 1% of the image.
   *
   * This is the measure that actually separates a sharp page from a blurred
   * one: a blur spreads a printed edge over many pixels and so weakens the
   * strongest gradients, while the overall image contrast barely changes.
   * Taking only the strongest 1% keeps the measure independent of how much
   * text the page carries.
   */
  edgeStrength: number;
  /** Fraction of pixels that are effectively blown out. */
  overexposedRatio: number;
  /** Fraction of pixels that are effectively black. */
  underexposedRatio: number;
  /** Overall 0..1 score; higher is better. */
  score: number;
  /** Whether the frame is good enough to capture. */
  acceptable: boolean;
  /** The problems that were detected. */
  issues: QualityIssue[];
}

export interface QualityThresholds {
  /** Minimum mean luminance. */
  minBrightness: number;
  /** Maximum mean luminance. */
  maxBrightness: number;
  /** Minimum Laplacian variance. */
  minSharpness: number;
  /** Minimum mean gradient across the strongest edges. */
  minEdgeStrength: number;
  /** Minimum luminance standard deviation. */
  minContrast: number;
  /** Maximum fraction of blown-out pixels. */
  maxOverexposedRatio: number;
  /** Maximum fraction of black pixels. */
  maxUnderexposedRatio: number;
}

export const DEFAULT_QUALITY_THRESHOLDS: QualityThresholds = {
  minBrightness: 55,
  maxBrightness: 225,
  minSharpness: 55,
  minEdgeStrength: 110,
  minContrast: 18,
  maxOverexposedRatio: 0.22,
  maxUnderexposedRatio: 0.35,
};

/**
 * Computes the variance of the Laplacian, the standard measure of focus.
 *
 * A blurred image has a small variance because neighbouring pixels are
 * similar; a sharp image has a large one.
 */
export function laplacianVariance(image: GrayImage): number {
  const { width, height, data } = image;
  if (width < 3 || height < 3) return 0;

  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const centre = data[y * width + x] ?? 0;
      const laplacian =
        4 * centre -
        (data[y * width + x - 1] ?? 0) -
        (data[y * width + x + 1] ?? 0) -
        (data[(y - 1) * width + x] ?? 0) -
        (data[(y + 1) * width + x] ?? 0);

      sum += laplacian;
      sumSq += laplacian * laplacian;
      count += 1;
    }
  }

  if (count === 0) return 0;
  const mean = sum / count;
  return Math.max(0, sumSq / count - mean * mean);
}

/**
 * The mean gradient across the strongest edges of the image.
 *
 * A sharp page has hard edges with a large gradient; a blurred page spreads
 * the same edge over many pixels, so the strongest gradients weaken even
 * though the overall contrast is almost unchanged.
 */
export function edgeStrength(image: GrayImage, fraction = 0.01): number {
  const { width, height, data } = image;
  if (width < 3 || height < 3) return 0;

  const gradients = new Float64Array((width - 2) * (height - 2));
  let count = 0;

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const gx = (data[y * width + x + 1] ?? 0) - (data[y * width + x - 1] ?? 0);
      const gy = (data[(y + 1) * width + x] ?? 0) - (data[(y - 1) * width + x] ?? 0);
      gradients[count] = Math.hypot(gx, gy);
      count += 1;
    }
  }

  if (count === 0) return 0;

  // Only the strongest edges are needed, so a partial selection is enough.
  const wanted = Math.max(1, Math.floor(count * fraction));
  const strongest = new Float64Array(wanted);

  for (let index = 0; index < count; index += 1) {
    const value = gradients[index] ?? 0;
    if (value <= (strongest[wanted - 1] ?? 0)) continue;

    // Insert into the sorted top list.
    let position = wanted - 1;
    while (position > 0 && (strongest[position - 1] ?? 0) < value) {
      strongest[position] = strongest[position - 1] ?? 0;
      position -= 1;
    }
    strongest[position] = value;
  }

  let sum = 0;
  for (let index = 0; index < wanted; index += 1) sum += strongest[index] ?? 0;
  return sum / wanted;
}

/**
 * Assesses the quality of a captured sheet.
 */
export function assessQuality(
  image: GrayImage,
  thresholds: QualityThresholds = DEFAULT_QUALITY_THRESHOLDS,
): ImageQuality {
  const stats = grayStats(image);
  const sharpness = laplacianVariance(image);
  const edges = edgeStrength(image);

  let overexposed = 0;
  let underexposed = 0;
  for (let index = 0; index < image.data.length; index += 1) {
    const value = image.data[index] ?? 0;
    if (value >= 245) overexposed += 1;
    else if (value <= 18) underexposed += 1;
  }

  const total = Math.max(1, image.data.length);
  const overexposedRatio = overexposed / total;
  const underexposedRatio = underexposed / total;

  const issues: QualityIssue[] = [];

  if (stats.mean < thresholds.minBrightness) issues.push('too_dark');
  if (stats.mean > thresholds.maxBrightness) issues.push('too_bright');

  if (stats.stdDev < thresholds.minContrast) issues.push('low_contrast');
  if (edges < thresholds.minEdgeStrength) issues.push('blurry');
  if (overexposedRatio > thresholds.maxOverexposedRatio) issues.push('overexposed');
  if (underexposedRatio > thresholds.maxUnderexposedRatio) issues.push('underexposed');

  const score = computeQualityScore(stats.mean, stats.stdDev, edges, thresholds);
  const acceptable = issues.length === 0;

  return {
    brightness: round(stats.mean, 2),
    contrast: round(stats.stdDev, 2),
    sharpness: round(sharpness, 2),
    edgeStrength: round(edges, 2),
    overexposedRatio: round(overexposedRatio, 4),
    underexposedRatio: round(underexposedRatio, 4),
    score: round(score, 3),
    acceptable,
    issues,
  };
}

function computeQualityScore(
  brightness: number,
  contrast: number,
  edges: number,
  thresholds: QualityThresholds,
): number {
  const brightnessScore = scoreBand(brightness, thresholds.minBrightness, thresholds.maxBrightness);
  const contrastScore = Math.min(1, contrast / Math.max(1, thresholds.minContrast * 2));
  const edgeScore = Math.min(1, edges / Math.max(1, thresholds.minEdgeStrength * 1.5));

  return Math.max(0, Math.min(1, brightnessScore * 0.3 + contrastScore * 0.3 + edgeScore * 0.4));
}

function scoreBand(value: number, min: number, max: number): number {
  if (value >= min && value <= max) return 1;
  if (value < min) return Math.max(0, value / Math.max(1, min));
  return Math.max(0, 1 - (value - max) / Math.max(1, 255 - max));
}

/**
 * Estimates how much of the frame a document covers, by measuring the ratio
 * of bright, low-texture pixels to the whole frame.
 *
 * This is used on-device for the "move closer" / "keep the whole sheet
 * visible" guidance, where a full contour trace would be too expensive.
 */
export function estimateDocumentCoverage(image: GrayImage): number {
  const integral = new IntegralImage(image);
  const { width, height } = image;
  const cellSize = Math.max(4, Math.floor(Math.min(width, height) / 24));

  let paperCells = 0;
  let totalCells = 0;

  for (let y = 0; y < height; y += cellSize) {
    for (let x = 0; x < width; x += cellSize) {
      const x1 = Math.min(width, x + cellSize);
      const y1 = Math.min(height, y + cellSize);
      const mean = integral.mean(x, y, x1, y1);
      totalCells += 1;
      if (mean >= 165) paperCells += 1;
    }
  }

  return totalCells === 0 ? 0 : paperCells / totalCells;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
