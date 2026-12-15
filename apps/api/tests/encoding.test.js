import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prepareDatabase, sequelize } from './helpers/db.js';

describe('database encoding', () => {
  before(prepareDatabase);
  after(() => sequelize.close());

  it('is UTF8 and stores Hindi text and the rupee sign unchanged', async () => {
    const [[{ encoding }]] = await sequelize.query("SELECT current_setting('server_encoding') AS encoding");
    assert.equal(encoding, 'UTF8');
    const text = 'मधुबनी पेंटिंग · ₹1,899 → ✓';
    const [[row]] = await sequelize.query('SELECT CAST(:text AS text) AS value', { replacements: { text } });
    assert.equal(row.value, text);
  });
});
