import {
  IntegralImage,
  labelComponents,
  type BinaryImage,
  type Component,
  type GrayImage,
  type Point,
} from './image.js';

export type { Component } from './image.js';

/** A candidate answer bubble (the printed ring on the sheet). */
export interface BubbleCandidate {
  center: Point;
  /** Outer radius of the printed ring, in pixels. */
  radius: number;
  /** Ink density inside the ring, 0..1 — higher means the bubble is filled. */
  fillRatio: number;
}

/** Options that tune the bubble detector. */
export interface BubbleDetectionOptions {
  /** Smallest ring radius that is considered, in pixels. */
  minRadius: number;
  /** Largest ring radius that is considered, in pixels. */
  maxRadius: number;
  /** Minimum width/height ratio for a candidate to be considered circular. */
  minAspect: number;
  /** Maximum width/height ratio for a candidate to be considered circular. */
  maxAspect: number;
  /** Ink-to-bounding-box ratios accepted for a circular candidate. */
  minInkRatio: number;
  maxInkRatio: number;
  /** How far a bubble's radius may deviate from the dominant radius. */
  radiusTolerance: number;
  /** Minimum fraction of a candidate's ink that must fall inside its circle. */
  minRadialContainment: number;
  /** Fill ratio at or above which a bubble counts as marked. */
  markThreshold: number;
  /** Fill ratio at or above which a bubble counts as marked but unclear. */
  ambiguousThreshold: number;
  /** A question row must contain at least this many bubbles. */
  minBubblesPerRow: number;
}

export const DEFAULT_BUBBLE_OPTIONS: BubbleDetectionOptions = {
  minRadius: 3,
  maxRadius: 60,
  minAspect: 0.75,
  maxAspect: 1.35,
  minInkRatio: 0.03,
  maxInkRatio: 0.96,
  radiusTolerance: 0.32,
  minRadialContainment: 0.92,
  markThreshold: 0.45,
  ambiguousThreshold: 0.2,
  minBubblesPerRow: 2,
};

/**
 * Finds the printed bubbles on a page.
 *
 * A bubble is a small, roughly circular shape. It is accepted either as a
 * printed ring (ink forming an outline) or as a solid disk (a bubble filled
 * so heavily that the ring and the fill have merged). Both are circular,
 * which is what distinguishes them from letters and digits.
 *
 * Candidates that sit on the same centre are merged — a printed ring with a
 * separate mark inside it produces two components, and only the outer one is
 * the bubble.
 */
export function detectBubbleRings(
  binary: BinaryImage,
  options: BubbleDetectionOptions = DEFAULT_BUBBLE_OPTIONS,
): BubbleCandidate[] {
  const { labels, components } = labelComponents(binary);
  const candidates: BubbleCandidate[] = [];

  for (const component of components) {
    const width = component.maxX - component.minX + 1;
    const height = component.maxY - component.minY + 1;

    const aspect = width / height;
    if (aspect < options.minAspect || aspect > options.maxAspect) continue;

    const radius = (width + height) / 4;
    if (radius < options.minRadius || radius > options.maxRadius) continue;

    const bboxArea = width * height;
    const inkRatio = component.area / bboxArea;

    // A bubble is any roughly circular shape: a printed ring, a heavily
    // filled bubble whose ring and mark have merged, or a solid mark.
    if (inkRatio < options.minInkRatio || inkRatio > options.maxInkRatio) continue;

    // Printed text can be the same size as a bubble and roughly square, so
    // the decisive test is whether the ink really sits inside a circle of
    // the expected radius. A letter leaves its corners outside.
    const containment = radialContainment(labels, binary.width, component, radius);
    if (containment < options.minRadialContainment) continue;

    candidates.push({
      center: { x: component.centroidX, y: component.centroidY },
      radius,
      fillRatio: 0,
    });
  }

  return mergeConcentric(candidates, options);
}

/**
 * The fraction of a component's ink that falls inside the circle inscribed
 * in its bounding box.
 *
 * A circle scores 1; a square-ish blob scores well below 1 because its
 * corners lie outside.
 */
export function radialContainment(
  labels: Int32Array,
  width: number,
  component: Component,
  radius: number,
): number {
  if (component.area === 0) return 0;

  const limit = radius * 1.05;
  const limitSquared = limit * limit;
  let inside = 0;

  for (let y = component.minY; y <= component.maxY; y += 1) {
    for (let x = component.minX; x <= component.maxX; x += 1) {
      if (labels[y * width + x] !== component.id) continue;
      const dx = x - component.centroidX;
      const dy = y - component.centroidY;
      if (dx * dx + dy * dy <= limitSquared) inside += 1;
    }
  }

  return inside / component.area;
}

/**
 * Merges candidates that share a centre, keeping the outer one.
 *
 * A printed ring and the mark inside it are two separate ink components but
 * describe the same bubble.
 */
