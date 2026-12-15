import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { models } from '../../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';

const app = createApp();

describe('admin: category images', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('uploads, replaces and removes a category image, re-encoded, and the storefront uses it', async () => {
    const category = await models.Category.findOne({ where: { slug: 'home-decor' } });
    const { token } = await signIn(app, 'admin', await makeAccount({ roles: ['CATALOGUE_MANAGER'] }));
    const png = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#c33' } }).png().toBuffer();
    const upload = () => request(app).post(`/api/v1/admin/categories/${category.id}/image`).set(bearer(token)).attach('file', png, { filename: 'c.png', contentType: 'image/png' });

    const first = (await upload().expect(201)).body.data;
    assert.match(first.imageKey, /^categories\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/);
    await request(app).get(`/media/${first.imageKey}`).expect(200).expect('Content-Type', 'image/webp');
    const second = (await upload().expect(201)).body.data;
    await assert.rejects(fs.access(path.join(env.media.dir, first.imageKey)), 'the replaced image is deleted');

    const pub = (await request(app).get('/api/v1/categories').expect(200)).body.data.find((c) => c.slug === 'home-decor');
    assert.ok(pub.image.url.endsWith(second.imageKey));
    const admin = (await request(app).get('/api/v1/admin/categories').set(bearer(token)).expect(200)).body.data.find((c) => c.slug === 'home-decor');
    assert.ok(admin.imageUrl.endsWith(second.imageKey));

    await request(app).delete(`/api/v1/admin/categories/${category.id}/image`).set(bearer(token)).expect(200);
    assert.equal((await category.reload()).imageKey, null);
    await request(app).post(`/api/v1/admin/categories/${category.id}/image`).set(bearer(token)).attach('file', Buffer.from('not an image'), { filename: 'x.png', contentType: 'image/png' }).expect(415);
    const content = (await signIn(app, 'admin', await makeAccount({ roles: ['CONTENT_MANAGER'] }))).token;
    await request(app).post(`/api/v1/admin/categories/${category.id}/image`).set(bearer(content)).attach('file', png, { filename: 'c.png', contentType: 'image/png' }).expect(403);
  });
});
