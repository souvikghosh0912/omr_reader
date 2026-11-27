import { analyzeLumaPlane, type FrameMetrics } from './detection';

/**
 * The scanner's view of a single camera frame.
 *
 * It carries the measurements the guidance needs plus a coarse signature of
 * the frame, which is what tells the scanner whether the camera is moving.
 */
export interface ScannerFrame {
  metrics: FrameMetrics;
  /** A 4x4 signature of the frame, used to measure movement. */
  signature: number[];
  frameWidth: number;
  frameHeight: number;
}

/**
 * Analyses one camera frame.
 *
 * This runs inside a worklet, so it must stay free of captures and of
 * allocations that cannot cross the worklet boundary.
 */
/**
 * Builds a 4x4 grid of average brightness.
 *
 * A small grid is enough to notice that the camera moved, and it is cheap
 * enough to run on every frame.
 */
function frameSignature(
  plane: Uint8Array,
  width: number,
  height: number,
  bytesPerRow: number,
): number[] {
  const cells = 4;
  const sums: number[] = [];
  const counts: number[] = [];

  for (let index = 0; index < cells * cells; index += 1) {
    sums.push(0);
    counts.push(0);
  }

  const step = Math.max(1, Math.floor(Math.min(width, height) / 64));

  for (let y = 0; y < height; y += step) {
    const cellRow = Math.min(cells - 1, Math.floor((y / height) * cells));
    const rowOffset = y * bytesPerRow;

    for (let x = 0; x < width; x += step) {
      const cellColumn = Math.min(cells - 1, Math.floor((x / width) * cells));
      const index = cellRow * cells + cellColumn;

      sums[index] = (sums[index] as number) + (plane[rowOffset + x] as number);
      counts[index] = (counts[index] as number) + 1;
    }
  }

  const signature: number[] = [];
  for (let index = 0; index < cells * cells; index += 1) {
    const count = counts[index] as number;
    signature.push(count > 0 ? (sums[index] as number) / count : 0);
  }

  return signature;
}

export function analyzeScannerFrame(
  plane: Uint8Array,
  width: number,
  height: number,
  bytesPerRow: number,
): ScannerFrame {
  'worklet';

  const metrics = analyzeLumaPlane(plane, width, height, bytesPerRow);
  const signature = frameSignature(plane, width, height, bytesPerRow);

  return {
    metrics,
    signature,
    frameWidth: width,
    frameHeight: height,
  };
}



/**
 * Measures how much the scene moved between two frames, as a value from 0
 * (still) to 1 (completely different).
 */
export function motionBetween(previous: ScannerFrame | null, current: ScannerFrame): number {
  if (!previous) return 0;

  let total = 0;
  const cells = Math.min(previous.signature.length, current.signature.length);

  for (let index = 0; index < cells; index += 1) {
    total += Math.abs((previous.signature[index] as number) - (current.signature[index] as number));
  }

  return Math.min(1, total / cells / 90);
}
