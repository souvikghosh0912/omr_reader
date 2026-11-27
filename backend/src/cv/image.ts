/**
 * Low-level image primitives used by the OMR pipeline.
 *
 * Everything here works on plain typed arrays so the same code runs on the
 * server (Node) and — where the pixel format allows — inside a worklet.
 */

/** A single-channel 8-bit image. */
export interface GrayImage {
  data: Uint8Array;
  width: number;
  height: number;
}

/** A binary image: 0 = background, 255 = foreground (ink). */
export interface BinaryImage {
  data: Uint8Array;
  width: number;
  height: number;
}

/** A point in pixel coordinates. */
export interface Point {
  x: number;
  y: number;
}

export function createGray(width: number, height: number, fill = 0): GrayImage {
  return { data: new Uint8Array(width * height).fill(fill), width, height };
}

export function createBinary(width: number, height: number): BinaryImage {
  return { data: new Uint8Array(width * height), width, height };
}

/**
 * Box-average filter using an integral image.
 *
 * The integral image is built in O(n) and every window sum is then O(1),
 * which is what makes the adaptive threshold and the blur metrics cheap
 * enough to run over a full-resolution sheet.
 */
export class IntegralImage {
  private readonly data: Float64Array;
  private readonly width: number;
  private readonly height: number;

  constructor(image: GrayImage) {
    this.width = image.width;
    this.height = image.height;
    this.data = new Float64Array((image.width + 1) * (image.height + 1));

    const rowStride = this.width + 1;
    for (let y = 0; y < image.height; y += 1) {
      let rowSum = 0;
      const source = y * image.width;
      const current = (y + 1) * rowStride;
      const previous = y * rowStride;
      for (let x = 0; x < image.width; x += 1) {
        rowSum += image.data[source + x] ?? 0;
        this.data[current + x + 1] = (this.data[previous + x + 1] ?? 0) + rowSum;
      }
    }
  }

  /** Sum of the rectangle [x0, x1) x [y0, y1). */
  sum(x0: number, y0: number, x1: number, y1: number): number {
    const stride = this.width + 1;
    const clampedX0 = Math.max(0, Math.min(this.width, Math.floor(x0)));
    const clampedY0 = Math.max(0, Math.min(this.height, Math.floor(y0)));
    const clampedX1 = Math.max(0, Math.min(this.width, Math.floor(x1)));
    const clampedY1 = Math.max(0, Math.min(this.height, Math.floor(y1)));

    if (clampedX1 <= clampedX0 || clampedY1 <= clampedY0) return 0;

    return (
      (this.data[clampedY1 * stride + clampedX1] ?? 0) -
      (this.data[clampedY0 * stride + clampedX1] ?? 0) -
      (this.data[clampedY1 * stride + clampedX0] ?? 0) +
      (this.data[clampedY0 * stride + clampedX0] ?? 0)
    );
  }

  /** Mean of the rectangle [x0, x1) x [y0, y1). */
  mean(x0: number, y0: number, x1: number, y1: number): number {
    const area = (x1 - x0) * (y1 - y0);
    if (area <= 0) return 0;
    return this.sum(x0, y0, x1, y1) / area;
  }
}

/** Mean and standard deviation of every pixel. */
export function grayStats(image: GrayImage): { mean: number; stdDev: number; min: number; max: number } {
  let sum = 0;
  let min = 255;
  let max = 0;
  for (let index = 0; index < image.data.length; index += 1) {
    const value = image.data[index] ?? 0;
    sum += value;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const mean = image.data.length > 0 ? sum / image.data.length : 0;
  let variance = 0;
  for (let index = 0; index < image.data.length; index += 1) {
    const delta = (image.data[index] ?? 0) - mean;
    variance += delta * delta;
  }
  const stdDev = image.data.length > 0 ? Math.sqrt(variance / image.data.length) : 0;
  return { mean, stdDev, min, max };
}

/**
 * Otsu's method: picks the threshold that maximises between-class variance.
 * Returns the threshold in the 0..255 range.
 */
export function otsuThreshold(image: GrayImage): number {
  const histogram = new Float64Array(256);
  for (let index = 0; index < image.data.length; index += 1) {
    const value = image.data[index] ?? 0;
    histogram[value] = (histogram[value] ?? 0) + 1;
  }

  const total = image.data.length;
  if (total === 0) return 128;

  let sumAll = 0;
  for (let value = 0; value < 256; value += 1) sumAll += value * (histogram[value] ?? 0);

  let sumBackground = 0;
  let weightBackground = 0;
  let bestVariance = -1;
  let bestThreshold = 128;

  for (let value = 0; value < 256; value += 1) {
    weightBackground += histogram[value] ?? 0;
    if (weightBackground === 0) continue;

    const weightForeground = total - weightBackground;
    if (weightForeground === 0) break;

    sumBackground += value * (histogram[value] ?? 0);

    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sumAll - sumBackground) / weightForeground;

    const variance =
      weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;

    if (variance > bestVariance) {
      bestVariance = variance;
      bestThreshold = value;
    }
  }

  return bestThreshold;
}

