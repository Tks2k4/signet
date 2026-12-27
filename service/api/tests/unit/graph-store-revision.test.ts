import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import type { GraphNode, GraphStore } from '../../../registry/domain/signet/db/graph/freeform/registry/graph-store.js';
import { InMemoryGraphStore } from '../../../registry/domain/signet/db/graph/freeform/registry/graph-store.js';
import { JsonFileGraphStore } from '../../../registry/domain/signet/db/graph/freeform/registry/json-file-graph-store.js';

const NODE_URN = 'urn:sg:test:revisioned-node';
const tempDirs: string[] = [];

function revisionedNode(revision: number | string, writer: string): GraphNode {
  return {
    urn: NODE_URN,
    entity_type: 'TASK',
    properties: { revision, writer },
  };
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function createJsonStoreWithPath() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'signet-graph-revision-'));
  tempDirs.push(dir);
  const stateFile = path.join(dir, 'graph.json');
  return {
    stateFile,
    store: new JsonFileGraphStore({ state_file: stateFile }),
  };
}

const storeFactories = [
  {
    name: 'InMemoryGraphStore',
    create: async () => new InMemoryGraphStore(),
  },
  {
    name: 'JsonFileGraphStore',
    create: async () => (await createJsonStoreWithPath()).store,
  },
];

describe.each(storeFactories)('$name updateNodeIfRevision', ({ create }) => {
  let store: GraphStore;

  beforeEach(async () => {
    store = await create();
  });

  it('replaces a matching revision and returns the durable replacement', async () => {
    const current = revisionedNode(1, 'current');
    const replacement = revisionedNode(2, 'replacement');
    await store.upsertNode(current);

    await expect(store.updateNodeIfRevision(replacement, 1)).resolves.toEqual({
      updated: true,
      node: replacement,
    });
    await expect(store.getNode(NODE_URN)).resolves.toEqual(replacement);
  });

  it('returns the current winner unchanged when the expected revision is stale', async () => {
    await store.upsertNode(revisionedNode(1, 'original'));
    const winner = revisionedNode(2, 'winner');
    await store.updateNodeIfRevision(winner, 1);

    await expect(store.updateNodeIfRevision(revisionedNode(2, 'stale'), 1)).resolves.toEqual({
      updated: false,
      node: winner,
    });
    await expect(store.getNode(NODE_URN)).resolves.toEqual(winner);
  });

  it('does not coerce a nonnumeric current revision to the expected revision', async () => {
    const current = revisionedNode('1', 'legacy-string');
    await store.upsertNode(current);

    await expect(store.updateNodeIfRevision(revisionedNode(2, 'replacement'), 1)).resolves.toEqual({
      updated: false,
      node: current,
    });
    await expect(store.getNode(NODE_URN)).resolves.toEqual(current);
  });

  it.each([1, 3, '2'])('rejects replacement revision %j instead of exactly 2', async (wrongRevision) => {
    const current = revisionedNode(1, 'current');
    await store.upsertNode(current);

    await expect(store.updateNodeIfRevision(revisionedNode(wrongRevision, 'invalid'), 1)).rejects.toThrow(
      'Graph node revision must advance exactly from 1 to 2.',
    );
    await expect(store.getNode(NODE_URN)).resolves.toEqual(current);
  });

  it('returns no node when the head is missing', async () => {
    await expect(store.updateNodeIfRevision(revisionedNode(2, 'missing'), 1)).resolves.toEqual({
      updated: false,
      node: null,
    });
    await expect(store.getNode(NODE_URN)).resolves.toBeNull();
  });

  it('allows exactly one of two different revision-2 writers to win', async () => {
    await store.upsertNode(revisionedNode(1, 'original'));
    const red = revisionedNode(2, 'red');
    const blue = revisionedNode(2, 'blue');

    const [redResult, blueResult] = await Promise.all([
      store.updateNodeIfRevision(red, 1),
      store.updateNodeIfRevision(blue, 1),
    ]);
    const durable = await store.getNode(NODE_URN);

    expect([redResult.updated, blueResult.updated].filter(Boolean)).toHaveLength(1);
    expect(redResult.node).toEqual(durable);
    expect(blueResult.node).toEqual(durable);
    expect(durable).toMatchObject({ properties: { revision: 2 } });
  });

  it('deletes a specific edge without disturbing other edges or nodes', async () => {
    await store.upsertNode({ urn: 'urn:sg:test:a', entity_type: 'TASK', properties: { k: 'a' } });
    await store.upsertNode({ urn: 'urn:sg:test:b', entity_type: 'TASK', properties: { k: 'b' } });
    await store.upsertEdge({
      from_urn: 'urn:sg:test:a',
      to_urn: 'urn:sg:test:b',
      predicate: 'sg:dependsOn',
      properties: { note: 'drop' },
    });
    await store.upsertEdge({
      from_urn: 'urn:sg:test:a',
      to_urn: 'urn:sg:test:b',
      predicate: 'sg:relatedTo',
      properties: { note: 'keep' },
    });
    await store.upsertEdge({
      from_urn: 'urn:sg:test:a',
      to_urn: 'urn:sg:test:c',
      predicate: 'sg:dependsOn',
      properties: {},
    });

    await store.deleteEdge('urn:sg:test:a', 'sg:dependsOn', 'urn:sg:test:b');
    await store.deleteEdge('urn:sg:test:a', 'sg:dependsOn', 'urn:sg:test:b');

    await expect(store.listEdgesFrom('urn:sg:test:a')).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ to_urn: 'urn:sg:test:b', predicate: 'sg:relatedTo' }),
        expect.objectContaining({ to_urn: 'urn:sg:test:c', predicate: 'sg:dependsOn' }),
      ]),
    );
    expect((await store.listEdgesFrom('urn:sg:test:a')).length).toBe(2);
    await expect(store.listEdgesTo('urn:sg:test:b', 'sg:dependsOn')).resolves.toEqual([]);
    await expect(store.getNode('urn:sg:test:a')).resolves.toMatchObject({ properties: { k: 'a' } });
  });

  it('preserves desired state when same-exact revision-2 writers race', async () => {
    await store.upsertNode(revisionedNode(1, 'original'));
    const replacement = revisionedNode(2, 'same');

    const [first, second] = await Promise.all([
      store.updateNodeIfRevision(replacement, 1),
      store.updateNodeIfRevision({ ...replacement }, 1),
    ]);

    expect(first.updated).not.toBe(second.updated);
    expect(first.node).toEqual(replacement);
    expect(second.node).toEqual(replacement);
    await expect(store.getNode(NODE_URN)).resolves.toEqual(replacement);
  });
});

