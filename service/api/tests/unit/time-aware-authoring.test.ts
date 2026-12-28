import { describe, expect, it } from 'vitest';

import { buildAppDependencies } from '../../src/app/dependencies.js';
import { buildApp } from '../../src/app/server.js';
import { loadEnv } from '../../src/infrastructure/config/env.js';
import { CreateCommitInputSchema } from '../../src/contracts/time-aware/commits.js';
import { CreateArtifactManifestInputSchema } from '../../src/contracts/time-aware/manifests.js';
import { CreateRefInputSchema } from '../../src/contracts/time-aware/refs.js';
import { CreateRetentionRootInputSchema } from '../../src/contracts/time-aware/retention-roots.js';
import { CreateTagInputSchema } from '../../src/contracts/time-aware/tags.js';
import { CreateWorkspaceInputSchema } from '../../src/contracts/time-aware/workspaces.js';

async function buildTestApp() {
  const env = loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: ':memory:',
    REGISTRY_GRAPH_BACKEND: 'memory',
    TIME_AWARE_GRAPH_BACKEND: 'memory',
  });
  const deps = buildAppDependencies(env);
  await deps.ready();
  const { token } = await deps.apiKeys.create({ owner_label: 'Time Author' });
  const { token: readOnlyToken } = await deps.apiKeys.create({
    owner_label: 'Time Reader',
    scopes: ['read'],
  });
  return { app: buildApp(deps), deps, token, readOnlyToken };
}

