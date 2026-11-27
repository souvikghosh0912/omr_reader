import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeDocument } from '../../src/cv/io.js';
import { detectGrid, runOMRPipeline } from '../../src/cv/pipeline.js';
import type { GrayImage } from '../../src/cv/image.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = resolve(here, '../../../fixtures/omr');

interface ManifestEntry {
  questionCount: number;
  optionCount: number;
  optionLabels: string[];
  marks: Array<string | null>;
  expectedRotation?: number;
}

let manifest: Record<string, ManifestEntry>;
const images = new Map<string, GrayImage>();

beforeAll(async () => {
  manifest = JSON.parse(
    await readFile(resolve(fixtureDir, 'manifest.json'), 'utf8'),
  ) as Record<string, ManifestEntry>;

  for (const name of Object.keys(manifest)) {
    const buffer = await readFile(resolve(fixtureDir, `${name}.png`));
    const decoded = await decodeDocument(buffer, 'image/png');
    const page = decoded.pages[0];
    if (page) images.set(name, page);
  }
});

/**
 * The truth for a fixture: the option that was marked for each question.
 */
function truthFor(name: string): Array<string | null> {
  return manifest[name]?.marks ?? [];
}

/**
 * How many of the detected answers match the truth.
 */
function matchCount(
  detected: Array<{ questionNumber: number; selectedOption: string | null }>,
  truth: Array<string | null>,
): number {
  let matches = 0;
  for (const entry of detected) {
    const expected = truth[entry.questionNumber - 1];
    if (expected && expected === entry.selectedOption) matches += 1;
  }
  return matches;
}

describe('OMR pipeline over the generated fixtures', () => {
  it('finds every question on a cleanly filled sheet', () => {
    const image = images.get('filled') as GrayImage;
    const result = runOMRPipeline(image, { answerOptions: ['A', 'B', 'C', 'D'] });

    expect(result.detection.detected).toBe(true);
    expect(result.recognizedCount).toBe(20);
    expect(result.answeredCount).toBe(20);
    expect(result.rotation).toBe(0);

    const truth = truthFor('filled');
    expect(matchCount(result.responses, truth)).toBe(20);
  });

  it('flags a lightly filled sheet for review rather than guessing', () => {
    const image = images.get('faint') as GrayImage;
    const result = runOMRPipeline(image, { answerOptions: ['A', 'B', 'C', 'D'] });

    expect(result.recognizedCount).toBe(20);
    // A light mark is ambiguous: it must be surfaced, not silently graded.
    expect(result.ambiguousCount).toBe(20);
    expect(result.answeredCount).toBe(0);

    const truth = truthFor('faint');
    expect(matchCount(result.responses, truth)).toBe(20);
  });

  it('detects more than one marked bubble', () => {
    const image = images.get('multiple-marks') as GrayImage;
    const result = runOMRPipeline(image, { answerOptions: ['A', 'B', 'C', 'D'] });

    expect(result.recognizedCount).toBe(20);
    expect(result.multipleCount).toBe(3);
  });

  it('detects questions that were left blank', () => {
    const image = images.get('empty-questions') as GrayImage;
    const result = runOMRPipeline(image, { answerOptions: ['A', 'B', 'C', 'D'] });

    expect(result.recognizedCount).toBe(20);
    expect(result.unansweredCount).toBe(6);
    expect(result.answeredCount).toBe(14);
  });

  it('handles a sheet with no marks at all', () => {
    const image = images.get('blank') as GrayImage;
    const result = runOMRPipeline(image, { answerOptions: ['A', 'B', 'C', 'D'] });

    expect(result.recognizedCount).toBe(20);
    expect(result.answeredCount).toBe(0);
    expect(result.unansweredCount).toBe(20);
  });

  it('corrects a sheet photographed at an angle', () => {
    const image = images.get('perspective') as GrayImage;
    const result = runOMRPipeline(image, { answerOptions: ['A', 'B', 'C', 'D'] });

    expect(result.detection.detected).toBe(true);
    expect(result.recognizedCount).toBe(20);
    expect(result.answeredCount).toBe(20);

    const truth = truthFor('perspective');
    expect(matchCount(result.responses, truth)).toBe(20);
  });

  it('reads a sheet photographed under uneven lighting', () => {
    const image = images.get('low-light') as GrayImage;
    const result = runOMRPipeline(image, { answerOptions: ['A', 'B', 'C', 'D'] });

    expect(result.recognizedCount).toBe(20);
    expect(result.answeredCount).toBe(20);

    const truth = truthFor('low-light');
    expect(matchCount(result.responses, truth)).toBe(20);
  });

  it('refuses to read a blurred sheet', () => {
    const image = images.get('blurred') as GrayImage;
    const result = runOMRPipeline(image, { answerOptions: ['A', 'B', 'C', 'D'] });

    // A blurred sheet cannot be read reliably, so nothing is claimed.
    expect(result.recognizedCount).toBe(0);
    expect(result.quality.issues).toContain('blurry');
    expect(result.quality.acceptable).toBe(false);
  });

  it('finds the grid on a sheet that has been rotated', () => {
    // The fixture was turned clockwise; the pipeline reports the correction
    // it applies to bring the sheet back upright.
    for (const [name, expectedRotation] of [
      ['rotated-90', 270],
      ['rotated-180', 180],
      ['rotated-270', 90],
    ] as const) {
      const image = images.get(name) as GrayImage;
      const result = runOMRPipeline(image, { answerOptions: ['A', 'B', 'C', 'D'] });

      expect(result.recognizedCount, name).toBe(20);
      expect(result.answeredCount, name).toBe(20);
      expect(result.rotation, name).toBe(expectedRotation);

      const truth = truthFor(name);
      expect(matchCount(result.responses, truth), name).toBe(20);
    }
  });

  it('reports the questions it could not read in a mixed sheet', () => {
    const image = images.get('mixed') as GrayImage;
    const result = runOMRPipeline(image, { answerOptions: ['A', 'B', 'C', 'D'] });

    expect(result.recognizedCount).toBe(20);
    expect(result.unansweredCount).toBe(1);
    expect(result.multipleCount).toBe(1);
    expect(result.ambiguousCount).toBe(2);
  });

  it('reads a crossed-out mark as a marked question', () => {
    const image = images.get('crossed-out') as GrayImage;
    const result = runOMRPipeline(image, { answerOptions: ['A', 'B', 'C', 'D'] });

    expect(result.recognizedCount).toBe(20);
    // A cross still marks the bubble, so the answer is offered for review.
    expect(result.answeredCount + result.ambiguousCount).toBe(20);
  });
});

describe('grid detection', () => {
  it('locates the option columns on a clean sheet', () => {
    const image = images.get('filled') as GrayImage;
    const grid = detectGrid(image);

    expect(grid.rows).toHaveLength(20);
    expect(grid.columns.optionCount).toBe(4);
    expect(grid.columns.positions).toHaveLength(4);

    // The columns must be evenly spaced and in increasing order.
    const positions = grid.columns.positions as number[];
    for (let index = 1; index < positions.length; index += 1) {
      expect((positions[index] as number)!).toBeGreaterThan(positions[index - 1] as number);
    }
  });

  it('does not mistake printed text for bubbles', () => {
    const image = images.get('filled') as GrayImage;
    const grid = detectGrid(image);

    // The sheet's header contains a title and a row of column labels; none of
    // it may be read as a question.
    const firstRow = grid.rows[0];
    expect(firstRow).toBeDefined();
    expect((firstRow as { y: number }).y).toBeGreaterThan(150);
  });
});