function mergeConcentric(
  candidates: BubbleCandidate[],
  options: BubbleDetectionOptions,
): BubbleCandidate[] {
  const sorted = [...candidates].sort((a, b) => b.radius - a.radius);
  const kept: BubbleCandidate[] = [];

  for (const candidate of sorted) {
    const duplicate = kept.some(
      (existing) =>
        Math.hypot(
          existing.center.x - candidate.center.x,
          existing.center.y - candidate.center.y,
        ) < Math.max(2, existing.radius * 0.55),
    );
    if (!duplicate) kept.push(candidate);
  }

  return kept;
}

/**
 * Removes bubbles whose size differs markedly from the dominant size on the
 * sheet. Printed text and rule lines are usually much smaller than a bubble
 * and are discarded here.
 */
export function filterByDominantRadius(
  bubbles: readonly BubbleCandidate[],
  options: BubbleDetectionOptions = DEFAULT_BUBBLE_OPTIONS,
): BubbleCandidate[] {
  if (bubbles.length === 0) return [];

  const radii = bubbles.map((bubble) => bubble.radius);
  const dominant = dominantValue(radii, options.radiusTolerance);
  const tolerance = Math.max(1.5, dominant * options.radiusTolerance);

  return bubbles.filter((bubble) => Math.abs(bubble.radius - dominant) <= tolerance);
}

/**
 * Finds the most common value, grouping numbers that fall within a tolerance.
 */
export function dominantValue(values: readonly number[], tolerance: number): number {
  if (values.length === 0) return 0;

  const sorted = [...values].sort((a, b) => a - b);
  let bestValue = sorted[0] as number;
  let bestCount = 0;

  let groupStart = 0;
  for (let index = 0; index < sorted.length; index += 1) {
    const value = sorted[index] as number;
    if (value - (sorted[groupStart] as number) > tolerance) {
      groupStart = index;
    }
    const count = index - groupStart + 1;
    if (count > bestCount) {
      bestCount = count;
      bestValue = value;
    }
  }

  return bestValue;
}

/**
 * Measures how dark the inside of a bubble is, relative to the paper and the
 * printed ring around it.
 *
 * Returns 0 for an untouched bubble and approaches 1 for a solidly filled one.
 */
export function measureFillRatio(
  gray: GrayImage,
  center: Point,
  radius: number,
): number {
  const innerRadius = Math.max(1, radius * 0.58);
  const paperSamples: number[] = [];
  const inkSamples: number[] = [];

  const outerInner = radius * 1.12;
  const outerOuter = radius * 1.75;

  for (let dy = -Math.ceil(outerOuter); dy <= Math.ceil(outerOuter); dy += 1) {
    for (let dx = -Math.ceil(outerOuter); dx <= Math.ceil(outerOuter); dx += 1) {
      const distance = Math.hypot(dx, dy);
      if (distance < innerRadius) continue;

      const x = Math.round(center.x + dx);
      const y = Math.round(center.y + dy);
      if (x < 0 || y < 0 || x >= gray.width || y >= gray.height) continue;

      const value = gray.data[y * gray.width + x] ?? 0;

      if (distance <= outerInner) {
        inkSamples.push(value);
      } else if (distance <= outerOuter) {
        paperSamples.push(value);
      }
    }
  }

  if (paperSamples.length === 0 || inkSamples.length === 0) return 0;

  const paper = percentile(paperSamples, 0.85);
  const ink = percentile(inkSamples, 0.15);
  const spread = paper - ink;

  let interiorSum = 0;
  let interiorCount = 0;
  for (let dy = -Math.ceil(innerRadius); dy <= Math.ceil(innerRadius); dy += 1) {
    for (let dx = -Math.ceil(innerRadius); dx <= Math.ceil(innerRadius); dx += 1) {
      if (Math.hypot(dx, dy) > innerRadius) continue;
      const x = Math.round(center.x + dx);
      const y = Math.round(center.y + dy);
      if (x < 0 || y < 0 || x >= gray.width || y >= gray.height) continue;
      interiorSum += gray.data[y * gray.width + x] ?? 0;
      interiorCount += 1;
    }
  }

  if (interiorCount === 0) return 0;
  const interior = interiorSum / interiorCount;

  if (spread <= 8) {
    // No usable contrast between the ring and the paper; fall back to a
    // simple ratio against the paper level.
    return Math.max(0, Math.min(1, 1 - interior / Math.max(1, paper)));
  }

  return Math.max(0, Math.min(1, (paper - interior) / spread));
}

/** A row of bubbles that makes up one question. */
export interface BubbleRow {
  /** Mean y of the row. */
  y: number;
  /** The bubbles, ordered left to right. */
  bubbles: BubbleCandidate[];
}

/**
 * The column layout of the sheet: one x position per answer option.
 */
export interface ColumnMap {
  /** The x centre of each option column, ordered left to right. */
  positions: number[];
  /** How many options a complete row holds. */
  optionCount: number;
}

/**
 * Groups bubble candidates into rows.
 */