/**
 * Sauvola's adaptive threshold.
 *
 * Unlike a global threshold this copes with photographs of paper under
 * uneven lighting, which is the normal case for a phone camera. `k` controls
 * how much darker than the local mean a pixel must be to count as ink.
 */
export function sauvolaThreshold(
  image: GrayImage,
  windowRadius = 12,
  k = 0.34,
  dynamicRange = 0.5,
): BinaryImage {
  const integral = new IntegralImage(image);
  const integralSq = new IntegralImage(square(image));
  const result = createBinary(image.width, image.height);

  const r = Math.max(1, windowRadius);
  const R = 128;

  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const x0 = x - r;
      const y0 = y - r;
      const x1 = x + r + 1;
      const y1 = y + r + 1;
      const area = (x1 - x0) * (y1 - y0);

      const sum = integral.sum(x0, y0, x1, y1);
      const sumSq = integralSq.sum(x0, y0, x1, y1);

      const mean = sum / area;
      const variance = Math.max(0, sumSq / area - mean * mean);
      const stdDev = Math.sqrt(variance);

      const threshold = mean * (1 + k * (stdDev / R - 1));
      const pixel = image.data[y * image.width + x] ?? 0;
      result.data[y * image.width + x] = pixel <= threshold ? 255 : 0;
    }
  }

  return result;
}

/** Raises every pixel to the square of its value (used for variance). */
export function square(image: GrayImage): GrayImage {
  const out = createGray(image.width, image.height);
  for (let index = 0; index < image.data.length; index += 1) {
    const value = image.data[index] ?? 0;
    out.data[index] = value * value;
  }
  return out;
}

/**
 * Applies a global threshold: pixels at or below the threshold become ink.
 */
export function threshold(image: GrayImage, thresholdValue: number, invert = false): BinaryImage {
  const result = createBinary(image.width, image.height);
  for (let index = 0; index < image.data.length; index += 1) {
    const value = image.data[index] ?? 0;
    const isInk = invert ? value > thresholdValue : value <= thresholdValue;
    result.data[index] = isInk ? 255 : 0;
  }
  return result;
}

/** Binary dilation with a square structuring element of the given radius. */
export function dilate(image: BinaryImage, radius = 1): BinaryImage {
  const result = createBinary(image.width, image.height);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      let ink = false;
      for (let dy = -radius; dy <= radius && !ink; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= image.height) continue;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= image.width) continue;
          if (image.data[ny * image.width + nx] === 255) {
            ink = true;
            break;
          }
        }
      }
      result.data[y * image.width + x] = ink ? 255 : 0;
    }
  }
  return result;
}

/** Binary erosion with a square structuring element of the given radius. */
export function erode(image: BinaryImage, radius = 1): BinaryImage {
  const result = createBinary(image.width, image.height);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      let ink = true;
      for (let dy = -radius; dy <= radius && ink; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= image.height) {
          ink = false;
          break;
        }
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= image.width) {
            ink = false;
            break;
          }
          if (image.data[ny * image.width + nx] === 0) {
            ink = false;
            break;
          }
        }
      }
      result.data[y * image.width + x] = ink ? 255 : 0;
    }
  }
  return result;
}

/** Morphological closing (dilate then erode) — closes small gaps in the ink. */
export function close(image: BinaryImage, radius = 1): BinaryImage {
  return erode(dilate(image, radius), radius);
}

/** Morphological opening (erode then dilate) — removes speckle noise. */
export function open(image: BinaryImage, radius = 1): BinaryImage {
  return dilate(erode(image, radius), radius);
}

/** A connected ink region. */
export interface Component {
  /** 1-based label of the component. */
  id: number;
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  centroidX: number;
  centroidY: number;
}

/**
 * Labels the connected components of a binary image (8-connectivity).
 *
 * Returns a label map (0 = background) plus a summary of each component.
 * The label map is what lets the boundary tracer stay inside one component.
 */
export function labelComponents(image: BinaryImage): {
  labels: Int32Array;
  components: Component[];
} {
  const { width, height, data } = image;
  const labels = new Int32Array(width * height);
  const components: Component[] = [];
  const stack = new Int32Array(width * height);

  for (let startY = 0; startY < height; startY += 1) {
    for (let startX = 0; startX < width; startX += 1) {
      const startIndex = startY * width + startX;
      if (data[startIndex] !== 255 || labels[startIndex] !== 0) continue;

      const id = components.length + 1;
      let stackTop = 0;
      stack[stackTop] = startIndex;
      stackTop += 1;
      labels[startIndex] = id;

      let area = 0;
      let sumX = 0;
      let sumY = 0;
      let minX = width;
      let minY = height;
      let maxX = 0;
      let maxY = 0;

      while (stackTop > 0) {
        stackTop -= 1;
        const index = stack[stackTop] as number;
        const x = index % width;
        const y = (index - x) / width;

        area += 1;
        sumX += x;
        sumY += y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;

        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const neighbour = ny * width + nx;
            if (data[neighbour] === 255 && labels[neighbour] === 0) {
              labels[neighbour] = id;
              stack[stackTop] = neighbour;
              stackTop += 1;
            }
          }
        }
      }

      components.push({
        id,
        area,
        minX,
        minY,
        maxX,
        maxY,
        centroidX: sumX / area,
        centroidY: sumY / area,
      });
    }
  }

  return { labels, components };
}

