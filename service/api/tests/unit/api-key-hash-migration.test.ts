import { describe, expect, it, vi } from 'vitest';
import { scryptSync } from 'node:crypto';

import { buildAppDependencies } from '../../src/app/dependencies.js';
import { loadEnv } from '../../src/infrastructure/config/env.js';
import { SqliteApiKeyStore } from '../../src/infrastructure/auth/sqlite-api-key-store.js';

async function buildTestDeps(overrides: NodeJS.ProcessEnv = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: ':memory:',
    REGISTRY_GRAPH_BACKEND: 'memory',
    ...overrides,
  });
  const deps = buildAppDependencies(env);
  await deps.ready();
  return deps;
}

describe('api key hash storage', () => {
  it('stores new keys with a per-key salt and resolves them', async () => {
    const deps = await buildTestDeps();
    const { token } = await deps.apiKeys.create({ owner_label: 'salt-key' });
    const db = await deps.db.getDb();
    const row = (await db.get('SELECT key_hash FROM api_keys')) as { key_hash: string };

    expect(row.key_hash.startsWith('scrypt$')).toBe(true);
    const salt = row.key_hash.split('$')[1] ?? '';
    expect(salt).toMatch(/^[0-9a-f]{32}$/);

    await expect(deps.apiKeys.resolve(token)).resolves.toMatchObject({ type: 'api_key' });
  });

  it('migrates legacy pepper-salted hashes on first successful resolve', async () => {
    const deps = await buildTestDeps();
    const { token } = await deps.apiKeys.create({ owner_label: 'legacy-key' });
    const secret = token.split('_')[2] ?? '';
    const legacyHash = scryptSync(secret, 'signet-dev-pepper', 32).toString('hex');

    const db = await deps.db.getDb();
    await db.run('UPDATE api_keys SET key_hash = ?', legacyHash);

    await expect(deps.apiKeys.resolve(token)).resolves.toMatchObject({ type: 'api_key' });

    // The stored hash was upgraded in place and still verifies afterwards.
    const row = (await db.get('SELECT key_hash FROM api_keys')) as { key_hash: string };
    expect(row.key_hash.startsWith('scrypt$')).toBe(true);
    await expect(deps.apiKeys.resolve(token)).resolves.toMatchObject({ type: 'api_key' });
  });

  it('rotates peppers: accepts the previous pepper, rehashes to current, and rejects old-only afterwards', async () => {
    const deps = await buildTestDeps({ API_KEY_PEPPER: 'old-pepper' });
    const { token } = await deps.apiKeys.create({ owner_label: 'rotation-key' });
    const db = await deps.db.getDb();
    const before = (await db.get(
      'SELECT key_hash, last_used_at FROM api_keys WHERE key_id = ?',
      token.split('_')[1],
    )) as { key_hash: string; last_used_at: string | null };
    expect(before.key_hash.startsWith('scrypt$')).toBe(true);
    expect(before.last_used_at).toBeNull();

    const rotated = new SqliteApiKeyStore(deps.db, {
      pepper: 'new-pepper',
      previousPepper: 'old-pepper',
    });
    await expect(rotated.resolve(token)).resolves.toMatchObject({
      type: 'api_key',
      id: token.split('_')[1],
    });

    const after = (await db.get(
      'SELECT key_hash, last_used_at FROM api_keys WHERE key_id = ?',
      token.split('_')[1],
    )) as { key_hash: string; last_used_at: string | null };
    expect(after.key_hash).not.toBe(before.key_hash);
    expect(after.key_hash.startsWith('scrypt$')).toBe(true);
    expect(after.last_used_at).not.toBeNull();

    // The rehashed row verifies with the new pepper alone, and a second
    // resolve does not rewrite it.
    const newOnly = new SqliteApiKeyStore(deps.db, { pepper: 'new-pepper' });
    const oldOnly = new SqliteApiKeyStore(deps.db, { pepper: 'old-pepper' });
    await expect(newOnly.resolve(token)).resolves.toMatchObject({ type: 'api_key' });
    await expect(rotated.resolve(token)).resolves.toMatchObject({ type: 'api_key' });
    await expect(oldOnly.resolve(token)).resolves.toBeNull();
    const stable = (await db.get(
      'SELECT key_hash FROM api_keys WHERE key_id = ?',
      token.split('_')[1],
    )) as { key_hash: string };
    expect(stable.key_hash).toBe(after.key_hash);
  });

  it('rejects wrong secrets during rotation and does not rehash revoked or expired rows', async () => {
    const deps = await buildTestDeps({ API_KEY_PEPPER: 'old-pepper' });
    const { token } = await deps.apiKeys.create({ owner_label: 'rotation-negative' });
    const db = await deps.db.getDb();
    const rotated = new SqliteApiKeyStore(deps.db, {
      pepper: 'new-pepper',
      previousPepper: 'old-pepper',
    });
    const [prefix, keyId] = token.split('_');
    const before = (await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', keyId)) as {
      key_hash: string;
    };

    await expect(rotated.resolve(`${prefix}_${keyId}_${'0'.repeat(48)}`)).resolves.toBeNull();
    expect(
      ((await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', keyId)) as { key_hash: string })
        .key_hash,
    ).toBe(before.key_hash);

    await db.run('UPDATE api_keys SET revoked_at = ? WHERE key_id = ?', new Date().toISOString(), keyId);
    await expect(rotated.resolve(token)).resolves.toBeNull();
    expect(
      ((await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', keyId)) as { key_hash: string })
        .key_hash,
    ).toBe(before.key_hash);

    const { token: expiringToken } = await deps.apiKeys.create({ owner_label: 'expired-key' });
    const expiringId = expiringToken.split('_')[1];
    const expiringBefore = (
      (await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', expiringId)) as { key_hash: string }
    ).key_hash;
    await db.run(
      'UPDATE api_keys SET expires_at = ? WHERE key_id = ?',
      '2000-01-01T00:00:00.000Z',
      expiringId,
    );
    await expect(rotated.resolve(expiringToken)).resolves.toBeNull();
    expect(
      ((await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', expiringId)) as { key_hash: string })
        .key_hash,
    ).toBe(expiringBefore);
  });

  it('mints new keys and rotates secrets with the current pepper during a rotation window', async () => {
    const deps = await buildTestDeps({ API_KEY_PEPPER: 'old-pepper' });
    const rotated = new SqliteApiKeyStore(deps.db, {
      pepper: 'new-pepper',
      previousPepper: 'old-pepper',
    });
    const created = await rotated.create({ owner_label: 'fresh-during-rotation' });
    const oldOnly = new SqliteApiKeyStore(deps.db, { pepper: 'old-pepper' });
    const newOnly = new SqliteApiKeyStore(deps.db, { pepper: 'new-pepper' });
    await expect(oldOnly.resolve(created.token)).resolves.toBeNull();
    await expect(newOnly.resolve(created.token)).resolves.toMatchObject({ type: 'api_key' });

    const rotatedSecret = await rotated.rotate({ key_id: created.principal.id });
    expect(rotatedSecret).not.toBeNull();
    await expect(oldOnly.resolve(rotatedSecret!.token)).resolves.toBeNull();
    await expect(newOnly.resolve(rotatedSecret!.token)).resolves.toMatchObject({ type: 'api_key' });
    await expect(rotated.resolve(created.token)).resolves.toBeNull();
  });

  it('normalizes empty peppers and ignores previous pepper without a distinct current', async () => {
    const deps = await buildTestDeps();
    const { token } = await deps.apiKeys.create({ owner_label: 'dev-default' });

    // No current pepper: previous is ignored and the dev-default hash still
    // verifies; an old-pepper hash does not.
    const previousOnly = new SqliteApiKeyStore(deps.db, {
      pepper: '',
      previousPepper: 'old-pepper',
    });
    await expect(previousOnly.resolve(token)).resolves.toMatchObject({ type: 'api_key' });

    // previous === current does not add a second verification path.
    const samePrevious = new SqliteApiKeyStore(deps.db, {
      pepper: 'same-pepper',
      previousPepper: 'same-pepper',
    });
    const { token: sameToken } = await samePrevious.create({ owner_label: 'same-pepper-key' });
    await expect(samePrevious.resolve(sameToken)).resolves.toMatchObject({ type: 'api_key' });
    await expect(previousOnly.resolve(sameToken)).resolves.toBeNull();
    const differentPrevious = new SqliteApiKeyStore(deps.db, {
      pepper: 'new-pepper',
      previousPepper: 'same-pepper',
    });
    await expect(differentPrevious.resolve(sameToken)).resolves.toMatchObject({ type: 'api_key' });
  });

  it('still authenticates when an opportunistic rehash write fails and retries on the next resolve', async () => {
    const deps = await buildTestDeps({ API_KEY_PEPPER: 'old-pepper' });
    const { token } = await deps.apiKeys.create({ owner_label: 'rehash-write-failure' });
    const db = await deps.db.getDb();
    const keyId = token.split('_')[1];
    const before = (await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', keyId)) as {
      key_hash: string;
    };
    const rotated = new SqliteApiKeyStore(deps.db, {
      pepper: 'new-pepper',
      previousPepper: 'old-pepper',
    });

    const runSpy = vi.spyOn(db, 'run').mockRejectedValueOnce(new Error('transient write failure'));
    try {
      await expect(rotated.resolve(token)).resolves.toMatchObject({ type: 'api_key' });
    } finally {
      runSpy.mockRestore();
    }
    const unchanged = (await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', keyId)) as {
      key_hash: string;
    };
    expect(unchanged.key_hash).toBe(before.key_hash);

    await expect(rotated.resolve(token)).resolves.toMatchObject({ type: 'api_key' });
    const after = (await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', keyId)) as {
      key_hash: string;
    };
    expect(after.key_hash).not.toBe(before.key_hash);
    await expect(new SqliteApiKeyStore(deps.db, { pepper: 'old-pepper' }).resolve(token)).resolves.toBeNull();
  });

  it('upgrades legacy pepper-salted hashes created with the previous pepper', async () => {
    const deps = await buildTestDeps({
      API_KEY_PEPPER: 'new-pepper',
      API_KEY_PREVIOUS_PEPPER: 'old-pepper',
    });
    const { token } = await deps.apiKeys.create({ owner_label: 'legacy-rotated' });
    const [, keyId, secret] = token.split('_');
    const legacyHash = scryptSync(secret ?? '', 'old-pepper', 32).toString('hex');
    const db = await deps.db.getDb();
    await db.run('UPDATE api_keys SET key_hash = ? WHERE key_id = ?', legacyHash, keyId);

    await expect(deps.apiKeys.resolve(token)).resolves.toMatchObject({ type: 'api_key' });
    const row = (await db.get('SELECT key_hash FROM api_keys WHERE key_id = ?', keyId)) as {
      key_hash: string;
    };
    expect(row.key_hash.startsWith('scrypt$')).toBe(true);
    await expect(deps.apiKeys.resolve(token)).resolves.toMatchObject({ type: 'api_key' });
    await expect(new SqliteApiKeyStore(deps.db, { pepper: 'old-pepper' }).resolve(token)).resolves.toBeNull();
  });

  it('validates previous-pepper configuration in both test and production environments', () => {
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
    const emptyPrevious = loadEnv({
      ...base,
      API_KEY_PEPPER: 'new-pepper',
      API_KEY_PREVIOUS_PEPPER: '',
    });
    expect(emptyPrevious.API_KEY_PREVIOUS_PEPPER).toBeUndefined();
    const production = loadEnv({
      NODE_ENV: 'production',
      AUTH_MODE: 'dual',
      OKTA_MODE: 'real',
      CORS_ALLOWED_ORIGINS: 'https://example.com',
      API_KEY_PEPPER: 'new-pepper',
      API_KEY_PREVIOUS_PEPPER: 'old-pepper',
    });
    expect(production.API_KEY_PREVIOUS_PEPPER).toBe('old-pepper');
  });

  it('rejects a wrong secret against a legacy hash', async () => {
    const deps = await buildTestDeps();
    const { token } = await deps.apiKeys.create({ owner_label: 'legacy-wrong' });
    const [prefix, keyId, secret] = token.split('_');
    const legacyHash = scryptSync(secret ?? '', 'signet-dev-pepper', 32).toString('hex');

    const db = await deps.db.getDb();
    await db.run('UPDATE api_keys SET key_hash = ?', legacyHash);

    const wrongToken = `${prefix}_${keyId}_${'0'.repeat(48)}`;
    await expect(deps.apiKeys.resolve(wrongToken)).resolves.toBeNull();
  });
});