export function groupBubblesIntoRows(
  rings: readonly BubbleCandidate[],
  options: BubbleDetectionOptions = DEFAULT_BUBBLE_OPTIONS,
): BubbleRow[] {
  if (rings.length === 0) return [];

  const medianRadiusValue = medianRadius(rings);
  const rowTolerance = Math.max(4, medianRadiusValue * 1.25);

  const sorted = [...rings].sort((a, b) => a.center.y - b.center.y || a.center.x - b.center.x);
  const rows: BubbleRow[] = [];
  let current: BubbleCandidate[] = [sorted[0] as BubbleCandidate];

  for (let index = 1; index < sorted.length; index += 1) {
    const ring = sorted[index] as BubbleCandidate;
    const reference = current[Math.floor(current.length / 2)] as BubbleCandidate;
    if (Math.abs(ring.center.y - reference.center.y) <= rowTolerance) {
      current.push(ring);
    } else {
      rows.push({ y: meanY(current), bubbles: current });
      current = [ring];
    }
  }
  rows.push({ y: meanY(current), bubbles: current });

  return rows
    .filter((row) => row.bubbles.length >= options.minBubblesPerRow)
    .map((row) => ({
      y: row.y,
      bubbles: [...row.bubbles].sort((a, b) => a.center.x - b.center.x),
    }));
}

/**
 * Derives the column layout from the rows.
 *
 * Complete rows (those holding the most common number of bubbles) define the
 * option columns; their positions are averaged so that a single noisy row
 * cannot shift the layout.
 */
export function buildColumnMap(rows: readonly BubbleRow[]): ColumnMap {
  if (rows.length === 0) return { positions: [], optionCount: 0 };

  const counts = new Map<number, number>();
  for (const row of rows) {
    counts.set(row.bubbles.length, (counts.get(row.bubbles.length) ?? 0) + 1);
  }

  let optionCount = 0;
  let bestFrequency = 0;
  for (const [count, frequency] of counts) {
    // Prefer the most frequent count; break ties towards more columns.
    if (frequency > bestFrequency || (frequency === bestFrequency && count > optionCount)) {
      optionCount = count;
      bestFrequency = frequency;
    }
  }

  if (optionCount === 0) return { positions: [], optionCount: 0 };

  const reference = rows.filter((row) => row.bubbles.length === optionCount);
  const positions: number[] = [];

  for (let column = 0; column < optionCount; column += 1) {
    const values = reference
      .map((row) => row.bubbles[column]?.center.x)
      .filter((value): value is number => typeof value === 'number');
    if (values.length === 0) {
      positions.push(Number.NaN);
      continue;
    }
    positions.push(median(values));
  }

  return { positions, optionCount };
}

/**
 * Assigns the bubbles of a row to the option columns.
 *
 * Returns one entry per column; `null` means no bubble was found there,
 * which is how a question that was left blank is recognised.
 */
export function assignToColumns(
  row: BubbleRow,
  columns: ColumnMap,
): Array<BubbleCandidate | null> {
  const result: Array<BubbleCandidate | null> = new Array(columns.optionCount).fill(null);

  for (const bubble of row.bubbles) {
    let bestIndex = -1;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (let index = 0; index < columns.positions.length; index += 1) {
      const position = columns.positions[index];
      if (typeof position !== 'number' || Number.isNaN(position)) continue;
      const distance = Math.abs(position - bubble.center.x);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    }

    if (bestIndex >= 0) {
      // Keep the bubble closest to the column centre.
      const existing = result[bestIndex];
      if (!existing) result[bestIndex] = bubble;
      else if (
        Math.abs((columns.positions[bestIndex] as number) - bubble.center.x) <
        Math.abs((columns.positions[bestIndex] as number) - existing.center.x)
      ) {
        result[bestIndex] = bubble;
      }
    }
  }

  return result;
}

/** Computes the median radius of a set of bubbles. */
export function medianRadius(bubbles: readonly BubbleCandidate[]): number {
  if (bubbles.length === 0) return 0;
  const radii = bubbles.map((bubble) => bubble.radius).sort((a, b) => a - b);
  return radii[Math.floor(radii.length / 2)] as number;
}

/** Fractional percentile of a numeric array (does not mutate the input). */
export function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.round((sorted.length - 1) * Math.min(1, Math.max(0, fraction)))),
  );
  return sorted[index] as number;
}

/** Median of a numeric array. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] as number;
  return ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

function meanY(bubbles: readonly BubbleCandidate[]): number {
  let sum = 0;
  for (const bubble of bubbles) sum += bubble.center.y;
  return bubbles.length === 0 ? 0 : sum / bubbles.length;
}

/**
 * Fills in the fill ratio for every candidate bubble.
 */
export function scoreBubbles(
  gray: GrayImage,
  bubbles: readonly BubbleCandidate[],
): BubbleCandidate[] {
  return bubbles.map((bubble) => ({
    ...bubble,
    fillRatio: measureFillRatio(gray, bubble.center, bubble.radius),
  }));
}

/**
 * Convenience wrapper: the local brightness of the paper immediately around a
 * bubble, useful for diagnostics.
 */
export function localPaperBrightness(gray: GrayImage, center: Point, radius: number): number {
  const integral = new IntegralImage(gray);
  const outer = Math.ceil(radius * 1.8);
  return integral.mean(center.x - outer, center.y - outer, center.x + outer, center.y + outer);
}