/**
 * Builds a mask of the paper, using the local brightness as the reference.
 *
 * A global threshold fails on a page photographed under a lighting
 * gradient, because it splits the page down the middle. Comparing each
 * pixel with the local average instead identifies the paper wherever the
 * light falls.
 *
 * A uniform dark background, however, would also pass a purely local test,
 * so the local brightness must additionally be a sensible fraction of the
 * brightest paper in the frame.
 */
export function paperMask(
  image: GrayImage,
  radius = 0,
  margin = 20,
  floorRatio = 0.4,
): BinaryImage {
  const effectiveRadius =
    radius > 0 ? radius : Math.max(8, Math.round(Math.min(image.width, image.height) / 12));

  const integral = new IntegralImage(image);
  const result = createBinary(image.width, image.height);

  // Histogram of the local means, used to find the paper level.
  const histogram = new Uint32Array(256);
  const means = new Float32Array(image.width * image.height);

  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const mean = integral.mean(
        x - effectiveRadius,
        y - effectiveRadius,
        x + effectiveRadius + 1,
        y + effectiveRadius + 1,
      );
      means[y * image.width + x] = mean;
      const bucket = Math.min(255, Math.max(0, Math.round(mean)));
      histogram[bucket] = (histogram[bucket] ?? 0) + 1;
    }
  }

  // The 85th percentile of the local means is the paper level.
  const target = image.width * image.height * 0.85;
  let cumulative = 0;
  let paperLevel = 128;
  for (let value = 0; value < 256; value += 1) {
    cumulative += histogram[value] ?? 0;
    if (cumulative >= target) {
      paperLevel = value;
      break;
    }
  }

  const floor = paperLevel * floorRatio;

  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const index = y * image.width + x;
      const localMean = means[index] ?? 0;
      const value = image.data[index] ?? 0;
      const isPaper = value > localMean - margin && localMean > floor;
      result.data[index] = isPaper ? 255 : 0;
    }
  }

  return result;
}

/**
 * Builds a map of the ink on the page, relative to the local brightness.
 *
 * A fixed darkness threshold mistakes the shaded part of a page for ink.
 * Comparing each pixel with the local average finds real marks wherever the
 * light falls.
 */
export function inkMap(image: GrayImage, margin = 25): Uint8Array {
  const radius = Math.max(6, Math.round(Math.min(image.width, image.height) / 24));
  const integral = new IntegralImage(image);
  const map = new Uint8Array(image.width * image.height);

  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const localMean = integral.mean(
        x - radius,
        y - radius,
        x + radius + 1,
        y + radius + 1,
      );
      const value = image.data[y * image.width + x] ?? 0;
      map[y * image.width + x] = value < localMean - margin ? 1 : 0;
    }
  }

  return map;
}

/** Scales an image with nearest-neighbour sampling. */
export function resizeNearest(image: GrayImage, width: number, height: number): GrayImage {
  const out = createGray(width, height);
  const scaleX = image.width / width;
  const scaleY = image.height / height;
  for (let y = 0; y < height; y += 1) {
    const sourceY = Math.min(image.height - 1, Math.floor(y * scaleY));
    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.min(image.width - 1, Math.floor(x * scaleX));
      out.data[y * width + x] = image.data[sourceY * image.width + sourceX] ?? 0;
    }
  }
  return out;
}

/** Rotates an image by a multiple of 90 degrees clockwise. */
export function rotate90(image: GrayImage, turns: number): GrayImage {
  const normalized = ((turns % 4) + 4) % 4;
  if (normalized === 0) return image;

  const sourceWidth = image.width;
  const sourceHeight = image.height;

  // A quarter turn swaps the dimensions; a half turn keeps them.
  const out =
    normalized === 2
      ? createGray(sourceWidth, sourceHeight)
      : createGray(sourceHeight, sourceWidth);

  for (let y = 0; y < sourceHeight; y += 1) {
    for (let x = 0; x < sourceWidth; x += 1) {
      const value = image.data[y * sourceWidth + x] ?? 0;

      let targetX = 0;
      let targetY = 0;

      if (normalized === 1) {
        // 90 degrees clockwise: dst(x, y) = src(y, W - 1 - x).
        targetX = sourceHeight - 1 - y;
        targetY = x;
      } else if (normalized === 2) {
        // 180 degrees: dst(x, y) = src(W - 1 - x, H - 1 - y).
        targetX = sourceWidth - 1 - x;
        targetY = sourceHeight - 1 - y;
      } else {
        // 90 degrees anticlockwise: dst(x, y) = src(H - 1 - y, x).
        targetX = y;
        targetY = sourceWidth - 1 - x;
      }

      out.data[targetY * out.width + targetX] = value;
    }
  }

  return out;
}
