import path from 'node:path';
import express from 'express';
import { env } from '../config/env.js';
import { MEDIA_KEY } from '../integrations/mediaStore.js';

/**
 * Serves public product photographs from MEDIA_DIR. Every key is unique (a new upload gets a new key), so files are cached
 * for a year. The storefront may run on another origin, hence Cross-Origin-Resource-Policy: cross-origin. Only .webp files
 * written by the server exist here; anything else is a 404.
 */
export function mediaStatic() {
  const serve = express.static(path.resolve(env.media.dir), {
    index: false,
    dotfiles: 'deny',
    immutable: true,
    maxAge: '365d',
    fallthrough: false,
    setHeaders(res) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'");
    },
  });
  return (req, res, next) => {
    if (!MEDIA_KEY.test(req.path.slice(1))) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found.' }, meta: { requestId: req.id } });
    }
    serve(req, res, (err) => {
      if (err?.status === 404 || err?.statusCode === 404) {
        return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found.' }, meta: { requestId: req.id } });
      }
      next(err);
    });
  };
}
