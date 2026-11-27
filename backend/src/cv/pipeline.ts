import {
  assignToColumns,
  buildColumnMap,
  detectBubbleRings,
  filterByDominantRadius,
  groupBubblesIntoRows,
  measureFillRatio,
  scoreBubbles,
  DEFAULT_BUBBLE_OPTIONS,
  type BubbleCandidate,
  type BubbleDetectionOptions,
  type BubbleRow,
  type ColumnMap,
} from './bubbles.js';
import {
  convexHull,
  distance,
  hullToQuadrilateral,
  orderCorners,
  polygonArea,
  traceContours,
} from './geometry.js';
import { computeHomography, warpImage } from './homography.js';
import {
  close,
  inkMap,
  open,
  paperMask,
  resizeNearest,
  rotate90,
  sauvolaThreshold,
  type BinaryImage,
  type GrayImage,
  type Point,
} from './image.js';
import {
  assessQuality,
  DEFAULT_QUALITY_THRESHOLDS,
  type ImageQuality,
  type QualityThresholds,
} from './quality.js';
import type { OMRResponse, OMRResponseStatus } from '../core/types.js';

/** A bubble position in a reusable OMR template. */
export interface TemplateBubble {
  questionNumber: number;
  optionLabel: string;
  /** Centre of the bubble, normalised to [0, 1] over the corrected sheet. */
  x: number;
  y: number;
  /** Radius of the bubble, normalised to the corrected sheet width. */
  radius: number;
}

/** A reusable OMR layout. */
export interface OMRTemplate {
  id: string;
  name: string;
  questionCount: number;
  optionCount: number;
  bubbles: TemplateBubble[];
}

export interface DocumentDetection {
  /** Whether a sheet boundary could be found. */
  detected: boolean;
  /** The four corners, in the original image's pixel coordinates. */
  corners: Point[] | null;
  /** Fraction of the frame the sheet occupies, 0..1. */
  coverage: number;
  /** 0 = perfectly rectangular, larger means more perspective distortion. */
  perspectiveDistortion: number;
  /** True when the sheet runs past the edge of the frame. */
  clipped: boolean;
  /** Why detection failed, when it did. */
  reason: string | null;
}

/** The detected bubble grid on a corrected sheet. */
export interface DetectedGrid {
  rows: BubbleRow[];
  columns: ColumnMap;
}

export interface OMRPipelineOptions {
  /** A known layout to use instead of detecting the grid automatically. */
  template?: OMRTemplate | null;
  qualityThresholds?: QualityThresholds;
  bubbleOptions?: BubbleDetectionOptions;
  /** Option labels for the sheet, e.g. ["A", "B", "C", "D"]. */
  answerOptions?: string[];
}

export interface OMRPipelineResult {
  quality: ImageQuality;
  detection: DocumentDetection;
  /** The deskewed sheet, when it could be produced. */
  corrected: GrayImage | null;
  /** The recognised marks. */
  responses: OMRResponse[];
  /** Number of questions the sheet was found to contain. */
  recognizedCount: number;
  answeredCount: number;
  unansweredCount: number;
  multipleCount: number;
  ambiguousCount: number;
  /** Rotation applied to the corrected sheet, in degrees. */
  rotation: number;
  /** Whether the orientation could not be determined with confidence. */
  orientationAmbiguous: boolean;
  warnings: string[];
}

const DEFAULT_ANSWER_OPTIONS = ['A', 'B', 'C', 'D'];

/**
 * Runs the full OMR pipeline over a grayscale image of a sheet.
 */
