import { createHash } from 'node:crypto';

import type { ArtifactStore } from '../../domain/signet/db/graph/freeform/registry/artifact-store.js';
import type { GraphNode, GraphStore } from '../../domain/signet/db/graph/freeform/registry/graph-store.js';
import {
  tufClientStateUrn,
  tufRepositoryUrn,
} from '../../domain/signet/db/graph/freeform/registry/urn.js';
import { RegistryCoreError } from '../errors/registry-core-error.js';
import { canonicalJsonString } from './canonical-json.js';

const REPOSITORY_ID_PATTERN = /^[a-z][a-z0-9-]{2,62}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const MAX_REVISION = 2_147_483_647;
export const TUF_CLIENT_STATE_MAX_BYTES = 1024 * 1024;

export type TufClientStateOwner = {
  owner_type: string;
  owner_id: string;
};

export type TufClientStateRecord = {
  repository_id: string;
  revision: number;
  state_sha256: string;
  length: number;
  state: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type TufClientStatePutResult = {
  value: TufClientStateRecord;
  created: boolean;
};

export type TufClientStateClearResult = {
  repository_id: string;
  cleared: true;
  revision: number;
  cleared_at: string;
};

type TufClientStateServiceConfig = {
  enabled: boolean;
  now?: () => Date;
};

type StoredStatePointer = {
  repository_id: string;
  owner_ref: string;
  revision: number;
  state_sha256: string;
  length: number;
  state_version: 1;
  created_at: string;
  updated_at: string;
};

/**
 * Authenticated per-principal custody for persisted TUF client state.
 *
 * The server stores the latest canonical JSON snapshot in CAS and keeps only
 * a revisioned pointer node in the graph. Custody is access-controlled storage
 * plus optimistic concurrency; it does NOT cryptographically authenticate the
 * client state (clients re-authenticate with `verifyTufClientState` against a
 * pinned root before trusting it).
 */
export class TufClientStateService {
  constructor(
    private readonly deps: {
      graph: GraphStore;
      cas: ArtifactStore;
      config: TufClientStateServiceConfig;
    },
  ) {}

  async get(input: {
    repository_id: string;
    owner: TufClientStateOwner;
  }): Promise<TufClientStateRecord | null> {
    await this.assertRepository(input.repository_id);
    const ownerRef = ownerRefFor(input.owner);
    const node = await this.deps.graph.getNode(
      tufClientStateUrn(input.repository_id, ownerRef),
    );
    if (!node) return null;
    return await this.recordFromNode(node, input.repository_id, ownerRef);
  }

  async put(input: {
    repository_id: string;
    owner: TufClientStateOwner;
    state: unknown;
    expected_revision?: number;
  }): Promise<TufClientStatePutResult> {
    await this.assertRepository(input.repository_id);
    const ownerRef = ownerRefFor(input.owner);
    if (
      input.expected_revision !== undefined &&
      (!Number.isSafeInteger(input.expected_revision) ||
        input.expected_revision < 1 ||
        input.expected_revision > MAX_REVISION)
    ) {
      fail('TUF_CLIENT_STATE_INVALID', 'expected_revision must be a positive 32-bit integer.');
    }
    const state = validateClientState(input.repository_id, input.state);
    const urn = tufClientStateUrn(input.repository_id, ownerRef);
    const existing = await this.deps.graph.getNode(urn);
    if (existing && existing.entity_type !== 'TUF_CLIENT_STATE') {
      fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state custody node is invalid.');
    }
    const now = this.nowIso();

    if (!existing) {
      if (input.expected_revision !== undefined) {
        fail('TUF_CLIENT_STATE_NOT_FOUND', 'TUF client state not found for expected_revision.');
      }
      const artifact = await this.putStateArtifact({
        repository_id: input.repository_id,
        owner_ref: ownerRef,
        revision: 1,
        bytes: state.bytes,
      });
      const properties: StoredStatePointer = {
        repository_id: input.repository_id,
        owner_ref: ownerRef,
        revision: 1,
        state_sha256: artifact.sha256,
        length: artifact.size_bytes,
        state_version: 1,
        created_at: now,
        updated_at: now,
      };
      const allocation = await this.deps.graph.insertNodeIfAbsent({
        urn,
        entity_type: 'TUF_CLIENT_STATE',
        properties,
      });
      if (!allocation.created) {
        fail('TUF_CLIENT_STATE_CONFLICT', 'TUF client state was created concurrently.');
      }
      return {
        value: recordFromProperties(properties, state.parsed),
        created: true,
      };
    }

    let current: StoredStatePointer | null = null;
    let currentRevision: number;
    if (hasOwn(existing.properties, 'state_sha256')) {
      current = storedPointer(existing, input.repository_id, ownerRef);
      if (current === null) {
        fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state custody node is malformed.');
      }
      if (input.expected_revision === undefined) {
        fail(
          'TUF_CLIENT_STATE_CONFLICT',
          'expected_revision is required to replace existing TUF client state.',
        );
      }
      if (input.expected_revision !== current.revision) {
        fail(
          'TUF_CLIENT_STATE_CONFLICT',
          `TUF client state revision conflict: expected ${input.expected_revision}, current ${current.revision}.`,
        );
      }
      currentRevision = current.revision;
    } else {
      const clearedRevision = validateClearedNode(existing, input.repository_id, ownerRef);
      if (
        input.expected_revision !== undefined &&
        input.expected_revision !== clearedRevision
      ) {
        fail(
          'TUF_CLIENT_STATE_CONFLICT',
          `TUF client state revision conflict: expected ${input.expected_revision}, current ${clearedRevision}.`,
        );
      }
      currentRevision = clearedRevision;
    }

    const nextRevision = currentRevision + 1;
    const artifact = await this.putStateArtifact({
      repository_id: input.repository_id,
      owner_ref: ownerRef,
      revision: nextRevision,
      bytes: state.bytes,
    });
    const properties: StoredStatePointer = {
      repository_id: input.repository_id,
      owner_ref: ownerRef,
      revision: nextRevision,
      state_sha256: artifact.sha256,
      length: artifact.size_bytes,
      state_version: 1,
      created_at: current ? current.created_at : now,
      updated_at: now,
    };
    const updated = await this.deps.graph.updateNodeIfRevision(
      { urn, entity_type: 'TUF_CLIENT_STATE', properties },
      currentRevision,
    );
    if (!updated.updated) {
      fail('TUF_CLIENT_STATE_CONFLICT', 'TUF client state revision advanced concurrently.');
    }
    return {
      value: recordFromProperties(properties, state.parsed),
      created: current === null,
    };
  }

  async clear(input: {
    repository_id: string;
    owner: TufClientStateOwner;
    expected_revision: number;
  }): Promise<TufClientStateClearResult> {
    await this.assertRepository(input.repository_id);
    const ownerRef = ownerRefFor(input.owner);
    if (
      !Number.isSafeInteger(input.expected_revision) ||
      input.expected_revision < 1 ||
      input.expected_revision > MAX_REVISION
    ) {
      fail('TUF_CLIENT_STATE_INVALID', 'expected_revision must be a positive 32-bit integer.');
    }
    const urn = tufClientStateUrn(input.repository_id, ownerRef);
    const existing = await this.deps.graph.getNode(urn);
    if (!existing) {
      fail('TUF_CLIENT_STATE_NOT_FOUND', 'TUF client state not found.');
    }
    if (existing.entity_type !== 'TUF_CLIENT_STATE') {
      fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state custody node is invalid.');
    }
    if (!hasOwn(existing.properties, 'state_sha256')) {
      validateClearedNode(existing, input.repository_id, ownerRef);
      fail('TUF_CLIENT_STATE_NOT_FOUND', 'TUF client state not found.');
    }
    const current = storedPointer(existing, input.repository_id, ownerRef);
    if (!current) {
      fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state custody node is malformed.');
    }
    if (input.expected_revision !== current.revision) {
      fail(
        'TUF_CLIENT_STATE_CONFLICT',
        `TUF client state revision conflict: expected ${input.expected_revision}, current ${current.revision}.`,
      );
    }
    const nextRevision = current.revision + 1;
    const clearedAt = this.nowIso();
    const properties = {
      repository_id: input.repository_id,
      owner_ref: ownerRef,
      revision: nextRevision,
      cleared_at: clearedAt,
      updated_at: clearedAt,
    };
    const updated = await this.deps.graph.updateNodeIfRevision(
      { urn, entity_type: 'TUF_CLIENT_STATE', properties },
      current.revision,
    );
    if (!updated.updated) {
      fail('TUF_CLIENT_STATE_CONFLICT', 'TUF client state revision advanced concurrently.');
    }
    return {
      repository_id: input.repository_id,
      cleared: true,
      revision: nextRevision,
      cleared_at: clearedAt,
    };
  }

  private async assertRepository(repositoryId: string): Promise<void> {
    if (!this.deps.config.enabled) {
      fail('TUF_DISABLED', 'TUF metadata support is disabled.');
    }
    if (!REPOSITORY_ID_PATTERN.test(repositoryId)) {
      fail('TUF_REPOSITORY_INVALID', 'Invalid TUF repository ID.');
    }
    const repository = await this.deps.graph.getNode(tufRepositoryUrn(repositoryId));
    if (!repository || repository.entity_type !== 'TUF_REPOSITORY') {
      fail('TUF_REPOSITORY_NOT_BOOTSTRAPPED', 'Repository has no accepted bootstrap root.');
    }
  }

  private async recordFromNode(
    node: GraphNode,
    repositoryId: string,
    ownerRef: string,
  ): Promise<TufClientStateRecord | null> {
    if (node.entity_type !== 'TUF_CLIENT_STATE') {
      fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state custody node is invalid.');
    }
    // A cleared custody node keeps its monotonic revision for conflict
    // detection but has no active state pointer.
    if (!hasOwn(node.properties, 'state_sha256')) {
      validateClearedNode(node, repositoryId, ownerRef);
      return null;
    }
    const pointer = storedPointer(node, repositoryId, ownerRef);
    if (!pointer) {
      fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state custody node is malformed.');
    }
    let artifact;
    try {
      artifact = await this.deps.cas.getBySha256(pointer.state_sha256);
    } catch {
      fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state CAS bytes failed digest verification.');
    }
    if (
      !artifact ||
      !artifact.digest_verified ||
      artifact.computed_sha256 !== pointer.state_sha256 ||
      artifact.bytes.byteLength !== pointer.length
    ) {
      fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state CAS bytes are missing or inconsistent.');
    }
    let parsed: unknown;
    try {
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        artifact.bytes,
      );
      parsed = JSON.parse(text);
    } catch {
      fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state CAS bytes are not valid UTF-8 JSON.');
    }
    const validated = validateClientState(repositoryId, parsed);
    if (
      validated.bytes.byteLength !== pointer.length ||
      createHash('sha256').update(validated.bytes).digest('hex') !== pointer.state_sha256
    ) {
      fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state CAS bytes are not canonical.');
    }
    return recordFromProperties(pointer, validated.parsed);
  }

  private async putStateArtifact(input: {
    repository_id: string;
    owner_ref: string;
    revision: number;
    bytes: Uint8Array;
  }) {
    return await this.deps.cas.put({
      bytes: input.bytes,
      media_type: 'application/json',
      original_path: `tuf-client-state/${input.repository_id}/${input.owner_ref}-r${input.revision}.json`,
    });
  }

  private nowIso(): string {
    return (this.deps.config.now?.() ?? new Date()).toISOString();
  }
}

