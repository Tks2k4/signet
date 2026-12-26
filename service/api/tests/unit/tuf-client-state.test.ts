import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { buildAppDependencies } from '../../src/app/dependencies.js';
import { buildApp } from '../../src/app/server.js';
import { loadEnv } from '../../src/infrastructure/config/env.js';
import { canonicalJsonString } from '../../../registry/application/services/canonical-json.js';
import { tufRepositoryUrn } from '../../../registry/domain/signet/db/graph/freeform/registry/urn.js';

const REPOSITORY_ID = 'signet-demo';

function testState(overrides: Record<string, unknown> = {}) {
  return {
    state_version: 1,
    repository_id: REPOSITORY_ID,
    root_sha256: 'b'.repeat(64),
    root_version: 1,
    consistent_snapshot: true,
    timestamp: { version: 1, sha256: 'c'.repeat(64), length: 1, expires: '2030-01-01T00:00:00Z', text: '{}' },
    snapshot: { version: 1, sha256: 'd'.repeat(64), length: 1, expires: '2030-01-01T00:00:00Z', text: '{}' },
    targets: { version: 1, sha256: 'e'.repeat(64), length: 1, expires: '2030-01-01T00:00:00Z', text: '{}' },
    ...overrides,
  };
}

function expectedSha(state: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalJsonString(state), 'utf8').digest('hex');
}

async function buildTestApp(
  overrides: NodeJS.ProcessEnv = {},
  options: { bootstrapped?: boolean } = {},
) {
  const env = loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: ':memory:',
    REGISTRY_GRAPH_BACKEND: 'memory',
    TUF_ENABLED: 'true',
    TUF_ROOT_BOOTSTRAP: JSON.stringify({ [REPOSITORY_ID]: 'a'.repeat(64) }),
    ...overrides,
  });
  const deps = buildAppDependencies(env);
  await deps.ready();
  if (options.bootstrapped !== false) {
    await deps.graph.upsertNode({
      urn: tufRepositoryUrn(REPOSITORY_ID),
      entity_type: 'TUF_REPOSITORY',
      properties: {
        repository_id: REPOSITORY_ID,
        profile: 'signet-root-targets-v1',
        created_at: '2026-01-01T00:00:00.000Z',
        created_by: 'test',
        created_request_id: 'test',
      },
    });
  }
  const { token: writer } = await deps.apiKeys.create({ owner_label: 'custody-writer' });
  const { token: otherWriter } = await deps.apiKeys.create({ owner_label: 'other-writer' });
  const { token: readOnly } = await deps.apiKeys.create({
    owner_label: 'custody-reader',
    scopes: ['read'],
  });
  return { app: buildApp(deps), deps, writer, otherWriter, readOnly };
}

function auth(token: string) {
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
}

