import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { scryptSync } from 'node:crypto';
import * as os from 'node:os';
import * as path from 'node:path';

import { buildAppDependencies } from '../../src/app/dependencies.js';
import { loadEnv } from '../../src/infrastructure/config/env.js';
import { SqliteApiKeyStore } from '../../src/infrastructure/auth/sqlite-api-key-store.js';

async function buildTestDeps(overrides: NodeJS.ProcessEnv = {}) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'mcp-key-hash-'));
  const env = loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: `file:${path.join(tmp, 'mcp.db')}`,
    REGISTRY_GRAPH_BACKEND: 'memory',
    REGISTRY_OBJECTS_DIR: path.join(tmp, 'objects'),
    ...overrides,
  });
  const deps = buildAppDependencies(env);
  await deps.ready();
  return { deps, tmp };
}

describe('mcp api key hash storage', () => {
  it('migrates legacy pepper-salted hashes on first resolve and keeps them verifiable', async () => {
    const { deps, tmp } = await buildTestDeps();
    try {
      const { token } = await deps.apiKeys.create({ owner_label: 'legacy-key' });
      const secret = token.split('_')[2] ?? '';
      const legacyHash = scryptSync(secret, 'signet-dev-pepper', 32).toString('hex');

      const db = await deps.db.getDb();
      await db.run('UPDATE api_keys SET key_hash = ?', legacyHash);

      await expect(deps.apiKeys.resolve(token)).resolves.toMatchObject({ type: 'api_key' });

      const row = (await db.get('SELECT key_hash FROM api_keys')) as { key_hash: string };
      expect(row.key_hash.startsWith('scrypt$')).toBe(true);
      expect(row.key_hash.split('$')[1]).toMatch(/^[0-9a-f]{32}$/);

      // The migrated hash still verifies on the next resolve.
      await expect(deps.apiKeys.resolve(token)).resolves.toMatchObject({ type: 'api_key' });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('accepts the previous pepper during rotation and rehashes legacy/previous matches to current', async () => {
    const { deps, tmp } = await buildTestDeps();
    try {
      const { token } = await deps.apiKeys.create({ owner_label: 'rotated-key' });
      const [, keyId, secret] = token.split('_');
      const db = await deps.db.getDb();
      const oldStore = new SqliteApiKeyStore(deps.db, { pepper: 'old-pepper' });
      const { token: oldToken } = await oldStore.create({ owner_label: 'old-pepper-key' });
      const rotated = new SqliteApiKeyStore(deps.db, {
        pepper: 'new-pepper',
        previousPepper: 'old-pepper',
      });

      // A row hashed with the previous pepper resolves and rehashes in place.
      const oldRowBefore = (await db.get(
        'SELECT key_hash FROM api_keys WHERE key_id = ?',
        oldToken.split('_')[1],
      )) as { key_hash: string };
      await expect(rotated.resolve(oldToken)).resolves.toMatchObject({ type: 'api_key' });
      const oldRowAfter = (await db.get(
        'SELECT key_hash FROM api_keys WHERE key_id = ?',
        oldToken.split('_')[1],
      )) as { key_hash: string };
      expect(oldRowAfter.key_hash).not.toBe(oldRowBefore.key_hash);
      expect(oldRowAfter.key_hash.startsWith('scrypt$')).toBe(true);
      await expect(new SqliteApiKeyStore(deps.db, { pepper: 'new-pepper' }).resolve(oldToken)).resolves.toMatchObject({
        type: 'api_key',
      });
      await expect(oldStore.resolve(oldToken)).resolves.toBeNull();
      await expect(rotated.resolve(`${oldToken.split('_')[0]}_${oldToken.split('_')[1]}_${'0'.repeat(48)}`)).resolves.toBeNull();

      // New keys during the window use only the current pepper.
      const fresh = await rotated.create({ owner_label: 'fresh-key' });
      await expect(oldStore.resolve(fresh.token)).resolves.toBeNull();
      await expect(new SqliteApiKeyStore(deps.db, { pepper: 'new-pepper' }).resolve(fresh.token)).resolves.toMatchObject({
        type: 'api_key',
      });

      // Legacy pepper-salted hash with the previous pepper upgrades as well.
      await db.run(
        'UPDATE api_keys SET key_hash = ? WHERE key_id = ?',
        scryptSync(secret ?? '', 'old-pepper', 32).toString('hex'),
        keyId,
      );
      await expect(rotated.resolve(token)).resolves.toMatchObject({ type: 'api_key' });
      await expect(new SqliteApiKeyStore(deps.db, { pepper: 'new-pepper' }).resolve(token)).resolves.toMatchObject({
        type: 'api_key',
      });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('rejects and does not rehash revoked or expired previous-pepper rows', async () => {
    const { deps, tmp } = await buildTestDeps();
    try {
      const db = await deps.db.getDb();
      const oldStore = new SqliteApiKeyStore(deps.db, { pepper: 'old-pepper' });
      const rotated = new SqliteApiKeyStore(deps.db, {
        pepper: 'new-pepper',
        previousPepper: 'old-pepper',
      });
      const revoked = await oldStore.create({ owner_label: 'revoked-old' });
      const expired = await oldStore.create({ owner_label: 'expired-old' });
      const revokedBefore = (await db.get(
        'SELECT key_hash FROM api_keys WHERE key_id = ?',
        revoked.principal.id,
      )) as { key_hash: string };
      const expiredBefore = (await db.get(
        'SELECT key_hash FROM api_keys WHERE key_id = ?',
        expired.principal.id,
      )) as { key_hash: string };

      await db.run(
        'UPDATE api_keys SET revoked_at = ? WHERE key_id = ?',
        new Date().toISOString(),
        revoked.principal.id,
      );
      await expect(rotated.resolve(revoked.token)).resolves.toBeNull();
      expect(
        ((await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', revoked.principal.id)) as {
          key_hash: string;
        }).key_hash,
      ).toBe(revokedBefore.key_hash);

      await db.run(
        'UPDATE api_keys SET expires_at = ? WHERE key_id = ?',
        '2000-01-01T00:00:00.000Z',
        expired.principal.id,
      );
      await expect(rotated.resolve(expired.token)).resolves.toBeNull();
      expect(
        ((await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', expired.principal.id)) as {
          key_hash: string;
        }).key_hash,
      ).toBe(expiredBefore.key_hash);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('wires API_KEY_PREVIOUS_PEPPER through dependencies and rehashes an old-pepper row', async () => {
    const { deps, tmp } = await buildTestDeps({
      API_KEY_PEPPER: 'new-pepper',
      API_KEY_PREVIOUS_PEPPER: 'old-pepper',
    });
    try {
      const { token } = await deps.apiKeys.create({ owner_label: 'env-wired-rotation' });
      const [, keyId, secret] = token.split('_');
      const db = await deps.db.getDb();
      const oldPepperStore = new SqliteApiKeyStore(deps.db, { pepper: 'old-pepper' });
      const oldCreated = await oldPepperStore.create({ owner_label: 'old-row' });
      const oldId = oldCreated.token.split('_')[1];
      const oldBefore = (await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', oldId)) as {
        key_hash: string;
      };

      await expect(deps.apiKeys.resolve(oldCreated.token)).resolves.toMatchObject({ type: 'api_key' });
      const oldAfter = (await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', oldId)) as {
        key_hash: string;
      };
      expect(oldAfter.key_hash).not.toBe(oldBefore.key_hash);
      await expect(deps.apiKeys.resolve(oldCreated.token)).resolves.toMatchObject({ type: 'api_key' });

      // A previous-pepper legacy hash also upgrades through dependency wiring.
      await db.run(
        'UPDATE api_keys SET key_hash = ? WHERE key_id = ?',
        scryptSync(secret ?? '', 'old-pepper', 32).toString('hex'),
        keyId,
      );
      await expect(deps.apiKeys.resolve(token)).resolves.toMatchObject({ type: 'api_key' });
      await expect(new SqliteApiKeyStore(deps.db, { pepper: 'new-pepper' }).resolve(token)).resolves.toMatchObject({
        type: 'api_key',
      });
      await expect(oldPepperStore.resolve(token)).resolves.toBeNull();
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('validates previous-pepper env configuration', () => {
    const base = {
      NODE_ENV: 'test',
      DATABASE_URL: ':memory:',
      REGISTRY_GRAPH_BACKEND: 'memory',
    } as const;
    expect(() => loadEnv({ ...base, API_KEY_PREVIOUS_PEPPER: 'old-pepper' })).toThrow(
      /API_KEY_PREVIOUS_PEPPER requires API_KEY_PEPPER/,
    );
    expect(() =>
      loadEnv({
        ...base,
        API_KEY_PEPPER: 'same-pepper',
        API_KEY_PREVIOUS_PEPPER: 'same-pepper',
      }),
    ).toThrow(/API_KEY_PREVIOUS_PEPPER must differ from API_KEY_PEPPER/);
    const ok = loadEnv({
      ...base,
      API_KEY_PEPPER: 'new-pepper',
      API_KEY_PREVIOUS_PEPPER: 'old-pepper',
    });
    expect(ok.API_KEY_PREVIOUS_PEPPER).toBe('old-pepper');
  });
});
