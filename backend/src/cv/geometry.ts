import { labelComponents, type BinaryImage, type Point } from './image.js';

/** Signed area of a polygon (positive when the points wind counter-clockwise). */
export function signedPolygonArea(points: readonly Point[]): number {
  if (points.length < 3) return 0;
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index] as Point;
    const next = points[(index + 1) % points.length] as Point;
    area += current.x * next.y - next.x * current.y;
  }
  return area / 2;
}

/** Absolute area of a polygon. */
export function polygonArea(points: readonly Point[]): number {
  return Math.abs(signedPolygonArea(points));
}

/** Euclidean distance between two points. */
export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Andrew's monotone chain convex hull.
 *
 * The result is ordered counter-clockwise and excludes collinear points.
 */
export function convexHull(points: readonly Point[]): Point[] {
  if (points.length < 4) return [...points];

  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const unique: Point[] = [];
  for (const point of sorted) {
    const last = unique[unique.length - 1];
    if (!last || last.x !== point.x || last.y !== point.y) unique.push(point);
  }
  if (unique.length < 4) return unique;

  const cross = (o: Point, a: Point, b: Point): number =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point[] = [];
  for (const point of unique) {
    while (
      lower.length >= 2 &&
      cross(lower[lower.length - 2] as Point, lower[lower.length - 1] as Point, point) <= 0
    ) {
      lower.pop();
    }
    lower.push(point);
  }

  const upper: Point[] = [];
  for (let index = unique.length - 1; index >= 0; index -= 1) {
    const point = unique[index] as Point;
    while (
      upper.length >= 2 &&
      cross(upper[upper.length - 2] as Point, upper[upper.length - 1] as Point, point) <= 0
    ) {
      upper.pop();
    }
    upper.push(point);
  }

  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

/**
 * Reduces a convex hull to the four corners of the largest inscribed
 * quadrilateral.
 *
 * The extreme points along the four diagonal directions give the initial
 * candidates; each is then allowed to snap to a nearby hull point, and the
 * combination with the largest area wins. Snapping makes the result robust
 * against a single stray hull vertex (a shadow corner, for example).
 */
export function hullToQuadrilateral(hull: readonly Point[]): Point[] | null {
  if (hull.length < 4) return null;

  const extremes: Point[] = [
    extreme(hull, (point) => point.x + point.y, 'min'),
    extreme(hull, (point) => point.x - point.y, 'max'),
    extreme(hull, (point) => point.x + point.y, 'max'),
    extreme(hull, (point) => point.x - point.y, 'min'),
  ];

  const candidates = extremes.map((point) => nearbyHullPoints(hull, point, 8));
  let best: Point[] | null = null;
  let bestArea = -1;

  for (const a of candidates[0] as Point[]) {
    for (const b of candidates[1] as Point[]) {
      for (const c of candidates[2] as Point[]) {
        for (const d of candidates[3] as Point[]) {
          const quad = [a, b, c, d];
          const area = polygonArea(quad);
          if (area > bestArea) {
            bestArea = area;
            best = quad;
          }
        }
      }
    }
  }

  return best;
}

function extreme(
  points: readonly Point[],
  metric: (point: Point) => number,
  mode: 'min' | 'max',
): Point {
  let best = points[0] as Point;
  let bestValue = metric(best);
  for (const point of points) {
    const value = metric(point);
    if (mode === 'min' ? value < bestValue : value > bestValue) {
      best = point;
      bestValue = value;
    }
  }
  return best;
}

function nearbyHullPoints(hull: readonly Point[], anchor: Point, count: number): Point[] {
  const radius = Math.max(
    4,
    Math.round(polygonArea(hull) ** 0.5 * 0.06),
  );

  const nearby = hull.filter((point) => distance(point, anchor) <= radius);
  if (nearby.length === 0) return [anchor];
  if (nearby.length <= count) return nearby;

  nearby.sort((a, b) => distance(a, anchor) - distance(b, anchor));
  return nearby.slice(0, count);
}

/**
 * Orders four points as top-left, top-right, bottom-right, bottom-left.
 *
 * The points are first sorted by their angle around the centroid, which
 * gives a consistent winding, and the cycle is then rotated so that it
 * starts at the top-left corner. Sorting by angle rather than by
 * coordinate comparisons keeps the order correct for quadrilaterals that
 * are rotated or strongly skewed.
 */
export function orderCorners(points: readonly Point[]): Point[] {
  if (points.length !== 4) throw new Error('orderCorners requires exactly four points');

  const centroidX = points.reduce((sum, point) => sum + point.x, 0) / 4;
  const centroidY = points.reduce((sum, point) => sum + point.y, 0) / 4;

  const byAngle = [...points].sort((a, b) => angle(a) - angle(b));

  function angle(point: Point): number {
    return Math.atan2(point.y - centroidY, point.x - centroidX);
  }

  const startIndex = byAngle.reduce((best, point, index) => {
    const bestPoint = byAngle[best] as Point;
    return point.x + point.y < bestPoint.x + bestPoint.y ? index : best;
  }, 0);

  return [
    byAngle[startIndex] as Point,
    byAngle[(startIndex + 1) % 4] as Point,
    byAngle[(startIndex + 2) % 4] as Point,
    byAngle[(startIndex + 3) % 4] as Point,
  ];
}

/** True when the point lies inside the polygon (ray casting). */
export function pointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const current = polygon[index] as Point;
    const prev = polygon[previous] as Point;
    const intersects =
      current.y > point.y !== prev.y > point.y &&
      point.x <
        ((prev.x - current.x) * (point.y - current.y)) / (prev.y - current.y) + current.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Traces the outer boundary of the largest connected region in a binary
 * image.
 *
 * The region is found with connected-component labelling and then followed
 * with a bounded Moore-neighbour walk. The walk is bounded by a step limit
 * so that a pathological region can never exhaust memory.
 */
export function traceContours(image: BinaryImage): Point[][] {
  const { labels, components } = labelComponents(image);
  if (components.length === 0) return [];

  const contours: Point[][] = [];

  for (const component of components) {
    if (component.area < 64) continue;

    const start = findStartPixel(labels, image.width, component.id, component.minX, component.minY);
    if (!start) continue;

    const boundary = followBoundary(labels, image.width, image.height, component.id, start);
    if (boundary.length >= 8) contours.push(boundary);
  }

  return contours;
}

/**
 * Finds the topmost-leftmost pixel of a component.
 */
function findStartPixel(
  labels: Int32Array,
  width: number,
  labelId: number,
  minX: number,
  minY: number,
): Point | null {
  for (let x = minX; x < width; x += 1) {
    if (labels[minY * width + x] === labelId) return { x, y: minY };
  }
  return null;
}

/**
 * Moore-neighbour boundary following.
 *
 * The eight neighbour offsets are ordered clockwise so that the walk can
 * resume from the direction it came in.
 */
function followBoundary(
  labels: Int32Array,
  width: number,
  height: number,
  labelId: number,
  start: Point,
): Point[] {
  // Clockwise from east.
  const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ];

  const boundary: Point[] = [];
  const maxSteps = 8 * (width + height) + 64;

  let currentX = start.x;
  let currentY = start.y;
  // The start pixel is the topmost-leftmost of its region, so the pixel to
  // its west is background: begin the search just clockwise of west.
  let backtrackDirection = 4;

  let steps = 0;
  do {
    boundary.push({ x: currentX, y: currentY });

    let moved = false;
    for (let offset = 1; offset <= 8; offset += 1) {
      const direction = (backtrackDirection + offset) % 8;
      const [dx, dy] = DIRECTIONS[direction] as readonly [number, number];
      const nextX = currentX + dx;
      const nextY = currentY + dy;

      if (nextX < 0 || nextY < 0 || nextX >= width || nextY >= height) continue;
      if (labels[nextY * width + nextX] !== labelId) continue;

      backtrackDirection = (direction + 4) % 8;
      currentX = nextX;
      currentY = nextY;
      moved = true;
      break;
    }

    if (!moved) break;

    steps += 1;
    if (steps > maxSteps) break;
  } while (currentX !== start.x || currentY !== start.y);

  return boundary;
}

