import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { buildTimeAwareCore } from '../../../../service/registry/application/time-aware/build-time-aware-core.js';
import { FsCasArtifactStore } from '../../../../service/registry/domain/signet/db/graph/freeform/registry/artifact-store.js';
import { InMemoryGraphStore } from '../../../../service/registry/domain/signet/db/graph/freeform/registry/graph-store.js';

describe('time-aware registry core', () => {
  it('creates commit lineage and resolves navigation details', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-core-'));
    try {
      const graph = new InMemoryGraphStore();
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;

      const manifest = await core.createArtifactManifest({
        manifest_id: 'manifest-1',
        author: 'pablo',
        artifact_blobs: [{ content: 'hello', encoding: 'utf8', original_path: 'skills/example.md' }],
      });

      const parent = await core.createCommit({
        commit_id: 'c0',
        author: 'pablo',
        message: 'ancestor semantic state',
        transaction_time: '2026-03-01T00:00:00Z',
        valid_from: '2026-03-01T00:00:00Z',
        valid_to: '2026-03-05T00:00:00Z',
      });
      const commit = await core.createCommit({
        commit_id: 'c1',
        author: 'pablo',
        message: 'initial semantic state',
        parent_commit_urns: [parent.value.urn],
        manifest_urns: [manifest.value.urn],
        ontology_version: 'v1',
        validation_rules_version: 'vr1',
        transaction_time: '2026-03-05T00:00:00Z',
        valid_from: '2026-03-05T00:00:00Z',
      });
      expect(commit.created).toBe(true);

      const ref = await core.createRef({
        ref_name: 'main',
        commit_urn: commit.value.urn,
        author: 'pablo',
      });
      expect(ref.created).toBe(true);

      const tag = await core.createTag({
        tag_name: 'release-1',
        commit_urn: commit.value.urn,
        author: 'pablo',
      });
      expect(tag.created).toBe(true);

      const workspace = await core.createDraftWorkspaceFromRef({
        workspace_id: 'team-alpha',
        ref_name: 'main',
        owner: 'alpha',
      });
      expect(workspace.created).toBe(true);

      await expect(core.listCommits()).resolves.toMatchObject({
        commits: [{ urn: 'urn:sg:commit:c0' }, { urn: 'urn:sg:commit:c1' }],
      });
      await expect(core.listRefs()).resolves.toMatchObject({
        refs: [{ urn: 'urn:sg:ref:main' }],
      });
      await expect(core.listRefs({ commit_urn: commit.value.urn })).resolves.toMatchObject({
        refs: [{ urn: 'urn:sg:ref:main' }],
      });
      await expect(core.listTags()).resolves.toMatchObject({
        tags: [{ urn: 'urn:sg:tag:release-1' }],
      });
      await expect(core.listTags({ commit_urn: commit.value.urn })).resolves.toMatchObject({
        tags: [{ urn: 'urn:sg:tag:release-1' }],
      });
      await expect(core.listWorkspaces()).resolves.toMatchObject({
        workspaces: [{ urn: 'urn:sg:workspace:team-alpha' }],
      });
      await expect(core.listWorkspaces({ base_commit_urn: commit.value.urn })).resolves.toMatchObject({
        workspaces: [{ urn: 'urn:sg:workspace:team-alpha' }],
      });
      await expect(
        core.listCommits({
          valid_at: '2026-03-03T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toMatchObject({
        commits: [{ urn: 'urn:sg:commit:c0' }],
      });
      await expect(
        core.listCommits({
          valid_at: '2026-03-06T00:00:00Z',
          transaction_as_of: '2026-03-04T00:00:00Z',
        }),
      ).resolves.toEqual({ commits: [] });
      await expect(
        core.listRefs({
          valid_at: '2026-03-03T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual({ refs: [] });
      await expect(
        core.getCommitDetails({
          commit_urn: commit.value.urn,
          transaction_as_of: '2026-03-04T00:00:00Z',
        }),
      ).resolves.toBeNull();

      await expect(core.getCommitDetails({ commit_urn: commit.value.urn })).resolves.toMatchObject({
        commit: { urn: 'urn:sg:commit:c1' },
        parent_commits: [{ urn: 'urn:sg:commit:c0' }],
        child_commits: [],
        manifests: [{ urn: 'urn:sg:artifact-manifest:manifest-1' }],
        blobs: [{ urn: 'urn:sg:artifact-blob:sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824' }],
        refs: [{ urn: 'urn:sg:ref:main' }],
        tags: [{ urn: 'urn:sg:tag:release-1' }],
        workspaces: [{ urn: 'urn:sg:workspace:team-alpha' }],
      });
      await expect(core.getCommitDetails({ commit_urn: parent.value.urn })).resolves.toMatchObject({
        commit: { urn: 'urn:sg:commit:c0' },
        child_commits: [{ urn: 'urn:sg:commit:c1' }],
      });
      await expect(core.getRefDetails({ ref_urn: ref.value.urn })).resolves.toMatchObject({
        ref: { urn: 'urn:sg:ref:main' },
        target_commit: { urn: 'urn:sg:commit:c1' },
        target_commit_parents: [{ urn: 'urn:sg:commit:c0' }],
      });
      await expect(core.getTagDetails({ tag_urn: tag.value.urn })).resolves.toMatchObject({
        tag: { urn: 'urn:sg:tag:release-1' },
        target_commit: { urn: 'urn:sg:commit:c1' },
      });
      await expect(core.getWorkspaceDetails({ workspace_urn: workspace.value.urn })).resolves.toMatchObject({
        workspace: { urn: 'urn:sg:workspace:team-alpha' },
        base_commit: { urn: 'urn:sg:commit:c1' },
      });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('stores and filters first-class temporal metadata on refs, tags, and workspaces', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-pointer-temporal-'));
    try {
      const graph = new InMemoryGraphStore();
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;

      const c0 = await core.createCommit({
        commit_id: 'c0',
        author: 'pablo',
        message: 'base state',
        transaction_time: '2026-03-01T00:00:00Z',
        valid_from: '2026-03-01T00:00:00Z',
        valid_to: '2026-04-01T00:00:00Z',
      });
      const c1 = await core.createCommit({
        commit_id: 'c1',
        author: 'pablo',
        message: 'next state',
        parent_commit_urns: [c0.value.urn],
        transaction_time: '2026-03-05T00:00:00Z',
        valid_from: '2026-03-05T00:00:00Z',
      });
      const main = await core.createRef({
        ref_name: 'main',
        commit_urn: c0.value.urn,
        author: 'pablo',
        transaction_time: '2026-03-02T00:00:00Z',
        valid_from: '2026-03-02T00:00:00Z',
        valid_to: '2026-03-04T00:00:00Z',
      });
      const longLived = await core.createRef({
        ref_name: 'long',
        commit_urn: c0.value.urn,
        author: 'pablo',
        transaction_time: '2026-03-01T00:00:00Z',
        valid_from: '2026-03-01T00:00:00Z',
      });
      const release = await core.createTag({
        tag_name: 'release-1',
        commit_urn: c1.value.urn,
        author: 'pablo',
        transaction_time: '2026-03-06T00:00:00Z',
        valid_from: '2026-03-06T00:00:00Z',
        valid_to: '2026-03-08T00:00:00Z',
      });
      const workspace = await core.createDraftWorkspaceFromRef({
        workspace_id: 'team-alpha',
        ref_name: 'main',
        owner: 'alpha',
        transaction_time: '2026-03-02T00:00:00Z',
        valid_from: '2026-03-02T00:00:00Z',
        valid_to: '2026-03-04T00:00:00Z',
      });
      const hiddenTargetTag = await core.createTag({
        tag_name: 'future-target',
        commit_urn: c1.value.urn,
        author: 'pablo',
        transaction_time: '2026-03-01T00:00:00Z',
        valid_from: '2026-03-01T00:00:00Z',
        valid_to: '2026-03-04T00:00:00Z',
      });
      const hiddenBaseWorkspace = await core.createWorkspace({
        workspace_id: 'future-base',
        base_commit_urn: c1.value.urn,
        owner: 'alpha',
        transaction_time: '2026-03-01T00:00:00Z',
        valid_from: '2026-03-01T00:00:00Z',
        valid_to: '2026-03-04T00:00:00Z',
      });

      expect(main.value.properties).toMatchObject({
        ref_name: 'main',
        transaction_time: '2026-03-02T00:00:00Z',
        valid_from: '2026-03-02T00:00:00Z',
        valid_to: '2026-03-04T00:00:00Z',
      });
      expect(release.value.properties).toMatchObject({
        tag_name: 'release-1',
        transaction_time: '2026-03-06T00:00:00Z',
        valid_from: '2026-03-06T00:00:00Z',
        valid_to: '2026-03-08T00:00:00Z',
      });
      expect(workspace.value.properties).toMatchObject({
        workspace_id: 'team-alpha',
        transaction_time: '2026-03-02T00:00:00Z',
        valid_from: '2026-03-02T00:00:00Z',
        valid_to: '2026-03-04T00:00:00Z',
      });

      const refsAt = async (query: Record<string, string>) =>
        (await core.listRefs(query)).refs.map((entry) => entry.urn);
      await expect(
        refsAt({
          valid_at: '2026-03-03T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([longLived.value.urn, main.value.urn]);
      await expect(
        refsAt({
          valid_at: '2026-03-02T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([longLived.value.urn, main.value.urn]);
      await expect(
        refsAt({
          valid_at: '2026-04-05T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([]);
      await expect(
        refsAt({
          valid_at: '2026-03-01T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([longLived.value.urn]);
      await expect(
        refsAt({
          valid_at: '2026-03-04T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([longLived.value.urn]);
      await expect(
        refsAt({
          valid_at: '2026-03-03T00:00:00Z',
          transaction_as_of: '2026-03-01T00:00:00Z',
        }),
      ).resolves.toEqual([longLived.value.urn]);
      await expect(
        refsAt({
          commit_urn: c0.value.urn,
          valid_at: '2026-03-03T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([longLived.value.urn, main.value.urn]);
      await expect(
        refsAt({
          commit_urn: c0.value.urn,
          valid_at: '2026-03-01T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([longLived.value.urn]);

      const tagsAt = async (query: Record<string, string>) =>
        (await core.listTags(query)).tags.map((entry) => entry.urn);
      await expect(
        tagsAt({
          valid_at: '2026-03-07T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([release.value.urn]);
      await expect(
        tagsAt({
          valid_at: '2026-03-03T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([]);
      await expect(
        tagsAt({
          valid_at: '2026-03-05T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([]);
      await expect(
        tagsAt({
          valid_at: '2026-03-07T00:00:00Z',
          transaction_as_of: '2026-03-05T00:00:00Z',
        }),
      ).resolves.toEqual([]);

      const workspacesAt = async (query: Record<string, string>) =>
        (await core.listWorkspaces(query)).workspaces.map((entry) => entry.urn);
      await expect(
        workspacesAt({
          valid_at: '2026-03-03T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([workspace.value.urn]);
      await expect(
        workspacesAt({
          valid_at: '2026-03-04T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toEqual([]);
      await expect(
        workspacesAt({
          valid_at: '2026-03-03T00:00:00Z',
          transaction_as_of: '2026-03-01T00:00:00Z',
        }),
      ).resolves.toEqual([]);

      await expect(
        core.getRefDetails({
          ref_urn: main.value.urn,
          valid_at: '2026-03-03T00:00:00Z',
        }),
      ).resolves.toMatchObject({ ref: { urn: main.value.urn } });
      await expect(
        core.getRefDetails({
          ref_urn: main.value.urn,
          valid_at: '2026-03-04T00:00:00Z',
        }),
      ).resolves.toBeNull();
      await expect(
        core.getTagDetails({
          tag_urn: release.value.urn,
          valid_at: '2026-03-05T00:00:00Z',
        }),
      ).resolves.toBeNull();
      await expect(
        core.getWorkspaceDetails({
          workspace_urn: workspace.value.urn,
          transaction_as_of: '2026-03-01T00:00:00Z',
        }),
      ).resolves.toBeNull();
      await expect(
        core.getRefDetails({
          ref_urn: longLived.value.urn,
          valid_at: '2026-04-05T00:00:00Z',
        }),
      ).resolves.toBeNull();
      await expect(
        core.getTagDetails({
          tag_urn: hiddenTargetTag.value.urn,
          valid_at: '2026-03-03T00:00:00Z',
        }),
      ).resolves.toBeNull();
      await expect(
        core.getWorkspaceDetails({
          workspace_urn: hiddenBaseWorkspace.value.urn,
          valid_at: '2026-03-03T00:00:00Z',
        }),
      ).resolves.toBeNull();
      await expect(
        core.getCommitDetails({
          commit_urn: c0.value.urn,
          valid_at: '2026-03-03T00:00:00Z',
        }),
      ).resolves.toMatchObject({
        refs: [{ urn: longLived.value.urn }, { urn: main.value.urn }],
        tags: [],
        workspaces: [{ urn: workspace.value.urn }],
      });
      await expect(
        core.getCommitDetails({
          commit_urn: c0.value.urn,
          valid_at: '2026-03-04T00:00:00Z',
        }),
      ).resolves.toMatchObject({
        refs: [{ urn: longLived.value.urn }],
        workspaces: [],
      });

      const root = await core.createRetentionRoot({
        root_id: 'root-1',
        root_kind: 'release',
        commit_urns: [c0.value.urn],
      });
      await expect(
        core.analyzeRetentionRoot({
          retention_root_urn: root.value.urn,
          valid_at: '2026-03-03T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toMatchObject({
        refs: [{ urn: longLived.value.urn }, { urn: main.value.urn }],
        workspaces: [{ urn: workspace.value.urn }],
      });
      await expect(
        core.analyzeRetentionRoot({
          retention_root_urn: root.value.urn,
          valid_at: '2026-03-04T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toMatchObject({
        refs: [{ urn: longLived.value.urn }],
        workspaces: [],
      });
      const earlyPlan = await core.previewGcPlan({
        retention_root_urn: root.value.urn,
        valid_at: '2026-03-03T00:00:00Z',
        transaction_as_of: '2026-03-10T00:00:00Z',
      });
      await expect(earlyPlan).not.toBeNull();
      expect(
        earlyPlan!.blockers
          .filter((blocker) => blocker.blocker_kind === 'REF')
          .map((blocker) => blocker.blocker.urn),
      ).toEqual([longLived.value.urn, main.value.urn]);
      expect(
        earlyPlan!.blockers.some(
          (blocker) =>
            blocker.blocker_kind === 'WORKSPACE' &&
            blocker.blocker.urn === workspace.value.urn,
        ),
      ).toBe(true);
      const latePlan = await core.previewGcPlan({
        retention_root_urn: root.value.urn,
        valid_at: '2026-03-04T00:00:00Z',
        transaction_as_of: '2026-03-10T00:00:00Z',
      });
      expect(latePlan).not.toBeNull();
      expect(
        latePlan!.blockers
          .filter((blocker) => blocker.blocker_kind === 'REF')
          .map((blocker) => blocker.blocker.urn),
      ).toEqual([longLived.value.urn]);
      expect(
        latePlan!.blockers.filter((blocker) => blocker.blocker_kind === 'WORKSPACE'),
      ).toEqual([]);

      await expect(
        core.createTag({
          tag_name: 'release-1',
          commit_urn: c1.value.urn,
          author: 'pablo',
          transaction_time: '2026-03-06T00:00:00Z',
          valid_from: '2026-03-06T00:00:00Z',
          valid_to: '2026-03-08T00:00:00Z',
        }),
      ).resolves.toMatchObject({ created: false });
      await expect(
        core.createWorkspace({
          workspace_id: 'team-alpha',
          base_commit_urn: c0.value.urn,
          owner: 'alpha',
          transaction_time: '2026-03-02T00:00:00Z',
          valid_from: '2026-03-02T00:00:00Z',
          valid_to: '2026-03-04T00:00:00Z',
        }),
      ).resolves.toMatchObject({ created: false });
      await expect(
        core.createTag({
          tag_name: 'release-1',
          commit_urn: c1.value.urn,
          author: 'pablo',
          valid_from: '2026-03-07T00:00:00Z',
        }),
      ).rejects.toMatchObject({ code: 'TAG_CREATE_CONFLICT' });

      await expect(
        core.createRef({
          ref_name: 'bad-ref',
          commit_urn: c0.value.urn,
          author: 'pablo',
          transaction_time: 'not-a-date',
        }),
      ).rejects.toMatchObject({ code: 'TIME_AWARE_TEMPORAL_INVALID' });
      await expect(
        core.createTag({
          tag_name: 'bad-tag',
          commit_urn: c1.value.urn,
          author: 'pablo',
          valid_from: '2026-03-04T00:00:00Z',
          valid_to: '2026-03-04T00:00:00Z',
        }),
      ).rejects.toMatchObject({ code: 'TIME_AWARE_TEMPORAL_INVALID' });
      await expect(
        core.createWorkspace({
          workspace_id: 'bad-workspace',
          base_commit_urn: c0.value.urn,
          owner: 'alpha',
          valid_to: '',
        }),
      ).rejects.toMatchObject({ code: 'TIME_AWARE_TEMPORAL_INVALID' });
      await expect(
        core.createDraftWorkspaceFromRef({
          workspace_id: 'bad-draft',
          ref_name: 'main',
          owner: 'alpha',
          valid_from: '2026-03-05T00:00:00Z',
          valid_to: '2026-03-04T00:00:00Z',
        }),
      ).rejects.toMatchObject({ code: 'TIME_AWARE_TEMPORAL_INVALID' });
      await expect(
        core.createTag({
          tag_name: 'overlong-tag',
          commit_urn: c1.value.urn,
          author: 'pablo',
          valid_from: '2026-03-01T00:00:00Z'.padEnd(101, ' '),
        }),
      ).rejects.toMatchObject({ code: 'TIME_AWARE_TEMPORAL_INVALID' });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('creates retention roots and explains retained lineage', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-storage-'));
    try {
      const graph = new InMemoryGraphStore();
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;

      const manifestParent = await core.createArtifactManifest({
        manifest_id: 'manifest-1',
        author: 'pablo',
        artifact_blobs: [
          {
            content: 'hello',
            encoding: 'utf8',
            original_path: 'skills/example.md',
          },
        ],
      });
      expect(manifestParent.created).toBe(true);
      const manifestCommit = await core.createArtifactManifest({
        manifest_id: 'manifest-2',
        author: 'pablo',
        artifact_blobs: [
          {
            content: 'world',
            encoding: 'utf8',
            original_path: 'skills/example-2.md',
          },
        ],
      });
      expect(manifestCommit.created).toBe(true);
      const manifestOrphan = await core.createArtifactManifest({
        manifest_id: 'manifest-3',
        author: 'pablo',
        artifact_blobs: [
          {
            content: 'orphan',
            encoding: 'utf8',
            original_path: 'skills/orphan.md',
          },
        ],
      });
      expect(manifestOrphan.created).toBe(true);

      const parent = await core.createCommit({
        commit_id: 'c1',
        author: 'pablo',
        message: 'root parent',
        manifest_urns: [manifestParent.value.urn],
        transaction_time: '2026-03-01T00:00:00Z',
        valid_from: '2026-03-01T00:00:00Z',
      });
      const commit = await core.createCommit({
        commit_id: 'c2',
        author: 'pablo',
        message: 'state for retention',
        parent_commit_urns: [parent.value.urn],
        manifest_urns: [manifestCommit.value.urn],
        transaction_time: '2026-03-12T00:00:00Z',
        valid_from: '2026-03-12T00:00:00Z',
      });
      await core.createRef({
        ref_name: 'main',
        commit_urn: commit.value.urn,
        author: 'pablo',
      });
      await core.createTag({
        tag_name: 'release-2',
        commit_urn: parent.value.urn,
        author: 'pablo',
      });
      await core.createWorkspace({
        workspace_id: 'ops',
        base_commit_urn: commit.value.urn,
        owner: 'ops',
      });

      const root = await core.createRetentionRoot({
        root_id: 'root-1',
        root_kind: 'main',
        commit_urns: [commit.value.urn],
      });
      expect(root.created).toBe(true);
      await core.createRetentionRoot({
        root_id: 'root-2',
        root_kind: 'secondary',
        commit_urns: [parent.value.urn],
      });

      const gc = await core.createGcJob({
        job_id: 'gc-1',
        author: 'pablo',
        retention_root_urns: [root.value.urn],
        grace_period_days: 7,
      });
      expect(gc.created).toBe(true);

      await expect(core.listArtifactManifests()).resolves.toMatchObject({
        manifests: [
          { urn: 'urn:sg:artifact-manifest:manifest-1' },
          { urn: 'urn:sg:artifact-manifest:manifest-2' },
          { urn: 'urn:sg:artifact-manifest:manifest-3' },
        ],
      });
      await expect(core.listRetentionRoots()).resolves.toMatchObject({
        retention_roots: [{ urn: 'urn:sg:retention-root:root-1' }, { urn: 'urn:sg:retention-root:root-2' }],
      });
      await expect(core.listGcJobs()).resolves.toMatchObject({
        gc_jobs: [{ urn: 'urn:sg:gc-job:gc-1' }],
      });
      await expect(
        core.getArtifactManifestDetails({ manifest_urn: manifestCommit.value.urn }),
      ).resolves.toMatchObject({
        manifest: { urn: 'urn:sg:artifact-manifest:manifest-2' },
        blobs: [
          {
            urn: 'urn:sg:artifact-blob:sha256:486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7',
          },
        ],
        included_by_commits: [{ urn: 'urn:sg:commit:c2' }],
      });
      await expect(
        core.getArtifactManifestDetails({ manifest_urn: manifestOrphan.value.urn }),
      ).resolves.toMatchObject({
        manifest: { urn: 'urn:sg:artifact-manifest:manifest-3' },
        blobs: [
          {
            urn: 'urn:sg:artifact-blob:sha256:88f6811ab5d8fc6d3177f9b7609ae0fcebfda187e5046b62d38bb539e88b74d7',
          },
        ],
        included_by_commits: [],
      });
      await expect(
        core.getArtifactManifestDetails({ manifest_urn: 'urn:sg:artifact-manifest:missing' }),
      ).resolves.toBeNull();
      await graph.upsertNode({
        urn: 'urn:sg:artifact-manifest:wrong-type',
        entity_type: 'GC_JOB',
        properties: {},
      });
      await graph.upsertNode({
        urn: 'urn:sg:gc-job:wrong-type',
        entity_type: 'TAG',
        properties: {},
      });
      await expect(
        core.getArtifactManifestDetails({ manifest_urn: 'urn:sg:artifact-manifest:wrong-type' }),
      ).resolves.toBeNull();
      await expect(
        core.getGcJobDetails({ gc_job_urn: 'urn:sg:gc-job:wrong-type' }),
      ).resolves.toBeNull();
      await expect(core.getGcJobDetails({ gc_job_urn: gc.value.urn })).resolves.toMatchObject({
        gc_job: { urn: 'urn:sg:gc-job:gc-1' },
        retention_roots: [{ urn: 'urn:sg:retention-root:root-1' }],
      });
      await expect(
        core.getGcJobDetails({ gc_job_urn: 'urn:sg:gc-job:missing' }),
      ).resolves.toBeNull();
      await expect(core.analyzeRetentionRoot({ retention_root_urn: root.value.urn })).resolves.toMatchObject({
        retention_root: { urn: 'urn:sg:retention-root:root-1' },
        direct_commits: [{ urn: 'urn:sg:commit:c2' }],
        reachable_commits: [{ urn: 'urn:sg:commit:c1' }, { urn: 'urn:sg:commit:c2' }],
        reachable_manifests: [
          { urn: 'urn:sg:artifact-manifest:manifest-1' },
          { urn: 'urn:sg:artifact-manifest:manifest-2' },
        ],
        direct_blobs: [],
        reachable_blobs: [
          { urn: 'urn:sg:artifact-blob:sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824' },
          { urn: 'urn:sg:artifact-blob:sha256:486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7' },
        ],
        refs: [{ urn: 'urn:sg:ref:main' }],
        tags: [{ urn: 'urn:sg:tag:release-2' }],
        workspaces: [{ urn: 'urn:sg:workspace:ops' }],
      });
      await expect(
        core.analyzeRetentionRoot({
          retention_root_urn: root.value.urn,
          valid_at: '2026-03-10T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toMatchObject({
        retention_root: { urn: 'urn:sg:retention-root:root-1' },
        direct_commits: [],
        reachable_commits: [],
        reachable_manifests: [],
        direct_blobs: [],
        reachable_blobs: [],
        refs: [],
        workspaces: [],
      });
      await expect(core.previewGcPlan({ retention_root_urn: root.value.urn })).resolves.toMatchObject({
        retention_root: { urn: 'urn:sg:retention-root:root-1' },
        protected_commits: [
          {
            object: { urn: 'urn:sg:commit:c1' },
            reasons: [{ code: 'ANCESTOR_OF_RETAINED_COMMIT' }],
          },
          {
            object: { urn: 'urn:sg:commit:c2' },
            reasons: [{ code: 'DIRECT_RETENTION_ROOT_COMMIT' }],
          },
        ],
        protected_manifests: [
          {
            object: { urn: 'urn:sg:artifact-manifest:manifest-1' },
            reasons: [{ code: 'INCLUDED_BY_PROTECTED_COMMIT' }],
          },
          {
            object: { urn: 'urn:sg:artifact-manifest:manifest-2' },
            reasons: [{ code: 'INCLUDED_BY_PROTECTED_COMMIT' }],
          },
        ],
        protected_blobs: [
          {
            object: { urn: 'urn:sg:artifact-blob:sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824' },
          },
          {
            object: { urn: 'urn:sg:artifact-blob:sha256:486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7' },
          },
        ],
        candidate_manifests: [
          {
            object: { urn: 'urn:sg:artifact-manifest:manifest-3' },
            reasons: [{ code: 'UNPROTECTED_MANIFEST' }],
          },
        ],
        candidate_blobs: [
          {
            object: { urn: 'urn:sg:artifact-blob:sha256:88f6811ab5d8fc6d3177f9b7609ae0fcebfda187e5046b62d38bb539e88b74d7' },
            reasons: [{ code: 'UNPROTECTED_BLOB' }],
          },
        ],
        blockers: [
          { blocker_kind: 'REF', blocker: { urn: 'urn:sg:ref:main' } },
          { blocker_kind: 'RETENTION_ROOT', blocker: { urn: 'urn:sg:retention-root:root-2' } },
          { blocker_kind: 'TAG', blocker: { urn: 'urn:sg:tag:release-2' } },
          { blocker_kind: 'WORKSPACE', blocker: { urn: 'urn:sg:workspace:ops' } },
        ],
      });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
