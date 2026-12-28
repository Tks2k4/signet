import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { buildRegistryCore } from '../../../registry/application/build-registry-core.js';
import {
  assessCasReclamationSafety,
  deleteCasObjectIfSafe,
  findCasReferences,
} from '../../../registry/application/services/cas-reclamation-safety.js';
import { buildTimeAwareCore } from '../../../registry/application/time-aware/build-time-aware-core.js';
import {
  GraphWriteGate,
  wrapArtifactStoreWithWriteGate,
  wrapGraphStoreWithWriteGate,
} from '../../../registry/application/services/graph-write-gate.js';
import {
  FsCasArtifactStore,
  type ArtifactStore,
} from '../../../registry/domain/signet/db/graph/freeform/registry/artifact-store.js';
import { InMemoryGraphStore } from '../../../registry/domain/signet/db/graph/freeform/registry/graph-store.js';
import {
  artifactBlobUrn,
  artifactManifestUrn,
  artifactUrn,
  ontologyPackageVersionUrn,
  publicKeyUrn,
  retentionRootUrn,
  skillVersionUrn,
  taskUrn,
  transparencyLogUrn,
  tufMetadataUrn,
} from '../../../registry/domain/signet/db/graph/freeform/registry/urn.js';

const tempDirs: string[] = [];

async function makeTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'signet-cas-safety-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function makeFixture(content = 'guard payload') {
  const tmp = await makeTempDir();
  const graph = new InMemoryGraphStore();
  const cas = new FsCasArtifactStore(tmp);
  const record = await cas.put({ bytes: Buffer.from(content, 'utf8') });
  await graph.upsertNode({
    urn: artifactBlobUrn(record.sha256),
    entity_type: 'ARTIFACT_BLOB',
    properties: { sha256: record.sha256, size_bytes: record.size_bytes },
  });
  return { tmp, graph, cas, sha: record.sha256 };
}

async function upsertNode(
  graph: InMemoryGraphStore,
  urn: string,
  entity_type: Parameters<InMemoryGraphStore['upsertNode']>[0]['entity_type'],
  properties: Record<string, unknown> = {},
) {
  await graph.upsertNode({ urn, entity_type, properties });
}

