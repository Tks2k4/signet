import { randomUUID } from 'node:crypto';

import type { ArtifactStore } from '../../domain/signet/db/graph/freeform/registry/artifact-store.js';
import type { GraphStore } from '../../domain/signet/db/graph/freeform/registry/graph-store.js';

/**
 * Optional storage-backed exclusive lease used to coordinate cooperating
 * registry/time-aware writers across independent processes or Worker isolates
 * that share the same lease store (for example one SQL database).
 *
 * A lease must be acquired atomically: `acquire` succeeds only when the lease
 * is absent, expired, or already owned by the supplied unique owner. `renew`
 * and `release` must be owner-checked. This port is transport-agnostic so the
 * API composition root can back it with SQLite/Postgres/D1 (SqlGraphWriteLease).
 */
export type GraphWriteLease = {
  acquire(input: {
    lease_key: string;
    owner_id: string;
    now_ms: number;
    ttl_ms: number;
  }): Promise<boolean>;
  renew(input: {
    lease_key: string;
    owner_id: string;
    now_ms: number;
    ttl_ms: number;
  }): Promise<boolean>;
  release(input: { lease_key: string; owner_id: string }): Promise<void>;
};

export type GraphWriteGateOptions = {
  /** Optional cross-process lease. Disabled (in-process-only) when absent. */
  distributed_lease?: GraphWriteLease;
  /** Key shared by all cooperating processes sharing the lease store. */
  lease_key?: string;
  /** Time-to-live for each acquired lease in milliseconds. */
  lease_ttl_ms?: number;
  /** Maximum time to wait for a busy lease before failing closed. */
  lease_acquire_timeout_ms?: number;
  /** Retry delay while waiting for a busy lease. */
  lease_retry_ms?: number;
  /** Optional unique prefix used to distinguish gate owners. */
  lease_owner_prefix?: string;
};

export class GraphWriteGateLeaseTimeoutError extends Error {
  readonly code = 'GRAPH_WRITE_GATE_LEASE_TIMEOUT';
  constructor(message = 'Timed out waiting for the distributed graph write lease.') {
    super(message);
    this.name = 'GraphWriteGateLeaseTimeoutError';
  }
}

export class GraphWriteGateLeaseLostError extends Error {
  readonly code = 'GRAPH_WRITE_GATE_LEASE_LOST';
  constructor(message = 'The distributed graph write lease was lost while a write was in progress.') {
    super(message);
    this.name = 'GraphWriteGateLeaseLostError';
  }
}

const DEFAULT_LEASE_KEY = 'signet:graph-write-gate';
const DEFAULT_LEASE_TTL_MS = 30_000;
const DEFAULT_LEASE_ACQUIRE_TIMEOUT_MS = 30_000;
const DEFAULT_LEASE_RETRY_MS = 25;

function assertPositiveSafeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
}

/**
 * Coordinates graph/CAS writers with destructive reclamation.
 *
 * Ordinary mutations acquire a shared in-process mutation slot (concurrent
 * with each other locally). Guarded reclamation deletion acquires an
 * exclusive local slot: it waits for in-flight mutations to finish, blocks
 * new mutations while references and WORM locks are re-checked and the
 * object is deleted, then releases waiters. Read-only graph/CAS reads are
 * never gated.
 *
 * In-process-only mode (no distributed_lease): this is an in-process/in-isolate
 * linearization barrier only. It does not coordinate independent API
 * processes, Worker isolates, direct out-of-band writers, or
 * non-transactional graph/CAS backends.
 *
 * With a distributed_lease, every wrapped mutation and exclusive deletion
 * additionally acquires one exclusive storage-backed lease (with heartbeat
 * renewal and owner-checked release), serializing cooperating API processes /
 * Worker isolates that point at the same lease store. Callers must still
 * ensure out-of-band writers participate in the same lease or are fenced by
 * storage-level conditional writes; lease expiry/clock skew and process
 * pauses require bounded TTLs and synchronized clocks. The lease does not
 * make non-transactional backends transactionally consistent.
 */
export class GraphWriteGate {
  private activeMutations = 0;
  private exclusiveActive = false;
  private mutationWaiters: Array<() => void> = [];
  private exclusiveWaiters: Array<() => void> = [];
  private drainWaiters: Array<() => void> = [];
  private readonly distributedLease: GraphWriteLease | undefined;
  private readonly leaseKey: string;
  private readonly leaseTtlMs: number;
  private readonly leaseAcquireTimeoutMs: number;
  private readonly leaseRetryMs: number;
  private readonly leaseOwnerPrefix: string;

