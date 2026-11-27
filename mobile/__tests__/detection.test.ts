import { guidanceFor, HINT_MESSAGES, CAPTURE_THRESHOLDS, type FrameMetrics } from '../src/cv/detection';
import { analyzeLumaPlane } from '../src/cv/detection';

function metrics(overrides: Partial<FrameMetrics> = {}): FrameMetrics {
  return {
    brightness: 140,
    contrast: 40,
    sharpness: 400,
    paperCoverage: 0.6,
    edgeDensity: 0.2,
    corners: [
      { x: 10, y: 10 },
      { x: 300, y: 10 },
      { x: 300, y: 400 },
      { x: 10, y: 400 },
    ],
    motion: 0,
    ...overrides,
  };
}

describe('guidanceFor', () => {
  it('is ready when the sheet is framed, lit and steady', () => {
    const guidance = guidanceFor(metrics());

    expect(guidance.hint).toBe('ready');
    expect(guidance.ready).toBe(true);
  });

  it('asks the user to move closer when the sheet is small in frame', () => {
    const guidance = guidanceFor(metrics({ paperCoverage: 0.05 }));

    expect(guidance.hint).toBe('move_closer');
    expect(guidance.ready).toBe(false);
  });

  it('reports no document when nothing is in frame', () => {
    const guidance = guidanceFor(metrics({ paperCoverage: 0.12 }));

    expect(guidance.hint).toBe('no_document');
    expect(guidance.ready).toBe(false);
  });

  it('asks the user to keep the whole sheet visible when it fills the frame', () => {
    const guidance = guidanceFor(metrics({ paperCoverage: 0.97 }));

    expect(guidance.hint).toBe('keep_sheet_visible');
    expect(guidance.ready).toBe(false);
  });

  it('asks for better lighting when the frame is too dark', () => {
    const guidance = guidanceFor(metrics({ brightness: 20 }));

    expect(guidance.hint).toBe('improve_lighting');
    expect(guidance.ready).toBe(false);
  });

  it('asks for better lighting when the frame is too bright', () => {
    const guidance = guidanceFor(metrics({ brightness: 250 }));

    expect(guidance.hint).toBe('improve_lighting');
  });

  it('asks for better lighting when the contrast is too low', () => {
    const guidance = guidanceFor(metrics({ contrast: 4 }));

    expect(guidance.hint).toBe('improve_lighting');
  });

  it('asks the user to hold steady when the frame is blurry', () => {
    const guidance = guidanceFor(metrics({ sharpness: 5 }));

    expect(guidance.hint).toBe('hold_steady');
    expect(guidance.ready).toBe(false);
  });

  it('asks the user to hold steady when the camera is moving', () => {
    const guidance = guidanceFor(metrics({ motion: 0.5 }));

    expect(guidance.hint).toBe('hold_steady');
    expect(guidance.ready).toBe(false);
  });

  it('is not ready when no sheet has been found, however good the frame is', () => {
    const guidance = guidanceFor(metrics({ corners: null }));

    expect(guidance.ready).toBe(false);
  });

  it('has a message for every hint it can produce', () => {
    for (const hint of Object.keys(HINT_MESSAGES)) {
      expect(HINT_MESSAGES[hint as keyof typeof HINT_MESSAGES].length).toBeGreaterThan(0);
    }
  });
});

describe('analyzeLumaPlane', () => {
  it('measures a uniformly lit plane', () => {
    const width = 64;
    const height = 64;
    const plane = new Uint8Array(width * height).fill(200);

    const result = analyzeLumaPlane(plane, width, height, width);

    expect(result.brightness).toBeCloseTo(200, 0);
    expect(result.contrast).toBeCloseTo(0, 1);
    // A flat plane has no edges at all.
    expect(result.edgeDensity).toBeCloseTo(0, 2);
  });

  it('finds the corners of a bright rectangle on a dark background', () => {
    const width = 80;
    const height = 80;
    const plane = new Uint8Array(width * height).fill(20);

    // A bright square from (20, 20) to (60, 60).
    for (let y = 20; y < 60; y += 1) {
      for (let x = 20; x < 60; x += 1) {
        plane[y * width + x] = 230;
      }
    }

    const result = analyzeLumaPlane(plane, width, height, width);

    expect(result.paperCoverage).toBeGreaterThan(0.2);
    expect(result.corners).not.toBeNull();
    expect(result.corners).toHaveLength(4);

    // The detected corners must sit near the rectangle's real corners.
    const corners = result.corners ?? [];
    const topLeft = corners.reduce((best, corner) =>
      corner.x + corner.y < best.x + best.y ? corner : best,
    );
    expect(topLeft.x).toBeLessThanOrEqual(28);
    expect(topLeft.y).toBeLessThanOrEqual(28);
  });

  it('reports a higher edge density where the image has detail', () => {
    const width = 64;
    const height = 64;

    const flat = new Uint8Array(width * height).fill(200);
    const detailed = new Uint8Array(width * height).fill(200);
    for (let y = 0; y < height; y += 4) {
      for (let x = 0; x < width; x += 4) {
        detailed[y * width + x] = 20;
      }
    }

    const flatResult = analyzeLumaPlane(flat, width, height, width);
    const detailedResult = analyzeLumaPlane(detailed, width, height, width);

    expect(detailedResult.edgeDensity).toBeGreaterThan(flatResult.edgeDensity);
  });

  it('keeps the thresholds usable', () => {
    expect(CAPTURE_THRESHOLDS.minBrightness).toBeLessThan(CAPTURE_THRESHOLDS.maxBrightness);
    expect(CAPTURE_THRESHOLDS.minPaperCoverage).toBeLessThan(
      CAPTURE_THRESHOLDS.maxPaperCoverage,
    );
  });
});