describe('time-aware authoring writes', () => {
  it('validates strict authoring contracts', () => {
    expect(
      CreateArtifactManifestInputSchema.safeParse({
        manifest_id: 'manifest-1',
        author: 'pablo',
        artifact_blobs: [{ content: 'hello', encoding: 'utf8' }],
      }).success,
    ).toBe(true);
    expect(
      CreateArtifactManifestInputSchema.safeParse({
        manifest_id: 'manifest-1',
        author: 'pablo',
        artifact_blobs: [
          { content: Buffer.from('binary').toString('base64'), encoding: 'base64' },
        ],
      }).success,
    ).toBe(true);
    for (const payload of [
      { manifest_id: '', author: 'pablo', artifact_blobs: [{ content: 'x', encoding: 'utf8' }] },
      { manifest_id: 'm', author: 'pablo', artifact_blobs: [] },
      { manifest_id: 'm', author: 'pablo', artifact_blobs: [{ content: 'x', encoding: 'utf8' }], extra: true },
      { manifest_id: 'm', author: 'pablo', artifact_blobs: [{ content: '***', encoding: 'base64' }] },
      { manifest_id: 'm', author: 'pablo', artifact_blobs: [{ content: 'x', encoding: 'hex' }] },
      { manifest_id: 'm', author: 'pablo', artifact_blobs: [{ content: 'x', encoding: 'utf8', media_type: '' }] },
      { manifest_id: 'bad\ud800id', author: 'pablo', artifact_blobs: [{ content: 'x', encoding: 'utf8' }] },
      { manifest_id: 'x'.repeat(201), author: 'pablo', artifact_blobs: [{ content: 'x', encoding: 'utf8' }] },
    ]) {
      expect(CreateArtifactManifestInputSchema.safeParse(payload).success).toBe(false);
    }

    expect(
      CreateCommitInputSchema.safeParse({
        commit_id: 'c0',
        author: 'pablo',
        message: 'initial',
        parent_commit_urns: ['urn:sg:commit:c0'],
        manifest_urns: ['urn:sg:artifact-manifest:m1'],
        transaction_time: '2026-03-01T00:00:00Z',
      }).success,
    ).toBe(true);
    for (const payload of [
      { commit_id: 'c0', author: 'pablo', message: '' },
      { commit_id: 'c0', author: 'pablo', message: 'x', extra: true },
      { commit_id: 'c0', author: 'pablo', message: 'x', parent_commit_urns: ['not-a-commit-urn'] },
      { commit_id: 'c0', author: 'pablo', message: 'x', manifest_urns: ['urn:sg:commit:c0'] },
      { commit_id: 'c0', author: 'pablo', message: 'x', ontology_version: '' },
    ]) {
      expect(CreateCommitInputSchema.safeParse(payload).success).toBe(false);
    }

    expect(
      CreateRefInputSchema.safeParse({
        ref_name: 'refs/heads/main',
        commit_urn: 'urn:sg:commit:c0',
        author: 'pablo',
      }).success,
    ).toBe(true);
    expect(
      CreateRefInputSchema.safeParse({
        ref_name: 'main',
        commit_urn: 'urn:sg:tag:release',
        author: 'pablo',
      }).success,
    ).toBe(false);
    expect(
      CreateTagInputSchema.safeParse({
        tag_name: 'release-1',
        commit_urn: 'urn:sg:commit:c0',
        author: 'pablo',
        immutable_reason: 'release',
      }).success,
    ).toBe(true);
    expect(
      CreateTagInputSchema.safeParse({
        tag_name: 'release-1',
        commit_urn: 'urn:sg:commit:c0',
        author: 'pablo',
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      CreateWorkspaceInputSchema.safeParse({
        workspace_id: 'team-alpha',
        base_commit_urn: 'urn:sg:commit:c0',
        owner: 'alpha',
      }).success,
    ).toBe(true);
    expect(
      CreateWorkspaceInputSchema.safeParse({
        workspace_id: 'team-alpha',
        base_commit_urn: 'urn:sg:commit:c0',
        owner: '',
      }).success,
    ).toBe(false);

    expect(
      CreateRetentionRootInputSchema.safeParse({
        root_id: 'root-1',
        root_kind: 'release',
        commit_urns: ['urn:sg:commit:c0'],
        blob_urns: [`urn:sg:artifact-blob:sha256:${'a'.repeat(64)}`],
      }).success,
    ).toBe(true);
    expect(
      CreateRetentionRootInputSchema.safeParse({
        root_id: 'root-1',
        root_kind: 'release',
        blob_urns: ['urn:sg:artifact-blob:sha256:not-a-digest'],
      }).success,
    ).toBe(false);
    expect(
      CreateRetentionRootInputSchema.safeParse({
        root_id: 'root-1',
        root_kind: 'release',
        extra: true,
      }).success,
    ).toBe(false);
  });

  it('authors a manifest-first history over HTTP, audited and role-gated', async () => {
    const { app, deps, token, readOnlyToken } = await buildTestApp();
    const headers = {
      'content-type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
    const post = (path: string, body: unknown, auth = headers) =>
      app.request(path, { method: 'POST', headers: auth, body: JSON.stringify(body) });

    const missingAuth = await app.request('/v1/time-aware/manifests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(missingAuth.status).toBe(401);
    const insufficientScope = await post(
      '/v1/time-aware/refs',
      { ref_name: 'main', commit_urn: 'urn:sg:commit:c0', author: 'pablo' },
      { 'content-type': 'application/json', Authorization: `Bearer ${readOnlyToken}` },
    );
    expect(insufficientScope.status).toBe(403);
    await expect(insufficientScope.json()).resolves.toMatchObject({
      error: { code: 'INSUFFICIENT_SCOPE' },
    });

    const malformedJson = await app.request('/v1/time-aware/manifests', {
      method: 'POST',
      headers,
      body: '{not-json',
    });
    expect(malformedJson.status).toBe(400);
    await expect(malformedJson.json()).resolves.toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });

    for (const [path, payload] of [
      ['/v1/time-aware/manifests', { manifest_id: 'bad', author: 'pablo', artifact_blobs: [] }],
      [
        '/v1/time-aware/manifests',
        {
          manifest_id: 'bad-b64',
          author: 'pablo',
          artifact_blobs: [{ content: '***', encoding: 'base64' }],
        },
      ],
      ['/v1/time-aware/commits', { commit_id: 'bad', author: 'pablo', message: 'x', extra: true }],
      [
        '/v1/time-aware/commits',
        {
          commit_id: 'bad-urn',
          author: 'pablo',
          message: 'x',
          parent_commit_urns: ['not-a-commit-urn'],
        },
      ],
      ['/v1/time-aware/refs', { ref_name: 'main', commit_urn: 'bad', author: 'pablo' }],
      ['/v1/time-aware/tags', { tag_name: 'r1', commit_urn: 'urn:sg:commit:c0', author: '' }],
      [
        '/v1/time-aware/workspaces',
        { workspace_id: 'w', base_commit_urn: 'urn:sg:commit:c0', owner: 'a', extra: true },
      ],
      [
        '/v1/time-aware/retention-roots',
        { root_id: 'root', root_kind: 'release', blob_urns: ['bad'] },
      ],
    ] as const) {
      const res = await post(path, payload);
      expect(res.status, `${path} ${JSON.stringify(payload)}`).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: 'VALIDATION_ERROR' },
      });
    }

    const manifestBody = {
      manifest_id: 'manifest-http-1',
      author: 'pablo',
      artifact_blobs: [
        {
          content: 'hello http',
          encoding: 'utf8',
          media_type: 'text/plain',
          original_path: 'skills/http.md',
        },
      ],
    };
    const manifestCreated = await post('/v1/time-aware/manifests', manifestBody);
    expect(manifestCreated.status, await manifestCreated.clone().text()).toBe(201);
    const manifestPayload = (await manifestCreated.json()) as {
      manifest: { urn: string; properties: Record<string, unknown> };
      created: boolean;
    };
    expect(manifestPayload).toMatchObject({
      manifest: {
        urn: 'urn:sg:artifact-manifest:manifest-http-1',
        properties: { manifest_id: 'manifest-http-1', author: 'pablo' },
      },
      created: true,
    });
    const manifestUrn = manifestPayload.manifest.urn;
    const manifestReplay = await post('/v1/time-aware/manifests', manifestBody);
    expect(manifestReplay.status).toBe(200);
    await expect(manifestReplay.json()).resolves.toMatchObject({ created: false });
    const manifestConflict = await post('/v1/time-aware/manifests', {
      ...manifestBody,
      author: 'bob',
    });
    expect(manifestConflict.status).toBe(409);
    await expect(manifestConflict.json()).resolves.toMatchObject({
      error: { code: 'MANIFEST_CREATE_CONFLICT' },
    });

    const manifestDetails = await app.request(
      '/v1/time-aware/manifests/manifest-http-1',
    );
    expect(manifestDetails.status).toBe(200);
    const manifestDetailsBody = (await manifestDetails.json()) as {
      blobs: Array<{ urn: string; properties: Record<string, unknown> }>;
    };
    expect(manifestDetailsBody.blobs).toHaveLength(1);
    expect(manifestDetailsBody.blobs[0]?.properties).toMatchObject({
      media_type: 'text/plain',
      original_path: 'skills/http.md',
      size_bytes: 10,
    });
    const blobUrn = manifestDetailsBody.blobs[0]!.urn;

    const commitC0Body = {
      commit_id: 'c0',
      author: 'pablo',
      message: 'initial commit',
      manifest_urns: [manifestUrn],
      transaction_time: '2026-03-01T00:00:00Z',
      valid_from: '2026-03-01T00:00:00Z',
    };
    const commitC0 = await post('/v1/time-aware/commits', commitC0Body);
    expect(commitC0.status, await commitC0.clone().text()).toBe(201);
    await expect(commitC0.json()).resolves.toMatchObject({
      commit: {
        urn: 'urn:sg:commit:c0',
        properties: {
          commit_id: 'c0',
          author: 'pablo',
          message: 'initial commit',
          transaction_time: '2026-03-01T00:00:00Z',
          valid_from: '2026-03-01T00:00:00Z',
        },
      },
      created: true,
    });
    const commitC0Replay = await post('/v1/time-aware/commits', commitC0Body);
    expect(commitC0Replay.status).toBe(200);
    await expect(commitC0Replay.json()).resolves.toMatchObject({ created: false });
    const commitConflict = await post('/v1/time-aware/commits', {
      ...commitC0Body,
      message: 'changed',
    });
    expect(commitConflict.status).toBe(409);
    await expect(commitConflict.json()).resolves.toMatchObject({
      error: { code: 'COMMIT_CREATE_CONFLICT' },
    });
    const badTemporalCommit = await post('/v1/time-aware/commits', {
      commit_id: 'bad-temporal',
      author: 'pablo',
      message: 'x',
      transaction_time: 'not-a-date',
    });
    expect(badTemporalCommit.status).toBe(400);
    await expect(badTemporalCommit.json()).resolves.toMatchObject({
      error: { code: 'TIME_AWARE_TEMPORAL_INVALID' },
    });
    const missingParent = await post('/v1/time-aware/commits', {
      commit_id: 'missing-parent',
      author: 'pablo',
      message: 'x',
      parent_commit_urns: ['urn:sg:commit:missing'],
    });
    expect(missingParent.status).toBe(404);
    await expect(missingParent.json()).resolves.toMatchObject({
      error: { code: 'COMMIT_PARENT_NOT_FOUND' },
    });
    const missingManifest = await post('/v1/time-aware/commits', {
      commit_id: 'missing-manifest',
      author: 'pablo',
      message: 'x',
      manifest_urns: ['urn:sg:artifact-manifest:missing'],
    });
    expect(missingManifest.status).toBe(404);
    await expect(missingManifest.json()).resolves.toMatchObject({
      error: { code: 'COMMIT_MANIFEST_NOT_FOUND' },
    });
    const commitC1 = await post('/v1/time-aware/commits', {
      commit_id: 'c1',
      author: 'pablo',
      message: 'next commit',
      parent_commit_urns: ['urn:sg:commit:c0'],
      manifest_urns: [manifestUrn],
    });
    expect(commitC1.status).toBe(201);

    const refBody = {
      ref_name: 'main',
      commit_urn: 'urn:sg:commit:c1',
      author: 'pablo',
      transaction_time: '2026-03-02T00:00:00Z',
      valid_from: '2026-03-02T00:00:00Z',
    };
    const refCreated = await post('/v1/time-aware/refs', refBody);
    expect(refCreated.status, await refCreated.clone().text()).toBe(201);
    await expect(refCreated.json()).resolves.toMatchObject({
      ref: {
        urn: 'urn:sg:ref:main',
        properties: {
          ref_name: 'main',
          pointer_version: 1,
          transaction_time: '2026-03-02T00:00:00Z',
        },
      },
      created: true,
    });
    const refReplay = await post('/v1/time-aware/refs', refBody);
    expect(refReplay.status).toBe(200);
    await expect(refReplay.json()).resolves.toMatchObject({ created: false });
    const refConflict = await post('/v1/time-aware/refs', {
      ...refBody,
      author: 'bob',
    });
    expect(refConflict.status).toBe(409);
    await expect(refConflict.json()).resolves.toMatchObject({
      error: { code: 'REF_CREATE_CONFLICT' },
    });
    const refMissingTarget = await post('/v1/time-aware/refs', {
      ref_name: 'broken',
      commit_urn: 'urn:sg:commit:missing',
      author: 'pablo',
    });
    expect(refMissingTarget.status).toBe(404);
    await expect(refMissingTarget.json()).resolves.toMatchObject({
      error: { code: 'REF_TARGET_COMMIT_NOT_FOUND' },
    });
    const refBadTemporal = await post('/v1/time-aware/refs', {
      ref_name: 'bad-temporal',
      commit_urn: 'urn:sg:commit:c1',
      author: 'pablo',
      valid_from: 'not-a-date',
    });
    expect(refBadTemporal.status).toBe(400);
    await expect(refBadTemporal.json()).resolves.toMatchObject({
      error: { code: 'TIME_AWARE_TEMPORAL_INVALID' },
    });

    const tagBody = {
      tag_name: 'release-1',
      commit_urn: 'urn:sg:commit:c1',
      author: 'pablo',
      immutable_reason: 'release tag',
    };
    const tagCreated = await post('/v1/time-aware/tags', tagBody);
    expect(tagCreated.status, await tagCreated.clone().text()).toBe(201);
    await expect(tagCreated.json()).resolves.toMatchObject({
      tag: {
        urn: 'urn:sg:tag:release-1',
        properties: { tag_name: 'release-1', immutable_reason: 'release tag' },
      },
      created: true,
    });
    const tagReplay = await post('/v1/time-aware/tags', tagBody);
    expect(tagReplay.status).toBe(200);
    await expect(tagReplay.json()).resolves.toMatchObject({ created: false });
    const tagConflict = await post('/v1/time-aware/tags', {
      ...tagBody,
      immutable_reason: 'changed',
    });
    expect(tagConflict.status).toBe(409);
    await expect(tagConflict.json()).resolves.toMatchObject({
      error: { code: 'TAG_CREATE_CONFLICT' },
    });
    const tagMissingTarget = await post('/v1/time-aware/tags', {
      tag_name: 'broken',
      commit_urn: 'urn:sg:commit:missing',
      author: 'pablo',
    });
    expect(tagMissingTarget.status).toBe(404);
    await expect(tagMissingTarget.json()).resolves.toMatchObject({
      error: { code: 'TAG_TARGET_COMMIT_NOT_FOUND' },
    });

    const workspaceBody = {
      workspace_id: 'team-http',
      base_commit_urn: 'urn:sg:commit:c1',
      owner: 'alpha',
      expires_at: '2026-12-31T00:00:00Z',
      promotion_path: 'main>approved',
    };
    const workspaceCreated = await post('/v1/time-aware/workspaces', workspaceBody);
    expect(workspaceCreated.status, await workspaceCreated.clone().text()).toBe(201);
    await expect(workspaceCreated.json()).resolves.toMatchObject({
      workspace: {
        urn: 'urn:sg:workspace:team-http',
        properties: {
          workspace_id: 'team-http',
          owner: 'alpha',
          status: 'active',
          pointer_version: 1,
          expires_at: '2026-12-31T00:00:00Z',
          promotion_path: 'main>approved',
        },
      },
      created: true,
    });
    const workspaceReplay = await post('/v1/time-aware/workspaces', workspaceBody);
    expect(workspaceReplay.status).toBe(200);
    await expect(workspaceReplay.json()).resolves.toMatchObject({ created: false });
    const workspaceConflict = await post('/v1/time-aware/workspaces', {
      ...workspaceBody,
      owner: 'beta',
    });
    expect(workspaceConflict.status).toBe(409);
    await expect(workspaceConflict.json()).resolves.toMatchObject({
      error: { code: 'WORKSPACE_CREATE_CONFLICT' },
    });
    const workspaceMissingBase = await post('/v1/time-aware/workspaces', {
      workspace_id: 'broken',
      base_commit_urn: 'urn:sg:commit:missing',
      owner: 'alpha',
    });
    expect(workspaceMissingBase.status).toBe(404);
    await expect(workspaceMissingBase.json()).resolves.toMatchObject({
      error: { code: 'WORKSPACE_BASE_COMMIT_NOT_FOUND' },
    });
    const workspaceBadTemporal = await post('/v1/time-aware/workspaces', {
      workspace_id: 'bad-temporal',
      base_commit_urn: 'urn:sg:commit:c1',
      owner: 'alpha',
      valid_from: 'not-a-date',
    });
    expect(workspaceBadTemporal.status).toBe(400);
    await expect(workspaceBadTemporal.json()).resolves.toMatchObject({
      error: { code: 'TIME_AWARE_TEMPORAL_INVALID' },
    });

    const rootBody = {
      root_id: 'root-http',
      root_kind: 'release',
      description: 'HTTP authored retention root',
      commit_urns: ['urn:sg:commit:c0', 'urn:sg:commit:c1'],
      blob_urns: [blobUrn],
    };
    const rootCreated = await post('/v1/time-aware/retention-roots', rootBody);
    expect(rootCreated.status, await rootCreated.clone().text()).toBe(201);
    await expect(rootCreated.json()).resolves.toMatchObject({
      retention_root: {
        urn: 'urn:sg:retention-root:root-http',
        properties: {
          root_id: 'root-http',
          root_kind: 'release',
          description: 'HTTP authored retention root',
        },
      },
      created: true,
    });
    const rootReplay = await post('/v1/time-aware/retention-roots', {
      ...rootBody,
      commit_urns: ['urn:sg:commit:c1', 'urn:sg:commit:c0'],
    });
    expect(rootReplay.status).toBe(200);
    await expect(rootReplay.json()).resolves.toMatchObject({ created: false });
    const rootConflict = await post('/v1/time-aware/retention-roots', {
      ...rootBody,
      commit_urns: ['urn:sg:commit:c0'],
    });
    expect(rootConflict.status).toBe(409);
    await expect(rootConflict.json()).resolves.toMatchObject({
      error: { code: 'RETENTION_ROOT_CREATE_CONFLICT' },
    });
    const rootMissingCommit = await post('/v1/time-aware/retention-roots', {
      root_id: 'root-missing-commit',
      root_kind: 'release',
      commit_urns: ['urn:sg:commit:missing'],
    });
    expect(rootMissingCommit.status).toBe(404);
    await expect(rootMissingCommit.json()).resolves.toMatchObject({
      error: { code: 'RETENTION_ROOT_COMMIT_NOT_FOUND' },
    });
    const rootMissingBlob = await post('/v1/time-aware/retention-roots', {
      root_id: 'root-missing-blob',
      root_kind: 'release',
      blob_urns: [`urn:sg:artifact-blob:sha256:${'f'.repeat(64)}`],
    });
    expect(rootMissingBlob.status).toBe(404);
    await expect(rootMissingBlob.json()).resolves.toMatchObject({
      error: { code: 'RETENTION_ROOT_BLOB_NOT_FOUND' },
    });

    const manifestRead = await app.request('/v1/time-aware/manifests/manifest-http-1');
    expect(manifestRead.status).toBe(200);
    await expect(manifestRead.json()).resolves.toMatchObject({
      manifest: { urn: manifestUrn },
      blobs: [{ urn: blobUrn }],
      included_by_commits: [
        { urn: 'urn:sg:commit:c0' },
        { urn: 'urn:sg:commit:c1' },
      ],
    });

    const commitRead = await app.request('/v1/time-aware/commits/c1');
    expect(commitRead.status).toBe(200);
    await expect(commitRead.json()).resolves.toMatchObject({
      commit: { urn: 'urn:sg:commit:c1' },
      parent_commits: [{ urn: 'urn:sg:commit:c0' }],
      manifests: [{ urn: manifestUrn }],
      refs: [{ urn: 'urn:sg:ref:main' }],
      tags: [{ urn: 'urn:sg:tag:release-1' }],
      workspaces: [{ urn: 'urn:sg:workspace:team-http' }],
    });

    const refHistory = await app.request('/v1/time-aware/refs/main/history');
    expect(refHistory.status).toBe(200);
    await expect(refHistory.json()).resolves.toMatchObject({
      ref: { urn: 'urn:sg:ref:main' },
      pointer_version: 1,
      history: [
        {
          urn: 'urn:sg:pointer-history:ref:main:v1',
          properties: {
            operation: 'create',
            target_commit_urn: 'urn:sg:commit:c1',
            author: 'pablo',
          },
        },
      ],
    });

    const workspaceHistory = await app.request(
      '/v1/time-aware/workspaces/team-http/history',
    );
    expect(workspaceHistory.status).toBe(200);
    await expect(workspaceHistory.json()).resolves.toMatchObject({
      workspace: { urn: 'urn:sg:workspace:team-http' },
      pointer_version: 1,
      history: [
        {
          urn: 'urn:sg:pointer-history:workspace:team-http:v1',
          properties: {
            operation: 'create',
            status: 'active',
            target_commit_urn: 'urn:sg:commit:c1',
          },
        },
      ],
    });

    const analysis = await app.request(
      '/v1/time-aware/retention-roots/root-http/analysis',
    );
    expect(analysis.status).toBe(200);
    await expect(analysis.json()).resolves.toMatchObject({
      retention_root: { urn: 'urn:sg:retention-root:root-http' },
      direct_commits: [
        { urn: 'urn:sg:commit:c0' },
        { urn: 'urn:sg:commit:c1' },
      ],
      reachable_commits: [
        { urn: 'urn:sg:commit:c0' },
        { urn: 'urn:sg:commit:c1' },
      ],
      reachable_blobs: [{ urn: blobUrn }],
      refs: [{ urn: 'urn:sg:ref:main' }],
      tags: [{ urn: 'urn:sg:tag:release-1' }],
      workspaces: [{ urn: 'urn:sg:workspace:team-http' }],
    });

    const gcPlan = await app.request('/v1/time-aware/retention-roots/root-http/gc-plan');
    expect(gcPlan.status).toBe(200);
    const gcPlanBody = (await gcPlan.json()) as {
      blockers: Array<{ blocker_kind: string; blocker: { urn: string } }>;
    };
    expect(gcPlanBody.blockers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          blocker_kind: 'REF',
          blocker: expect.objectContaining({ urn: 'urn:sg:ref:main' }),
        }),
        expect.objectContaining({
          blocker_kind: 'TAG',
          blocker: expect.objectContaining({ urn: 'urn:sg:tag:release-1' }),
        }),
        expect.objectContaining({
          blocker_kind: 'WORKSPACE',
          blocker: expect.objectContaining({ urn: 'urn:sg:workspace:team-http' }),
        }),
      ]),
    );

    const db = await deps.db.getDb();
    const auditRows = await db.all<
      Array<{
        path: string;
        policy_effect: string;
        policy_reason: string;
        error_code: string | null;
      }>
    >(
      `SELECT path, policy_effect, policy_reason, error_code
       FROM audit_events
       WHERE event_type = 'api_write' AND method = 'POST'
         AND path LIKE '/v1/time-aware/%'`,
    );
    expect(auditRows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: '/v1/time-aware/manifests',
          policy_effect: 'allow',
          policy_reason: 'created',
        }),
        expect.objectContaining({
          path: '/v1/time-aware/manifests',
          policy_effect: 'allow',
          policy_reason: 'idempotent',
        }),
        expect.objectContaining({
          path: '/v1/time-aware/manifests',
          policy_effect: 'deny',
          policy_reason: 'validation_error',
          error_code: 'VALIDATION_ERROR',
        }),
        expect.objectContaining({
          path: '/v1/time-aware/manifests',
          policy_effect: 'deny',
          policy_reason: 'MANIFEST_CREATE_CONFLICT',
          error_code: 'MANIFEST_CREATE_CONFLICT',
        }),
        expect.objectContaining({
          path: '/v1/time-aware/commits',
          policy_effect: 'deny',
          policy_reason: 'TIME_AWARE_TEMPORAL_INVALID',
          error_code: 'TIME_AWARE_TEMPORAL_INVALID',
        }),
        expect.objectContaining({
          path: '/v1/time-aware/retention-roots',
          policy_effect: 'deny',
          policy_reason: 'RETENTION_ROOT_COMMIT_NOT_FOUND',
          error_code: 'RETENTION_ROOT_COMMIT_NOT_FOUND',
        }),
      ]),
    );
  });
});
