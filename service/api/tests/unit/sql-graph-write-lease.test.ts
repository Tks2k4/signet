import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { GraphWriteGate } from '../../../registry/application/services/graph-write-gate.js';
import { buildAppDependencies } from '../../src/app/dependencies.js';
import { loadEnv } from '../../src/infrastructure/config/env.js';
import { createDbProvider, type DbProvider } from '../../src/infrastructure/persistence/db-provider.js';
import { SqlGraphWriteLease } from '../../src/infrastructure/persistence/sql-graph-write-lease.js';

const tempDirs: string[] = [];
const providers: DbProvider[] = [];

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

afterEach(async () => {
  for (const provider of providers.splice(0)) {
    await provider.close().catch(() => undefined);
  }
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function makeProviders(): Promise<[DbProvider, DbProvider]> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'signet-write-lease-'));
  tempDirs.push(dir);
  const url = `file:${path.join(dir, 'shared.db')}`;
  const first = createDbProvider(url);
  const second = createDbProvider(url);
  providers.push(first, second);
  await Promise.all([first.ready(), second.ready()]);
  return [first, second];
}

describe('SqlGraphWriteLease', () => {
  it('coordinates acquire/renew/release across independent SQL connections', async () => {
    const [firstProvider, secondProvider] = await makeProviders();
    const first = new SqlGraphWriteLease(firstProvider);
    const second = new SqlGraphWriteLease(secondProvider);
    const key = 'test:sql-lease';

    expect(
      await first.acquire({ lease_key: key, owner_id: 'first', now_ms: 1_000, ttl_ms: 500 }),
    ).toBe(true);
    expect(
      await second.acquire({ lease_key: key, owner_id: 'second', now_ms: 1_200, ttl_ms: 500 }),
    ).toBe(false);
    expect(
      await second.renew({ lease_key: key, owner_id: 'second', now_ms: 1_200, ttl_ms: 500 }),
    ).toBe(false);
    expect(
      await first.renew({ lease_key: key, owner_id: 'first', now_ms: 1_200, ttl_ms: 500 }),
    ).toBe(true);
    expect(
      await second.acquire({ lease_key: key, owner_id: 'second', now_ms: 1_699, ttl_ms: 500 }),
    ).toBe(false);
    expect(
      await second.acquire({ lease_key: key, owner_id: 'second', now_ms: 1_700, ttl_ms: 500 }),
    ).toBe(true);

    await first.release({ lease_key: key, owner_id: 'first' });
    expect(
      await second.renew({ lease_key: key, owner_id: 'second', now_ms: 1_800, ttl_ms: 500 }),
    ).toBe(true);
    await second.release({ lease_key: key, owner_id: 'second' });
    expect(
      await first.acquire({ lease_key: key, owner_id: 'third', now_ms: 2_000, ttl_ms: 500 }),
    ).toBe(true);
    await first.release({ lease_key: key, owner_id: 'third' });

    const db = await firstProvider.getDb();
    await expect(
      db.all('SELECT * FROM write_gate_leases WHERE lease_key = ?', key),
    ).resolves.toEqual([]);
  });

  it('serializes two GraphWriteGate instances over separate SQL connections', async () => {
    const [firstProvider, secondProvider] = await makeProviders();
    const firstGate = new GraphWriteGate({
      distributed_lease: new SqlGraphWriteLease(firstProvider),
      lease_key: 'test:sql-gate',
      lease_ttl_ms: 5_000,
      lease_acquire_timeout_ms: 5_000,
      lease_retry_ms: 5,
      lease_owner_prefix: 'first',
    });
    const secondGate = new GraphWriteGate({
      distributed_lease: new SqlGraphWriteLease(secondProvider),
      lease_key: 'test:sql-gate',
      lease_ttl_ms: 5_000,
      lease_acquire_timeout_ms: 5_000,
      lease_retry_ms: 5,
      lease_owner_prefix: 'second',
    });
    const held = deferred();
    const entered = deferred();
    const exclusive = firstGate.withExclusive(async () => {
      entered.resolve();
      await held.promise;
      return 'exclusive';
    });
    await entered.promise;

    let mutationEntered = false;
    const mutation = secondGate.withMutation(async () => {
      mutationEntered = true;
      return 'mutation';
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(mutationEntered).toBe(false);
    held.resolve();
    await expect(exclusive).resolves.toBe('exclusive');
    await expect(mutation).resolves.toBe('mutation');
    expect(mutationEntered).toBe(true);
  });

  it('wires WRITE_GATE_LEASE_ENABLED into API writes and fails closed while held externally', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'signet-write-lease-api-'));
    tempDirs.push(dir);
    const databaseUrl = `file:${path.join(dir, 'api.db')}`;
    const env = loadEnv({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_URL: databaseUrl,
      REGISTRY_GRAPH_BACKEND: 'memory',
      TIME_AWARE_GRAPH_BACKEND: 'memory',
      WRITE_GATE_LEASE_ENABLED: 'true',
      WRITE_GATE_LEASE_TTL_MS: '1000',
      WRITE_GATE_LEASE_ACQUIRE_TIMEOUT_MS: '100',
      WRITE_GATE_LEASE_RETRY_MS: '5',
    });
    const deps = buildAppDependencies(env);
    providers.push(deps.db);
    await deps.ready();
    const externalProvider = createDbProvider(databaseUrl);
    providers.push(externalProvider);
    await externalProvider.ready();
    const externalLease = new SqlGraphWriteLease(externalProvider);
    const key = env.WRITE_GATE_LEASE_KEY;
    expect(
      await externalLease.acquire({
        lease_key: key,
        owner_id: 'external-process',
        now_ms: Date.now(),
        ttl_ms: 5_000,
      }),
    ).toBe(true);

    await expect(
      deps.timeAwareCore.createRetentionRoot({
        root_id: 'lease-gated-root',
        root_kind: 'release',
      }),
    ).rejects.toMatchObject({
      name: 'GraphWriteGateLeaseTimeoutError',
      code: 'GRAPH_WRITE_GATE_LEASE_TIMEOUT',
    });

    await externalLease.release({ lease_key: key, owner_id: 'external-process' });
    const created = await deps.timeAwareCore.createRetentionRoot({
      root_id: 'lease-gated-root',
      root_kind: 'release',
    });
    expect(created.created).toBe(true);
    const db = await deps.db.getDb();
    await expect(db.all('SELECT * FROM write_gate_leases')).resolves.toEqual([]);
  });
});