export function runOMRPipeline(
  image: GrayImage,
  options: OMRPipelineOptions = {},
): OMRPipelineResult {
  const quality = assessQuality(image, options.qualityThresholds ?? DEFAULT_QUALITY_THRESHOLDS);
  const warnings: string[] = [];

  const detection = detectDocument(image);

  if (!detection.detected || !detection.corners) {
    return {
      quality,
      detection,
      corrected: null,
      responses: [],
      recognizedCount: 0,
      answeredCount: 0,
      unansweredCount: 0,
      multipleCount: 0,
      ambiguousCount: 0,
      rotation: 0,
      orientationAmbiguous: false,
      warnings: [
        detection.reason ??
          'The sheet could not be located in the photo. Try again with the whole sheet in frame.',
      ],
    };
  }

  if (detection.clipped) {
    warnings.push(
      'Part of the sheet extends beyond the edge of the frame. The result may be incomplete.',
    );
  }

  if (detection.perspectiveDistortion > 0.18) {
    warnings.push(
      'The sheet was photographed at a steep angle. Hold the camera parallel to the sheet for a more accurate result.',
    );
  }

  const corrected = correctPerspective(image, detection.corners);
  if (!corrected) {
    return {
      quality,
      detection,
      corrected: null,
      responses: [],
      recognizedCount: 0,
      answeredCount: 0,
      unansweredCount: 0,
      multipleCount: 0,
      ambiguousCount: 0,
      rotation: 0,
      orientationAmbiguous: false,
      warnings: [...warnings, 'The sheet could not be straightened. Please rescan it.'],
    };
  }

  const answerOptions = options.answerOptions ?? DEFAULT_ANSWER_OPTIONS;
  const bubbleOptions = options.bubbleOptions ?? DEFAULT_BUBBLE_OPTIONS;

  const orientation = chooseOrientation(corrected, answerOptions, bubbleOptions);
  const rotated = rotate90(corrected, orientation.rotation / 90);

  let responses: OMRResponse[] = [];

  if (options.template && options.template.bubbles.length > 0) {
    responses = applyTemplate(rotated, options.template, answerOptions, bubbleOptions);
  } else {
    const grid = detectGrid(rotated, bubbleOptions);
    responses = buildResponses(grid, answerOptions, bubbleOptions);
  }

  if (responses.length === 0) {
    warnings.push(
      'No answer bubbles were found on the sheet. Make sure the sheet is fully visible and in focus, or use a saved template.',
    );
  }

  const answeredCount = responses.filter((response) => response.status === 'answered').length;
  const unansweredCount = responses.filter((response) => response.status === 'unanswered').length;
  const multipleCount = responses.filter((response) => response.status === 'multiple').length;
  const ambiguousCount = responses.filter((response) => response.status === 'ambiguous').length;

  if (orientation.ambiguous) {
    warnings.push(
      'The orientation of the sheet could not be confirmed. Please check that the questions run in the right order.',
    );
  }

  return {
    quality,
    detection,
    corrected: rotated,
    responses,
    recognizedCount: responses.length,
    answeredCount,
    unansweredCount,
    multipleCount,
    ambiguousCount,
    rotation: orientation.rotation,
    orientationAmbiguous: orientation.ambiguous,
    warnings,
  };
}

/**
 * Locates the sheet in the frame.
 *
 * The paper is found as the large bright region, its outline is traced, and
 * the four corners are taken from the convex hull.
 */
export function detectDocument(image: GrayImage): DocumentDetection {
  const maxDimension = 640;
  const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
  const smallWidth = Math.max(16, Math.round(image.width * scale));
  const smallHeight = Math.max(16, Math.round(image.height * scale));

  const small = resizeNearest(image, smallWidth, smallHeight);

  // The paper is found relative to the local brightness, so a lighting
  // gradient across the page does not split it in two.
  const paper = paperMask(small);
  const cleaned = close(open(paper, 1), 2);

  const contours = traceContours(cleaned);

  if (contours.length === 0) {
    return {
      detected: false,
      corners: null,
      coverage: 0,
      perspectiveDistortion: 0,
      clipped: false,
      reason: 'No document was detected in the frame.',
    };
  }

  let largest = contours[0] as Point[];
  let largestArea = polygonArea(largest);
  for (const contour of contours) {
    const area = polygonArea(contour);
    if (area > largestArea) {
      largestArea = area;
      largest = contour;
    }
  }

  const frameArea = smallWidth * smallHeight;
  if (largestArea < frameArea * 0.12) {
    return {
      detected: false,
      corners: null,
      coverage: largestArea / frameArea,
      perspectiveDistortion: 0,
      clipped: false,
      reason: 'No document was detected in the frame. Move the sheet into view.',
    };
  }

  const hull = convexHull(largest);
  const quad = hullToQuadrilateral(hull);

  if (!quad) {
    return {
      detected: false,
      corners: null,
      coverage: largestArea / frameArea,
      perspectiveDistortion: 0,
      clipped: false,
      reason: 'The document edges could not be determined. Please rescan.',
    };
  }

  // Map the corners back to full-resolution coordinates.
  const inverseScaleX = image.width / smallWidth;
  const inverseScaleY = image.height / smallHeight;
  const corners = quad.map((point) => ({
    x: point.x * inverseScaleX,
    y: point.y * inverseScaleY,
  }));

  const ordered = orderCorners(corners);
  const coverage = polygonArea(ordered) / (image.width * image.height);
  const perspectiveDistortion = measurePerspectiveDistortion(ordered);

  const marginX = image.width * 0.015;
  const marginY = image.height * 0.015;
  const clipped = ordered.some(
    (point) =>
      point.x <= marginX ||
      point.y <= marginY ||
      point.x >= image.width - marginX ||
      point.y >= image.height - marginY,
  );

  return {
    detected: true,
    corners: ordered,
    coverage,
    perspectiveDistortion,
    clipped,
    reason: null,
  };
}