/**
 * Douglas-Peucker simplification of a polyline.
 */
export function simplifyPolyline(points: readonly Point[], epsilon: number): Point[] {
  if (points.length < 3) return [...points];

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, points.length - 1]];
  const epsilonSquared = epsilon * epsilon;

  while (stack.length > 0) {
    const [first, last] = stack.pop() as [number, number];
    let maxDistance = 0;
    let maxIndex = -1;

    const a = points[first] as Point;
    const b = points[last] as Point;

    for (let index = first + 1; index < last; index += 1) {
      const point = points[index] as Point;
      const distanceSquared = segmentDistanceSquared(point, a, b);
      if (distanceSquared > maxDistance) {
        maxDistance = distanceSquared;
        maxIndex = index;
      }
    }

    if (maxDistance > epsilonSquared && maxIndex > 0) {
      keep[maxIndex] = 1;
      stack.push([first, maxIndex], [maxIndex, last]);
    }
  }

  return points.filter((_, index) => keep[index] === 1);
}

function segmentDistanceSquared(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    return (point.x - a.x) ** 2 + (point.y - a.y) ** 2;
  }

  let t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));

  const projectionX = a.x + t * dx;
  const projectionY = a.y + t * dy;
  return (point.x - projectionX) ** 2 + (point.y - projectionY) ** 2;
}
