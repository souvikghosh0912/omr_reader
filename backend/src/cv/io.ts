import sharp from 'sharp';
import * as mupdf from 'mupdf';
import type { GrayImage } from './image.js';

/** The result of decoding a document into one or more page images. */
export interface DecodedDocument {
  /** One image per page (a raster image yields exactly one). */
  pages: GrayImage[];
  /** The images encoded as PNG, ready to be sent to an AI model. */
  pagePngs: Buffer[];
  /** Number of pages in the source document. */
  pageCount: number;
}

export class ImageDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageDecodeError';
  }
}

/** Maximum number of pages extracted from a single uploaded document. */
export const MAX_PAGES_PER_DOCUMENT = 25;

/**
 * Decodes an uploaded document into page images.
 *
 * PDFs are rasterised with MuPDF (compiled to WebAssembly, so no native
 * build is required); raster images are decoded with sharp.
 */
export async function decodeDocument(
  buffer: Buffer,
  mimeType: string,
): Promise<DecodedDocument> {
  if (isPdf(buffer, mimeType)) {
    return decodePdf(buffer);
  }
  return decodeRaster(buffer);
}

function isPdf(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === 'application/pdf') return true;
  // The PDF magic bytes are "%PDF-".
  return buffer.length > 4 && buffer.subarray(0, 5).toString('latin1') === '%PDF-';
}

async function decodeRaster(buffer: Buffer): Promise<DecodedDocument> {
  try {
    const { data, info } = await sharp(buffer)
      .rotate() // honour the EXIF orientation
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const page: GrayImage = {
      data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      width: info.width,
      height: info.height,
    };

    const png = await sharp(buffer).rotate().png().toBuffer();

    return { pages: [page], pagePngs: [png], pageCount: 1 };
  } catch (error) {
    throw new ImageDecodeError(
      `Unable to decode the uploaded image: ${(error as Error).message}`,
    );
  }
}

async function decodePdf(buffer: Buffer): Promise<DecodedDocument> {
  let document: mupdf.Document;
  try {
    document = mupdf.Document.openDocument(buffer, 'application/pdf');
  } catch (error) {
    throw new ImageDecodeError(
      `Unable to open the uploaded PDF: ${(error as Error).message}`,
    );
  }

  const pageCount = document.countPages();
  const pages: GrayImage[] = [];
  const pagePngs: Buffer[] = [];

  // 150 DPI equivalent — enough for OCR without a huge upload.
  const scale = 150 / 72;

  try {
    const limit = Math.min(pageCount, MAX_PAGES_PER_DOCUMENT);

    for (let index = 0; index < limit; index += 1) {
      const page = document.loadPage(index);
      const pixmap = page.toPixmap(
        mupdf.Matrix.scale(scale, scale),
        mupdf.ColorSpace.DeviceRGB,
        false,
        true,
      );

      const png = Buffer.from(pixmap.asPNG());
      pagePngs.push(png);

      const gray = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
      pages.push({
        data: new Uint8Array(gray.data.buffer, gray.data.byteOffset, gray.data.byteLength),
        width: gray.info.width,
        height: gray.info.height,
      });
    }
  } finally {
    document.destroy();
  }

  return { pages, pagePngs, pageCount };
}

/** Encodes a grayscale image as a JPEG buffer. */
export async function encodeJpeg(image: GrayImage, quality = 88): Promise<Buffer> {
  return sharp(Buffer.from(image.data), {
    raw: { width: image.width, height: image.height, channels: 1 },
  })
    .jpeg({ quality })
    .toBuffer();
}

/** Encodes a grayscale image as a PNG buffer. */
export async function encodePng(image: GrayImage): Promise<Buffer> {
  return sharp(Buffer.from(image.data), {
    raw: { width: image.width, height: image.height, channels: 1 },
  })
    .png()
    .toBuffer();
}

/** Encodes a grayscale image as a PNG data URI (used by vision models). */
export async function encodePngDataUri(image: GrayImage): Promise<string> {
  const png = await encodePng(image);
  return `data:image/png;base64,${png.toString('base64')}`;
}

/**
 * Builds a thumbnail that fits inside the given box, preserving aspect ratio.
 */
export async function createThumbnail(buffer: Buffer, maxWidth = 480): Promise<Buffer> {
  return sharp(buffer)
    .rotate()
    .resize({ width: maxWidth, withoutEnlargement: true })
    .jpeg({ quality: 78 })
    .toBuffer();
}

/** Reads the pixel dimensions of an encoded image without decoding it fully. */
export async function imageSize(buffer: Buffer): Promise<{ width: number; height: number } | null> {
  try {
    const metadata = await sharp(buffer).metadata();
    if (!metadata.width || !metadata.height) return null;
    return { width: metadata.width, height: metadata.height };
  } catch {
    return null;
  }
}

/** Detects the MIME type of a buffer from its magic bytes. */
export function detectMimeType(buffer: Buffer): string | null {
  if (buffer.length >= 4) {
    const signature = buffer.subarray(0, 4);
    if (signature[0] === 0x89 && signature[1] === 0x50 && signature[2] === 0x4e && signature[3] === 0x47) {
      return 'image/png';
    }
    if (signature[0] === 0xff && signature[1] === 0xd8) return 'image/jpeg';
  }
  if (buffer.length >= 12) {
    const riff = buffer.subarray(0, 4).toString('latin1');
    const webp = buffer.subarray(8, 12).toString('latin1');
    if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
  }
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('latin1') === '%PDF-') {
    return 'application/pdf';
  }
  if (buffer.length >= 3) {
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
    if (buffer.subarray(0, 3).toString('latin1') === 'GIF') return 'image/gif';
  }
  if (buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) return 'image/bmp';
  return null;
}