describe('TUF client-state custody', () => {
  it('creates, reads, revisions, clears, and recreates owner-scoped state with CAS evidence', async () => {
    const { app, deps, writer } = await buildTestApp();
    const url = `/v1/tuf-client-state/${REPOSITORY_ID}`;
    const initial = testState();

    const expectedOnAbsent = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: initial, expected_revision: 1 }),
    });
    expect(expectedOnAbsent.status).toBe(404);
    await expect(expectedOnAbsent.json()).resolves.toMatchObject({
      error: { code: 'TUF_CLIENT_STATE_NOT_FOUND' },
    });

    const created = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: initial }),
    });
    expect(created.status).toBe(201);
    expect(created.headers.get('cache-control')).toBe('no-store');
    await expect(created.json()).resolves.toMatchObject({
      repository_id: REPOSITORY_ID,
      revision: 1,
      state_sha256: expectedSha(initial),
      length: Buffer.byteLength(canonicalJsonString(initial), 'utf8'),
      state: initial,
      created: true,
    });

    const fetched = await app.request(url, { headers: auth(writer) });
    expect(fetched.status).toBe(200);
    expect(fetched.headers.get('cache-control')).toBe('no-store');
    const fetchedBody = (await fetched.json()) as Record<string, unknown>;
    expect(fetchedBody).toMatchObject({
      repository_id: REPOSITORY_ID,
      revision: 1,
      state_sha256: expectedSha(initial),
      state: initial,
    });
    expect(fetchedBody).not.toHaveProperty('created');

    const nodes = await deps.graph.listNodesByType('TUF_CLIENT_STATE');
    expect(nodes).toHaveLength(1);
    const stored = await deps.registryCas.getBySha256(expectedSha(initial));
    expect(stored?.digest_verified).toBe(true);
    expect(Buffer.from(stored!.bytes).toString('utf8')).toBe(canonicalJsonString(initial));

    const updatedState = testState({ root_version: 2 });
    const updated = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: updatedState, expected_revision: 1 }),
    });
    expect(updated.status).toBe(200);
    await expect(updated.json()).resolves.toMatchObject({
      revision: 2,
      state_sha256: expectedSha(updatedState),
      state: updatedState,
      created: false,
    });

    const stale = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: initial, expected_revision: 1 }),
    });
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({
      error: { code: 'TUF_CLIENT_STATE_CONFLICT' },
    });
    const missingRevision = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: initial }),
    });
    expect(missingRevision.status).toBe(409);
    await expect(missingRevision.json()).resolves.toMatchObject({
      error: { code: 'TUF_CLIENT_STATE_CONFLICT' },
    });

    // Two concurrent writers with the same expected revision: exactly one wins.
    const leftState = testState({ root_version: 3 });
    const rightState = testState({ root_version: 4 });
    const results = await Promise.all([
      app.request(url, {
        method: 'PUT',
        headers: auth(writer),
        body: JSON.stringify({ state: leftState, expected_revision: 2 }),
      }),
      app.request(url, {
        method: 'PUT',
        headers: auth(writer),
        body: JSON.stringify({ state: rightState, expected_revision: 2 }),
      }),
    ]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    const afterRace = await app.request(url, { headers: auth(writer) });
    const afterRaceBody = (await afterRace.json()) as { revision: number; state: Record<string, unknown> };
    expect(afterRaceBody.revision).toBe(3);
    expect([leftState, rightState]).toContainEqual(afterRaceBody.state);

    const clearWithoutRevision = await app.request(url, {
      method: 'DELETE',
      headers: auth(writer),
    });
    expect(clearWithoutRevision.status).toBe(400);
    const clearWrongRevision = await app.request(`${url}?expected_revision=1`, {
      method: 'DELETE',
      headers: auth(writer),
    });
    expect(clearWrongRevision.status).toBe(409);
    const cleared = await app.request(`${url}?expected_revision=3`, {
      method: 'DELETE',
      headers: auth(writer),
    });
    expect(cleared.status).toBe(200);
    expect(cleared.headers.get('cache-control')).toBe('no-store');
    await expect(cleared.json()).resolves.toMatchObject({
      repository_id: REPOSITORY_ID,
      cleared: true,
      revision: 4,
    });
    const afterClear = await app.request(url, { headers: auth(writer) });
    expect(afterClear.status).toBe(404);
    const clearAgain = await app.request(`${url}?expected_revision=4`, {
      method: 'DELETE',
      headers: auth(writer),
    });
    expect(clearAgain.status).toBe(404);

    const staleRecreate = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: initial, expected_revision: 3 }),
    });
    expect(staleRecreate.status).toBe(409);
    const recreatedAtTombstone = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: initial, expected_revision: 4 }),
    });
    expect(recreatedAtTombstone.status).toBe(201);
    await expect(recreatedAtTombstone.json()).resolves.toMatchObject({
      revision: 5,
      created: true,
      state: initial,
    });
    const clearedAgain = await app.request(`${url}?expected_revision=5`, {
      method: 'DELETE',
      headers: auth(writer),
    });
    expect(clearedAgain.status).toBe(200);
    await expect(clearedAgain.json()).resolves.toMatchObject({ cleared: true, revision: 6 });
    const recreatedWithoutRevision = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: initial }),
    });
    expect(recreatedWithoutRevision.status).toBe(201);
    await expect(recreatedWithoutRevision.json()).resolves.toMatchObject({
      revision: 7,
      created: true,
      state: initial,
    });
    // Old CAS snapshot remains immutable/readable by digest, but the active
    // pointer only resolves to the newly created state.
    await expect(deps.registryCas.getBySha256(expectedSha(updatedState))).resolves.toMatchObject({
      digest_verified: true,
    });
  });

  it('requires authentication for reads and tuf:write for writes, and isolates principals', async () => {
    const { app, writer, otherWriter, readOnly } = await buildTestApp();
    const url = `/v1/tuf-client-state/${REPOSITORY_ID}`;

    const anonymousGet = await app.request(url);
    expect(anonymousGet.status).toBe(401);
    const anonymousPut = await app.request(url, {
      method: 'PUT',
      body: JSON.stringify({ state: testState() }),
    });
    expect(anonymousPut.status).toBe(401);

    const readOnlyPut = await app.request(url, {
      method: 'PUT',
      headers: auth(readOnly),
      body: JSON.stringify({ state: testState() }),
    });
    expect(readOnlyPut.status).toBe(403);
    await expect(readOnlyPut.json()).resolves.toMatchObject({
      error: { code: 'INSUFFICIENT_SCOPE' },
    });
    const readOnlyDelete = await app.request(`${url}?expected_revision=1`, {
      method: 'DELETE',
      headers: auth(readOnly),
    });
    expect(readOnlyDelete.status).toBe(403);

    const created = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: testState() }),
    });
    expect(created.status).toBe(201);

    // An authenticated read-only key may read only its own state (not the
    // writer's); another writer is likewise isolated.
    const readOnlyGet = await app.request(url, { headers: auth(readOnly) });
    expect(readOnlyGet.status).toBe(404);
    const otherGet = await app.request(url, { headers: auth(otherWriter) });
    expect(otherGet.status).toBe(404);
    await expect(otherGet.json()).resolves.toMatchObject({
      error: { code: 'TUF_CLIENT_STATE_NOT_FOUND' },
    });
    const otherDeleteMissing = await app.request(`${url}?expected_revision=1`, {
      method: 'DELETE',
      headers: auth(otherWriter),
    });
    expect(otherDeleteMissing.status).toBe(404);
    const otherPut = await app.request(url, {
      method: 'PUT',
      headers: auth(otherWriter),
      body: JSON.stringify({ state: testState({ root_version: 9 }) }),
    });
    expect(otherPut.status).toBe(201);
    await expect(otherPut.json()).resolves.toMatchObject({ revision: 1, created: true });

    const writerStill = await app.request(url, { headers: auth(writer) });
    await expect(writerStill.json()).resolves.toMatchObject({ revision: 1, state: testState() });
  });

  it('rejects invalid shapes, repository mismatches, and oversized states', async () => {
    const { app, writer } = await buildTestApp();
    const url = `/v1/tuf-client-state/${REPOSITORY_ID}`;

    for (const state of [
      testState({ repository_id: 'other-repo' }),
      testState({ state_version: 2 }),
      testState({ root_sha256: 'not-a-digest' }),
      testState({ root_version: 0 }),
      testState({ consistent_snapshot: 'yes' }),
      testState({ targets: [] }),
      testState({ snapshot: 'not-an-object' }),
    ]) {
      const res = await app.request(url, {
        method: 'PUT',
        headers: auth(writer),
        body: JSON.stringify({ state }),
      });
      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: 'TUF_CLIENT_STATE_INVALID' },
      });
    }

    const tooLarge = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: testState({ padding: 'x'.repeat(1024 * 1024) }) }),
    });
    expect(tooLarge.status).toBe(413);
    await expect(tooLarge.json()).resolves.toMatchObject({
      error: { code: 'TUF_CLIENT_STATE_TOO_LARGE' },
    });

    // Raw request bodies are bounded before JSON parsing so oversized payloads
    // are rejected without buffering/parsing the whole body.
    const hugeRawBody = JSON.stringify({
      state: testState({ padding: 'y'.repeat(2 * 1024 * 1024) }),
    });
    const tooLargeRaw = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: hugeRawBody,
    });
    expect(tooLargeRaw.status).toBe(413);
    await expect(tooLargeRaw.json()).resolves.toMatchObject({
      error: { code: 'TUF_CLIENT_STATE_TOO_LARGE' },
    });

    // JSON body revision values must be numbers, not coerced booleans/strings.
    for (const expected_revision of ['1', true]) {
      const coerced = await app.request(url, {
        method: 'PUT',
        headers: auth(writer),
        body: JSON.stringify({ state: testState(), expected_revision }),
      });
      expect(coerced.status).toBe(400);
    }

    const invalidJson = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: '{not-json',
    });
    expect(invalidJson.status).toBe(400);

    const badRepository = await app.request('/v1/tuf-client-state/Bad', {
      headers: auth(writer),
    });
    expect(badRepository.status).toBe(400);
    const badRepositoryPut = await app.request('/v1/tuf-client-state/Bad', {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: testState() }),
    });
    expect(badRepositoryPut.status).toBe(400);
  });

  it('fails closed when TUF is disabled or the repository is not bootstrapped', async () => {
    const disabled = await buildTestApp(
      {
        TUF_ENABLED: 'false',
        TUF_ROOT_BOOTSTRAP: '{}',
      },
      { bootstrapped: false },
    );
    const disabledGet = await disabled.app.request(`/v1/tuf-client-state/${REPOSITORY_ID}`, {
      headers: auth(disabled.writer),
    });
    expect(disabledGet.status).toBe(503);
    await expect(disabledGet.json()).resolves.toMatchObject({
      error: { code: 'TUF_DISABLED' },
    });
    const disabledPut = await disabled.app.request(`/v1/tuf-client-state/${REPOSITORY_ID}`, {
      method: 'PUT',
      headers: auth(disabled.writer),
      body: JSON.stringify({ state: testState() }),
    });
    expect(disabledPut.status).toBe(503);
    const disabledDelete = await disabled.app.request(
      `/v1/tuf-client-state/${REPOSITORY_ID}?expected_revision=1`,
      { method: 'DELETE', headers: auth(disabled.writer) },
    );
    expect(disabledDelete.status).toBe(503);

    const unbootstrapped = await buildTestApp({}, { bootstrapped: false });
    const missingGet = await unbootstrapped.app.request(`/v1/tuf-client-state/${REPOSITORY_ID}`, {
      headers: auth(unbootstrapped.writer),
    });
    expect(missingGet.status).toBe(503);
    await expect(missingGet.json()).resolves.toMatchObject({
      error: { code: 'TUF_REPOSITORY_NOT_BOOTSTRAPPED' },
    });
    const unbootstrappedPut = await unbootstrapped.app.request(
      `/v1/tuf-client-state/${REPOSITORY_ID}`,
      {
        method: 'PUT',
        headers: auth(unbootstrapped.writer),
        body: JSON.stringify({ state: testState() }),
      },
    );
    expect(unbootstrappedPut.status).toBe(503);
    const unbootstrappedDelete = await unbootstrapped.app.request(
      `/v1/tuf-client-state/${REPOSITORY_ID}?expected_revision=1`,
      { method: 'DELETE', headers: auth(unbootstrapped.writer) },
    );
    expect(unbootstrappedDelete.status).toBe(503);
  });

  it('isolates custody per repository ID and fails closed on corrupt pointers', async () => {
    const { app, deps, writer } = await buildTestApp();
    const otherRepo = 'other-repo';
    await deps.graph.upsertNode({
      urn: tufRepositoryUrn(otherRepo),
      entity_type: 'TUF_REPOSITORY',
      properties: {
        repository_id: otherRepo,
        profile: 'signet-root-targets-v1',
        created_at: '2026-01-01T00:00:00.000Z',
        created_by: 'test',
        created_request_id: 'test',
      },
    });
    const url = `/v1/tuf-client-state/${REPOSITORY_ID}`;
    const otherUrl = `/v1/tuf-client-state/${otherRepo}`;
    const created = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: testState() }),
    });
    expect(created.status).toBe(201);
    const otherGet = await app.request(otherUrl, { headers: auth(writer) });
    expect(otherGet.status).toBe(404);
    const otherState = testState({ repository_id: otherRepo, root_version: 7 });
    const otherPut = await app.request(otherUrl, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: otherState }),
    });
    expect(otherPut.status).toBe(201);
    await expect(otherPut.json()).resolves.toMatchObject({ repository_id: otherRepo, revision: 1 });
    const mainStill = await app.request(url, { headers: auth(writer) });
    await expect(mainStill.json()).resolves.toMatchObject({ repository_id: REPOSITORY_ID, revision: 1 });

    // Corrupt pointer (wrong digest) fails closed instead of serving stale or
    // arbitrary CAS bytes.
    const node = await deps.graph.getNode(
      (await deps.graph.listNodesByType('TUF_CLIENT_STATE'))
        .find((candidate) => candidate.properties['repository_id'] === REPOSITORY_ID)!.urn,
    );
    expect(node).toBeTruthy();
    await deps.graph.upsertNode({
      ...node!,
      properties: { ...node!.properties, state_sha256: 'f'.repeat(64) },
    });
    const corrupt = await app.request(url, { headers: auth(writer) });
    expect(corrupt.status).toBe(500);
    await expect(corrupt.json()).resolves.toMatchObject({
      error: { code: 'TUF_CLIENT_STATE_CORRUPT' },
    });
  });

  it('serializes concurrent first creates and put/delete races', async () => {
    const { app, writer } = await buildTestApp();
    const url = `/v1/tuf-client-state/${REPOSITORY_ID}`;
    const firstState = testState({ root_version: 2 });
    const secondState = testState({ root_version: 3 });
    const creates = await Promise.all([
      app.request(url, {
        method: 'PUT',
        headers: auth(writer),
        body: JSON.stringify({ state: firstState }),
      }),
      app.request(url, {
        method: 'PUT',
        headers: auth(writer),
        body: JSON.stringify({ state: secondState }),
      }),
    ]);
    expect(creates.map((res) => res.status).sort()).toEqual([201, 409]);
    const afterCreate = await app.request(url, { headers: auth(writer) });
    expect(afterCreate.status).toBe(200);
    const createdRecord = (await afterCreate.json()) as {
      revision: number;
      state: Record<string, unknown>;
    };
    expect(createdRecord.revision).toBe(1);
    expect([firstState, secondState]).toContainEqual(createdRecord.state);

    const replaceState = testState({ root_version: 4 });
    const [putResult, deleteResult] = await Promise.all([
      app.request(url, {
        method: 'PUT',
        headers: auth(writer),
        body: JSON.stringify({ state: replaceState, expected_revision: 1 }),
      }),
      app.request(`${url}?expected_revision=1`, {
        method: 'DELETE',
        headers: auth(writer),
      }),
    ]);
    expect([putResult.status, deleteResult.status].sort()).toEqual([200, 409]);
    const finalGet = await app.request(url, { headers: auth(writer) });
    if (putResult.status === 200) {
      expect(finalGet.status).toBe(200);
      await expect(finalGet.json()).resolves.toMatchObject({
        revision: 2,
        state: replaceState,
      });
    } else {
      expect(finalGet.status).toBe(404);
    }
  });

  it('fails closed on malformed cleared tombstones and wrong-type custody nodes', async () => {
    const { app, deps, writer } = await buildTestApp();
    const url = `/v1/tuf-client-state/${REPOSITORY_ID}`;
    const created = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: testState() }),
    });
    expect(created.status).toBe(201);
    const cleared = await app.request(`${url}?expected_revision=1`, {
      method: 'DELETE',
      headers: auth(writer),
    });
    expect(cleared.status).toBe(200);
    const [node] = await deps.graph.listNodesByType('TUF_CLIENT_STATE');
    expect(node).toBeDefined();
    const { cleared_at: _clearedAt, ...malformedTombstone } = node!.properties;
    await deps.graph.upsertNode({ ...node!, properties: malformedTombstone });
    const getMalformed = await app.request(url, { headers: auth(writer) });
    expect(getMalformed.status).toBe(500);
    await expect(getMalformed.json()).resolves.toMatchObject({
      error: { code: 'TUF_CLIENT_STATE_CORRUPT' },
    });
    const deleteMalformed = await app.request(`${url}?expected_revision=2`, {
      method: 'DELETE',
      headers: auth(writer),
    });
    expect(deleteMalformed.status).toBe(500);
    await deps.graph.upsertNode({ ...node!, entity_type: 'SKILL' });
    const getWrongType = await app.request(url, { headers: auth(writer) });
    expect(getWrongType.status).toBe(500);
    const putWrongType = await app.request(url, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: testState() }),
    });
    expect(putWrongType.status).toBe(500);
  });

  it('excludes client-state custody nodes from public graph subgraph projections', async () => {
    const { app, deps, writer } = await buildTestApp();
    const created = await app.request(`/v1/tuf-client-state/${REPOSITORY_ID}`, {
      method: 'PUT',
      headers: auth(writer),
      body: JSON.stringify({ state: testState() }),
    });
    expect(created.status).toBe(201);
    const [node] = await deps.graph.listNodesByType('TUF_CLIENT_STATE');
    expect(node).toBeDefined();
    const subgraph = await app.request(
      `/v1/graph/subgraph?root_urn=${encodeURIComponent(node!.urn)}`,
    );
    expect(subgraph.status).toBe(404);
    await expect(subgraph.json()).resolves.toMatchObject({ error: { code: 'GRAPH_ROOT_NOT_FOUND' } });
  });
});
