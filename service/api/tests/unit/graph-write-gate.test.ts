import { describe, expect, it } from 'vitest';

import { buildRegistryCore } from '../../../registry/application/build-registry-core.js';
import {
  GraphWriteGate,
  GraphWriteGateLeaseTimeoutError,
  wrapArtifactStoreWithWriteGate,
  wrapGraphStoreWithWriteGate,
  type GraphWriteLease,
} from '../../../registry/application/services/graph-write-gate.js';
import type { ArtifactStore } from '../../../registry/domain/signet/db/graph/freeform/registry/artifact-store.js';
import { InMemoryGraphStore } from '../../../registry/domain/signet/db/graph/freeform/registry/graph-store.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

class FakeGraphWriteLease implements GraphWriteLease {
  private readonly leases = new Map<string, { owner_id: string; expires_at_ms: number }>();

  async acquire(input: {
    lease_key: string;
    owner_id: string;
    now_ms: number;
    ttl_ms: number;
  }): Promise<boolean> {
    const current = this.leases.get(input.lease_key);
    if (current && current.expires_at_ms > input.now_ms) return false;
    this.leases.set(input.lease_key, {
      owner_id: input.owner_id,
      expires_at_ms: input.now_ms + input.ttl_ms,
    });
    return true;
  }

  async renew(input: {
    lease_key: string;
    owner_id: string;
    now_ms: number;
    ttl_ms: number;
  }): Promise<boolean> {
    const current = this.leases.get(input.lease_key);
    if (!current || current.owner_id !== input.owner_id) return false;
    current.expires_at_ms = input.now_ms + input.ttl_ms;
    return true;
  }

  async release(input: { lease_key: string; owner_id: string }): Promise<void> {
    const current = this.leases.get(input.lease_key);
    if (current?.owner_id === input.owner_id) this.leases.delete(input.lease_key);
  }
}