/**
 * Measures how far the detected quadrilateral is from a perfect rectangle.
 *
 * A sheet photographed flat on a table gives 0; a sheet held at an angle
 * gives a value approaching 1.
 */
export function measurePerspectiveDistortion(corners: readonly Point[]): number {
  if (corners.length !== 4) return 0;

  const [topLeft, topRight, bottomRight, bottomLeft] = corners as [
    Point,
    Point,
    Point,
    Point,
  ];

  const top = distance(topLeft, topRight);
  const bottom = distance(bottomLeft, bottomRight);
  const left = distance(topLeft, bottomLeft);
  const right = distance(topRight, bottomRight);

  const horizontal = Math.max(1e-6, (top + bottom) / 2);
  const vertical = Math.max(1e-6, (left + right) / 2);

  const horizontalSkew = Math.abs(top - bottom) / horizontal;
  const verticalSkew = Math.abs(left - right) / vertical;

  return Math.min(1, Math.max(horizontalSkew, verticalSkew));
}

/**
 * Warps the sheet so that the detected corners become the corners of a
 * rectangle.
 */
export function correctPerspective(
  image: GrayImage,
  corners: readonly Point[],
): GrayImage | null {
  if (corners.length !== 4) return null;

  const [topLeft, topRight, bottomRight, bottomLeft] = corners as [Point, Point, Point, Point];

  const topWidth = distance(topLeft, topRight);
  const bottomWidth = distance(bottomLeft, bottomRight);
  const leftHeight = distance(topLeft, bottomLeft);
  const rightHeight = distance(topRight, bottomRight);

  let outputWidth = Math.round(Math.max(32, (topWidth + bottomWidth) / 2));
  let outputHeight = Math.round(Math.max(32, (leftHeight + rightHeight) / 2));

  // Guard against absurd sizes produced by noisy detections.
  const maxPixels = 12_000_000;
  if (outputWidth * outputHeight > maxPixels) {
    const shrink = Math.sqrt(maxPixels / (outputWidth * outputHeight));
    outputWidth = Math.max(32, Math.round(outputWidth * shrink));
    outputHeight = Math.max(32, Math.round(outputHeight * shrink));
  }

  const destination: Point[] = [
    { x: 0, y: 0 },
    { x: outputWidth, y: 0 },
    { x: outputWidth, y: outputHeight },
    { x: 0, y: outputHeight },
  ];

  const homography = computeHomography(corners, destination);
  if (!homography) return null;

  return warpImage(image, homography, outputWidth, outputHeight);
}

/**
 * Decides which way up the sheet is.
 *
 * The bubble grid gives a reliable signal for the axis: a sheet held upright
 * has many short rows (one per question, each a handful of options), while a
 * sheet turned on its side has a few very long rows. The remaining 180°
 * ambiguity is resolved by comparing the ink above and below the grid — OMR
 * sheets carry their header above the questions.
 */
export function chooseOrientation(
  corrected: GrayImage,
  answerOptions?: string[],
  bubbleOptions: BubbleDetectionOptions = DEFAULT_BUBBLE_OPTIONS,
): { rotation: number; ambiguous: boolean; scores: Record<number, number> } {
  const options = answerOptions ?? DEFAULT_ANSWER_OPTIONS;
  const maxOptions = Math.max(4, options.length) + 2;
  const scores: Record<number, number> = {};
  const grids: Record<number, DetectedGrid> = {};

  for (const rotation of [0, 90, 180, 270]) {
    const rotated = rotate90(corrected, rotation / 90);
    const grid = detectGrid(rotated, bubbleOptions);
    grids[rotation] = grid;
    const plausible = grid.rows.filter((row) => row.bubbles.length <= maxOptions);
    scores[rotation] = plausible.length;
  }

  const axisAligned = Math.max(scores[0] ?? 0, scores[180] ?? 0);
  const sideways = Math.max(scores[90] ?? 0, scores[270] ?? 0);

  if (sideways > axisAligned) {
    // The sheet is turned on its side: choose between 90 and 270 using the
    // ink to the left and right of the grid.
    const bias = gridHorizontalInkBias(corrected, grids[90]?.rows ?? []);
    if (Math.abs(bias) < 0.02) {
      return { rotation: 90, ambiguous: true, scores };
    }
    // A header on the left means the sheet is turned anticlockwise.
    return { rotation: bias > 0 ? 90 : 270, ambiguous: false, scores };
  }

  const bias = gridVerticalInkBias(corrected, grids[0]?.rows ?? []);
  if (Math.abs(bias) < 0.02) {
    return { rotation: 0, ambiguous: true, scores };
  }
  // A header above the grid means the sheet is already the right way up.
  return { rotation: bias > 0 ? 0 : 180, ambiguous: false, scores };
}

