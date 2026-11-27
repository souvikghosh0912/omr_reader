/**
 * Generates the OMR test fixtures used by the computer-vision test suite.
 *
 * The fixtures are synthesised rather than photographed so that every case
 * has exact ground truth: how many questions there are, which option was
 * marked, and how it was marked (solid, faint, crossed out, or blank).
 *
 *   npm run fixtures:generate
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { computeHomography, warpImage } from '../src/cv/homography.js';
import type { GrayImage, Point } from '../src/cv/image.js';

const here = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(here, '../../fixtures/omr');

const SHEET_WIDTH = 900;
const SHEET_HEIGHT = 1250;

const FONT: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
};

function createCanvas(width: number, height: number, fill = 248): GrayImage {
  const data = new Uint8Array(width * height);
  data.fill(fill);
  return { data, width, height };
}

function setPixel(image: GrayImage, x: number, y: number, value: number): void {
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) return;
  image.data[y * image.width + x] = value;
}

function fillCircle(image: GrayImage, cx: number, cy: number, radius: number, value: number): void {
  const squared = radius * radius;
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y += 1) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= squared) setPixel(image, x, y, value);
    }
  }
}

function drawRing(
  image: GrayImage,
  cx: number,
  cy: number,
  radius: number,
  thickness: number,
  value: number,
): void {
  const outer = radius * radius;
  const inner = Math.max(0, radius - thickness) ** 2;
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y += 1) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x += 1) {
      const distance = (x - cx) ** 2 + (y - cy) ** 2;
      if (distance <= outer && distance >= inner) setPixel(image, x, y, value);
    }
  }
}

function drawLine(
  image: GrayImage,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  value: number,
): void {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) * 2;
  for (let step = 0; step <= steps; step += 1) {
    const t = step / Math.max(1, steps);
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    fillCircle(image, x, y, thickness / 2, value);
  }
}

function drawText(
  image: GrayImage,
  text: string,
  x: number,
  y: number,
  scale: number,
  value: number,
): number {
  let cursor = x;
  for (const character of text) {
    const glyph = FONT[character] ?? FONT[' '];
    if (!glyph) continue;
    for (let row = 0; row < glyph.length; row += 1) {
      const line = glyph[row] as string;
      for (let column = 0; column < line.length; column += 1) {
        if (line[column] === '1') {
          for (let dy = 0; dy < scale; dy += 1) {
            for (let dx = 0; dx < scale; dx += 1) {
              setPixel(image, cursor + column * scale + dx, y + row * scale + dy, value);
            }
          }
        }
      }
    }
    cursor += 6 * scale;
  }
  return cursor - x;
}

/** How a mark is drawn on the sheet. */
export type MarkStyle =
  | 'solid'
  | 'faint'
  | 'crossed'
  | 'blank'
  | 'half';

export interface FixtureSpec {
  /** Value written into each question's mark. */
  style: MarkStyle;
  /** Questions that carry a second mark (making them multiple-marked). */
  multipleAt?: number[];
  /** Questions left blank. */
  blankAt?: number[];
  /** Questions marked with a faint (lightly filled) bubble. */
  faintAt?: number[];
}

export interface SheetLayout {
  width: number;
  height: number;
  questionCount: number;
  optionCount: number;
  optionLabels: string[];
  bubbleRadius: number;
  /** x of the first bubble column. */
  firstColumnX: number;
  /** x of the question-number column. */
  numberColumnX: number;
  /** y of the first question row. */
  firstRowY: number;
  /** Vertical distance between rows. */
  rowSpacing: number;
}

export const DEFAULT_LAYOUT: SheetLayout = {
  width: SHEET_WIDTH,
  height: SHEET_HEIGHT,
  questionCount: 20,
  optionCount: 4,
  optionLabels: ['A', 'B', 'C', 'D'],
  bubbleRadius: 11,
  firstColumnX: 300,
  numberColumnX: 150,
  firstRowY: 300,
  rowSpacing: 42,
};

export interface RenderedSheet {
  image: GrayImage;
  layout: SheetLayout;
  /** The option marked for each question, or null when blank. */
  marks: Array<string | null>;
}

/**
 * Renders a synthetic OMR sheet with the requested mark styles.
 */
