import path from 'node:path';
import { createHash } from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';

/**
 * Validation of an uploaded verification document. The client's claims (file name, Content-Type) are NOT trusted:
 * the type is decided from the file's own bytes and must agree with both claims.
 * Limits of this check: it is not an antivirus scan. Malware scanning (ClamAV or a cloud service) is a separate
 * integration that is not built yet; see docs/SELLER_ONBOARDING.md.
 */
const TYPES = {
  pdf: { mime: 'application/pdf', ext: ['pdf'] },
  jpg: { mime: 'image/jpeg', ext: ['jpg', 'jpeg'] },
  png: { mime: 'image/png', ext: ['png'] },
};

export function detectType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.subarray(0, 1024).includes('%PDF-')) return 'pdf';
  return null;
}

// PDF features that run code or open other resources. Legitimate ID and bank documents never need them.
const PDF_ACTIVE_CONTENT = /\/(JavaScript|JS|Launch|EmbeddedFile|RichMedia|XFA|SubmitForm|ImportData)\b/;

/** Removes path parts and control characters; the result is only ever displayed, never used as a path. */
export function safeFilename(name) {
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point
  const base = path.basename(String(name ?? '').replaceAll('\\', '/')).replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').replace(/\s+/g, ' ').trim();
  return (base || 'document').slice(0, 100);
}

export function inspectUpload({ buffer, originalname, mimetype }) {
  if (!buffer?.length) throw ApiError.unprocessable('The file is empty.');
  const type = detectType(buffer);
  if (!type) throw new ApiError(415, 'UNSUPPORTED_FILE_TYPE', 'Upload a PDF, JPG or PNG file.');
  const expected = TYPES[type];
  const ext = path.extname(String(originalname ?? '')).slice(1).toLowerCase();
  if (mimetype !== expected.mime || !expected.ext.includes(ext)) {
    throw new ApiError(415, 'FILE_TYPE_MISMATCH', 'The file name or type does not match its contents. Upload the original PDF, JPG or PNG.');
  }
  if (type === 'pdf' && PDF_ACTIVE_CONTENT.test(buffer.toString('latin1'))) {
    throw new ApiError(422, 'UNSAFE_FILE', 'This PDF contains scripts or embedded files and cannot be accepted. Please save or print it as a plain PDF.');
  }
  return {
    detectedType: type,
    extension: type,
    mimeType: expected.mime,
    filename: safeFilename(originalname),
    checksum: createHash('sha256').update(buffer).digest('hex'),
  };
}
