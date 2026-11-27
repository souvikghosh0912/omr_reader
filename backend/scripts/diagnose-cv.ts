/**
 * Diagnostic harness: runs the OMR pipeline over every generated fixture and
 * prints what was recognised, so the detector can be tuned against real
 * output rather than guesses.
 *
 *   npx tsx scripts/diagnose-cv.ts [fixtureName]
 */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { decodeDocument } from '../src/cv/io.js';
import { runOMRPipeline } from '../src/cv/pipeline.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = resolve(here, '../../fixtures/omr');

interface ManifestEntry {
  questionCount: number;
  optionCount: number;
  optionLabels: string[];
  marks: Array<string | null>;
  expectedRotation?: number;
}

async function loadManifest(): Promise<Record<string, ManifestEntry>> {
  const raw = await readFile(resolve(fixtureDir, 'manifest.json'), 'utf8');
  return JSON.parse(raw) as Record<string, ManifestEntry>;
}

async function main(): Promise<void> {
  const only = process.argv[2];
  const manifest = await loadManifest();

  for (const [name, expected] of Object.entries(manifest)) {
    if (only && name !== only) continue;

    const buffer = await readFile(resolve(fixtureDir, `${name}.png`));
    const decoded = await decodeDocument(buffer, 'image/png');
    const image = decoded.pages[0];
    if (!image) continue;

    const started = Date.now();
    const result = runOMRPipeline(image, {
      answerOptions: expected.optionLabels,
    });
    const elapsed = Date.now() - started;

    const detectedAnswers = result.responses.filter(
      (response) => response.status === 'answered',
    ).length;
    const accuracy =
      expected.marks.length > 0
        ? (result.responses.filter((response) => {
            const truth = expected.marks[response.questionNumber - 1];
            return truth !== null && truth !== undefined && response.selectedOption === truth;
          }).length /
            expected.marks.filter((mark) => mark !== null).length) *
          100
        : 0;

    console.log(
      [
        `── ${name}`,
        `   expected questions : ${expected.questionCount}`,
        `   detected questions : ${result.recognizedCount}`,
        `   detected           : ${result.detection.detected} (coverage ${result.detection.coverage.toFixed(2)}, distortion ${result.detection.perspectiveDistortion.toFixed(3)}, clipped ${result.detection.clipped})`,
        `   rotation           : ${result.rotation}`,
        `   answered/unans/mult/amb : ${result.answeredCount}/${result.unansweredCount}/${result.multipleCount}/${result.ambiguousCount}`,
        `   mark accuracy      : ${accuracy.toFixed(1)}%`,
        `   quality            : score ${result.quality.score}, issues [${result.quality.issues.join(', ')}]`,
        `   elapsed            : ${elapsed}ms`,
        ...result.warnings.map((warning) => `   ! ${warning}`),
      ].join('\n'),
    );
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
