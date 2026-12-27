import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { buildTimeAwareCore } from '../../../../service/registry/application/time-aware/build-time-aware-core.js';
import { FsCasArtifactStore } from '../../../../service/registry/domain/signet/db/graph/freeform/registry/artifact-store.js';
import { InMemoryGraphStore } from '../../../../service/registry/domain/signet/db/graph/freeform/registry/graph-store.js';
import { JsonFileGraphStore } from '../../../../service/registry/domain/signet/db/graph/freeform/registry/json-file-graph-store.js';
import {
  gcJobExecutionUrn,
  gcJobUrn,
  pointerHistoryUrn,
  refUrn,
  workspaceUrn,
} from '../../../../service/registry/domain/signet/db/graph/freeform/registry/urn.js';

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

  it('moves ref pointers with optimistic versions and append-only history', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-ref-history-'));
    try {
      const graph = new InMemoryGraphStore();
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;
      const c0 = await core.createCommit({
        commit_id: 'c0',
        author: 'alice',
        message: 'base',
      });
      const c1 = await core.createCommit({
        commit_id: 'c1',
        author: 'alice',
        message: 'next',
        parent_commit_urns: [c0.value.urn],
      });
      const c2 = await core.createCommit({
        commit_id: 'c2',
        author: 'alice',
        message: 'later',
        parent_commit_urns: [c1.value.urn],
      });

      const created = await core.createRef({
        ref_name: 'main',
        commit_urn: c0.value.urn,
        author: 'alice',
        transaction_time: '2026-03-01T00:00:00Z',
        valid_from: '2026-03-01T00:00:00Z',
      });
      expect(created.created).toBe(true);
      expect(created.value.properties).toMatchObject({ pointer_version: 1 });
      await expect(core.getRefHistory({ ref_urn: created.value.urn })).resolves.toMatchObject({
        pointer_version: 1,
        history: [
          {
            properties: {
              pointer_kind: 'REF',
              pointer_name: 'main',
              pointer_version: 1,
              operation: 'create',
              previous_target_urn: null,
              target_commit_urn: c0.value.urn,
            },
          },
        ],
      });

      const moved = await core.moveRef({
        ref_name: 'main',
        commit_urn: c1.value.urn,
        author: 'bob',
        expected_version: 1,
        transaction_time: '2026-03-05T00:00:00Z',
        valid_from: '2026-03-05T00:00:00Z',
      });
      expect(moved.moved).toBe(true);
      expect(moved.pointer_version).toBe(2);
      expect(moved.history_entry.properties).toMatchObject({
        pointer_version: 2,
        operation: 'move',
        previous_target_urn: c0.value.urn,
        target_commit_urn: c1.value.urn,
        author: 'bob',
        transaction_time: '2026-03-05T00:00:00Z',
        valid_from: '2026-03-05T00:00:00Z',
      });
      expect(moved.value.properties).toMatchObject({
        pointer_version: 2,
        author: 'bob',
        valid_from: '2026-03-05T00:00:00Z',
      });
      await expect(core.getRefDetails({ ref_urn: created.value.urn })).resolves.toMatchObject({
        target_commit: { urn: c1.value.urn },
      });
      await expect(core.listRefs({ commit_urn: c0.value.urn })).resolves.toEqual({ refs: [] });
      await expect(core.listRefs({ commit_urn: c1.value.urn })).resolves.toMatchObject({
        refs: [{ urn: created.value.urn }],
      });

      const history = await core.getRefHistory({ ref_urn: created.value.urn });
      expect(history?.history.map((entry) => entry.properties['pointer_version'])).toEqual([1, 2]);
      expect(history?.history.map((entry) => entry.properties['target_commit_urn'])).toEqual([
        c0.value.urn,
        c1.value.urn,
      ]);
      await expect(
        core.getRefHistory({
          ref_urn: created.value.urn,
          valid_at: '2026-03-03T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toMatchObject({
        pointer_version: 2,
        history: [{ properties: { pointer_version: 1, target_commit_urn: c0.value.urn } }],
      });

      const replay = await core.moveRef({
        ref_name: 'main',
        commit_urn: c1.value.urn,
        author: 'bob',
        expected_version: 1,
        transaction_time: '2026-03-05T00:00:00Z',
        valid_from: '2026-03-05T00:00:00Z',
      });
      expect(replay.moved).toBe(false);
      expect(replay.pointer_version).toBe(2);
      expect(replay.history_entry.urn).toBe(moved.history_entry.urn);

      await expect(
        core.moveRef({
          ref_name: 'main',
          commit_urn: c2.value.urn,
          author: 'carol',
          expected_version: 1,
        }),
      ).rejects.toMatchObject({ code: 'REF_MOVE_CONFLICT' });

      const movedAgain = await core.moveRef({
        ref_name: 'main',
        commit_urn: c2.value.urn,
        author: 'carol',
        expected_version: 2,
        transaction_time: '2026-03-08T00:00:00Z',
        valid_from: '2026-03-08T00:00:00Z',
      });
      expect(movedAgain.moved).toBe(true);
      expect(movedAgain.pointer_version).toBe(3);
      await expect(core.getRefHistory({ ref_urn: created.value.urn })).resolves.toMatchObject({
        pointer_version: 3,
        history: [
          { properties: { pointer_version: 1 } },
          { properties: { pointer_version: 2, target_commit_urn: c1.value.urn } },
          { properties: { pointer_version: 3, target_commit_urn: c2.value.urn } },
        ],
      });

      // Legacy ref nodes predating pointer_version/history are treated as v1;
      // the first move records a baseline v1 snapshot plus the v2 move.
      const legacyUrn = refUrn('legacy');
      await graph.upsertNode({
        urn: legacyUrn,
        entity_type: 'REF',
        properties: { ref_name: 'legacy', author: 'alice', updated_at: '2026-02-01T00:00:00Z' },
      });
      await graph.upsertEdge({
        from_urn: legacyUrn,
        to_urn: c0.value.urn,
        predicate: 'sg:pointsToCommit',
        properties: {},
      });
      await expect(core.getRefHistory({ ref_urn: legacyUrn })).resolves.toMatchObject({
        pointer_version: 1,
        history: [],
      });
      const legacyMove = await core.moveRef({
        ref_name: 'legacy',
        commit_urn: c1.value.urn,
        author: 'bob',
        expected_version: 1,
      });
      expect(legacyMove.moved).toBe(true);
      expect(legacyMove.pointer_version).toBe(2);
      await expect(core.getRefHistory({ ref_urn: legacyUrn })).resolves.toMatchObject({
        pointer_version: 2,
        history: [
          {
            properties: {
              pointer_version: 1,
              operation: 'baseline',
              target_commit_urn: c0.value.urn,
              recorded_at: '2026-02-01T00:00:00Z',
            },
          },
          { properties: { pointer_version: 2, operation: 'move', target_commit_urn: c1.value.urn } },
        ],
      });

      await expect(
        core.moveRef({
          ref_name: 'missing',
          commit_urn: c1.value.urn,
          author: 'bob',
          expected_version: 1,
        }),
      ).rejects.toMatchObject({ code: 'REF_NOT_FOUND' });
      await expect(
        core.moveRef({
          ref_name: 'main',
          commit_urn: 'urn:sg:commit:missing',
          author: 'bob',
          expected_version: 3,
        }),
      ).rejects.toMatchObject({ code: 'REF_TARGET_COMMIT_NOT_FOUND' });
      await expect(
        core.moveRef({
          ref_name: 'main',
          commit_urn: c0.value.urn,
          author: 'bob',
          expected_version: 3,
          valid_from: 'not-a-date',
        }),
      ).rejects.toMatchObject({ code: 'TIME_AWARE_TEMPORAL_INVALID' });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('repairs unlinked legacy baselines and rejects corrupted baseline snapshots', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-ref-baseline-'));
    try {
      const graph = new InMemoryGraphStore();
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;
      const c0 = await core.createCommit({ commit_id: 'c0', author: 'alice', message: 'base' });
      const c1 = await core.createCommit({
        commit_id: 'c1',
        author: 'alice',
        message: 'next',
        parent_commit_urns: [c0.value.urn],
      });

      const legacyUrn = refUrn('legacy-unlinked');
      const baselineUrn = pointerHistoryUrn('ref', 'legacy-unlinked', 1);
      await graph.upsertNode({
        urn: legacyUrn,
        entity_type: 'REF',
        properties: {
          ref_name: 'legacy-unlinked',
          author: 'alice',
          updated_at: '2026-02-01T00:00:00Z',
        },
      });
      await graph.upsertEdge({
        from_urn: legacyUrn,
        to_urn: c0.value.urn,
        predicate: 'sg:pointsToCommit',
        properties: {},
      });
      // Simulate a crash after snapshot allocation but before edge linking.
      await graph.upsertNode({
        urn: baselineUrn,
        entity_type: 'POINTER_HISTORY',
        properties: {
          pointer_kind: 'REF',
          pointer_urn: legacyUrn,
          pointer_name: 'legacy-unlinked',
          pointer_version: 1,
          operation: 'baseline',
          previous_target_urn: null,
          target_commit_urn: c0.value.urn,
          author: 'alice',
          recorded_at: '2026-02-01T00:00:00Z',
        },
      });
      await expect(graph.listEdgesFrom(legacyUrn, 'sg:hasPointerHistory')).resolves.toEqual([]);

      const moved = await core.moveRef({
        ref_name: 'legacy-unlinked',
        commit_urn: c1.value.urn,
        author: 'bob',
        expected_version: 1,
      });
      expect(moved.moved).toBe(true);
      const history = await core.getRefHistory({ ref_urn: legacyUrn });
      expect(history?.history.map((entry) => entry.properties['pointer_version'])).toEqual([1, 2]);
      expect(history?.history[0]?.properties).toMatchObject({
        operation: 'baseline',
        target_commit_urn: c0.value.urn,
      });
      expect(
        (await graph.listEdgesFrom(legacyUrn, 'sg:hasPointerHistory')).map((edge) => edge.to_urn),
      ).toEqual(
        expect.arrayContaining([baselineUrn, pointerHistoryUrn('ref', 'legacy-unlinked', 2)]),
      );

      const corruptedUrn = refUrn('legacy-corrupt');
      const corruptedBaselineUrn = pointerHistoryUrn('ref', 'legacy-corrupt', 1);
      await graph.upsertNode({
        urn: corruptedUrn,
        entity_type: 'REF',
        properties: {
          ref_name: 'legacy-corrupt',
          author: 'alice',
          updated_at: '2026-02-02T00:00:00Z',
        },
      });
      await graph.upsertEdge({
        from_urn: corruptedUrn,
        to_urn: c0.value.urn,
        predicate: 'sg:pointsToCommit',
        properties: {},
      });
      await graph.upsertNode({
        urn: corruptedBaselineUrn,
        entity_type: 'POINTER_HISTORY',
        properties: {
          pointer_kind: 'REF',
          pointer_urn: corruptedUrn,
          pointer_name: 'legacy-corrupt',
          pointer_version: 1,
          operation: 'baseline',
          previous_target_urn: null,
          target_commit_urn: c1.value.urn,
          author: 'alice',
          recorded_at: '2026-02-02T00:00:00Z',
        },
      });
      await expect(
        core.moveRef({
          ref_name: 'legacy-corrupt',
          commit_urn: c1.value.urn,
          author: 'bob',
          expected_version: 1,
        }),
      ).rejects.toMatchObject({ code: 'REF_MOVE_CONFLICT' });
      await expect(core.getRefDetails({ ref_urn: corruptedUrn })).resolves.toMatchObject({
        ref: { properties: { ref_name: 'legacy-corrupt' } },
        target_commit: { urn: c0.value.urn },
      });
      await expect(
        core.getRefHistory({ ref_urn: corruptedUrn }),
      ).resolves.toMatchObject({ pointer_version: 1 });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('serializes concurrent identical and conflicting ref moves', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-ref-concurrent-'));
    try {
      const graph = new InMemoryGraphStore();
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;
      const c0 = await core.createCommit({ commit_id: 'c0', author: 'alice', message: 'base' });
      const c1 = await core.createCommit({
        commit_id: 'c1',
        author: 'alice',
        message: 'next',
        parent_commit_urns: [c0.value.urn],
      });
      const c2 = await core.createCommit({
        commit_id: 'c2',
        author: 'alice',
        message: 'later',
        parent_commit_urns: [c1.value.urn],
      });
      await core.createRef({ ref_name: 'main', commit_urn: c0.value.urn, author: 'alice' });

      const payload = {
        ref_name: 'main',
        commit_urn: c1.value.urn,
        author: 'bob',
        expected_version: 1,
        transaction_time: '2026-03-05T00:00:00Z',
        valid_from: '2026-03-05T00:00:00Z',
      };
      const identical = await Promise.all([
        core.moveRef(payload),
        core.moveRef(payload),
      ]);
      expect(identical.map((result) => result.moved).sort()).toEqual([false, true]);
      expect(identical.every((result) => result.pointer_version === 2)).toBe(true);
      await expect(core.getRefDetails({ ref_urn: refUrn('main') })).resolves.toMatchObject({
        ref: { properties: { pointer_version: 2 } },
        target_commit: { urn: c1.value.urn },
      });
      await expect(core.getRefHistory({ ref_urn: refUrn('main') })).resolves.toMatchObject({
        pointer_version: 2,
        history: [
          { properties: { pointer_version: 1, target_commit_urn: c0.value.urn } },
          { properties: { pointer_version: 2, target_commit_urn: c1.value.urn } },
        ],
      });

      await expect(
        core.moveRef({
          ref_name: 'main',
          commit_urn: c0.value.urn,
          author: 'carol',
          expected_version: 2,
        }),
      ).resolves.toMatchObject({ moved: true, pointer_version: 3 });

      const conflicting = await Promise.allSettled([
        core.moveRef({
          ref_name: 'main',
          commit_urn: c1.value.urn,
          author: 'dave',
          expected_version: 3,
        }),
        core.moveRef({
          ref_name: 'main',
          commit_urn: c2.value.urn,
          author: 'erin',
          expected_version: 3,
        }),
      ]);
      const fulfilled = conflicting.filter(
        (result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof core.moveRef>>> =>
          result.status === 'fulfilled',
      );
      const rejected = conflicting.filter(
        (result): result is PromiseRejectedResult => result.status === 'rejected',
      );
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toMatchObject({ code: 'REF_MOVE_CONFLICT' });
      const winnerTarget = fulfilled[0]!.value.history_entry.properties['target_commit_urn'];
      await expect(core.getRefDetails({ ref_urn: refUrn('main') })).resolves.toMatchObject({
        ref: { properties: { pointer_version: 4 } },
        target_commit: { urn: winnerTarget },
      });
      const finalHistory = await core.getRefHistory({ ref_urn: refUrn('main') });
      expect(finalHistory?.history.map((entry) => entry.properties['pointer_version'])).toEqual([
        1, 2, 3, 4,
      ]);
      expect(finalHistory?.history[3]?.properties['target_commit_urn']).toBe(winnerTarget);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('converges pointer edges when a newer move finishes before an earlier move reconciles', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-ref-races-'));
    try {
      const graph = new InMemoryGraphStore();
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;
      const c0 = await core.createCommit({ commit_id: 'c0', author: 'alice', message: 'base' });
      const c1 = await core.createCommit({
        commit_id: 'c1',
        author: 'alice',
        message: 'next',
        parent_commit_urns: [c0.value.urn],
      });
      const c2 = await core.createCommit({
        commit_id: 'c2',
        author: 'alice',
        message: 'later',
        parent_commit_urns: [c1.value.urn],
      });
      await core.createRef({ ref_name: 'main', commit_urn: c0.value.urn, author: 'alice' });

      const originalCas = graph.replaceNodeIfUnchanged.bind(graph);
      let releaseFirst!: () => void;
      const releasePromise = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      let signalPaused!: () => void;
      const paused = new Promise<void>((resolve) => {
        signalPaused = resolve;
      });
      let pausedOnce = false;
      graph.replaceNodeIfUnchanged = async (node, expected) => {
        const result = await originalCas(node, expected);
        if (!pausedOnce && node.properties['pointer_version'] === 2) {
          pausedOnce = true;
          signalPaused();
          await releasePromise;
        }
        return result;
      };

      const first = core.moveRef({
        ref_name: 'main',
        commit_urn: c1.value.urn,
        author: 'bob',
        expected_version: 1,
      });
      await paused;
      // First move's CAS applied (ref v2, history v2 target c1) but its edge
      // reconciliation has not run yet; old edge still points at c0.
      const second = await core.moveRef({
        ref_name: 'main',
        commit_urn: c2.value.urn,
        author: 'carol',
        expected_version: 2,
      });
      expect(second.moved).toBe(true);
      expect(second.pointer_version).toBe(3);
      expect(second.history_entry.properties['previous_target_urn']).toBe(c1.value.urn);

      releaseFirst();
      await expect(first).rejects.toMatchObject({ code: 'REF_MOVE_CONFLICT' });

      await expect(core.getRefDetails({ ref_urn: refUrn('main') })).resolves.toMatchObject({
        ref: { properties: { pointer_version: 3 } },
        target_commit: { urn: c2.value.urn },
      });
      await expect(core.listRefs({ commit_urn: c0.value.urn })).resolves.toEqual({ refs: [] });
      await expect(core.listRefs({ commit_urn: c1.value.urn })).resolves.toEqual({ refs: [] });
      await expect(core.listRefs({ commit_urn: c2.value.urn })).resolves.toMatchObject({
        refs: [{ urn: refUrn('main') }],
      });
      await expect(core.getRefHistory({ ref_urn: refUrn('main') })).resolves.toMatchObject({
        pointer_version: 3,
        history: [
          { properties: { pointer_version: 1, target_commit_urn: c0.value.urn } },
          { properties: { pointer_version: 2, target_commit_urn: c1.value.urn } },
          { properties: { pointer_version: 3, target_commit_urn: c2.value.urn } },
        ],
      });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('does not let a stale replay roll back a newer ref move', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-ref-replay-'));
    try {
      const graph = new InMemoryGraphStore();
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;
      const c0 = await core.createCommit({ commit_id: 'c0', author: 'alice', message: 'base' });
      const c1 = await core.createCommit({
        commit_id: 'c1',
        author: 'alice',
        message: 'next',
        parent_commit_urns: [c0.value.urn],
      });
      const c2 = await core.createCommit({
        commit_id: 'c2',
        author: 'alice',
        message: 'later',
        parent_commit_urns: [c1.value.urn],
      });
      await core.createRef({ ref_name: 'main', commit_urn: c0.value.urn, author: 'alice' });
      const v2Payload = {
        ref_name: 'main',
        commit_urn: c1.value.urn,
        author: 'bob',
        expected_version: 1,
        transaction_time: '2026-03-05T00:00:00Z',
        valid_from: '2026-03-05T00:00:00Z',
      };
      await core.moveRef(v2Payload);

      const mainUrn = refUrn('main');
      const originalGetNode = graph.getNode.bind(graph);
      let hookActive = false;
      let releaseReplay!: () => void;
      const releasePromise = new Promise<void>((resolve) => {
        releaseReplay = resolve;
      });
      let signalCaptured!: () => void;
      const captured = new Promise<void>((resolve) => {
        signalCaptured = resolve;
      });
      graph.getNode = async (urn) => {
        const node = await originalGetNode(urn);
        if (hookActive && urn === mainUrn) {
          hookActive = false;
          signalCaptured();
          await releasePromise;
          return node;
        }
        return node;
      };

      hookActive = true;
      const staleReplay = core.moveRef(v2Payload);
      await captured;
      const next = await core.moveRef({
        ref_name: 'main',
        commit_urn: c2.value.urn,
        author: 'carol',
        expected_version: 2,
      });
      expect(next.moved).toBe(true);
      expect(next.pointer_version).toBe(3);
      releaseReplay();
      await expect(staleReplay).rejects.toMatchObject({ code: 'REF_MOVE_CONFLICT' });

      const ref = await core.getRefDetails({ ref_urn: mainUrn });
      expect(ref).toMatchObject({
        ref: { properties: { pointer_version: 3 } },
        target_commit: { urn: c2.value.urn },
      });
      await expect(core.getRefHistory({ ref_urn: mainUrn })).resolves.toMatchObject({
        pointer_version: 3,
        history: [
          { properties: { target_commit_urn: c0.value.urn } },
          { properties: { target_commit_urn: c1.value.urn } },
          { properties: { target_commit_urn: c2.value.urn } },
        ],
      });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('moves refs with JsonFileGraphStore and persists edge replacement/history', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-ref-json-'));
    try {
      const stateFile = path.join(tmp, 'time-aware.json');
      const graph = new JsonFileGraphStore({ state_file: stateFile });
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;
      const c0 = await core.createCommit({ commit_id: 'c0', author: 'alice', message: 'base' });
      const c1 = await core.createCommit({
        commit_id: 'c1',
        author: 'alice',
        message: 'next',
        parent_commit_urns: [c0.value.urn],
      });
      await core.createRef({ ref_name: 'main', commit_urn: c0.value.urn, author: 'alice' });
      await core.moveRef({
        ref_name: 'main',
        commit_urn: c1.value.urn,
        author: 'bob',
        expected_version: 1,
      });

      const reopenedGraph = new JsonFileGraphStore({ state_file: stateFile });
      const reopened = buildTimeAwareCore({ graph: reopenedGraph, cas }).service;
      await expect(reopened.getRefDetails({ ref_urn: refUrn('main') })).resolves.toMatchObject({
        ref: { properties: { pointer_version: 2 } },
        target_commit: { urn: c1.value.urn },
      });
      await expect(reopened.getRefHistory({ ref_urn: refUrn('main') })).resolves.toMatchObject({
        pointer_version: 2,
        history: [
          { properties: { pointer_version: 1, target_commit_urn: c0.value.urn } },
          { properties: { pointer_version: 2, target_commit_urn: c1.value.urn } },
        ],
      });
      await expect(reopened.listRefs({ commit_urn: c0.value.urn })).resolves.toEqual({ refs: [] });
      await expect(reopened.listRefs({ commit_urn: c1.value.urn })).resolves.toMatchObject({
        refs: [{ urn: refUrn('main') }],
      });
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
  it('transitions workspace lifecycle with optimistic versions, history, and GC blocker exclusion', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-workspace-lifecycle-'));
    try {
      const graph = new InMemoryGraphStore();
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;
      const c0 = await core.createCommit({ commit_id: 'c0', author: 'alice', message: 'base' });
      const created = await core.createWorkspace({
        workspace_id: 'team-alpha',
        base_commit_urn: c0.value.urn,
        owner: 'alice',
        promotion_path: 'main>approved',
        transaction_time: '2026-03-01T00:00:00Z',
        valid_from: '2026-03-01T00:00:00Z',
      });
      expect(created.created).toBe(true);
      expect(created.value.properties).toMatchObject({
        status: 'active',
        pointer_version: 1,
        owner: 'alice',
        promotion_path: 'main>approved',
      });
      await expect(core.getWorkspaceHistory({ workspace_urn: created.value.urn })).resolves.toMatchObject({
        pointer_version: 1,
        history: [
          {
            urn: 'urn:sg:pointer-history:workspace:team-alpha:v1',
            properties: {
              pointer_kind: 'WORKSPACE',
              pointer_name: 'team-alpha',
              pointer_version: 1,
              operation: 'create',
              previous_target_urn: null,
              target_commit_urn: c0.value.urn,
              previous_status: null,
              status: 'active',
              promotion_path: 'main>approved',
              author: 'alice',
            },
          },
        ],
      });
      await expect(
        core.createWorkspace({
          workspace_id: 'team-alpha',
          base_commit_urn: c0.value.urn,
          owner: 'alice',
          promotion_path: 'main>approved',
          transaction_time: '2026-03-01T00:00:00Z',
          valid_from: '2026-03-01T00:00:00Z',
        }),
      ).resolves.toMatchObject({ created: false });

      const root = await core.createRetentionRoot({
        root_id: 'root-1',
        root_kind: 'release',
        commit_urns: [c0.value.urn],
      });
      const activePlan = await core.previewGcPlan({ retention_root_urn: root.value.urn });
      expect(
        activePlan?.blockers
          .filter((blocker) => blocker.blocker_kind === 'WORKSPACE')
          .map((blocker) => blocker.blocker.urn),
      ).toEqual([created.value.urn]);

      const promoted = await core.transitionWorkspace({
        workspace_id: 'team-alpha',
        status: 'promoted',
        author: 'bob',
        expected_version: 1,
        promotion_path: 'main>published',
        transaction_time: '2026-03-05T00:00:00Z',
        valid_from: '2026-03-05T00:00:00Z',
      });
      expect(promoted.changed).toBe(true);
      expect(promoted.pointer_version).toBe(2);
      expect(promoted.value.properties).toMatchObject({
        status: 'promoted',
        pointer_version: 2,
        promotion_path: 'main>published',
        transaction_time: '2026-03-05T00:00:00Z',
        valid_from: '2026-03-05T00:00:00Z',
      });
      expect(promoted.value.properties['valid_to']).toBeUndefined();
      expect(promoted.history_entry.properties).toMatchObject({
        pointer_kind: 'WORKSPACE',
        pointer_name: 'team-alpha',
        pointer_version: 2,
        operation: 'transition',
        previous_target_urn: c0.value.urn,
        target_commit_urn: c0.value.urn,
        previous_status: 'active',
        status: 'promoted',
        promotion_path: 'main>published',
        author: 'bob',
        transaction_time: '2026-03-05T00:00:00Z',
        valid_from: '2026-03-05T00:00:00Z',
      });
      await expect(core.getWorkspaceHistory({ workspace_urn: created.value.urn })).resolves.toMatchObject({
        pointer_version: 2,
        history: [
          { properties: { pointer_version: 1, status: 'active' } },
          { properties: { pointer_version: 2, status: 'promoted' } },
        ],
      });
      await expect(
        core.getWorkspaceHistory({
          workspace_urn: created.value.urn,
          valid_at: '2026-03-03T00:00:00Z',
          transaction_as_of: '2026-03-10T00:00:00Z',
        }),
      ).resolves.toMatchObject({
        pointer_version: 2,
        history: [{ properties: { pointer_version: 1, status: 'active' } }],
      });

      const replay = await core.transitionWorkspace({
        workspace_id: 'team-alpha',
        status: 'promoted',
        author: 'bob',
        expected_version: 1,
        promotion_path: 'main>published',
        transaction_time: '2026-03-05T00:00:00Z',
        valid_from: '2026-03-05T00:00:00Z',
      });
      expect(replay.changed).toBe(false);
      expect(replay.pointer_version).toBe(2);
      expect(replay.history_entry.urn).toBe(promoted.history_entry.urn);

      await expect(
        core.transitionWorkspace({
          workspace_id: 'team-alpha',
          status: 'abandoned',
          author: 'carol',
          expected_version: 2,
        }),
      ).rejects.toMatchObject({ code: 'WORKSPACE_LIFECYCLE_CONFLICT' });
      await expect(
        core.transitionWorkspace({
          workspace_id: 'team-alpha',
          status: 'promoted',
          author: 'bob',
          expected_version: 2,
        }),
      ).rejects.toMatchObject({ code: 'WORKSPACE_LIFECYCLE_CONFLICT' });
      await expect(
        core.transitionWorkspace({
          workspace_id: 'missing',
          status: 'abandoned',
          author: 'bob',
          expected_version: 1,
        }),
      ).rejects.toMatchObject({ code: 'WORKSPACE_NOT_FOUND' });
      await expect(
        core.transitionWorkspace({
          workspace_id: 'team-alpha',
          status: 'abandoned',
          author: 'bob',
          expected_version: 1,
          valid_from: 'not-a-date',
        }),
      ).rejects.toMatchObject({ code: 'TIME_AWARE_TEMPORAL_INVALID' });

      const closedPlan = await core.previewGcPlan({ retention_root_urn: root.value.urn });
      expect(
        closedPlan?.blockers.filter((blocker) => blocker.blocker_kind === 'WORKSPACE'),
      ).toEqual([]);
      await expect(core.listWorkspaces()).resolves.toMatchObject({
        workspaces: [
          {
            urn: created.value.urn,
            properties: { status: 'promoted', pointer_version: 2 },
          },
        ],
      });

      // Legacy workspaces without status/version capture a baseline on first transition.
      const legacyUrn = workspaceUrn('legacy-ws');
      await graph.upsertNode({
        urn: legacyUrn,
        entity_type: 'WORKSPACE',
        properties: {
          workspace_id: 'legacy-ws',
          owner: 'alice',
          updated_at: '2026-02-01T00:00:00Z',
        },
      });
      await graph.upsertEdge({
        from_urn: legacyUrn,
        to_urn: c0.value.urn,
        predicate: 'sg:basedOnCommit',
        properties: {},
      });
      await expect(core.getWorkspaceHistory({ workspace_urn: legacyUrn })).resolves.toMatchObject({
        pointer_version: 1,
        history: [],
      });
      const legacyAbandon = await core.transitionWorkspace({
        workspace_id: 'legacy-ws',
        status: 'abandoned',
        author: 'bob',
        expected_version: 1,
      });
      expect(legacyAbandon.changed).toBe(true);
      await expect(core.getWorkspaceHistory({ workspace_urn: legacyUrn })).resolves.toMatchObject({
        pointer_version: 2,
        history: [
          {
            urn: pointerHistoryUrn('workspace', 'legacy-ws', 1),
            properties: {
              operation: 'baseline',
              previous_status: null,
              status: 'active',
              target_commit_urn: c0.value.urn,
              author: 'alice',
            },
          },
          {
            urn: pointerHistoryUrn('workspace', 'legacy-ws', 2),
            properties: {
              operation: 'transition',
              previous_status: 'active',
              status: 'abandoned',
            },
          },
        ],
      });

      // Concurrent identical transitions converge on one applied transition.
      const race = await core.createWorkspace({
        workspace_id: 'race-ws',
        base_commit_urn: c0.value.urn,
        owner: 'alice',
      });
      const racePayload = {
        workspace_id: 'race-ws',
        status: 'promoted' as const,
        author: 'bob',
        expected_version: 1,
      };
      const raceResults = await Promise.all([
        core.transitionWorkspace(racePayload),
        core.transitionWorkspace(racePayload),
      ]);
      expect(raceResults.map((result) => result.changed).sort()).toEqual([false, true]);
      expect(race.value.properties['status']).toBe('active');
      const raceHistory = await core.getWorkspaceHistory({ workspace_urn: race.value.urn });
      expect(raceHistory?.history.map((entry) => entry.properties['pointer_version'])).toEqual([1, 2]);

      // Concurrent conflicting transitions leave one terminal winner and reject the loser.
      const conflictWs = await core.createWorkspace({
        workspace_id: 'conflict-ws',
        base_commit_urn: c0.value.urn,
        owner: 'alice',
      });
      const settled = await Promise.allSettled([
        core.transitionWorkspace({
          workspace_id: conflictWs.value.properties['workspace_id'] as string,
          status: 'promoted',
          author: 'bob',
          expected_version: 1,
        }),
        core.transitionWorkspace({
          workspace_id: conflictWs.value.properties['workspace_id'] as string,
          status: 'abandoned',
          author: 'carol',
          expected_version: 1,
        }),
      ]);
      const fulfilled = settled.filter((entry) => entry.status === 'fulfilled');
      const rejected = settled.filter((entry) => entry.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
        code: 'WORKSPACE_LIFECYCLE_CONFLICT',
      });
      const conflictHistory = await core.getWorkspaceHistory({
        workspace_urn: conflictWs.value.urn,
      });
      expect(conflictHistory?.history.map((entry) => entry.properties['pointer_version'])).toEqual([1, 2]);
      expect(conflictHistory?.workspace.properties['status']).toBe(
        (
          fulfilled[0] as PromiseFulfilledResult<{
            value: { properties: Record<string, unknown> };
          }>
        ).value.value.properties['status'],
      );
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('repairs workspace baselines, rejects corrupted history on replay, and fails safe for malformed GC statuses', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-workspace-baseline-'));
    try {
      const graph = new InMemoryGraphStore();
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;
      const c0 = await core.createCommit({ commit_id: 'c0', author: 'alice', message: 'base' });
      const root = await core.createRetentionRoot({
        root_id: 'root-1',
        root_kind: 'release',
        commit_urns: [c0.value.urn],
      });

      const legacyUrn = workspaceUrn('legacy-repair');
      const legacyBaselineUrn = pointerHistoryUrn('workspace', 'legacy-repair', 1);
      await graph.upsertNode({
        urn: legacyUrn,
        entity_type: 'WORKSPACE',
        properties: {
          workspace_id: 'legacy-repair',
          owner: 'alice',
          updated_at: '2026-02-01T00:00:00Z',
        },
      });
      await graph.upsertEdge({
        from_urn: legacyUrn,
        to_urn: c0.value.urn,
        predicate: 'sg:basedOnCommit',
        properties: {},
      });
      await graph.upsertNode({
        urn: legacyBaselineUrn,
        entity_type: 'POINTER_HISTORY',
        properties: {
          pointer_kind: 'WORKSPACE',
          pointer_urn: legacyUrn,
          pointer_name: 'legacy-repair',
          pointer_version: 1,
          operation: 'baseline',
          previous_target_urn: null,
          target_commit_urn: c0.value.urn,
          previous_status: null,
          status: 'active',
          promotion_path: null,
          author: 'alice',
          recorded_at: '2026-02-01T00:00:00Z',
        },
      });
      await expect(core.getWorkspaceHistory({ workspace_urn: legacyUrn })).resolves.toMatchObject({
        pointer_version: 1,
        history: [],
      });
      const legacyPayload = {
        workspace_id: 'legacy-repair',
        status: 'abandoned' as const,
        author: 'bob',
        expected_version: 1,
      };
      const repaired = await core.transitionWorkspace(legacyPayload);
      expect(repaired.changed).toBe(true);
      expect(repaired.pointer_version).toBe(2);
      await expect(core.getWorkspaceHistory({ workspace_urn: legacyUrn })).resolves.toMatchObject({
        history: [
          { urn: legacyBaselineUrn, properties: { operation: 'baseline' } },
          { properties: { pointer_version: 2, operation: 'transition' } },
        ],
      });
      expect(
        (await graph.listEdgesFrom(legacyUrn, 'sg:hasPointerHistory')).map((edge) => edge.to_urn),
      ).toEqual(
        expect.arrayContaining([
          legacyBaselineUrn,
          pointerHistoryUrn('workspace', 'legacy-repair', 2),
        ]),
      );
      const legacyReplay = await core.transitionWorkspace(legacyPayload);
      expect(legacyReplay.changed).toBe(false);
      expect(legacyReplay.pointer_version).toBe(2);

      // Corrupted baseline blocks the first transition.
      const corruptUrn = workspaceUrn('legacy-corrupt');
      const corruptBaselineUrn = pointerHistoryUrn('workspace', 'legacy-corrupt', 1);
      await graph.upsertNode({
        urn: corruptUrn,
        entity_type: 'WORKSPACE',
        properties: { workspace_id: 'legacy-corrupt', owner: 'alice' },
      });
      await graph.upsertEdge({
        from_urn: corruptUrn,
        to_urn: c0.value.urn,
        predicate: 'sg:basedOnCommit',
        properties: {},
      });
      await graph.upsertNode({
        urn: corruptBaselineUrn,
        entity_type: 'POINTER_HISTORY',
        properties: {
          pointer_kind: 'WORKSPACE',
          pointer_urn: corruptUrn,
          pointer_name: 'legacy-corrupt',
          pointer_version: 1,
          operation: 'baseline',
          previous_target_urn: null,
          target_commit_urn: c0.value.urn,
          previous_status: null,
          status: 'promoted',
          promotion_path: null,
          author: 'alice',
          recorded_at: '2026-02-01T00:00:00Z',
        },
      });
      await expect(
        core.transitionWorkspace({
          workspace_id: 'legacy-corrupt',
          status: 'abandoned',
          author: 'bob',
          expected_version: 1,
        }),
      ).rejects.toMatchObject({ code: 'WORKSPACE_LIFECYCLE_CONFLICT' });

      // Replay validates the whole baseline chain, not only the current snapshot.
      const replayWs = await core.createWorkspace({
        workspace_id: 'replay-corrupt',
        base_commit_urn: c0.value.urn,
        owner: 'alice',
      });
      const replayPayload = {
        workspace_id: 'replay-corrupt',
        status: 'promoted' as const,
        author: 'bob',
        expected_version: 1,
      };
      const replayFirst = await core.transitionWorkspace(replayPayload);
      expect(replayFirst.changed).toBe(true);
      await graph.upsertNode({
        urn: pointerHistoryUrn('workspace', 'replay-corrupt', 1),
        entity_type: 'POINTER_HISTORY',
        properties: {
          pointer_kind: 'WORKSPACE',
          pointer_urn: replayWs.value.urn,
          pointer_name: 'replay-corrupt',
          pointer_version: 1,
          operation: 'create',
          previous_target_urn: null,
          target_commit_urn: c0.value.urn,
          previous_status: null,
          status: 'active',
          promotion_path: null,
          author: 'mallory',
          recorded_at: '2026-02-01T00:00:00Z',
        },
      });
      await expect(core.transitionWorkspace(replayPayload)).rejects.toMatchObject({
        code: 'WORKSPACE_LIFECYCLE_CONFLICT',
      });

      // Fail-safe GC: legacy/unknown/malformed statuses still block; explicit terminal states do not.
      const malformedUrn = workspaceUrn('malformed-ws');
      await graph.upsertNode({
        urn: malformedUrn,
        entity_type: 'WORKSPACE',
        properties: { workspace_id: 'malformed-ws', owner: 'alice', status: 'archived' },
      });
      await graph.upsertEdge({
        from_urn: malformedUrn,
        to_urn: c0.value.urn,
        predicate: 'sg:basedOnCommit',
        properties: {},
      });
      const nullStatusUrn = workspaceUrn('null-status-ws');
      await graph.upsertNode({
        urn: nullStatusUrn,
        entity_type: 'WORKSPACE',
        properties: { workspace_id: 'null-status-ws', owner: 'alice', status: null },
      });
      await graph.upsertEdge({
        from_urn: nullStatusUrn,
        to_urn: c0.value.urn,
        predicate: 'sg:basedOnCommit',
        properties: {},
      });
      const activeWs = await core.createWorkspace({
        workspace_id: 'active-ws',
        base_commit_urn: c0.value.urn,
        owner: 'alice',
      });
      const plan = await core.previewGcPlan({ retention_root_urn: root.value.urn });
      const workspaceBlockers = plan!.blockers
        .filter((blocker) => blocker.blocker_kind === 'WORKSPACE')
        .map((blocker) => blocker.blocker.urn);
      expect(workspaceBlockers).toEqual(
        [activeWs.value.urn, corruptUrn, malformedUrn, nullStatusUrn].sort(),
      );
      expect(workspaceBlockers).not.toContain(legacyUrn);

      // History snapshots honor base-commit temporal visibility while returning the current summary.
      const oldCommit = await core.createCommit({
        commit_id: 'c-old',
        author: 'alice',
        message: 'old base',
        transaction_time: '2026-03-01T00:00:00Z',
        valid_from: '2026-03-01T00:00:00Z',
        valid_to: '2026-03-05T00:00:00Z',
      });
      const temporalWs = await core.createWorkspace({
        workspace_id: 'temporal-ws',
        base_commit_urn: oldCommit.value.urn,
        owner: 'alice',
      });
      await expect(
        core.getWorkspaceHistory({
          workspace_urn: temporalWs.value.urn,
          valid_at: '2026-03-06T00:00:00Z',
        }),
      ).resolves.toMatchObject({
        workspace: { urn: temporalWs.value.urn },
        pointer_version: 1,
        history: [],
      });
      await expect(
        core.getWorkspaceHistory({
          workspace_urn: temporalWs.value.urn,
          valid_at: '2026-03-03T00:00:00Z',
        }),
      ).resolves.toMatchObject({
        pointer_version: 1,
        history: [{ urn: pointerHistoryUrn('workspace', 'temporal-ws', 1) }],
      });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('serializes GC execution replans, supports legacy jobs, and rejects corrupted execution chains', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'time-aware-gc-executions-'));
    try {
      const graph = new InMemoryGraphStore();
      const cas = new FsCasArtifactStore(path.join(tmp, 'objects'));
      const core = buildTimeAwareCore({ graph, cas }).service;
      const commit = await core.createCommit({ commit_id: 'c0', author: 'alice', message: 'base' });
      const root = await core.createRetentionRoot({
        root_id: 'root-1',
        root_kind: 'release',
        commit_urns: [commit.value.urn],
      });

      // Legacy completed job without execution_version defaults to version 0.
      const legacyUrn = gcJobUrn('legacy-gc');
      await graph.upsertNode({
        urn: legacyUrn,
        entity_type: 'GC_JOB',
        properties: {
          job_id: 'legacy-gc',
          author: 'alice',
          status: 'completed',
          execution_mode: 'plan_only',
          created_at: '2026-02-01T00:00:00Z',
        },
      });
      await graph.upsertEdge({
        from_urn: legacyUrn,
        to_urn: root.value.urn,
        predicate: 'sg:analyzesRetentionRoot',
        properties: {},
      });
      await expect(core.getGcJobExecutions({ gc_job_urn: legacyUrn })).resolves.toMatchObject({
        execution_version: 0,
        executions: [],
      });
      const legacyPayload = {
        job_id: 'legacy-gc',
        author: 'bob',
        expected_version: 0,
      };
      const legacyReplan = await core.replanGcJob(legacyPayload);
      expect(legacyReplan.changed).toBe(true);
      expect(legacyReplan.execution_version).toBe(1);
      expect(legacyReplan.execution_entry.properties).toMatchObject({
        operation: 'replan',
        execution_version: 1,
        analyzed_root_count: 1,
      });
      const legacyReplay = await core.replanGcJob(legacyPayload);
      expect(legacyReplay.changed).toBe(false);
      expect(legacyReplay.execution_entry.urn).toBe(gcJobExecutionUrn('legacy-gc', 1));

      // Concurrent identical replans converge on a single execution version.
      const job = await core.createGcJob({
        job_id: 'race-gc',
        author: 'alice',
        retention_root_urns: [root.value.urn],
      });
      await core.executeGcJob({ job_id: 'race-gc', author: 'alice' });
      const racePayload = { job_id: 'race-gc', author: 'bob', expected_version: 1 };
      const raceResults = await Promise.all([
        core.replanGcJob(racePayload),
        core.replanGcJob(racePayload),
      ]);
      expect(raceResults.map((result) => result.changed).sort()).toEqual([false, true]);
      const raceHistory = await core.getGcJobExecutions({ gc_job_urn: job.value.urn });
      expect(raceHistory?.executions.map((entry) => entry.properties['execution_version'])).toEqual([
        1, 2,
      ]);

      // Concurrent conflicting replans leave one winner and reject the other.
      const conflictJob = await core.createGcJob({
        job_id: 'conflict-gc',
        author: 'alice',
        retention_root_urns: [root.value.urn],
      });
      await core.executeGcJob({ job_id: 'conflict-gc', author: 'alice' });
      const conflictSettled = await Promise.allSettled([
        core.replanGcJob({ job_id: 'conflict-gc', author: 'bob', expected_version: 1 }),
        core.replanGcJob({ job_id: 'conflict-gc', author: 'carol', expected_version: 1 }),
      ]);
      expect(conflictSettled.filter((entry) => entry.status === 'fulfilled')).toHaveLength(1);
      const denied = conflictSettled.filter((entry) => entry.status === 'rejected');
      expect(denied).toHaveLength(1);
      expect((denied[0] as PromiseRejectedResult).reason).toMatchObject({
        code: 'GC_JOB_REPLAN_CONFLICT',
      });
      const conflictHistory = await core.getGcJobExecutions({
        gc_job_urn: conflictJob.value.urn,
      });
      expect(conflictHistory?.execution_version).toBe(2);
      expect(conflictHistory?.executions).toHaveLength(2);

      // Replay validates the full execution chain.
      await graph.upsertNode({
        urn: gcJobExecutionUrn('conflict-gc', 1),
        entity_type: 'GC_JOB_EXECUTION',
        properties: {
          job_id: 'conflict-gc',
          job_urn: conflictJob.value.urn,
          execution_version: 1,
          operation: 'tampered',
          execution_mode: 'plan_only',
          author: 'mallory',
        },
      });
      const winnerAuthor = conflictHistory?.executions[1]?.properties['author'];
      await expect(
        core.replanGcJob({
          job_id: 'conflict-gc',
          author: String(winnerAuthor),
          expected_version: 1,
        }),
      ).rejects.toMatchObject({ code: 'GC_JOB_REPLAN_CONFLICT' });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

});
