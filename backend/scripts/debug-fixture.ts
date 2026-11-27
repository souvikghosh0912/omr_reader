/**
 * Prints the intermediate CV stages for one fixture so the detector can be
 * tuned against measurements rather than guesses.
 *
 *   npx tsx scripts/debug-fixture.ts half-filled
 */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeDocument } from '../src/cv/io.js';
import { detectGrid } from '../src/cv/pipeline.js';
import {
  detectBubbleRings,
  filterByDominantRadius,
  scoreBubbles,
} from '../src/cv/bubbles.js';
import { inkMask } from '../src/cv/pipeline.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = resolve(here, '../../fixtures/omr');

async function main(): Promise<void> {
  const name = process.argv[2] ?? 'filled';
  const buffer = await readFile(resolve(fixtureDir, `${name}.png`));
  const decoded = await decodeDocument(buffer, 'image/png');
  const image = decoded.pages[0];
  if (!image) throw new Error('no page');

  const binary = inkMask(image);
  const rings = detectBubbleRings(binary);
  console.log(`rings detected: ${rings.length}`);

  const radii = rings.map((ring) => ring.radius).sort((a, b) => a - b);
  console.log(`radius min/median/max: ${radii[0]} / ${radii[Math.floor(radii.length / 2)]} / ${radii[radii.length - 1]}`);

  const filtered = filterByDominantRadius(rings);
  console.log(`after radius filter: ${filtered.length}`);

  const scored = scoreBubbles(image, filtered);
  const sample = scored.slice(0, 8);
  for (const bubble of sample) {
    console.log(
      `  bubble at (${bubble.center.x.toFixed(1)}, ${bubble.center.y.toFixed(1)}) r=${bubble.radius.toFixed(1)} fill=${bubble.fillRatio.toFixed(3)}`,
    );
  }

  const grid = detectGrid(image);
  console.log(`rows: ${grid.rows.length}, columns: ${grid.columns.optionCount}`);
  console.log(`column positions: ${grid.columns.positions.map((p) => p.toFixed(1)).join(', ')}`);
  console.log(`bubbles per row: ${grid.rows.map((row) => row.bubbles.length).join(',')}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
