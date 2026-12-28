import type { ArtifactStore } from '../../domain/signet/db/graph/freeform/registry/artifact-store.js';
import type { GraphStore } from '../../domain/signet/db/graph/freeform/registry/graph-store.js';

/**
 * Coordinates in-process graph/CAS writers with destructive reclamation.
 *
 * Ordinary mutations acquire a shared mutation slot (concurrent with each
 * other). Guarded reclamation deletion acquires an exclusive slot: it waits
 * for in-flight mutations to finish, blocks new mutations while references
 * and WORM locks are re-checked and the object is deleted, then releases
 * waiters. Read-only graph/CAS reads are never gated.
 *
 * This is an in-process/in-isolate linearization barrier only. It does not
 * coordinate independent API processes, Worker isolates, direct out-of-band
 * writers, or non-transactional graph/CAS backends; deployments with
 * independent writers still need external serialization or storage-level
 * fencing for that stronger guarantee.
 */
export class GraphWriteGate {
  private activeMutations = 0;
  private exclusiveActive = false;
  private mutationWaiters: Array<() => void> = [];
  private exclusiveWaiters: Array<() => void> = [];
  private drainWaiters: Array<() => void> = [];

  async withMutation<T>(fn: () => Promise<T>): Promise<T> {
    while (this.exclusiveActive) {
      await new Promise<void>((resolve) => {
        this.mutationWaiters.push(resolve);
      });
    }
    this.activeMutations += 1;
    try {
      return await fn();
    } finally {
      this.activeMutations -= 1;
      if (this.activeMutations === 0) {
        this.wakeAll(this.drainWaiters);
      }
    }
  }

  async withExclusive<T>(fn: () => Promise<T>): Promise<T> {
    while (this.exclusiveActive) {
      await new Promise<void>((resolve) => {
        this.exclusiveWaiters.push(resolve);
      });
    }
    this.exclusiveActive = true;
    while (this.activeMutations > 0) {
      await new Promise<void>((resolve) => {
        this.drainWaiters.push(resolve);
      });
    }
    try {
      return await fn();
    } finally {
      this.exclusiveActive = false;
      this.wakeAll(this.mutationWaiters);
      this.wakeAll(this.exclusiveWaiters);
    }
  }

  private wakeAll(waiters: Array<() => void>): void {
    const pending = waiters.splice(0);
    for (const wake of pending) wake();
  }
}

/**
 * Wrap a graph store so every write mutation participates in the shared
 * write gate while reads remain direct and ungated.
 */
export function wrapGraphStoreWithWriteGate(
  store: GraphStore,
  gate: GraphWriteGate,
): GraphStore {
  return {
    upsertNode: (node) => gate.withMutation(() => store.upsertNode(node)),
    insertNodeIfAbsent: (node) => gate.withMutation(() => store.insertNodeIfAbsent(node)),
    updateNodeIfRevision: (node, expectedRevision) =>
      gate.withMutation(() => store.updateNodeIfRevision(node, expectedRevision)),
    replaceNodeIfUnchanged: (node, expected) =>
      gate.withMutation(() => store.replaceNodeIfUnchanged(node, expected)),
    getNode: (urn) => store.getNode(urn),
    listNodesByType: (entityType, opts) => store.listNodesByType(entityType, opts),
    upsertEdge: (edge) => gate.withMutation(() => store.upsertEdge(edge)),
    deleteEdge: (fromUrn, predicate, toUrn) =>
      gate.withMutation(() => store.deleteEdge(fromUrn, predicate, toUrn)),
    listEdgesFrom: (fromUrn, predicate) => store.listEdgesFrom(fromUrn, predicate),
    listEdgesTo: (toUrn, predicate) => store.listEdgesTo(toUrn, predicate),
  };
}

/**
 * Wrap an artifact store so new CAS object writes (`put`) serialize with the
 * shared gate. Reads and the guarded destructive delete primitive pass
 * through: reclamation calls `deleteBySha256` while already holding the
 * gate's exclusive slot.
 */
export function wrapArtifactStoreWithWriteGate(
  store: ArtifactStore,
  gate: GraphWriteGate,
): ArtifactStore {
  return {
    put: (input) => gate.withMutation(() => store.put(input)),
    getBySha256: (sha256) => store.getBySha256(sha256),
    ...(store.getRetention
      ? { getRetention: (sha256) => store.getRetention!(sha256) }
      : {}),
    ...(store.deleteBySha256
      ? { deleteBySha256: (sha256) => store.deleteBySha256!(sha256) }
      : {}),
  };
}