  constructor(options: GraphWriteGateOptions = {}) {
    this.distributedLease = options.distributed_lease;
    const leaseKey = options.lease_key ?? DEFAULT_LEASE_KEY;
    if (leaseKey.length === 0 || leaseKey.length > 200) {
      throw new Error('lease_key must be between 1 and 200 characters.');
    }
    this.leaseKey = leaseKey;
    this.leaseTtlMs = options.lease_ttl_ms ?? DEFAULT_LEASE_TTL_MS;
    this.leaseAcquireTimeoutMs =
      options.lease_acquire_timeout_ms ?? DEFAULT_LEASE_ACQUIRE_TIMEOUT_MS;
    this.leaseRetryMs = options.lease_retry_ms ?? DEFAULT_LEASE_RETRY_MS;
    assertPositiveSafeInteger(this.leaseTtlMs, 'lease_ttl_ms');
    assertPositiveSafeInteger(this.leaseAcquireTimeoutMs, 'lease_acquire_timeout_ms');
    assertPositiveSafeInteger(this.leaseRetryMs, 'lease_retry_ms');
    const ownerPrefix = options.lease_owner_prefix ?? 'gate';
    if (ownerPrefix.length === 0 || ownerPrefix.length > 200) {
      throw new Error('lease_owner_prefix must be between 1 and 200 characters.');
    }
    this.leaseOwnerPrefix = ownerPrefix;
  }

  async withMutation<T>(fn: () => Promise<T>): Promise<T> {
    while (this.exclusiveActive) {
      await new Promise<void>((resolve) => {
        this.mutationWaiters.push(resolve);
      });
    }
    this.activeMutations += 1;
    try {
      return await this.withDistributedLease(fn);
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
    try {
      while (this.activeMutations > 0) {
        await new Promise<void>((resolve) => {
          this.drainWaiters.push(resolve);
        });
      }
      return await this.withDistributedLease(fn);
    } finally {
      this.exclusiveActive = false;
      this.wakeAll(this.mutationWaiters);
      this.wakeAll(this.exclusiveWaiters);
    }
  }

  private async withDistributedLease<T>(fn: () => Promise<T>): Promise<T> {
    const lease = this.distributedLease;
    if (!lease) return await fn();
    const ownerId = `${this.leaseOwnerPrefix}:${randomUUID()}`;
    await this.acquireLease(lease, ownerId);
    let leaseLost = false;
    let renewalInFlight: Promise<void> | null = null;
    const renew = () => {
      if (renewalInFlight) return;
      renewalInFlight = (async () => {
        try {
          const renewed = await lease.renew({
            lease_key: this.leaseKey,
            owner_id: ownerId,
            now_ms: Date.now(),
            ttl_ms: this.leaseTtlMs,
          });
          if (!renewed) leaseLost = true;
        } catch {
          // Keep the current lease until its TTL expires and retry on the
          // next heartbeat; a definitive owner loss surfaces as a failed renew.
        }
      })().finally(() => {
        renewalInFlight = null;
      });
    };
    const heartbeatMs = Math.max(1, Math.floor(this.leaseTtlMs / 3));
    const timer = setInterval(renew, heartbeatMs);
    const unref = (timer as unknown as { unref?: () => void }).unref;
    if (typeof unref === 'function') unref.call(timer);
    try {
      const result = await fn();
      if (renewalInFlight) await renewalInFlight;
      if (leaseLost) throw new GraphWriteGateLeaseLostError();
      return result;
    } finally {
      clearInterval(timer);
      if (renewalInFlight) await renewalInFlight;
      try {
        await lease.release({ lease_key: this.leaseKey, owner_id: ownerId });
      } catch {
        // Owner-checked release failure leaves the lease to expire by TTL;
        // do not mask the operation outcome with cleanup noise.
      }
    }
  }

  private async acquireLease(lease: GraphWriteLease, ownerId: string): Promise<void> {
    const deadline = Date.now() + this.leaseAcquireTimeoutMs;
    while (true) {
      let acquired = false;
      try {
        acquired = await lease.acquire({
          lease_key: this.leaseKey,
          owner_id: ownerId,
          now_ms: Date.now(),
          ttl_ms: this.leaseTtlMs,
        });
      } catch {
        acquired = false;
      }
      if (acquired) return;
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new GraphWriteGateLeaseTimeoutError();
      await new Promise<void>((resolve) => {
        setTimeout(resolve, Math.min(this.leaseRetryMs, remaining));
      });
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