export function renderSheet(spec: FixtureSpec, layout: SheetLayout = DEFAULT_LAYOUT): RenderedSheet {
  const image = createCanvas(layout.width, layout.height, 225);
  const marks: Array<string | null> = [];

  // Header, so the sheet has the shape of a real one.
  drawText(image, 'OMR ANSWER SHEET', 150, 90, 5, 30);
  drawText(image, 'ROLL NO: 1234567', 150, 150, 3, 45);
  drawText(image, 'TEST: SAMPLE EXAM', 470, 150, 3, 45);
  drawLine(image, 150, 210, layout.width - 150, 210, 2, 60);

  // Column headers.
  for (let option = 0; option < layout.optionCount; option += 1) {
    const x = layout.firstColumnX + option * 60;
    drawText(image, layout.optionLabels[option] ?? '?', x - 3, 245, 2, 45);
  }

  for (let question = 0; question < layout.questionCount; question += 1) {
    const y = layout.firstRowY + question * layout.rowSpacing;

    drawText(image, String(question + 1), layout.numberColumnX, y - 7, 2, 45);

    const isMultiple = spec.multipleAt?.includes(question + 1) ?? false;
    const isBlank = spec.blankAt?.includes(question + 1) ?? false;
    const isFaint = spec.faintAt?.includes(question + 1) ?? false;
    const isBlankSheet = spec.style === 'blank';

    let marked: string | null = null;

    for (let option = 0; option < layout.optionCount; option += 1) {
      const cx = layout.firstColumnX + option * 60;
      drawRing(image, cx, y, layout.bubbleRadius, 2, 25);

      if (isBlankSheet) continue;

      // The primary mark cycles through the options; a question that was
      // marked twice gets a second, different bubble so the detector has
      // something to find.
      const primaryOption = question % layout.optionCount;
      const secondaryOption = (primaryOption + 1) % layout.optionCount;

      const isMarkedOption =
        (!isBlank && option === primaryOption) ||
        (isMultiple && option === secondaryOption);

      if (!isMarkedOption) continue;

      const label = layout.optionLabels[option] ?? '?';

      if (spec.style === 'crossed') {
        drawLine(image, cx - 8, y - 8, cx + 8, y + 8, 3, 40);
        drawLine(image, cx - 8, y + 8, cx + 8, y - 8, 3, 40);
        marked = label;
      } else if (spec.style === 'faint' || isFaint) {
        fillCircle(image, cx, y, layout.bubbleRadius - 4, 170);
        marked = label;
      } else if (spec.style === 'half') {
        fillCircle(image, cx, y, layout.bubbleRadius - 4, 168);
        for (let yy = y - layout.bubbleRadius; yy < y; yy += 1) {
          for (let xx = cx - layout.bubbleRadius; xx < cx + layout.bubbleRadius; xx += 1) {
            if ((xx - cx) ** 2 + (yy - y) ** 2 <= (layout.bubbleRadius - 3) ** 2) {
              setPixel(image, xx, yy, 90);
            }
          }
        }
        marked = label;
      } else {
        fillCircle(image, cx, y, layout.bubbleRadius - 3, 35);
        marked = label;
      }
    }

    marks.push(marked);
  }

  return { image, layout, marks };
}

/** Applies a lighting gradient to simulate uneven illumination. */
export function applyLighting(image: GrayImage, strength: number, direction: 'vertical' | 'horizontal' = 'vertical'): GrayImage {
  const out = createCanvas(image.width, image.height);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const t =
        direction === 'vertical' ? y / image.height : x / image.width;
      const factor = 1 - strength * t;
      const index = y * image.width + x;
      out.data[index] = Math.max(0, Math.min(255, Math.round((image.data[index] ?? 0) * factor)));
    }
  }
  return out;
}

/**
 * Warps a sheet into a perspective view, as if photographed at an angle.
 */
export function applyPerspective(
  image: GrayImage,
  destination: readonly Point[],
  canvasWidth: number,
  canvasHeight: number,
  background = 40,
): GrayImage {
  const canvas = createCanvas(canvasWidth, canvasHeight, background);

  const homography = computeHomography(
    [
      { x: 0, y: 0 },
      { x: image.width, y: 0 },
      { x: image.width, y: image.height },
      { x: 0, y: image.height },
    ],
    destination,
  );

  if (!homography) return canvas;

  const warped = warpImage(image, homography, canvasWidth, canvasHeight);
  for (let index = 0; index < warped.data.length; index += 1) {
    // A warp leaves black where there was no source pixel; treat that as
    // background rather than ink.
    canvas.data[index] = warped.data[index] === 0 ? background : warped.data[index] as number;
  }
  return canvas;
}

