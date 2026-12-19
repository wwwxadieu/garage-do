import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, sslFor } from './config.js';

const DB = 'postgres://u:p@postgres.railway.internal:5432/railway';
const good = 'x'.repeat(40);

test('production refuses missing / short / templated JWT_SECRET', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: DB }), /missing/);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: DB, JWT_SECRET: 'short' }), /32/);
  assert.throws(
    () => loadConfig({ NODE_ENV: 'production', DATABASE_URL: DB, JWT_SECRET: '${{shared.JWT_SECRET}}' + good }),
    /template/,
  );
  assert.equal(loadConfig({ NODE_ENV: 'production', DATABASE_URL: DB, JWT_SECRET: good }).jwtSecret, good);
});

test('dev falls back to an insecure secret; PORT default 8080', () => {
  const c = loadConfig({ DATABASE_URL: DB });
  assert.ok(c.jwtSecret.length >= 32);
  assert.equal(c.port, 8080);
  assert.equal(c.host, '0.0.0.0');
});

test('DATABASE_URL required', () => {
  assert.throws(() => loadConfig({ JWT_SECRET: good }), /DATABASE_URL/);
});

test('sslFor: private network / localhost → no SSL; public → require; overrides', () => {
  assert.equal(sslFor(DB, {}), false);
  assert.equal(sslFor('postgres://u:p@localhost:5432/x', {}), false);
  assert.equal(sslFor('postgres://u:p@roundhouse.proxy.rlwy.net:12345/railway', {}), 'require');
  assert.equal(sslFor('postgres://u:p@roundhouse.proxy.rlwy.net:12345/railway', { PGSSLMODE: 'disable' }), false);
  assert.equal(sslFor(DB, { PGSSLMODE: 'require' }), 'require');
  assert.equal(sslFor('postgres://u:p@h.example.com/x?sslmode=disable', {}), undefined);
});