function fail(code: string, message: string): never {
  throw new RegistryCoreError(code, message);
}

function ownerRefFor(owner: TufClientStateOwner): string {
  if (
    !owner ||
    typeof owner.owner_type !== 'string' ||
    owner.owner_type.length === 0 ||
    typeof owner.owner_id !== 'string' ||
    owner.owner_id.length === 0
  ) {
    fail('TUF_CLIENT_STATE_INVALID', 'TUF client state owner is invalid.');
  }
  return createHash('sha256')
    .update(`${owner.owner_type}:${owner.owner_id}`, 'utf8')
    .digest('hex');
}

function validateClientState(
  repositoryId: string,
  input: unknown,
): { bytes: Uint8Array; parsed: Record<string, unknown> } {
  if (!isPlainObject(input)) {
    fail('TUF_CLIENT_STATE_INVALID', 'TUF client state must be a JSON object.');
  }
  if (input['state_version'] !== 1) {
    fail('TUF_CLIENT_STATE_INVALID', 'TUF client state state_version must be 1.');
  }
  if (input['repository_id'] !== repositoryId) {
    fail('TUF_CLIENT_STATE_INVALID', 'TUF client state repository_id must match the path repository.');
  }
  if (
    typeof input['root_sha256'] !== 'string' ||
    !SHA256_PATTERN.test(input['root_sha256'])
  ) {
    fail('TUF_CLIENT_STATE_INVALID', 'TUF client state root_sha256 must be 64 lowercase hex characters.');
  }
  if (
    !Number.isSafeInteger(input['root_version']) ||
    (input['root_version'] as number) < 1
  ) {
    fail('TUF_CLIENT_STATE_INVALID', 'TUF client state root_version must be a positive safe integer.');
  }
  if (typeof input['consistent_snapshot'] !== 'boolean') {
    fail('TUF_CLIENT_STATE_INVALID', 'TUF client state consistent_snapshot must be a boolean.');
  }
  if (!isPlainObject(input['targets'])) {
    fail('TUF_CLIENT_STATE_INVALID', 'TUF client state targets must be an object.');
  }
  for (const field of ['timestamp', 'snapshot', 'delegated'] as const) {
    if (input[field] !== undefined && !isPlainObject(input[field])) {
      fail('TUF_CLIENT_STATE_INVALID', `TUF client state ${field} must be an object when present.`);
    }
  }
  let canonical: string;
  try {
    canonical = canonicalJsonString(input);
  } catch {
    fail('TUF_CLIENT_STATE_INVALID', 'TUF client state must contain only JSON-compatible values.');
  }
  const bytes = new Uint8Array(Buffer.from(canonical, 'utf8'));
  if (bytes.byteLength > TUF_CLIENT_STATE_MAX_BYTES) {
    fail(
      'TUF_CLIENT_STATE_TOO_LARGE',
      `TUF client state must not exceed ${TUF_CLIENT_STATE_MAX_BYTES} canonical JSON bytes.`,
    );
  }
  return {
    bytes,
    parsed: JSON.parse(canonical) as Record<string, unknown>,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function existingRevision(node: GraphNode): number {
  const revision = node.properties['revision'];
  if (!Number.isSafeInteger(revision) || (revision as number) < 1) {
    fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state revision is invalid.');
  }
  return revision as number;
}

function validateClearedNode(
  node: GraphNode,
  repositoryId: string,
  ownerRef: string,
): number {
  const revision = existingRevision(node);
  if (
    node.entity_type !== 'TUF_CLIENT_STATE' ||
    node.properties['repository_id'] !== repositoryId ||
    node.properties['owner_ref'] !== ownerRef ||
    typeof node.properties['cleared_at'] !== 'string' ||
    typeof node.properties['updated_at'] !== 'string'
  ) {
    fail('TUF_CLIENT_STATE_CORRUPT', 'TUF client state cleared tombstone is malformed.');
  }
  return revision;
}

function storedPointer(
  node: GraphNode,
  repositoryId: string,
  ownerRef: string,
): StoredStatePointer | null {
  const revision = existingRevision(node);
  const stateSha = node.properties['state_sha256'];
  const length = node.properties['length'];
  const createdAt = node.properties['created_at'];
  const updatedAt = node.properties['updated_at'];
  if (
    node.properties['repository_id'] !== repositoryId ||
    node.properties['owner_ref'] !== ownerRef ||
    node.properties['state_version'] !== 1 ||
    typeof stateSha !== 'string' ||
    !SHA256_PATTERN.test(stateSha) ||
    !Number.isSafeInteger(length) ||
    (length as number) < 0 ||
    typeof createdAt !== 'string' ||
    typeof updatedAt !== 'string'
  ) {
    return null;
  }
  return {
    repository_id: repositoryId,
    owner_ref: ownerRef,
    revision,
    state_sha256: stateSha,
    length: length as number,
    state_version: 1,
    created_at: createdAt,
    updated_at: updatedAt,
  };
}

function recordFromProperties(
  pointer: StoredStatePointer,
  state: Record<string, unknown>,
): TufClientStateRecord {
  return {
    repository_id: pointer.repository_id,
    revision: pointer.revision,
    state_sha256: pointer.state_sha256,
    length: pointer.length,
    state,
    created_at: pointer.created_at,
    updated_at: pointer.updated_at,
  };
}
