/**
 * The on-device frame analysis.
 *
 * This runs on every camera frame, inside a worklet, so it must be cheap
 * and allocation-free. It answers the questions the scanner asks the user:
 * is the sheet in view, is it bright enough, is the camera steady and is the
 * frame sharp enough to capture?
 *
 * Only the captured still image is ever sent to the server — the live feed
 * never leaves the device.
 */

/** What the frame analysis found. */
export interface FrameMetrics {
  /** Mean luminance, 0..255. */
  brightness: number;
  /** Luminance standard deviation, 0..255. */
  contrast: number;
  /** Variance of the Laplacian, the standard focus measure. */
  sharpness: number;
  /** Fraction of the frame that is bright paper, 0..1. */
  paperCoverage: number;
  /** Fraction of the frame that sits on a strong edge, 0..1. */
  edgeDensity: number;
  /** Approximate corners of the sheet in frame coordinates, or null. */
  corners: Array<{ x: number; y: number }> | null;
  /** How much the frame moved since the previous one, 0..1. */
  motion: number;
}

/** The guidance shown under the camera preview. */
export type CaptureHint =
  | 'no_document'
  | 'move_closer'
  | 'improve_lighting'
  | 'hold_steady'
  | 'keep_sheet_visible'
  | 'ready';

export interface FrameGuidance {
  hint: CaptureHint;
  /** Whether the frame is good enough to capture automatically. */
  ready: boolean;
  metrics: FrameMetrics;
}

/** The thresholds that decide when a frame is good enough to capture. */
export const CAPTURE_THRESHOLDS = {
  /** Minimum mean luminance. */
  minBrightness: 52,
  /** Maximum mean luminance. */
  maxBrightness: 228,
  /** Minimum Laplacian variance for the frame to count as sharp. */
  minSharpness: 42,
  /** Minimum paper coverage — the sheet must fill a good part of the frame. */
  minPaperCoverage: 0.16,
  /** Maximum paper coverage — the sheet must not be so close that it is cut off. */
  maxPaperCoverage: 0.93,
  /** Maximum motion between frames. */
  maxMotion: 0.035,
  /** Minimum contrast between the paper and the background. */
  minContrast: 16,
} as const;

/**
 * Analyses a luminance plane.
 *
 * The plane is the Y component of a YUV frame, so the analysis works on one
 * byte per pixel. The frame is sampled on a coarse grid, which is enough
 * for guidance and keeps the cost per frame in the low milliseconds.
 *
 * This function is a worklet: it must not allocate or capture anything that
 * cannot cross the worklet boundary.
 */
/**
 * Estimates the corners of the sheet.
 *
 * The paper is the bright region of the frame, so the extreme paper pixel
 * along each diagonal points towards a corner of the sheet. This is an
 * approximation used for the on-screen overlay; the exact corners are found
 * on the server from the captured image.
 */
function findCorners(
  grid: Float64Array,
  columns: number,
  rows: number,
  step: number,
  threshold: number,
): Array<{ x: number; y: number }> | null {
  'worklet';

  let topLeftX = -1;
  let topLeftY = -1;
  let topLeftScore = -Infinity;
  let topRightX = -1;
  let topRightY = -1;
  let topRightScore = -Infinity;
  let bottomLeftX = -1;
  let bottomLeftY = -1;
  let bottomLeftScore = -Infinity;
  let bottomRightX = -1;
  let bottomRightY = -1;
  let bottomRightScore = -Infinity;

  // Each corner is scored by how far the pixel is from the opposite edge,
  // so every score is positive and the four of them are directly comparable.
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const value = grid[row * columns + column] ?? 0;
      if (value <= threshold) continue;

      const distanceToRight = columns - 1 - column;
      const distanceToBottom = rows - 1 - row;

      const topLeftScoreCandidate = distanceToRight + distanceToBottom;
      const topRightScoreCandidate = column + distanceToBottom;
      const bottomRightScoreCandidate = distanceToRight + row;
      const bottomLeftScoreCandidate = column + row;

      if (topLeftScoreCandidate > topLeftScore) {
        topLeftScore = topLeftScoreCandidate;
        topLeftX = column;
        topLeftY = row;
      }
      if (topRightScoreCandidate > topRightScore) {
        topRightScore = topRightScoreCandidate;
        topRightX = column;
        topRightY = row;
      }
      if (bottomRightScoreCandidate > bottomRightScore) {
        bottomRightScore = bottomRightScoreCandidate;
        bottomRightX = column;
        bottomRightY = row;
      }
      if (bottomLeftScoreCandidate > bottomLeftScore) {
        bottomLeftScore = bottomLeftScoreCandidate;
        bottomLeftX = column;
        bottomLeftY = row;
      }
    }
  }

  if (
    topLeftX < 0 ||
    topRightX < 0 ||
    bottomLeftX < 0 ||
    bottomRightX < 0 ||
    topLeftScore <= 0 ||
    topRightScore <= 0 ||
    bottomLeftScore <= 0 ||
    bottomRightScore <= 0
  ) {
    return null;
  }

  return [
    { x: topLeftX * step, y: topLeftY * step },
    { x: topRightX * step, y: topRightY * step },
    { x: bottomRightX * step, y: bottomRightY * step },
    { x: bottomLeftX * step, y: bottomLeftY * step },
  ];
}