describe.each(storeFactories)('$name replaceNodeIfUnchanged', ({ create }) => {
  let store: GraphStore;

  beforeEach(async () => {
    store = await create();
  });

  it('replaces only when the durable properties snapshot matches', async () => {
    const original: GraphNode = {
      urn: NODE_URN,
      entity_type: 'REF',
      properties: { pointer_version: 1, nested: { b: 2, a: 1 } },
    };
    const replacement: GraphNode = {
      urn: NODE_URN,
      entity_type: 'REF',
      properties: { pointer_version: 2, author: 'bob' },
    };
    await store.upsertNode(original);

    await expect(
      store.replaceNodeIfUnchanged(replacement, {
        entity_type: 'REF',
        properties: { nested: { a: 1, b: 2 }, pointer_version: 1 },
      }),
    ).resolves.toEqual({ updated: true, node: replacement });
    await expect(
      store.replaceNodeIfUnchanged(
        { urn: NODE_URN, entity_type: 'REF', properties: { pointer_version: 3 } },
        { entity_type: 'REF', properties: original.properties },
      ),
    ).resolves.toEqual({ updated: false, node: replacement });
    await expect(
      store.replaceNodeIfUnchanged(
        { urn: NODE_URN, entity_type: 'REF', properties: { pointer_version: 3 } },
        { entity_type: 'TASK', properties: replacement.properties },
      ),
    ).resolves.toEqual({ updated: false, node: replacement });
    await expect(store.getNode(NODE_URN)).resolves.toEqual(replacement);
  });

  it('returns null for a missing node on replaceNodeIfUnchanged', async () => {
    await expect(
      store.replaceNodeIfUnchanged(
        { urn: NODE_URN, entity_type: 'REF', properties: { pointer_version: 2 } },
        { entity_type: 'REF', properties: { pointer_version: 1 } },
      ),
    ).resolves.toEqual({ updated: false, node: null });
  });
});

describe('JsonFileGraphStore revision durability', () => {
  it('reloads a successful CAS result from disk', async () => {
    const { store, stateFile } = await createJsonStoreWithPath();
    const replacement = revisionedNode(2, 'persisted');
    await store.upsertNode(revisionedNode(1, 'original'));

    await expect(store.updateNodeIfRevision(replacement, 1)).resolves.toEqual({
      updated: true,
      node: replacement,
    });

    const reloaded = new JsonFileGraphStore({ state_file: stateFile });
    await expect(reloaded.getNode(NODE_URN)).resolves.toEqual(replacement);
  });

  it('continues processing writes after an update write fails', async () => {
    const { store, stateFile } = await createJsonStoreWithPath();
    const current = revisionedNode(1, 'original');
    const replacement = revisionedNode(2, 'after-retry');
    await store.upsertNode(current);

    // Make the atomic temporary-file write fail without mocking the filesystem.
    const tempFile = `${stateFile}.tmp`;
    await mkdir(tempFile);
    await expect(store.updateNodeIfRevision(replacement, 1)).rejects.toThrow();
    await expect(store.getNode(NODE_URN)).resolves.toEqual(current);

    await rm(tempFile, { recursive: true, force: true });
    const otherNode: GraphNode = {
      urn: 'urn:sg:test:other-node',
      entity_type: 'TASK',
      properties: { complete: true },
    };
    await expect(store.upsertNode(otherNode)).resolves.toBeUndefined();
    await expect(store.updateNodeIfRevision(replacement, 1)).resolves.toEqual({
      updated: true,
      node: replacement,
    });
    await expect(store.getNode(NODE_URN)).resolves.toEqual(replacement);
    await expect(store.getNode(otherNode.urn)).resolves.toEqual(otherNode);
  });
});
