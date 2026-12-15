import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { ApiError } from '../../utils/ApiError.js';

/**
 * Product photograph intake. The client's file name and Content-Type are not trusted: the format is decided from the
 * bytes, then the image is DECODED and RE-ENCODED by the server. Re-encoding drops everything that is not pixels
 * (EXIF including GPS location of the maker's home, ICC tricks, appended payloads, polyglot files), applies the camera
 * orientation, and caps the size. Two copies are produced: full (max 1600 px) and listing size (max 600 px), both WebP.
 */
export const IMAGE_LIMITS = { minSide: 400, maxInputPixels: 50_000_000, fullSide: 1600, smallSide: 600 };

const SIGNATURES = [
  { type: 'jpg', mime: 'image/jpeg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'png', mime: 'image/png', test: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: 'webp', mime: 'image/webp', test: (b) => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
];

export function detectImageType(buffer) {
  return SIGNATURES.find((s) => s.test(buffer)) ?? null;
}

export async function processProductImage(buffer) {
  if (!buffer?.length) throw ApiError.unprocessable('The file is empty.');
  const signature = detectImageType(buffer);
  if (!signature) throw new ApiError(415, 'UNSUPPORTED_FILE_TYPE', 'Upload a JPG, PNG or WebP photograph.');

  let meta;
  try {
    meta = await sharp(buffer, { limitInputPixels: IMAGE_LIMITS.maxInputPixels, failOn: 'error' }).metadata();
  } catch {
    throw new ApiError(422, 'UNREADABLE_IMAGE', 'This image could not be read. Please export it again as JPG or PNG.');
  }
  // Orientation 5 to 8 means the camera stored the picture rotated by 90 degrees.
  const [width, height] = (meta.orientation ?? 1) >= 5 ? [meta.height, meta.width] : [meta.width, meta.height];
  if (Math.min(width, height) < IMAGE_LIMITS.minSide) {
    throw new ApiError(422, 'IMAGE_TOO_SMALL', `Photos must be at least ${IMAGE_LIMITS.minSide} pixels on the shorter side (this one is ${width} x ${height}).`);
  }
  if ((meta.pages ?? 1) > 1) throw new ApiError(422, 'ANIMATED_IMAGE', 'Animated images are not accepted. Upload a still photograph.');

  const render = (side, quality) =>
    sharp(buffer, { limitInputPixels: IMAGE_LIMITS.maxInputPixels })
      .rotate() // apply EXIF orientation, then metadata is not copied to the output
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      .webp({ quality, effort: 4 })
      .toBuffer({ resolveWithObject: true });

  try {
    const [full, small] = await Promise.all([render(IMAGE_LIMITS.fullSide, 82), render(IMAGE_LIMITS.smallSide, 78)]);
    return {
      full: full.data,
      small: small.data,
      width: full.info.width,
      height: full.info.height,
      sizeBytes: full.data.length,
      mimeType: 'image/webp',
      sourceType: signature.type,
      checksum: createHash('sha256').update(buffer).digest('hex'),
    };
  } catch {
    throw new ApiError(422, 'UNREADABLE_IMAGE', 'This image could not be processed. Please export it again as JPG or PNG.');
  }
}