/**
 * Compares the ink density above and below the bubble grid.
 *
 * Returns a positive value when there is more ink above the grid.
 */
export function gridVerticalInkBias(image: GrayImage, rows: readonly BubbleRow[]): number {
  if (rows.length === 0) return 0;

  const first = Math.min(...rows.map((row) => row.y));
  const last = Math.max(...rows.map((row) => row.y));
  const spacing = rows.length > 1 ? (last - first) / (rows.length - 1) : 20;
  const margin = Math.max(4, spacing * 0.5);

  const ink = inkMap(image);

  const above = inkDensity(image, 0, 0, image.width, Math.max(1, first - margin), ink);
  const below = inkDensity(
    image,
    0,
    Math.min(image.height - 1, last + margin),
    image.width,
    image.height,
    ink,
  );

  const total = above + below;
  return total < 1e-6 ? 0 : (above - below) / total;
}

/**
 * Compares the ink density to the left and right of the bubble grid.
 *
 * Returns a positive value when there is more ink to the left of the grid.
 */
export function gridHorizontalInkBias(image: GrayImage, rows: readonly BubbleRow[]): number {
  if (rows.length === 0) return 0;

  const grid = rows.flatMap((row) => row.bubbles.map((bubble) => bubble.center.x));
  const first = Math.min(...grid);
  const last = Math.max(...grid);
  const margin = Math.max(4, (last - first) * 0.08);

  const ink = inkMap(image);

  const left = inkDensity(image, 0, 0, Math.max(1, first - margin), image.height, ink);
  const right = inkDensity(
    image,
    Math.min(image.width - 1, last + margin),
    0,
    image.width,
    image.height,
    ink,
  );

  const total = left + right;
  return total < 1e-6 ? 0 : (left - right) / total;
}

/** Fraction of dark pixels in a region. */
function inkDensity(
  image: GrayImage,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  ink: Uint8Array,
): number {
  // The bounds often come from measured positions, so they must be rounded
  // before they are used as pixel indices.
  const left = Math.max(0, Math.floor(x0));
  const top = Math.max(0, Math.floor(y0));
  const right = Math.min(image.width, Math.ceil(x1));
  const bottom = Math.min(image.height, Math.ceil(y1));

  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);
  if (width === 0 || height === 0) return 0;

  let count = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      count += ink[y * image.width + x] ?? 0;
    }
  }
  return count / (width * height);
}

/** Detects the bubble grid on a corrected sheet. */
export function detectGrid(
  image: GrayImage,
  options: BubbleDetectionOptions = DEFAULT_BUBBLE_OPTIONS,
): DetectedGrid {
  const binary = inkMask(image);
  const rings = detectBubbleRings(binary, options);
  const filtered = filterByDominantRadius(rings, options);
  const scored = scoreBubbles(image, filtered);
  const rows = groupBubblesIntoRows(scored, options);
  const columns = buildColumnMap(rows);
  return { rows, columns };
}

/**
 * Produces a binary ink mask for a sheet.
 *
 * Sauvola's adaptive threshold handles the uneven lighting that comes with
 * phone photography far better than a single global threshold.
 */
export function inkMask(image: GrayImage): BinaryImage {
  const windowRadius = Math.max(8, Math.round(Math.min(image.width, image.height) / 40));
  return sauvolaThreshold(image, windowRadius);
}

/**
 * Builds the per-question responses from the detected grid.
 *
 * Bubbles are mapped to option columns by their position, not by their order
 * within the row, so a question with a missing bubble is still read
 * correctly.
 */