describe('GraphWriteGate', () => {
  it('waits for in-flight mutations before running an exclusive section', async () => {
    const gate = new GraphWriteGate();
    const mutationGate = deferred();
    const mutationEntered = deferred();
    const mutation = gate.withMutation(async () => {
      mutationEntered.resolve();
      await mutationGate.promise;
      return 'mutation';
    });
    await mutationEntered.promise;
    let exclusiveEntered = false;
    const exclusive = gate.withExclusive(async () => {
      exclusiveEntered = true;
      return 'exclusive';
    });
    await Promise.resolve();
    expect(exclusiveEntered).toBe(false);
    mutationGate.resolve();
    await expect(mutation).resolves.toBe('mutation');
    await expect(exclusive).resolves.toBe('exclusive');
    expect(exclusiveEntered).toBe(true);
  });

  it('blocks new mutations while exclusive is active and releases waiters afterward', async () => {
    const gate = new GraphWriteGate();
    const exclusiveGate = deferred();
    const exclusiveEntered = deferred();
    const exclusive = gate.withExclusive(async () => {
      exclusiveEntered.resolve();
      await exclusiveGate.promise;
      return 'exclusive';
    });
    await exclusiveEntered.promise;
    let mutationEntered = false;
    const mutation = gate.withMutation(async () => {
      mutationEntered = true;
      return 'mutation';
    });
    await Promise.resolve();
    expect(mutationEntered).toBe(false);
    exclusiveGate.resolve();
    await expect(exclusive).resolves.toBe('exclusive');
    await expect(mutation).resolves.toBe('mutation');
    expect(mutationEntered).toBe(true);
  });

  it('wraps graph mutations while leaving reads ungated', async () => {
    const gate = new GraphWriteGate();
    const raw = new InMemoryGraphStore();
    const wrapped = wrapGraphStoreWithWriteGate(raw, gate);
    await raw.upsertNode({
      urn: 'urn:test:existing',
      entity_type: 'COMMIT',
      properties: {},
    });
    const exclusiveGate = deferred();
    const exclusiveEntered = deferred();
    const exclusive = gate.withExclusive(async () => {
      exclusiveEntered.resolve();
      await exclusiveGate.promise;
    });
    await exclusiveEntered.promise;
    let mutationDone = false;
    const mutation = wrapped
      .upsertNode({
        urn: 'urn:test:blocked',
        entity_type: 'COMMIT',
        properties: {},
      })
      .then(() => {
        mutationDone = true;
      });
    await Promise.resolve();
    expect(mutationDone).toBe(false);
    await expect(wrapped.getNode('urn:test:existing')).resolves.toMatchObject({
      urn: 'urn:test:existing',
    });
    await expect(raw.getNode('urn:test:blocked')).resolves.toBeNull();
    exclusiveGate.resolve();
    await exclusive;
    await mutation;
    expect(mutationDone).toBe(true);
    await expect(raw.getNode('urn:test:blocked')).resolves.toMatchObject({
      urn: 'urn:test:blocked',
    });
  });

  it('wraps CAS puts while leaving reads and guarded delete pass-through', async () => {
    const gate = new GraphWriteGate();
    let deleteCalls = 0;
    const base: ArtifactStore = {
      put: async (input) => ({
        sha256: 'a'.repeat(64),
        size_bytes: input.bytes.byteLength,
      }),
      getBySha256: async () => null,
      deleteBySha256: async (sha256) => {
        deleteCalls += 1;
        return { status: 'deleted', sha256 };
      },
    };
    const wrapped = wrapArtifactStoreWithWriteGate(base, gate);
    const exclusiveGate = deferred();
    const exclusiveEntered = deferred();
    const exclusive = gate.withExclusive(async () => {
      exclusiveEntered.resolve();
      await exclusiveGate.promise;
    });
    await exclusiveEntered.promise;
    let putDone = false;
    const put = wrapped
      .put({ bytes: Buffer.from('held', 'utf8') })
      .then(() => {
        putDone = true;
      });
    await Promise.resolve();
    expect(putDone).toBe(false);
    await expect(wrapped.getBySha256('a'.repeat(64))).resolves.toBeNull();
    await expect(wrapped.deleteBySha256!('a'.repeat(64))).resolves.toMatchObject({
      status: 'deleted',
    });
    expect(deleteCalls).toBe(1);
    exclusiveGate.resolve();
    await exclusive;
    await put;
    expect(putDone).toBe(true);
  });

  it('wraps registry core graph and CAS through the configured gate', async () => {
    const gate = new GraphWriteGate();
    const held = deferred();
    const entered = deferred();
    const exclusive = gate.withExclusive(async () => {
      entered.resolve();
      await held.promise;
    });
    await entered.promise;
    const core = buildRegistryCore({
      graph_backend: 'memory',
      artifact_store: {
        put: async (input) => ({
          sha256: 'b'.repeat(64),
          size_bytes: input.bytes.byteLength,
        }),
        getBySha256: async () => null,
      },
      write_gate: gate,
    });
    let nodeDone = false;
    let putDone = false;
    const nodeWrite = core.graph
      .upsertNode({
        urn: 'urn:test:registry-blocked',
        entity_type: 'COMMIT',
        properties: {},
      })
      .then(() => {
        nodeDone = true;
      });
    const casPut = core.cas
      .put({ bytes: Buffer.from('registry held', 'utf8') })
      .then(() => {
        putDone = true;
      });
    await Promise.resolve();
    expect(nodeDone).toBe(false);
    expect(putDone).toBe(false);
    await expect(core.graph.getNode('urn:test:registry-blocked')).resolves.toBeNull();
    held.resolve();
    await exclusive;
    await nodeWrite;
    await casPut;
    expect(nodeDone).toBe(true);
    expect(putDone).toBe(true);
  });

  it('serializes independent gate instances through a shared distributed lease', async () => {
    const lease = new FakeGraphWriteLease();
    const first = new GraphWriteGate({
      distributed_lease: lease,
      lease_key: 'test:gate',
      lease_ttl_ms: 5_000,
      lease_acquire_timeout_ms: 5_000,
      lease_retry_ms: 5,
      lease_owner_prefix: 'first',
    });
    const second = new GraphWriteGate({
      distributed_lease: lease,
      lease_key: 'test:gate',
      lease_ttl_ms: 5_000,
      lease_acquire_timeout_ms: 5_000,
      lease_retry_ms: 5,
      lease_owner_prefix: 'second',
    });
    const held = deferred();
    const entered = deferred();
    const firstExclusive = first.withExclusive(async () => {
      entered.resolve();
      await held.promise;
      return 'first';
    });
    await entered.promise;

    let secondEntered = false;
    const secondMutation = second.withMutation(async () => {
      secondEntered = true;
      return 'second';
    });
    await Promise.resolve();
    expect(secondEntered).toBe(false);

    held.resolve();
    await expect(firstExclusive).resolves.toBe('first');
    await expect(secondMutation).resolves.toBe('second');
    expect(secondEntered).toBe(true);
  });

  it('fails closed when a distributed lease cannot be acquired before the timeout', async () => {
    const lease = new FakeGraphWriteLease();
    expect(
      await lease.acquire({
        lease_key: 'test:busy',
        owner_id: 'holder',
        now_ms: Date.now(),
        ttl_ms: 5_000,
      }),
    ).toBe(true);
    const gate = new GraphWriteGate({
      distributed_lease: lease,
      lease_key: 'test:busy',
      lease_ttl_ms: 5_000,
      lease_acquire_timeout_ms: 40,
      lease_retry_ms: 5,
      lease_owner_prefix: 'waiter',
    });
    let ran = false;
    await expect(
      gate.withMutation(async () => {
        ran = true;
      }),
    ).rejects.toBeInstanceOf(GraphWriteGateLeaseTimeoutError);
    expect(ran).toBe(false);
  });

  it('renews a distributed lease while a write runs longer than the initial TTL', async () => {
    const lease = new FakeGraphWriteLease();
    const holder = new GraphWriteGate({
      distributed_lease: lease,
      lease_key: 'test:renew',
      lease_ttl_ms: 180,
      lease_acquire_timeout_ms: 1_000,
      lease_retry_ms: 5,
      lease_owner_prefix: 'holder',
    });
    const contender = new GraphWriteGate({
      distributed_lease: lease,
      lease_key: 'test:renew',
      lease_ttl_ms: 180,
      lease_acquire_timeout_ms: 50,
      lease_retry_ms: 5,
      lease_owner_prefix: 'contender',
    });
    const held = deferred();
    const entered = deferred();
    const longWrite = holder.withMutation(async () => {
      entered.resolve();
      await held.promise;
      return 'renewed';
    });
    await entered.promise;
    await new Promise((resolve) => setTimeout(resolve, 320));
    await expect(
      contender.withMutation(async () => 'contender'),
    ).rejects.toBeInstanceOf(GraphWriteGateLeaseTimeoutError);
    held.resolve();
    await expect(longWrite).resolves.toBe('renewed');
  });
});
