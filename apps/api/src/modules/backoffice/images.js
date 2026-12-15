import { randomUUID } from 'node:crypto';
import multer from 'multer';
import { env } from '../../config/env.js';
import { putMedia, removeMedia } from '../../integrations/mediaStore.js';
import { ApiError } from '../../utils/ApiError.js';
import { processProductImage } from '../catalogue/images.js';

/** One image upload in the "file" field (re-encoded like product photos: metadata removed, WebP, two sizes). */
const receive = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.media.maxUploadBytes, files: 1, fields: 2, fieldSize: 1024, parts: 4 } }).single('file');
export function imageUpload(req, res, next) {
  receive(req, res, (error) => {
    if (!error) return req.file ? next() : next(ApiError.validation({ file: 'Choose an image to upload.' }));
    if (error.code === 'LIMIT_FILE_SIZE') return next(new ApiError(413, 'FILE_TOO_LARGE', `The image is too large. The limit is ${Math.floor(env.media.maxUploadBytes / 1_000_000)} MB.`));
    if (error instanceof multer.MulterError) return next(ApiError.badRequest('Send one image in the "file" field.'));
    return next(error);
  });
}

/** Stores a public image under `<folder>/<ownerId>/`. Returns the full-size key; the listing copy is `<key>-sm.webp`. */
export async function storePublicImage(folder, ownerId, buffer) {
  const image = await processProductImage(buffer);
  const base = `${folder}/${ownerId}/${randomUUID()}`;
  await putMedia(`${base}.webp`, image.full);
  await putMedia(`${base}-sm.webp`, image.small);
  return { key: `${base}.webp`, width: image.width, height: image.height };
}

export async function removePublicImage(key) {
  if (!key) return;
  await Promise.all([removeMedia(key), removeMedia(key.replace(/\.webp$/, '-sm.webp'))]).catch(() => {});
}