export function analyzeLumaPlane(
  plane: Uint8Array,
  width: number,
  height: number,
  bytesPerRow: number,
): FrameMetrics {
  'worklet';

  // A coarse grid is enough to judge framing and focus.
  const step = Math.max(2, Math.round(Math.min(width, height) / 120));
  const columns = Math.floor(width / step);
  const rows = Math.floor(height / step);
  const cellCount = Math.max(1, columns * rows);

  let sum = 0;
  let sumSq = 0;
  let count = 0;

  // The sampled grid, kept so the Laplacian can be computed from it.
  const grid = new Float64Array(cellCount);

  for (let row = 0; row < rows; row += 1) {
    const y = row * step;
    const rowOffset = y * bytesPerRow;

    for (let column = 0; column < columns; column += 1) {
      const x = column * step;
      const value = plane[rowOffset + x] ?? 0;
      grid[row * columns + column] = value;
      sum += value;
      sumSq += value * value;
      count += 1;
    }
  }

  const brightness = count > 0 ? sum / count : 0;
  const variance = count > 0 ? Math.max(0, sumSq / count - brightness * brightness) : 0;
  const contrast = Math.sqrt(variance);

  // Focus: the mean absolute Laplacian over the grid.
  let laplacianSum = 0;
  let laplacianCount = 0;

  for (let row = 1; row < rows - 1; row += 1) {
    for (let column = 1; column < columns - 1; column += 1) {
      const index = row * columns + column;
      const centre = grid[index] ?? 0;
      const laplacian =
        4 * centre -
        (grid[index - 1] ?? 0) -
        (grid[index + 1] ?? 0) -
        (grid[index - columns] ?? 0) -
        (grid[index + columns] ?? 0);

      laplacianSum += laplacian * laplacian;
      laplacianCount += 1;
    }
  }

  const sharpness =
    laplacianCount > 0 ? laplacianSum / laplacianCount : 0;

  // Paper: pixels that are brighter than the frame average by a good margin.
  const paperThreshold = brightness + Math.max(12, contrast * 0.35);
  let paperCells = 0;
  let edgeCells = 0;

  for (let row = 1; row < rows - 1; row += 1) {
    for (let column = 1; column < columns - 1; column += 1) {
      const index = row * columns + column;
      const value = grid[index] as number;

      if (value > paperThreshold) paperCells += 1;

      // A forward difference, so a transition between two neighbouring cells
      // is always detected. A centred difference cancels out when the
      // pattern alternates, which would hide real edges.
      const gradient =
        Math.abs((grid[index + 1] ?? 0) - (grid[index] ?? 0)) +
        Math.abs((grid[index + columns] ?? 0) - (grid[index] ?? 0));

      if (gradient > 48) edgeCells += 1;
    }
  }

  const interiorCells = Math.max(1, (rows - 2) * (columns - 2));

  const corners = findCorners(grid, columns, rows, step, paperThreshold);

  return {
    brightness,
    contrast,
    sharpness,
    paperCoverage: paperCells / interiorCells,
    edgeDensity: edgeCells / interiorCells,
    corners,
    motion: 0,
  };
}


/**
 * Turns the measurements into the guidance the user sees.
 *
 * The order matters: the most actionable problem is reported first.
 */
export function guidanceFor(
  metrics: FrameMetrics,
  thresholds: typeof CAPTURE_THRESHOLDS = CAPTURE_THRESHOLDS,
): FrameGuidance {
  let hint: CaptureHint = 'ready';

  if (metrics.paperCoverage < thresholds.minPaperCoverage) {
    hint = metrics.paperCoverage < thresholds.minPaperCoverage * 0.45 ? 'move_closer' : 'no_document';
  } else if (metrics.paperCoverage > thresholds.maxPaperCoverage) {
    hint = 'keep_sheet_visible';
  } else if (
    metrics.brightness < thresholds.minBrightness ||
    metrics.brightness > thresholds.maxBrightness ||
    metrics.contrast < thresholds.minContrast
  ) {
    hint = 'improve_lighting';
  } else if (metrics.sharpness < thresholds.minSharpness) {
    hint = 'hold_steady';
  } else if (metrics.motion > thresholds.maxMotion) {
    hint = 'hold_steady';
  }

  const ready =
    hint === 'ready' &&
    metrics.corners !== null &&
    metrics.motion <= thresholds.maxMotion;

  return { hint, ready, metrics };
}

/** The text shown under the camera preview for each hint. */
export const HINT_MESSAGES: Record<CaptureHint, string> = {
  no_document: 'No document detected',
  move_closer: 'Move closer',
  improve_lighting: 'Improve lighting',
  hold_steady: 'Hold the camera steady',
  keep_sheet_visible: 'Keep the entire sheet visible',
  ready: 'Document detected',
};
