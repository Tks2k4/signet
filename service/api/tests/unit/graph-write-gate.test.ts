import { describe, expect, it } from 'vitest';

import { buildRegistryCore } from '../../../registry/application/build-registry-core.js';
import { GraphWriteGate, wrapArtifactStoreWithWriteGate, wrapGraphStoreWithWriteGate } from '../../../registry/application/services/graph-write-gate.js';
import type { ArtifactStore } from '../../../registry/domain/signet/db/graph/freeform/registry/artifact-store.js';
import { InMemoryGraphStore } from '../../../registry/domain/signet/db/graph/freeform/registry/graph-store.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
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
});