/** Rotates an image by a multiple of 90 degrees clockwise. */
export function rotate(image: GrayImage, turns: number): GrayImage {
  const normalized = ((turns % 4) + 4) % 4;
  if (normalized === 0) return image;

  // A quarter turn swaps the dimensions; a half turn keeps them.
  const out =
    normalized === 2
      ? createCanvas(image.width, image.height)
      : createCanvas(image.height, image.width);

  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const value = image.data[y * image.width + x] ?? 0;

      let targetX = 0;
      let targetY = 0;

      if (normalized === 1) {
        targetX = image.height - 1 - y;
        targetY = x;
      } else if (normalized === 2) {
        targetX = image.width - 1 - x;
        targetY = image.height - 1 - y;
      } else {
        targetX = y;
        targetY = image.width - 1 - x;
      }

      out.data[targetY * out.width + targetX] = value;
    }
  }
  return out;
}

async function writePng(image: GrayImage, name: string): Promise<void> {
  const buffer = await sharp(Buffer.from(image.data), {
    raw: { width: image.width, height: image.height, channels: 1 },
  })
    .png()
    .toBuffer();
  await writeFile(resolve(outputDir, name), buffer);
}

async function main(): Promise<void> {
  await mkdir(outputDir, { recursive: true });

  const manifest: Record<string, unknown> = {};

  const cases: Array<{ name: string; spec: FixtureSpec; transform?: (sheet: RenderedSheet) => Promise<GrayImage> | GrayImage }> = [
    { name: 'filled', spec: { style: 'solid' } },
    { name: 'faint', spec: { style: 'faint' } },
    { name: 'half-filled', spec: { style: 'half' } },
    { name: 'crossed-out', spec: { style: 'crossed' } },
    { name: 'multiple-marks', spec: { style: 'solid', multipleAt: [2, 5, 9] } },
    { name: 'empty-questions', spec: { style: 'solid', blankAt: [1, 4, 7, 10, 13, 16] } },
    { name: 'mixed', spec: { style: 'solid', faintAt: [3, 11], multipleAt: [8], blankAt: [15] } },
  ];

  for (const testCase of cases) {
    const sheet = renderSheet(testCase.spec);
    const image = testCase.transform ? await testCase.transform(sheet) : sheet.image;
    await writePng(image, `${testCase.name}.png`);
    manifest[testCase.name] = {
      questionCount: sheet.layout.questionCount,
      optionCount: sheet.layout.optionCount,
      optionLabels: sheet.layout.optionLabels,
      marks: sheet.marks,
    };
  }

  // Rotations of a fully marked sheet.
  const base = renderSheet({ style: 'solid' });
  for (const turns of [1, 2, 3]) {
    const rotated = rotate(base.image, turns);
    await writePng(rotated, `rotated-${turns * 90}.png`);
    manifest[`rotated-${turns * 90}`] = {
      questionCount: base.layout.questionCount,
      optionCount: base.layout.optionCount,
      optionLabels: base.layout.optionLabels,
      marks: base.marks,
      expectedRotation: turns * 90,
    };
  }

  // Perspective: the sheet photographed at an angle.
  const perspective = applyPerspective(
    base.image,
    [
      { x: 130, y: 95 },
      { x: 770, y: 175 },
      { x: 810, y: 1145 },
      { x: 95, y: 1035 },
    ],
    920,
    1240,
  );
  await writePng(perspective, 'perspective.png');
  manifest['perspective'] = {
    questionCount: base.layout.questionCount,
    optionCount: base.layout.optionCount,
    optionLabels: base.layout.optionLabels,
    marks: base.marks,
  };

  // Poor lighting: a strong gradient across the page.
  const lowLight = applyLighting(base.image, 0.55);
  await writePng(lowLight, 'low-light.png');
  manifest['low-light'] = {
    questionCount: base.layout.questionCount,
    optionCount: base.layout.optionCount,
    optionLabels: base.layout.optionLabels,
    marks: base.marks,
  };

  // Blurred.
  const blurred = await sharp(Buffer.from(base.image.data), {
    raw: { width: base.image.width, height: base.image.height, channels: 1 },
  })
    .blur(12)
    .raw()
    .toBuffer({ resolveWithObject: true });
  await writePng(
    {
      data: new Uint8Array(blurred.data),
      width: blurred.info.width,
      height: blurred.info.height,
    },
    'blurred.png',
  );
  manifest['blurred'] = {
    questionCount: base.layout.questionCount,
    optionCount: base.layout.optionCount,
    optionLabels: base.layout.optionLabels,
    marks: base.marks,
  };

  // An empty sheet (no marks at all).
  const blank = renderSheet({ style: 'blank' });
  await writePng(blank.image, 'blank.png');
  manifest['blank'] = {
    questionCount: blank.layout.questionCount,
    optionCount: blank.layout.optionCount,
    optionLabels: blank.layout.optionLabels,
    marks: blank.marks,
  };

  await writeFile(resolve(outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  console.log(`Wrote ${Object.keys(manifest).length} fixtures to ${outputDir}`);
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isDirectRun) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