export function buildResponses(
  grid: DetectedGrid,
  answerOptions: string[],
  options: BubbleDetectionOptions = DEFAULT_BUBBLE_OPTIONS,
): OMRResponse[] {
  const labels = answerOptions.length > 0 ? answerOptions : DEFAULT_ANSWER_OPTIONS;
  const optionCount = Math.max(grid.columns.optionCount, labels.length);

  return grid.rows.map((row, rowIndex) => {
    const assignments = assignToColumns(row, grid.columns);

    const states = assignments.map((bubble) =>
      bubble ? classifyBubble(bubble.fillRatio, options) : ('empty' as BubbleState),
    );

    const markedIndexes = states
      .map((state, index) => ({ state, index }))
      .filter((entry) => entry.state !== 'empty');
    const confident = markedIndexes.filter((entry) => entry.state === 'marked');
    const faint = markedIndexes.filter((entry) => entry.state === 'faint');

    let status: OMRResponseStatus;
    let selected: string | null = null;
    let confidence = 0;

    if (confident.length > 1) {
      status = 'multiple';
    } else if (confident.length === 1 && faint.length > 0) {
      // A strong mark alongside a faint one is still ambiguous.
      status = 'multiple';
    } else if (confident.length === 1) {
      status = 'answered';
      const index = (confident[0] as { index: number }).index;
      selected = labels[index] ?? null;
      confidence = Math.min(1, (assignments[index] as BubbleCandidate).fillRatio);
    } else if (faint.length === 1) {
      status = 'ambiguous';
      const index = (faint[0] as { index: number }).index;
      selected = labels[index] ?? null;
      confidence = (assignments[index] as BubbleCandidate).fillRatio;
    } else if (faint.length > 1) {
      status = 'multiple';
    } else {
      status = 'unanswered';
    }

    return {
      questionNumber: rowIndex + 1,
      status,
      selectedOption: selected,
      markedOptions: markedIndexes
        .map((entry) => labels[entry.index] ?? '')
        .filter((label) => label.length > 0),
      confidence,
      fillRatio: markedIndexes.length > 0
        ? ((assignments[markedIndexes[0]!.index] as BubbleCandidate).fillRatio)
        : 0,
    };
  });
}

type BubbleState = 'empty' | 'faint' | 'marked';

function classifyBubble(fillRatio: number, options: BubbleDetectionOptions): BubbleState {
  if (fillRatio >= options.markThreshold) return 'marked';
  if (fillRatio >= options.ambiguousThreshold) return 'faint';
  return 'empty';
}

/**
 * Applies a known template to a corrected sheet.
 */
export function applyTemplate(
  image: GrayImage,
  template: OMRTemplate,
  answerOptions: string[],
  options: BubbleDetectionOptions = DEFAULT_BUBBLE_OPTIONS,
): OMRResponse[] {
  const byQuestion = new Map<number, TemplateBubble[]>();
  for (const bubble of template.bubbles) {
    const list = byQuestion.get(bubble.questionNumber) ?? [];
    list.push(bubble);
    byQuestion.set(bubble.questionNumber, list);
  }

  const questionNumbers = [...byQuestion.keys()].sort((a, b) => a - b);

  return questionNumbers.map((questionNumber) => {
    const bubbles = (byQuestion.get(questionNumber) as TemplateBubble[]).sort(
      (a, b) => a.x - b.x,
    );

    const measured = bubbles.map((bubble) => {
      const center: Point = {
        x: bubble.x * image.width,
        y: bubble.y * image.height,
      };
      const radius = Math.max(2, bubble.radius * image.width);
      const fillRatio = measureFillRatio(image, center, radius);
      const state = classifyBubble(fillRatio, options);
      return { bubble, center, fillRatio, state };
    });

    const marked = measured.filter((entry) => entry.state !== 'empty');
    const confident = measured.filter((entry) => entry.state === 'marked');
    const faint = measured.filter((entry) => entry.state === 'faint');

    let status: OMRResponseStatus;
    let selected: string | null = null;
    let confidence = 0;

    if (confident.length > 1 || (confident.length === 1 && faint.length > 0)) {
      status = 'multiple';
    } else if (confident.length === 1) {
      status = 'answered';
      const entry = confident[0] as (typeof measured)[number];
      selected = entry.bubble.optionLabel;
      confidence = Math.min(1, entry.fillRatio);
    } else if (faint.length === 1) {
      status = 'ambiguous';
      const entry = faint[0] as (typeof measured)[number];
      selected = entry.bubble.optionLabel;
      confidence = entry.fillRatio;
    } else if (faint.length > 1) {
      status = 'multiple';
    } else {
      status = 'unanswered';
    }

    return {
      questionNumber,
      status,
      selectedOption: selected,
      markedOptions: marked.map((entry) => entry.bubble.optionLabel),
      confidence,
      fillRatio: marked[0]?.fillRatio ?? 0,
    };
  });
}