describe('global CAS reference resolver', () => {
  it('treats an unreferenced ARTIFACT_BLOB as eligible and deletes only through the guard', async () => {
    const { graph, cas, sha } = await makeFixture('unreferenced');
    await expect(findCasReferences(graph, sha)).resolves.toEqual([]);
    await expect(
      assessCasReclamationSafety({ graph, cas, sha256: sha }),
    ).resolves.toMatchObject({
      sha256: sha,
      eligible: true,
      references: [],
      blockers: [],
      delete_supported: true,
    });

    const deleted = await deleteCasObjectIfSafe({ graph, cas, sha256: sha });
    expect(deleted).toMatchObject({ deleted: true, status: 'deleted' });
    await expect(cas.getBySha256(sha)).resolves.toBeNull();
    // Metadata nodes are intentionally retained for future tombstone/audit flows.
    expect((await graph.getNode(artifactBlobUrn(sha)))?.entity_type).toBe('ARTIFACT_BLOB');
  });

  it('reports node URN/property, nested, edge endpoint/property, and dangling-edge references', async () => {
    const { graph, cas, sha } = await makeFixture('fully referenced');
    const blobUrn = artifactBlobUrn(sha);
    const artUrn = artifactUrn(sha);
    await upsertNode(graph, artUrn, 'ARTIFACT', {
      sha256: sha,
      size_bytes: 16,
      governance_role: 'policy_package',
    });
    await upsertNode(graph, skillVersionUrn('skill:guarded', 1), 'SKILL_VERSION', {
      artifact_sha256: sha,
      publication: { envelope_artifact_urn: artUrn },
    });
    await upsertNode(graph, taskUrn('task-guarded'), 'TASK', {
      used_artifact_urns: [artUrn],
    });
    await upsertNode(graph, publicKeyUrn('key-guarded'), 'PUBLIC_KEY', {
      rotation_evidence_artifact_urn: artUrn,
    });
    await upsertNode(graph, transparencyLogUrn('log-guarded'), 'TRANSPARENCY_LOG', {
      current_checkpoint_artifact_urn: artUrn,
    });
    await upsertNode(graph, tufMetadataUrn('repo-guarded', 'targets', 1), 'TUF_METADATA', {
      artifact_sha256: sha,
    });
    await upsertNode(graph, ontologyPackageVersionUrn('ontology/v1'), 'ONTOLOGY_PACKAGE_VERSION', {
      sha256: sha,
    });
    await upsertNode(graph, artifactManifestUrn('manifest-guarded'), 'ARTIFACT_MANIFEST', {
      manifest_id: 'manifest-guarded',
    });
    await graph.upsertEdge({
      from_urn: artifactManifestUrn('manifest-guarded'),
      to_urn: blobUrn,
      predicate: 'sg:containsBlob',
      properties: {},
    });
    await upsertNode(graph, retentionRootUrn('root-guarded'), 'RETENTION_ROOT', {
      root_id: 'root-guarded',
      root_kind: 'release',
    });
    await graph.upsertEdge({
      from_urn: retentionRootUrn('root-guarded'),
      to_urn: blobUrn,
      predicate: 'sg:keepsBlob',
      properties: {},
    });
    await upsertNode(graph, skillVersionUrn('skill:edge', 1), 'SKILL_VERSION', {});
    await upsertNode(graph, skillVersionUrn('skill:edge', 2), 'SKILL_VERSION', {});
    await graph.upsertEdge({
      from_urn: skillVersionUrn('skill:edge', 1),
      to_urn: skillVersionUrn('skill:edge', 2),
      predicate: 'sg:supersedesOntologyVersion',
      properties: { supersedes_ontology_sha256: sha },
    });
    await graph.upsertEdge({
      from_urn: 'urn:sg:orphan-node:1',
      to_urn: artUrn,
      predicate: 'sg:attestedBy',
      properties: {},
    });

    const references = await findCasReferences(graph, sha);
    expect(references.some((ref) => ref.kind === 'node_urn' && ref.entity_type === 'ARTIFACT')).toBe(true);
    expect(
      references.some(
        (ref) =>
          ref.kind === 'node_property' &&
          ref.entity_type === 'SKILL_VERSION' &&
          ref.property_path === 'properties.artifact_sha256',
      ),
    ).toBe(true);
    expect(
      references.some(
        (ref) =>
          ref.property_path === 'properties.publication.envelope_artifact_urn',
      ),
    ).toBe(true);
    expect(
      references.some(
        (ref) =>
          ref.entity_type === 'TASK' && ref.property_path === 'properties.used_artifact_urns[0]',
      ),
    ).toBe(true);
    expect(
      references.some(
        (ref) =>
          ref.kind === 'edge_endpoint' &&
          ref.entity_type === 'ARTIFACT_MANIFEST' &&
          ref.predicate === 'sg:containsBlob' &&
          ref.to_urn === blobUrn,
      ),
    ).toBe(true);
    expect(
      references.some(
        (ref) =>
          ref.kind === 'edge_endpoint' &&
          ref.entity_type === 'RETENTION_ROOT' &&
          ref.predicate === 'sg:keepsBlob',
      ),
    ).toBe(true);
    expect(
      references.some(
        (ref) =>
          ref.kind === 'edge_property' &&
          ref.property_path === 'properties.supersedes_ontology_sha256',
      ),
    ).toBe(true);
    expect(
      references.some(
        (ref) =>
          ref.kind === 'edge_endpoint' &&
          ref.to_urn === artUrn &&
          ref.from_urn === 'urn:sg:orphan-node:1',
      ),
    ).toBe(true);
    // The candidate's own ARTIFACT_BLOB node is not treated as a reference.
    expect(
      references.some(
        (ref) => ref.kind === 'node_property' && ref.urn === blobUrn,
      ),
    ).toBe(false);

    const assessment = await assessCasReclamationSafety({ graph, cas, sha256: sha });
    expect(assessment.eligible).toBe(false);
    expect(assessment.blockers).toMatchObject([
      { code: 'REFERENCED', references: expect.any(Array) },
    ]);
    const blocked = await deleteCasObjectIfSafe({ graph, cas, sha256: sha });
    expect(blocked).toMatchObject({ deleted: false, status: 'blocked' });
    expect(blocked.blockers.some((blocker) => blocker.code === 'REFERENCED')).toBe(true);
    expect((await cas.getBySha256(sha))?.digest_verified).toBe(true);
  });

  const referenceCases: Array<
    [
      string,
      (graph: InMemoryGraphStore, sha: string) => Promise<void>,
    ]
  > = [
    [
      'ARTIFACT node URN',
      async (graph, sha) => {
        await upsertNode(graph, artifactUrn(sha), 'ARTIFACT');
      },
    ],
    [
      'SKILL_VERSION artifact_sha256',
      async (graph, sha) => {
        await upsertNode(graph, skillVersionUrn('skill:ref', 1), 'SKILL_VERSION', {
          artifact_sha256: sha,
        });
      },
    ],
    [
      'TASK nested artifact URN array',
      async (graph, sha) => {
        await upsertNode(graph, taskUrn('task-ref'), 'TASK', {
          used_artifact_urns: [artifactUrn(sha)],
        });
      },
    ],
    [
      'PUBLIC_KEY rotation evidence property',
      async (graph, sha) => {
        await upsertNode(graph, publicKeyUrn('key-ref'), 'PUBLIC_KEY', {
          rotation_evidence_artifact_urn: artifactUrn(sha),
        });
      },
    ],
    [
      'TRANSPARENCY_LOG checkpoint artifact property',
      async (graph, sha) => {
        await upsertNode(graph, transparencyLogUrn('log-ref'), 'TRANSPARENCY_LOG', {
          current_checkpoint_artifact_urn: artifactUrn(sha),
        });
      },
    ],
    [
      'TUF_METADATA artifact_sha256',
      async (graph, sha) => {
        await upsertNode(graph, tufMetadataUrn('repo-ref', 'targets', 1), 'TUF_METADATA', {
          artifact_sha256: sha,
        });
      },
    ],
    [
      'ONTOLOGY_PACKAGE_VERSION sha256',
      async (graph, sha) => {
        await upsertNode(
          graph,
          ontologyPackageVersionUrn('ontology-ref/v1'),
          'ONTOLOGY_PACKAGE_VERSION',
          { sha256: sha },
        );
      },
    ],
    [
      'ARTIFACT_MANIFEST sg:containsBlob edge',
      async (graph, sha) => {
        await upsertNode(graph, artifactManifestUrn('manifest-ref'), 'ARTIFACT_MANIFEST', {
          manifest_id: 'manifest-ref',
        });
        await graph.upsertEdge({
          from_urn: artifactManifestUrn('manifest-ref'),
          to_urn: artifactBlobUrn(sha),
          predicate: 'sg:containsBlob',
          properties: {},
        });
      },
    ],
    [
      'RETENTION_ROOT sg:keepsBlob edge',
      async (graph, sha) => {
        await upsertNode(graph, retentionRootUrn('root-ref'), 'RETENTION_ROOT', {
          root_id: 'root-ref',
        });
        await graph.upsertEdge({
          from_urn: retentionRootUrn('root-ref'),
          to_urn: artifactBlobUrn(sha),
          predicate: 'sg:keepsBlob',
          properties: {},
        });
      },
    ],
    [
      'edge property digest',
      async (graph, sha) => {
        await upsertNode(graph, skillVersionUrn('skill:edge-ref', 1), 'SKILL_VERSION', {});
        await upsertNode(graph, skillVersionUrn('skill:edge-ref', 2), 'SKILL_VERSION', {});
        await graph.upsertEdge({
          from_urn: skillVersionUrn('skill:edge-ref', 1),
          to_urn: skillVersionUrn('skill:edge-ref', 2),
          predicate: 'sg:supersedesOntologyVersion',
          properties: { supersedes_ontology_sha256: sha },
        });
      },
    ],
  ];

  it.each(referenceCases)('blocks guarded deletion for %s', async (_label, addReference) => {
    const { graph, cas, sha } = await makeFixture(`reference:${_label}`);
    await addReference(graph, sha);
    const references = await findCasReferences(graph, sha);
    expect(references.length).toBeGreaterThan(0);
    const result = await deleteCasObjectIfSafe({ graph, cas, sha256: sha });
    expect(result).toMatchObject({ deleted: false, status: 'blocked' });
    expect(result.blockers.some((blocker) => blocker.code === 'REFERENCED')).toBe(true);
    expect((await cas.getBySha256(sha))?.digest_verified).toBe(true);
  });

  it('fails closed for non-canonical ARTIFACT_BLOB aliases, deep nesting, and composed graphs', async () => {
    const alias = await makeFixture('alias-blob');
    const legacyUrn = `urn:sg:artifact-blob:legacy:${alias.sha}`;
    await upsertNode(alias.graph, legacyUrn, 'ARTIFACT_BLOB', {
      sha256: alias.sha,
    });
    const aliasRefs = await findCasReferences(alias.graph, alias.sha);
    expect(aliasRefs.some((ref) => ref.urn === legacyUrn)).toBe(true);
    await expect(
      deleteCasObjectIfSafe({ graph: alias.graph, cas: alias.cas, sha256: alias.sha }),
    ).resolves.toMatchObject({ deleted: false, status: 'blocked' });
    expect((await alias.cas.getBySha256(alias.sha))?.digest_verified).toBe(true);

    const deep = await makeFixture('deep-reference');
    let nested: Record<string, unknown> = { value: deep.sha };
    for (let depth = 0; depth < 70; depth += 1) {
      nested = { next: nested };
    }
    await upsertNode(deep.graph, taskUrn('task-deep'), 'TASK', { nested });
    const deepRefs = await findCasReferences(deep.graph, deep.sha);
    expect(
      deepRefs.some((ref) => ref.property_path?.includes('<depth_limit_exceeded>')),
    ).toBe(true);
    await expect(
      deleteCasObjectIfSafe({ graph: deep.graph, cas: deep.cas, sha256: deep.sha }),
    ).resolves.toMatchObject({ deleted: false, status: 'blocked' });
    expect((await deep.cas.getBySha256(deep.sha))?.digest_verified).toBe(true);

    const composed = await makeFixture('composed-graphs');
    const secondGraph = new InMemoryGraphStore();
    await upsertNode(secondGraph, skillVersionUrn('skill:other-graph', 1), 'SKILL_VERSION', {
      artifact_sha256: composed.sha,
    });
    // Single-graph scan alone looks clear; composed source must block.
    await expect(findCasReferences(composed.graph, composed.sha)).resolves.toEqual([]);
    const composedRefs = await findCasReferences(
      [composed.graph, secondGraph],
      composed.sha,
    );
    expect(composedRefs.some((ref) => ref.entity_type === 'SKILL_VERSION')).toBe(true);
    await expect(
      deleteCasObjectIfSafe({
        graph: [composed.graph, secondGraph],
        cas: composed.cas,
        sha256: composed.sha,
      }),
    ).resolves.toMatchObject({ deleted: false, status: 'blocked' });
    expect((await composed.cas.getBySha256(composed.sha))?.digest_verified).toBe(true);
  });

  it('re-checks references immediately before deleting when writes race the first scan', async () => {
    const { graph, cas: baseCas, sha } = await makeFixture('toctou-guard');
    let releaseGate!: () => void;
    let markStarted!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    let firstRetentionProbe = true;
    const delayedCas: ArtifactStore = {
      put: baseCas.put.bind(baseCas),
      getBySha256: baseCas.getBySha256.bind(baseCas),
      deleteBySha256: baseCas.deleteBySha256!.bind(baseCas),
      getRetention: async () => {
        if (firstRetentionProbe) {
          firstRetentionProbe = false;
          markStarted();
          await gate;
        }
        return { mode: null };
      },
    };

    const pending = deleteCasObjectIfSafe({ graph, cas: delayedCas, sha256: sha });
    await started;
    const manifestUrn = artifactManifestUrn('manifest-during-delete');
    await upsertNode(graph, manifestUrn, 'ARTIFACT_MANIFEST', {
      manifest_id: 'manifest-during-delete',
    });
    await graph.upsertEdge({
      from_urn: manifestUrn,
      to_urn: artifactBlobUrn(sha),
      predicate: 'sg:containsBlob',
      properties: {},
    });
    releaseGate();
    const result = await pending;
    expect(result).toMatchObject({ deleted: false, status: 'blocked' });
    expect(result.blockers.some((blocker) => blocker.code === 'REFERENCED')).toBe(true);
    expect((await baseCas.getBySha256(sha))?.digest_verified).toBe(true);
  });

  it('blocks store-level locked/unsupported outcomes and fail-closed inspection probes', async () => {
    const { graph, sha } = await makeFixture('store-level-locks');
    const base: ArtifactStore = {
      put: vi.fn(async () => ({ sha256: sha, size_bytes: 0 })),
      getBySha256: vi.fn(async () => null),
    };
    const lockedStore: ArtifactStore = {
      ...base,
      inspectDeletionRetention: vi.fn(async () => ({
        status: 'locked' as const,
        reason: 'retention_unknown' as const,
      })),
      deleteBySha256: vi.fn(async () => ({
        status: 'locked' as const,
        sha256: sha,
        reason: 'retention_unknown' as const,
      })),
    };
    const assessed = await assessCasReclamationSafety({
      graph,
      cas: lockedStore,
      sha256: sha,
    });
    expect(assessed.eligible).toBe(false);
    expect(assessed.worm_verification_supported).toBe(true);
    expect(assessed.blockers.map((blocker) => blocker.code)).toContain(
      'WORM_RETENTION_UNVERIFIABLE',
    );
    const inspected = await deleteCasObjectIfSafe({
      graph,
      cas: lockedStore,
      sha256: sha,
    });
    expect(inspected).toMatchObject({ deleted: false, status: 'locked' });
    expect(lockedStore.deleteBySha256).not.toHaveBeenCalled();

    // A store may appear eligible from a coarse probe and reject on delete;
    // the guard result must still surface the blocker consistently.
    const coarseStore: ArtifactStore = {
      ...base,
      deleteBySha256: vi.fn(async () => ({
        status: 'locked' as const,
        sha256: sha,
        reason: 'legal_hold' as const,
        retention: { mode: null, legal_hold: true },
      })),
    };
    const coarseAssessment = await assessCasReclamationSafety({
      graph,
      cas: coarseStore,
      sha256: sha,
    });
    expect(coarseAssessment.eligible).toBe(true);
    expect(coarseAssessment.worm_verification_supported).toBe(false);
    const coarseResult = await deleteCasObjectIfSafe({
      graph,
      cas: coarseStore,
      sha256: sha,
    });
    expect(coarseResult).toMatchObject({ deleted: false, status: 'locked' });
    expect(coarseResult.blockers.map((blocker) => blocker.code)).toContain('WORM_LEGAL_HOLD');
    expect(coarseResult.assessment.eligible).toBe(false);

    const coarseUnsupported: ArtifactStore = {
      ...base,
      deleteBySha256: vi.fn(async () => ({
        status: 'unsupported' as const,
        sha256: sha,
      })),
    };
    const unsupportedResult = await deleteCasObjectIfSafe({
      graph,
      cas: coarseUnsupported,
      sha256: sha,
    });
    expect(unsupportedResult).toMatchObject({ deleted: false, status: 'unsupported' });
    expect(unsupportedResult.blockers.map((blocker) => blocker.code)).toContain(
      'DELETE_UNSUPPORTED',
    );
  });

  it('blocks WORM, unknown retention, unsupported stores, and malformed digests', async () => {
    const { graph, sha } = await makeFixture('worm-guard');

    const deleteSpy = vi.fn(async () => ({ status: 'deleted' as const, sha256: sha }));
    const fakeCas: ArtifactStore = {
      put: vi.fn(async () => ({ sha256: sha, size_bytes: 0 })),
      getBySha256: vi.fn(async () => null),
      getRetention: vi.fn(async () => ({
        mode: 'GOVERNANCE' as const,
        retain_until: '2999-01-01T00:00:00.000Z',
      })),
      deleteBySha256: deleteSpy,
    };
    const governance = await assessCasReclamationSafety({ graph, cas: fakeCas, sha256: sha });
    expect(governance.eligible).toBe(false);
    expect(governance.blockers.map((blocker) => blocker.code)).toContain(
      'WORM_RETENTION_ACTIVE',
    );
    const lockedRes = await deleteCasObjectIfSafe({ graph, cas: fakeCas, sha256: sha });
    expect(lockedRes).toMatchObject({ deleted: false, status: 'locked' });
    expect(deleteSpy).not.toHaveBeenCalled();

    const holdCas: ArtifactStore = {
      ...fakeCas,
      getRetention: vi.fn(async () => ({
        mode: 'COMPLIANCE' as const,
        legal_hold: true,
      })),
      deleteBySha256: deleteSpy,
    };
    const held = await assessCasReclamationSafety({ graph, cas: holdCas, sha256: sha });
    expect(held.blockers.map((blocker) => blocker.code)).toContain('WORM_LEGAL_HOLD');
    await expect(
      deleteCasObjectIfSafe({ graph, cas: holdCas, sha256: sha }),
    ).resolves.toMatchObject({ deleted: false, status: 'locked' });
    expect(deleteSpy).not.toHaveBeenCalled();

    const unknownCas: ArtifactStore = {
      ...fakeCas,
      getRetention: vi.fn(async () => {
        throw new Error('lock lookup failed');
      }),
      deleteBySha256: deleteSpy,
    };
    const unknown = await assessCasReclamationSafety({ graph, cas: unknownCas, sha256: sha });
    expect(unknown.blockers.map((blocker) => blocker.code)).toContain(
      'WORM_RETENTION_UNVERIFIABLE',
    );
    await expect(
      deleteCasObjectIfSafe({ graph, cas: unknownCas, sha256: sha }),
    ).resolves.toMatchObject({ deleted: false, status: 'locked' });
    expect(deleteSpy).not.toHaveBeenCalled();

    const unsupportedCas: ArtifactStore = {
      put: vi.fn(async () => ({ sha256: sha, size_bytes: 0 })),
      getBySha256: vi.fn(async () => null),
    };
    const unsupported = await assessCasReclamationSafety({
      graph,
      cas: unsupportedCas,
      sha256: sha,
    });
    expect(unsupported.blockers.map((blocker) => blocker.code)).toContain('DELETE_UNSUPPORTED');
    await expect(
      deleteCasObjectIfSafe({ graph, cas: unsupportedCas, sha256: sha }),
    ).resolves.toMatchObject({ deleted: false, status: 'unsupported' });

    const invalid = await assessCasReclamationSafety({
      graph,
      cas: fakeCas,
      sha256: '../../etc/passwd',
    });
    expect(invalid.eligible).toBe(false);
    expect(invalid.blockers.map((blocker) => blocker.code)).toContain('INVALID_DIGEST');
    await expect(
      deleteCasObjectIfSafe({ graph, cas: fakeCas, sha256: '../../etc/passwd' }),
    ).resolves.toMatchObject({ deleted: false, status: 'blocked' });
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it('blocks deletion for real registry publication/evidence objects while allowing unreferenced CAS objects', async () => {
    const objectsDir = await makeTempDir();
    const core = buildRegistryCore({
      graph_backend: 'memory',
      artifact_backend: 'fs',
      objects_dir: objectsDir,
    });
    await core.service.createSkill({
      skill_key: 'skill:reclamation-guard',
      display_name: 'Reclamation guard',
      description: 'CAS reference guard integration fixture.',
    });
    const draft = await core.service.createSkillDraft({
      skill_key: 'skill:reclamation-guard',
      display_name: 'Reclamation guard',
      description: 'CAS reference guard integration fixture.',
      artifact: {
        content: '# Guarded publication artifact\n',
        encoding: 'utf8',
        original_path: 'skills/reclamation-guard.md',
      },
      author: 'guard-tester',
    });
    const sha = String(draft.result.skill_version.properties['artifact_sha256']);
    expect(sha).toMatch(/^[0-9a-f]{64}$/);
    const references = await findCasReferences(core.graph, sha);
    expect(references.some((ref) => ref.entity_type === 'SKILL_VERSION')).toBe(true);
    expect(references.some((ref) => ref.entity_type === 'ARTIFACT')).toBe(true);
    const blocked = await deleteCasObjectIfSafe({
      graph: core.graph,
      cas: core.cas,
      sha256: sha,
    });
    expect(blocked).toMatchObject({ deleted: false, status: 'blocked' });
    expect((await core.cas.getBySha256(sha))?.digest_verified).toBe(true);

    const orphan = await core.cas.put({
      bytes: Buffer.from('unreferenced publication-lane object', 'utf8'),
      media_type: 'text/plain',
    });
    const allowed = await deleteCasObjectIfSafe({
      graph: core.graph,
      cas: core.cas,
      sha256: orphan.sha256,
    });
    expect(allowed).toMatchObject({ deleted: true, status: 'deleted' });
    expect(await core.cas.getBySha256(orphan.sha256)).toBeNull();
  });

  it('blocks deletion for time-aware manifest blobs and retention-root keepsBlob edges', async () => {
    const objectsDir = await makeTempDir();
    const graph = new InMemoryGraphStore();
    const cas = new FsCasArtifactStore(objectsDir);
    const core = buildTimeAwareCore({ graph, cas }).service;
    const manifest = await core.createArtifactManifest({
      manifest_id: 'manifest-guard',
      author: 'guard-tester',
      artifact_blobs: [{ content: 'manifest guarded blob', encoding: 'utf8' }],
    });
    const manifestDetails = await core.getArtifactManifestDetails({
      manifest_urn: manifest.value.urn,
    });
    const manifestSha = String(manifestDetails?.blobs[0]?.properties['sha256']);
    const manifestRefs = await findCasReferences(graph, manifestSha);
    expect(manifestRefs.some((ref) => ref.entity_type === 'ARTIFACT_MANIFEST')).toBe(true);
    const manifestBlocked = await deleteCasObjectIfSafe({
      graph,
      cas,
      sha256: manifestSha,
    });
    expect(manifestBlocked).toMatchObject({ deleted: false, status: 'blocked' });
    expect((await cas.getBySha256(manifestSha))?.digest_verified).toBe(true);

    const directBlob = await cas.put({
      bytes: Buffer.from('directly kept blob', 'utf8'),
      media_type: 'text/plain',
    });
    await graph.upsertNode({
      urn: artifactBlobUrn(directBlob.sha256),
      entity_type: 'ARTIFACT_BLOB',
      properties: { sha256: directBlob.sha256, size_bytes: directBlob.size_bytes },
    });
    expect(
      (await assessCasReclamationSafety({ graph, cas, sha256: directBlob.sha256 })).eligible,
    ).toBe(true);
    await core.createRetentionRoot({
      root_id: 'root-direct-blob',
      root_kind: 'release',
      blob_urns: [artifactBlobUrn(directBlob.sha256)],
    });
    const keptRefs = await findCasReferences(graph, directBlob.sha256);
    expect(
      keptRefs.some(
        (ref) => ref.kind === 'edge_endpoint' && ref.entity_type === 'RETENTION_ROOT',
      ),
    ).toBe(true);
    const keptBlocked = await deleteCasObjectIfSafe({
      graph,
      cas,
      sha256: directBlob.sha256,
    });
    expect(keptBlocked).toMatchObject({ deleted: false, status: 'blocked' });
    expect((await cas.getBySha256(directBlob.sha256))?.digest_verified).toBe(true);
  });
  it('serializes guarded deletion against wrapped graph and CAS writes through a shared write gate', async () => {
    const { graph, cas: baseCas, sha } = await makeFixture('write gate serialized');
    const gate = new GraphWriteGate();
    const wrappedGraph = wrapGraphStoreWithWriteGate(graph, gate);
    let releaseDelete!: () => void;
    let markDeleteStarted!: () => void;
    const deleteStarted = new Promise<void>((resolve) => {
      markDeleteStarted = resolve;
    });
    const deleteGate = new Promise<void>((resolve) => {
      releaseDelete = resolve;
    });
    const delayedCas: ArtifactStore = {
      put: (input) => baseCas.put(input),
      getBySha256: (target) => baseCas.getBySha256(target),
      deleteBySha256: async (target) => {
        markDeleteStarted();
        await deleteGate;
        return await baseCas.deleteBySha256!(target);
      },
    };
    const wrappedCas = wrapArtifactStoreWithWriteGate(delayedCas, gate);
    const pendingDelete = deleteCasObjectIfSafe({
      graph: wrappedGraph,
      cas: wrappedCas,
      sha256: sha,
      write_gate: gate,
    });
    await deleteStarted;
    let mutationDone = false;
    let putDone = false;
    const manifestUrn = artifactManifestUrn('manifest-gate-race');
    const pendingMutation = wrappedGraph
      .upsertNode({
        urn: manifestUrn,
        entity_type: 'ARTIFACT_MANIFEST',
        properties: { manifest_id: 'manifest-gate-race' },
      })
      .then(() => {
        mutationDone = true;
      });
    const pendingPut = wrappedCas
      .put({ bytes: Buffer.from('held put', 'utf8') })
      .then(() => {
        putDone = true;
      });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mutationDone).toBe(false);
    expect(putDone).toBe(false);
    await expect(wrappedGraph.getNode(manifestUrn)).resolves.toBeNull();
    releaseDelete();
    await expect(pendingDelete).resolves.toMatchObject({
      deleted: true,
      status: 'deleted',
    });
    await pendingMutation;
    await pendingPut;
    expect(mutationDone).toBe(true);
    expect(putDone).toBe(true);
    await expect(baseCas.getBySha256(sha)).resolves.toBeNull();
  });


});
