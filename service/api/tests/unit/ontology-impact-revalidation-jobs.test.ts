import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildAppDependencies, type AppDependencies } from '../../src/app/dependencies.js';
import { buildApp } from '../../src/app/server.js';
import { loadEnv } from '../../src/infrastructure/config/env.js';
import { canonicalJsonString } from '../../../registry/application/services/canonical-json.js';
import { RegistryCoreError } from '../../../registry/application/errors/registry-core-error.js';
import type { RegistryOntologyPackageDetails } from '../../../registry/application/ports/registry-service.js';
import {
  agentVersionUrn,
  artifactUrn,
  revalidationJobUrn,
  skillVersionUrn,
} from '../../../registry/domain/signet/db/graph/freeform/registry/urn.js';

const AUTHOR = 'ontology-job-operator';
const CERTIFICATION_POLICY_V1 = 'ontology-job/policy-v1';
const CERTIFICATION_POLICY_V2 = 'ontology-job/policy-v2';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

async function buildTestApp(overrides: NodeJS.ProcessEnv = {}) {
  const root = await mkdtemp(join(tmpdir(), 'signet-ontology-job-'));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const deps = buildAppDependencies(
    loadEnv({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'api_key',
      SCOPE_ENFORCEMENT: 'enforce',
      RATE_LIMIT_ENABLED: 'false',
      REGISTRY_GRAPH_BACKEND: 'memory',
      REGISTRY_ARTIFACT_BACKEND: 'fs',
      REGISTRY_OBJECTS_DIR: join(root, 'objects'),
      TIME_AWARE_GRAPH_BACKEND: 'memory',
      TIME_AWARE_OBJECTS_DIR: join(root, 'time-aware'),
      ...overrides,
    }),
  );
  cleanups.push(() => deps.db.close());
  await deps.ready();
  const { token } = await deps.apiKeys.create({
    owner_label: 'Ontology Job Writer',
    scopes: [
      'ontologies:write',
      'policies:write',
      'skills:write',
      'agents:write',
      'revalidation:write',
    ],
  });
  return { app: buildApp(deps), deps, token, root };
}

type TestApp = Awaited<ReturnType<typeof buildTestApp>>;
type TestDeps = AppDependencies;

function authHeaders(token: string) {
  return { 'content-type': 'application/json', Authorization: `Bearer ${token}` };
}

async function postJson(
  app: TestApp['app'],
  token: string,
  path: string,
  body: unknown,
): Promise<Response> {
  return await app.request(path, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(body),
  });
}

async function createOntology(
  app: TestApp['app'],
  token: string,
  ontologyVersion: string,
  concepts: string[],
  predecessor?: string,
): Promise<RegistryOntologyPackageDetails> {
  const response = await postJson(app, token, '/v1/ontology-packages', {
    ontology_version: ontologyVersion,
    author: AUTHOR,
    ...(predecessor ? { supersedes_ontology_version: predecessor } : {}),
    ontology: {
      kind: 'skill_area',
      concepts: concepts.map((id) => ({ id })),
      disjoint: [],
    },
  });
  expect(response.status, await response.clone().text()).toBe(201);
  return ((await response.json()) as { ontology_package: RegistryOntologyPackageDetails })
    .ontology_package;
}

async function declareCurrent(
  app: TestApp['app'],
  token: string,
  ontologyVersion: string,
  declarationId: string,
) {
  const response = await postJson(app, token, '/v1/ontology-current', {
    declaration_id: declarationId,
    ontology_kind: 'skill_area',
    expected_current_declaration_sha256: null,
    rationale: 'Select the operator-current ontology for the test.',
    action: 'declare',
    ontology_version: ontologyVersion,
  });
  expect(response.status, await response.clone().text()).toBe(201);
  return (
    (await response.json()) as { declaration: { declaration_sha256: string } }
  ).declaration;
}

async function createPolicy(
  app: TestApp['app'],
  token: string,
  policyVersion: string,
  requiredOntologyVersion?: string,
) {
  const response = await postJson(app, token, '/v1/policy-packages', {
    policy_version: policyVersion,
    author: AUTHOR,
    shapes: {
      shapes: [
        { id: `policy/${policyVersion}/skill`, target: { entity_type: 'SKILL_VERSION' } },
        { id: `policy/${policyVersion}/agent`, target: { entity_type: 'AGENT_VERSION' } },
      ],
      ...(requiredOntologyVersion !== undefined
        ? { required_ontology_version: requiredOntologyVersion }
        : {}),
    },
  });
  expect(response.status, await response.clone().text()).toBe(201);
}

async function certifySkill(
  app: TestApp['app'],
  token: string,
  skillKey: string,
  ontologyVersion: string,
  policyVersion: string,
  options: { explicitOntologyAtCertify?: boolean } = {},
) {
  const basePath = `/v1/skills/${encodeURIComponent(skillKey)}/versions/1`;
  const slug = skillKey.replace(/[^a-zA-Z0-9]+/g, '-');
  const draft = await postJson(app, token, `/v1/skills/${encodeURIComponent(skillKey)}/drafts`, {
    author: AUTHOR,
    artifact: {
      content: `# ${skillKey}`,
      original_path: `skills/${slug}.md`,
    },
    governance: {
      policy_version: policyVersion,
      ontology_version: ontologyVersion,
    },
  });
  expect(draft.status, await draft.clone().text()).toBe(200);
  for (const action of ['validate', 'publish']) {
    const response = await postJson(app, token, `${basePath}/${action}`, { author: AUTHOR });
    expect(response.status, `${action}: ${await response.clone().text()}`).toBe(200);
  }
  const certify = await postJson(app, token, `${basePath}/certify`, {
    author: AUTHOR,
    governance: {
      ...(options.explicitOntologyAtCertify
        ? { ontology_version: ontologyVersion }
        : {}),
      certification_expires_at: '2035-01-01T00:00:00.000Z',
    },
  });
  expect(certify.status, await certify.clone().text()).toBe(200);
  return skillVersionUrn(skillKey, 1);
}

async function certifyAgent(
  app: TestApp['app'],
  token: string,
  agentKey: string,
  ontologyVersion: string,
  policyVersion: string,
  options: { explicitOntologyAtCertify?: boolean } = {},
) {
  const sourcePath = `agents/${agentKey.replace(/[^a-zA-Z0-9]+/g, '-')}.md`;
  const create = await postJson(app, token, '/v1/agents', {
    agent_key: agentKey,
    source_path: sourcePath,
    artifact: { content: `# ${agentKey}`, original_path: sourcePath },
  });
  expect(create.status, await create.clone().text()).toBe(201);
  const draft = await postJson(app, token, `/v1/agents/${encodeURIComponent(agentKey)}/drafts`, {
    author: AUTHOR,
    artifact: {
      content: `# ${agentKey} v2`,
      original_path: sourcePath,
    },
    governance: {
      policy_version: policyVersion,
      ontology_version: ontologyVersion,
    },
  });
  expect(draft.status, await draft.clone().text()).toBe(200);
  const basePath = `/v1/agents/${encodeURIComponent(agentKey)}/versions/2`;
  for (const action of ['validate', 'publish']) {
    const response = await postJson(app, token, `${basePath}/${action}`, { author: AUTHOR });
    expect(response.status, `agent ${action}: ${await response.clone().text()}`).toBe(200);
  }
  const certify = await postJson(app, token, `${basePath}/certify`, {
    author: AUTHOR,
    governance: {
      ...(options.explicitOntologyAtCertify
        ? { ontology_version: ontologyVersion }
        : {}),
      certification_expires_at: '2035-01-01T00:00:00.000Z',
    },
  });
  expect(certify.status, await certify.clone().text()).toBe(200);
  return agentVersionUrn(agentKey, 2);
}

async function deprecateVersion(app: TestApp['app'], token: string, path: string) {
  const response = await postJson(app, token, `${path}/deprecate`, {
    author: AUTHOR,
    note: 'Deprecated before the ontology-impact job runs.',
  });
  expect(response.status, await response.clone().text()).toBe(200);
}

async function patchVersion(
  deps: TestDeps,
  urn: string,
  mutate: (properties: Record<string, unknown>) => Record<string, unknown>,
) {
  const node = await deps.graph.getNode(urn);
  if (!node) throw new Error(`Missing version node: ${urn}`);
  await deps.graph.upsertNode({
    urn,
    entity_type: node.entity_type,
    properties: mutate({ ...node.properties }),
  });
}

async function retireEvidenceToMismatch(
  deps: TestDeps,
  publicationUrn: string,
  mismatchedPackage: RegistryOntologyPackageDetails,
) {
  const node = await deps.graph.getNode(publicationUrn);
  if (!node) throw new Error(`Missing version node: ${publicationUrn}`);
  const logicalKey = String(node.properties['skill_key'] ?? node.properties['agent_key']);
  const wrapper = {
    role: 'certification_evidence',
    logical_key: logicalKey,
    publication_urn: publicationUrn,
    payload: {
      ontology_version: node.properties['certification_ontology_version'],
      ontology_package_artifact_urn: mismatchedPackage.artifact_urn,
      ontology_package_sha256: mismatchedPackage.sha256,
      ontology_canonical_rdf_sha256: mismatchedPackage.canonical_rdf_sha256,
      policy_version: node.properties['certification_policy_version'],
      certified_by: node.properties['certified_by'],
      ...(typeof node.properties['certification_expires_at'] === 'string'
        ? { certification_expires_at: node.properties['certification_expires_at'] }
        : {}),
    },
  };
  const artifact = await deps.registryCas.put({
    bytes: Buffer.from(canonicalJsonString(wrapper), 'utf8'),
    media_type: 'application/json',
    original_path: `generated/certification_evidence/mismatch-${encodeURIComponent(publicationUrn)}.json`,
  });
  const evidenceUrn = artifactUrn(artifact.sha256);
  await deps.graph.upsertNode({
    urn: evidenceUrn,
    entity_type: 'ARTIFACT',
    properties: {
      sha256: artifact.sha256,
      size_bytes: artifact.size_bytes,
      media_type: artifact.media_type,
      original_path: artifact.original_path,
      governance_role: 'certification_evidence',
    },
  });
  await deps.graph.upsertEdge({
    from_urn: publicationUrn,
    to_urn: evidenceUrn,
    predicate: 'sg:certificationEvidence',
    properties: {},
  });
  await deps.graph.upsertNode({
    ...node,
    properties: {
      ...node.properties,
      certification_evidence_artifact_urn: evidenceUrn,
      certification_evidence_sha256: artifact.sha256,
    },
  });
}

async function executeJob(app: TestApp['app'], token: string, jobId: string) {
  return await postJson(app, token, `/v1/revalidation-jobs/${encodeURIComponent(jobId)}/execute`, {
    author: 'spoofed-request-author',
  });
}

function jobProperties(response: Response): Promise<Record<string, unknown>> {
  return response
    .json()
    .then(
      (body) =>
        (body as { revalidation_job: { properties: Record<string, unknown> } }).revalidation_job
          .properties,
    );
}

describe('ontology-impact-targeted revalidation jobs', () => {
  it('validates scope/ontology_kind/base narrowing and records idempotency conflicts', async () => {
    const { app, token, deps } = await buildTestApp();
    const pkg = await createOntology(app, token, 'job-validation/v1', ['stable']);

    for (const [label, body] of [
      [
        'missing ontology_kind',
        { job_id: 'bad-1', author: 'ops', scope: 'ontology_impact' },
      ],
      [
        'ontology_kind on queue scope',
        { job_id: 'bad-2', author: 'ops', scope: 'due', ontology_kind: 'skill_area' },
      ],
      [
        'base version on queue scope',
        {
          job_id: 'bad-3',
          author: 'ops',
          scope: 'all',
          base_ontology_version: pkg.ontology_version,
        },
      ],
      [
        'invalid ontology_kind',
        { job_id: 'bad-4', author: 'ops', scope: 'ontology_impact', ontology_kind: 'other' },
      ],
      [
        'empty base version',
        {
          job_id: 'bad-5',
          author: 'ops',
          scope: 'ontology_impact',
          ontology_kind: 'skill_area',
          base_ontology_version: '',
        },
      ],
      [
        'overlong base version',
        {
          job_id: 'bad-6',
          author: 'ops',
          scope: 'ontology_impact',
          ontology_kind: 'skill_area',
          base_ontology_version: 'b'.repeat(201),
        },
      ],
    ] as const) {
      const response = await postJson(app, token, '/v1/revalidation-jobs', body);
      expect(response.status, label).toBe(400);
      await expect(response.json(), label).resolves.toMatchObject({
        error: { code: 'VALIDATION_ERROR' },
      });
    }

    await expect(
      deps.registryCore.createRevalidationJob({
        job_id: 'core-bad-scope',
        author: 'ops',
        scope: 'not-a-scope' as never,
      }),
    ).rejects.toMatchObject({ code: 'REVALIDATION_JOB_SCOPE_INVALID' });
    await expect(
      deps.registryCore.createRevalidationJob({
        job_id: 'core-missing-kind',
        author: 'ops',
        scope: 'ontology_impact',
      }),
    ).rejects.toMatchObject({ code: 'REVALIDATION_JOB_SCOPE_INVALID' });
    await expect(
      deps.registryCore.createRevalidationJob({
        job_id: 'core-extra-kind',
        author: 'ops',
        scope: 'due',
        ontology_kind: 'skill_area',
      }),
    ).rejects.toMatchObject({ code: 'REVALIDATION_JOB_SCOPE_INVALID' });
    await expect(
      deps.registryCore.createRevalidationJob({
        job_id: 'core-empty-base',
        author: 'ops',
        scope: 'ontology_impact',
        ontology_kind: 'skill_area',
        base_ontology_version: '',
      }),
    ).rejects.toMatchObject({ code: 'REVALIDATION_JOB_SCOPE_INVALID' });

    const reservedApi = await postJson(app, token, '/v1/revalidation-jobs', {
      job_id: 'ontology-impact-manual',
      author: 'ops',
    });
    expect(reservedApi.status).toBe(400);
    await expect(reservedApi.json()).resolves.toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    await expect(
      deps.registryCore.createRevalidationJob({
        job_id: 'ontology-impact-skill_area-deadbeef',
        author: 'ops',
        scope: 'ontology_impact',
        ontology_kind: 'skill_area',
      }),
    ).rejects.toMatchObject({ code: 'REVALIDATION_JOB_ID_RESERVED' });

    const request = {
      job_id: 'job-ontology-impact',
      author: 'ops',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      base_ontology_version: pkg.ontology_version,
      entity_type: 'skill',
      limit: 5,
      mode: 'revalidate',
    };
    const created = await postJson(app, token, '/v1/revalidation-jobs', request);
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as {
      created: boolean;
      revalidation_job: { properties: Record<string, unknown> };
    };
    expect(createdBody.created).toBe(true);
    expect(createdBody.revalidation_job.properties).toMatchObject({
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      base_ontology_version: pkg.ontology_version,
      entity_type: 'skill',
      limit: 5,
      mode: 'revalidate',
      status: 'planned',
    });

    const replay = await postJson(app, token, '/v1/revalidation-jobs', request);
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({ created: false });

    for (const conflict of [
      { ...request, ontology_kind: 'registry_shape' },
      { ...request, base_ontology_version: undefined },
      { ...request, mode: 'recertify' },
      { ...request, limit: 6 },
      { ...request, entity_type: 'all' },
    ]) {
      const response = await postJson(app, token, '/v1/revalidation-jobs', conflict);
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: 'REVALIDATION_JOB_CREATE_CONFLICT' },
      });
    }

    // Job creation is queue-scope compatible and does not require an
    // ontology-impact kind outside ontology_impact scope.
    const queueJob = await postJson(app, token, '/v1/revalidation-jobs', {
      job_id: 'job-queue-legacy',
      author: 'ops',
    });
    expect(queueJob.status).toBe(201);
    const queueProps = jobProperties(queueJob);
    await expect(queueProps).resolves.not.toHaveProperty('ontology_kind');
  });

  it('executes revalidate jobs on exact certified drift rows only, oldest first, and records evidence', async () => {
    const { app, token, deps } = await buildTestApp();
    const v1 = await createOntology(app, token, 'job-drift/v1', ['alpha']);
    const v2 = await createOntology(app, token, 'job-drift/v2', ['beta'], v1.ontology_version);
    await createPolicy(app, token, CERTIFICATION_POLICY_V1, v1.ontology_version);
    await createPolicy(app, token, CERTIFICATION_POLICY_V2, v2.ontology_version);

    const driftOld = await certifySkill(
      app,
      token,
      'skill:drift-old',
      v1.ontology_version,
      CERTIFICATION_POLICY_V1,
    );
    const driftNew = await certifySkill(
      app,
      token,
      'skill:drift-new',
      v1.ontology_version,
      CERTIFICATION_POLICY_V1,
    );
    const driftAgent = await certifyAgent(
      app,
      token,
      'agent:drift-agent',
      v1.ontology_version,
      CERTIFICATION_POLICY_V1,
    );
    const aligned = await certifySkill(
      app,
      token,
      'skill:aligned-v2',
      v2.ontology_version,
      CERTIFICATION_POLICY_V2,
    );
    const deprecated = await certifySkill(
      app,
      token,
      'skill:deprecated-drift',
      v1.ontology_version,
      CERTIFICATION_POLICY_V1,
    );
    await deprecateVersion(
      app,
      token,
      '/v1/skills/skill%3Adeprecated-drift/versions/1',
    );
    const mismatch = await certifySkill(
      app,
      token,
      'skill:mismatch-evidence',
      v1.ontology_version,
      CERTIFICATION_POLICY_V1,
    );
    await retireEvidenceToMismatch(deps, mismatch, v2);

    await patchVersion(deps, driftOld, (properties) => ({
      ...properties,
      certified_at: '2025-01-01T00:00:00.000Z',
    }));
    await patchVersion(deps, driftAgent, (properties) => ({
      ...properties,
      certified_at: '2025-03-01T00:00:00.000Z',
    }));
    await patchVersion(deps, driftNew, (properties) => ({
      ...properties,
      certified_at: '2025-06-01T00:00:00.000Z',
    }));
    await patchVersion(deps, deprecated, (properties) => ({
      ...properties,
      certified_at: '2024-01-01T00:00:00.000Z',
    }));
    await patchVersion(deps, mismatch, (properties) => ({
      ...properties,
      certified_at: '2024-02-01T00:00:00.000Z',
    }));

    const declaration = await declareCurrent(app, token, v2.ontology_version, 'job-drift-current');
    const impactResponse = await app.request(
      '/v1/recertification/ontology-impact?ontology_kind=skill_area',
    );
    expect(impactResponse.status).toBe(200);
    const impact = (await impactResponse.json()) as {
      counts: Record<string, number>;
      total: number;
      items: Array<{ publication_urn: string; assessment: string }>;
    };
    expect(impact.counts).toMatchObject({
      scanned_count: 7,
      skipped_count: 2,
      impacted_count: 3,
      aligned_count: 1,
      evidence_mismatch_count: 1,
    });
    expect(impact.total).toBe(4);

    const before = {
      driftOld: await deps.graph.getNode(driftOld),
      driftNew: await deps.graph.getNode(driftNew),
      driftAgent: await deps.graph.getNode(driftAgent),
      aligned: await deps.graph.getNode(aligned),
      deprecated: await deps.graph.getNode(deprecated),
      mismatch: await deps.graph.getNode(mismatch),
    };

    const create = await postJson(app, token, '/v1/revalidation-jobs', {
      job_id: 'job-drift-revalidate',
      author: 'ops',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      limit: 2,
      mode: 'revalidate',
    });
    expect(create.status).toBe(201);
    const execute = await executeJob(app, token, 'job-drift-revalidate');
    expect(execute.status, await execute.clone().text()).toBe(200);
    const props = await jobProperties(execute);
    expect(props).toMatchObject({
      status: 'completed',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      mode: 'revalidate',
      execution_mode: 'revalidate',
      candidate_count: 2,
      passed_count: 2,
      failed_count: 0,
      skipped_count: 0,
      current_ontology_version: v2.ontology_version,
      current_ontology_declaration_sha256: declaration.declaration_sha256,
      created_by: expect.stringMatching(/^api_key:/),
      executed_by: expect.stringMatching(/^api_key:/),
    });

    const resultsSha = String(props['results_sha256']);
    expect(resultsSha).toMatch(/^[0-9a-f]{64}$/);
    expect(props['results_artifact_urn']).toBe(artifactUrn(resultsSha));
    const stored = await deps.registryCas.getBySha256(resultsSha);
    expect(stored?.digest_verified).toBe(true);
    const payload = JSON.parse(Buffer.from(stored?.bytes ?? []).toString('utf8')) as {
      scope: string;
      ontology_kind: string;
      base_ontology_version: string | null;
      current_ontology_version: string;
      current_ontology_declaration_sha256: string;
      results: Array<Record<string, unknown>>;
    };
    expect(payload).toMatchObject({
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      base_ontology_version: null,
      current_ontology_version: v2.ontology_version,
      current_ontology_declaration_sha256: declaration.declaration_sha256,
    });
    expect(payload.results).toHaveLength(2);
    expect(payload.results.map((entry) => entry['publication_urn'])).toEqual([
      driftOld,
      driftAgent,
    ]);
    for (const entry of payload.results) {
      expect(entry).toMatchObject({
        outcome: 'passed',
        assessment: 'drift_detected',
        bound_ontology_version: v1.ontology_version,
      });
      expect(String(entry['drift_changes_sha256'])).toMatch(/^[0-9a-f]{64}$/);
    }

    const after = {
      driftOld: await deps.graph.getNode(driftOld),
      driftNew: await deps.graph.getNode(driftNew),
      driftAgent: await deps.graph.getNode(driftAgent),
      aligned: await deps.graph.getNode(aligned),
      deprecated: await deps.graph.getNode(deprecated),
      mismatch: await deps.graph.getNode(mismatch),
    };
    for (const urn of [driftOld, driftAgent]) {
      const selected = urn === driftOld ? after.driftOld : after.driftAgent;
      const selectedBefore = urn === driftOld ? before.driftOld : before.driftAgent;
      expect(selected?.properties).toMatchObject({
        lifecycle_status: 'certified',
        revalidation_status: 'passed',
        certification_ontology_version: v1.ontology_version,
        certified_at: selectedBefore?.properties['certified_at'],
      });
      expect(selected?.properties['revalidated_at']).not.toBe(
        selectedBefore?.properties['revalidated_at'],
      );
    }
    expect(after.driftNew?.properties['revalidated_at']).toBe(
      before.driftNew?.properties['revalidated_at'],
    );
    expect(after.aligned?.properties).toEqual(before.aligned?.properties);
    expect(after.deprecated?.properties).toEqual(before.deprecated?.properties);
    expect(after.mismatch?.properties).toEqual(before.mismatch?.properties);

    // Revalidation does not clear ontology drift or rebind certification.
    const impactAfter = await app.request(
      '/v1/recertification/ontology-impact?ontology_kind=skill_area',
    );
    expect(impactAfter.status).toBe(200);
    await expect(impactAfter.json()).resolves.toMatchObject({
      total: 4,
      counts: { impacted_count: 3, aligned_count: 1, evidence_mismatch_count: 1 },
    });

    const replay = await executeJob(app, token, 'job-drift-revalidate');
    expect(replay.status).toBe(200);
    const replayProps = await jobProperties(replay);
    expect(replayProps['executed_at']).toBe(props['executed_at']);
    expect(replayProps['results_sha256']).toBe(resultsSha);

    // Base narrowing and entity filtering happen before the job limit.
    const baseV2 = await postJson(app, token, '/v1/revalidation-jobs', {
      job_id: 'job-drift-base-v2',
      author: 'ops',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      base_ontology_version: v2.ontology_version,
      mode: 'revalidate',
    });
    expect(baseV2.status).toBe(201);
    const baseV2Execute = await executeJob(app, token, 'job-drift-base-v2');
    expect(baseV2Execute.status).toBe(200);
    await expect(jobProperties(baseV2Execute)).resolves.toMatchObject({
      status: 'completed',
      candidate_count: 0,
    });

    const skillOnly = await postJson(app, token, '/v1/revalidation-jobs', {
      job_id: 'job-drift-skill-limit',
      author: 'ops',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      entity_type: 'skill',
      base_ontology_version: v1.ontology_version,
      limit: 1,
      mode: 'revalidate',
    });
    expect(skillOnly.status).toBe(201);
    const skillOnlyExecute = await executeJob(app, token, 'job-drift-skill-limit');
    expect(skillOnlyExecute.status).toBe(200);
    const skillOnlyProps = await jobProperties(skillOnlyExecute);
    expect(skillOnlyProps).toMatchObject({
      candidate_count: 1,
      passed_count: 1,
    });
    const skillOnlyPayload = JSON.parse(
      Buffer.from(
        (await deps.registryCas.getBySha256(String(skillOnlyProps['results_sha256'])))?.bytes ??
          [],
      ).toString('utf8'),
    ) as { results: Array<Record<string, unknown>> };
    expect(skillOnlyPayload.results.map((entry) => entry['publication_urn'])).toEqual([driftOld]);

    // Multi-page selection preserves order/limit and re-verifies fetched pages
    // before executing; a same-total impact-set change across pages fails closed.
    const originalImpact = deps.registryCore.getOntologyRecertificationImpact.bind(
      deps.registryCore,
    );
    const stablePagedJob = await postJson(app, token, '/v1/revalidation-jobs', {
      job_id: 'job-paged-stable',
      author: 'ops',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      limit: 2,
      mode: 'revalidate',
    });
    expect(stablePagedJob.status).toBe(201);
    const stableSpy = vi
      .spyOn(deps.registryCore, 'getOntologyRecertificationImpact')
      .mockImplementation(async (input) => {
        const result = await originalImpact({ ...input, offset: 0, limit: 200 });
        const driftItems = result.items.filter((item) => item.assessment === 'drift_detected');
        if (input.offset === 0) {
          return { ...result, total: 201, items: driftItems.slice(0, 1) };
        }
        if (input.offset === 200) {
          return { ...result, total: 201, items: driftItems.slice(1, 2) };
        }
        return result;
      });
    const stableExecute = await executeJob(app, token, 'job-paged-stable');
    stableSpy.mockRestore();
    expect(stableExecute.status, await stableExecute.clone().text()).toBe(200);
    const stableProps = await jobProperties(stableExecute);
    expect(stableProps).toMatchObject({
      status: 'completed',
      candidate_count: 2,
      passed_count: 2,
    });
    const stablePayload = JSON.parse(
      Buffer.from(
        (await deps.registryCas.getBySha256(String(stableProps['results_sha256'])))?.bytes ?? [],
      ).toString('utf8'),
    ) as { results: Array<Record<string, unknown>> };
    expect(stablePayload.results.map((entry) => entry['publication_urn'])).toEqual([
      driftOld,
      driftAgent,
    ]);

    const driftBeforePageChange = await deps.graph.getNode(driftOld);
    const changedPageJob = await postJson(app, token, '/v1/revalidation-jobs', {
      job_id: 'job-paged-same-total-change',
      author: 'ops',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      limit: 2,
      mode: 'revalidate',
    });
    expect(changedPageJob.status).toBe(201);
    let pageCalls = 0;
    const changedSpy = vi
      .spyOn(deps.registryCore, 'getOntologyRecertificationImpact')
      .mockImplementation(async (input) => {
        const result = await originalImpact({ ...input, offset: 0, limit: 200 });
        pageCalls += 1;
        const driftItems = result.items.filter((item) => item.assessment === 'drift_detected');
        if (input.offset === 0) {
          return {
            ...result,
            total: 201,
            items: pageCalls === 1 ? driftItems.slice(0, 1) : driftItems.slice(1, 2),
          };
        }
        if (input.offset === 200) {
          return { ...result, total: 201, items: driftItems.slice(1, 2) };
        }
        return result;
      });
    const changedExecute = await executeJob(app, token, 'job-paged-same-total-change');
    changedSpy.mockRestore();
    expect(changedExecute.status).toBe(409);
    await expect(changedExecute.json()).resolves.toMatchObject({
      error: { code: 'ONTOLOGY_IMPACT_NOT_EVALUATED' },
    });
    expect(
      (await deps.graph.getNode(revalidationJobUrn('job-paged-same-total-change')))?.properties,
    ).toMatchObject({ status: 'planned', revision: 3 });
    expect((await deps.graph.getNode(driftOld))?.properties).toEqual(
      driftBeforePageChange?.properties,
    );
  });

  it('enforces namespace authority before the limit and recertifies certified drift rows', async () => {
    const { app, deps, token: adminToken } = await buildTestApp({
      REGISTRY_NAMESPACE_ENFORCEMENT: 'true',
      REGISTRY_NAMESPACES: 'global,team-red,team-blue',
    });
    const v1 = await createOntology(app, adminToken, 'job-ns/v1', ['alpha']);
    const v2 = await createOntology(app, adminToken, 'job-ns/v2', ['beta'], v1.ontology_version);
    await createPolicy(app, adminToken, CERTIFICATION_POLICY_V1, v1.ontology_version);
    await declareCurrent(app, adminToken, v2.ontology_version, 'job-ns-current');

    const { token: blueWriter, principal: bluePrincipal } = await deps.apiKeys.create({
      owner_label: 'blue-writer',
      namespace_id: 'team-blue',
      scopes: ['read', 'write', 'lifecycle', 'revalidation:write'],
    });
    const { token: redKey } = await deps.apiKeys.create({
      owner_label: 'red-revalidation',
      namespace_id: 'team-red',
      scopes: ['revalidation:write'],
    });

    const globalDrift = await certifySkill(
      app,
      adminToken,
      'skill:global-drift-oldest',
      v1.ontology_version,
      CERTIFICATION_POLICY_V1,
    );
    const blueDrift = await certifySkill(
      app,
      blueWriter,
      'skill:blue-drift',
      v1.ontology_version,
      CERTIFICATION_POLICY_V1,
    );
    await patchVersion(deps, globalDrift, (properties) => ({
      ...properties,
      certified_at: '2024-01-01T00:00:00.000Z',
    }));
    await patchVersion(deps, blueDrift, (properties) => ({
      ...properties,
      certified_at: '2025-01-01T00:00:00.000Z',
    }));
    const globalBefore = await deps.graph.getNode(globalDrift);
    const blueBefore = await deps.graph.getNode(blueDrift);
    const scopedImpact = await deps.registryCore.getOntologyRecertificationImpact({
      ontology_kind: 'skill_area',
      lifecycle: 'certified',
      authorized_namespaces: ['team-blue'],
    });
    expect(scopedImpact).toMatchObject({
      evaluated: true,
      total: 1,
      counts: { scanned_count: 2, skipped_count: 1, impacted_count: 1 },
    });
    expect(scopedImpact.items.map((item) => item.publication_urn)).toEqual([blueDrift]);

    const redCreate = await postJson(app, redKey, '/v1/revalidation-jobs', {
      job_id: 'job-ns-red',
      author: 'spoofed',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      limit: 1,
      mode: 'recertify',
    });
    expect(redCreate.status).toBe(201);
    const redExecute = await executeJob(app, redKey, 'job-ns-red');
    expect(redExecute.status).toBe(200);
    const redProps = await jobProperties(redExecute);
    expect(redProps).toMatchObject({
      status: 'completed',
      candidate_count: 0,
      passed_count: 0,
      execution_mode: 'recertify',
    });
    expect((await deps.graph.getNode(blueDrift))?.properties).toEqual(blueBefore?.properties);

    const blueCreate = await postJson(app, blueWriter, '/v1/revalidation-jobs', {
      job_id: 'job-ns-blue',
      author: 'spoofed',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      base_ontology_version: v1.ontology_version,
      limit: 1,
      mode: 'recertify',
    });
    expect(blueCreate.status).toBe(201);
    const blueExecute = await executeJob(app, blueWriter, 'job-ns-blue');
    expect(blueExecute.status).toBe(200);
    const expectedActor = `api_key:${bluePrincipal.id}`;
    const blueProps = await jobProperties(blueExecute);
    expect(blueProps).toMatchObject({
      status: 'completed',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      base_ontology_version: v1.ontology_version,
      mode: 'recertify',
      execution_mode: 'recertify',
      candidate_count: 1,
      passed_count: 1,
      failed_count: 0,
      skipped_count: 0,
      created_by: expectedActor,
      executed_by: expectedActor,
    });

    // The older global drift row is not authorized for blue and cannot starve
    // the blue candidate; the blue recertification rotates evidence and keeps
    // its policy-pinned ontology binding rather than silently rebinding.
    expect((await deps.graph.getNode(globalDrift))?.properties).toEqual(
      globalBefore?.properties,
    );
    const blueAfter = await deps.graph.getNode(blueDrift);
    expect(blueAfter?.properties).toMatchObject({
      lifecycle_status: 'certified',
      certified_by: expectedActor,
      revalidation_status: 'passed',
      certification_ontology_version: v1.ontology_version,
      ontology_version: v1.ontology_version,
    });
    expect(blueAfter?.properties['certified_at']).not.toBe(
      blueBefore?.properties['certified_at'],
    );
    expect(blueAfter?.properties['certification_evidence_sha256']).not.toBe(
      blueBefore?.properties['certification_evidence_sha256'],
    );
  });

  it('preserves exact bound ontology certification evidence on recertify jobs without a required-ontology policy gate', async () => {
    const { app, token, deps } = await buildTestApp();
    const v1 = await createOntology(app, token, 'job-no-gate/v1', ['alpha']);
    const v2 = await createOntology(app, token, 'job-no-gate/v2', ['beta'], v1.ontology_version);
    await createPolicy(app, token, 'job-no-gate/policy', undefined);

    const skillKey = 'skill:no-gate-recert';
    const agentKey = 'agent:no-gate-recert';
    const skillUrn = await certifySkill(
      app,
      token,
      skillKey,
      v1.ontology_version,
      'job-no-gate/policy',
      { explicitOntologyAtCertify: true },
    );
    const agentUrn = await certifyAgent(
      app,
      token,
      agentKey,
      v1.ontology_version,
      'job-no-gate/policy',
      { explicitOntologyAtCertify: true },
    );
    const skillBefore = await deps.graph.getNode(skillUrn);
    const agentBefore = await deps.graph.getNode(agentUrn);
    expect(skillBefore?.properties['certification_ontology_version']).toBe(v1.ontology_version);
    expect(agentBefore?.properties['certification_ontology_version']).toBe(v1.ontology_version);
    await declareCurrent(app, token, v2.ontology_version, 'job-no-gate-current');

    const impactBefore = await app.request(
      '/v1/recertification/ontology-impact?ontology_kind=skill_area',
    );
    expect(impactBefore.status).toBe(200);
    await expect(impactBefore.json()).resolves.toMatchObject({
      evaluated: true,
      total: 2,
      counts: { impacted_count: 2, evidence_invalid_count: 0 },
    });

    const create = await postJson(app, token, '/v1/revalidation-jobs', {
      job_id: 'job-no-gate-recertify',
      author: 'ops',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      limit: 2,
      mode: 'recertify',
    });
    expect(create.status).toBe(201);
    const execute = await executeJob(app, token, 'job-no-gate-recertify');
    expect(execute.status, await execute.clone().text()).toBe(200);
    await expect(jobProperties(execute)).resolves.toMatchObject({
      status: 'completed',
      execution_mode: 'recertify',
      candidate_count: 2,
      passed_count: 2,
      failed_count: 0,
      skipped_count: 0,
    });

    const skillAfter = await deps.graph.getNode(skillUrn);
    const agentAfter = await deps.graph.getNode(agentUrn);
    for (const [before, after] of [
      [skillBefore, skillAfter],
      [agentBefore, agentAfter],
    ] as const) {
      expect(after?.properties).toMatchObject({
        lifecycle_status: 'certified',
        ontology_version: v1.ontology_version,
        certification_ontology_version: v1.ontology_version,
        revalidation_status: 'passed',
      });
      expect(after?.properties['certified_at']).not.toBe(before?.properties['certified_at']);
      expect(after?.properties['certification_evidence_sha256']).not.toBe(
        before?.properties['certification_evidence_sha256'],
      );
    }

    const impactAfter = await app.request(
      '/v1/recertification/ontology-impact?ontology_kind=skill_area',
    );
    expect(impactAfter.status).toBe(200);
    const impactAfterBody = (await impactAfter.json()) as {
      evaluated: boolean;
      total: number;
      counts: Record<string, number>;
      items: Array<{
        publication_urn: string;
        assessment: string;
        bound_ontology_version: string;
        certification_evidence_sha256: string;
      }>;
    };
    expect(impactAfterBody).toMatchObject({
      evaluated: true,
      total: 2,
      counts: { impacted_count: 2, evidence_invalid_count: 0 },
    });
    expect(impactAfterBody.items).toHaveLength(2);
    for (const item of impactAfterBody.items) {
      expect(item).toMatchObject({
        assessment: 'drift_detected',
        bound_ontology_version: v1.ontology_version,
      });
      const expected = item.publication_urn === skillUrn ? skillAfter : agentAfter;
      expect(item.certification_evidence_sha256).toBe(
        expected?.properties['certification_evidence_sha256'],
      );
    }
  });

  it('auto-creates a deterministic planned ontology-impact job on current declarations, replays idempotently, and leaves clear/old replays job-free', async () => {
    const { app, token, deps } = await buildTestApp();
    const v1 = await createOntology(app, token, 'auto-declare/v1', ['alpha']);
    const v2 = await createOntology(app, token, 'auto-declare/v2', ['beta'], v1.ontology_version);
    const v3 = await createOntology(app, token, 'auto-declare/v3', ['gamma'], v2.ontology_version);
    await createPolicy(app, token, CERTIFICATION_POLICY_V1, v1.ontology_version);
    const drift = await certifySkill(
      app,
      token,
      'skill:auto-declare-drift',
      v1.ontology_version,
      CERTIFICATION_POLICY_V1,
    );

    const declareV2 = await postJson(app, token, '/v1/ontology-current', {
      declaration_id: 'auto-declare-v2',
      ontology_kind: 'skill_area',
      expected_current_declaration_sha256: null,
      rationale: 'Declare v2 as current for the automatic job test.',
      action: 'declare',
      ontology_version: v2.ontology_version,
    });
    expect(declareV2.status, await declareV2.clone().text()).toBe(201);
    const bodyV2 = (await declareV2.json()) as {
      created: boolean;
      declaration: {
        declaration_id: string;
        declaration_urn: string;
        declaration_sha256: string;
        declared_by: string;
        ontology_kind: string;
      };
      auto_revalidation_job: {
        created: boolean;
        revalidation_job: { urn: string; properties: Record<string, unknown> };
      } | null;
    };
    expect(bodyV2.created).toBe(true);
    const declaration = bodyV2.declaration;
    const expectedJobId = `ontology-impact-skill_area-${declaration.declaration_sha256}`;
    expect(bodyV2.auto_revalidation_job).not.toBeNull();
    expect(bodyV2.auto_revalidation_job?.created).toBe(true);
    expect(bodyV2.auto_revalidation_job?.revalidation_job).toMatchObject({
      urn: `urn:sg:revalidation-job:${expectedJobId}`,
      properties: {
        job_id: expectedJobId,
        author: declaration.declared_by,
        created_by: declaration.declared_by,
        status: 'planned',
        scope: 'ontology_impact',
        ontology_kind: 'skill_area',
        entity_type: 'all',
        limit: 25,
        mode: 'revalidate',
        origin: 'ontology_current_declaration',
        source_declaration_id: declaration.declaration_id,
        source_declaration_urn: declaration.declaration_urn,
        source_declaration_sha256: declaration.declaration_sha256,
        source_ontology_version: v2.ontology_version,
        revision: 1,
      },
    });

    const replayV2 = await postJson(app, token, '/v1/ontology-current', {
      declaration_id: 'auto-declare-v2',
      ontology_kind: 'skill_area',
      expected_current_declaration_sha256: null,
      rationale: 'Declare v2 as current for the automatic job test.',
      action: 'declare',
      ontology_version: v2.ontology_version,
    });
    expect(replayV2.status).toBe(200);
    await expect(replayV2.json()).resolves.toMatchObject({
      created: false,
      auto_revalidation_job: {
        created: false,
        revalidation_job: { urn: `urn:sg:revalidation-job:${expectedJobId}` },
      },
    });
    expect(await deps.graph.listNodesByType('REVALIDATION_JOB')).toHaveLength(1);

    const listing = await app.request('/v1/revalidation-jobs');
    expect(listing.status).toBe(200);
    await expect(listing.json()).resolves.toMatchObject({
      jobs: [
        {
          urn: `urn:sg:revalidation-job:${expectedJobId}`,
          properties: {
            origin: 'ontology_current_declaration',
            scope: 'ontology_impact',
            ontology_kind: 'skill_area',
          },
        },
      ],
    });

    const execute = await executeJob(app, token, expectedJobId);
    expect(execute.status, await execute.clone().text()).toBe(200);
    await expect(jobProperties(execute)).resolves.toMatchObject({
      status: 'completed',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      candidate_count: 1,
      passed_count: 1,
      execution_mode: 'revalidate',
      current_ontology_version: v2.ontology_version,
      current_ontology_declaration_sha256: declaration.declaration_sha256,
      source_declaration_sha256: declaration.declaration_sha256,
      source_ontology_version: v2.ontology_version,
    });
    expect((await deps.graph.getNode(drift))?.properties).toMatchObject({
      lifecycle_status: 'certified',
      revalidation_status: 'passed',
    });

    // A newer current declaration gets its own deterministic job.
    const declareV3 = await postJson(app, token, '/v1/ontology-current', {
      declaration_id: 'auto-declare-v3',
      ontology_kind: 'skill_area',
      expected_current_declaration_sha256: declaration.declaration_sha256,
      rationale: 'Advance current to v3.',
      action: 'declare',
      ontology_version: v3.ontology_version,
    });
    expect(declareV3.status).toBe(201);
    const bodyV3 = (await declareV3.json()) as {
      declaration: { declaration_sha256: string };
      auto_revalidation_job: { created: boolean; revalidation_job: { urn: string } };
    };
    expect(bodyV3.auto_revalidation_job.created).toBe(true);
    expect(bodyV3.auto_revalidation_job.revalidation_job.urn).toBe(
      `urn:sg:revalidation-job:ontology-impact-skill_area-${bodyV3.declaration.declaration_sha256}`,
    );
    expect(await deps.graph.listNodesByType('REVALIDATION_JOB')).toHaveLength(2);

    // Replaying an old declaration never creates a job or claims the old
    // declaration as current; clearing never creates a job either.
    const oldReplay = await postJson(app, token, '/v1/ontology-current', {
      declaration_id: 'auto-declare-v2',
      ontology_kind: 'skill_area',
      expected_current_declaration_sha256: null,
      rationale: 'Declare v2 as current for the automatic job test.',
      action: 'declare',
      ontology_version: v2.ontology_version,
    });
    expect(oldReplay.status).toBe(200);
    await expect(oldReplay.json()).resolves.toMatchObject({
      created: false,
      auto_revalidation_job: null,
    });
    expect(await deps.graph.listNodesByType('REVALIDATION_JOB')).toHaveLength(2);

    const clear = await postJson(app, token, '/v1/ontology-current', {
      declaration_id: 'auto-declare-clear',
      ontology_kind: 'skill_area',
      expected_current_declaration_sha256: bodyV3.declaration.declaration_sha256,
      rationale: 'Clear current skill-area ontology.',
      action: 'clear',
    });
    expect(clear.status).toBe(201);
    await expect(clear.json()).resolves.toMatchObject({
      created: true,
      auto_revalidation_job: null,
    });
    expect(await deps.graph.listNodesByType('REVALIDATION_JOB')).toHaveLength(2);

    // Registry-shape declarations trigger the matching kind as well.
    const shape = await postJson(app, token, '/v1/ontology-packages', {
      ontology_version: 'auto-declare-shape/v1',
      author: AUTHOR,
      ontology: {
        kind: 'registry_shape',
        concepts: [{ id: 'lifecycle' }],
        disjoint: [],
      },
    });
    expect(shape.status).toBe(201);
    const shapeDeclare = await postJson(app, token, '/v1/ontology-current', {
      declaration_id: 'auto-declare-shape',
      ontology_kind: 'registry_shape',
      expected_current_declaration_sha256: null,
      rationale: 'Declare a registry-shape current ontology.',
      action: 'declare',
      ontology_version: 'auto-declare-shape/v1',
    });
    expect(shapeDeclare.status).toBe(201);
    const shapeBody = (await shapeDeclare.json()) as {
      declaration: { declaration_sha256: string };
      auto_revalidation_job: {
        created: boolean;
        revalidation_job: { urn: string; properties: Record<string, unknown> };
      };
    };
    expect(shapeBody.auto_revalidation_job.created).toBe(true);
    expect(shapeBody.auto_revalidation_job.revalidation_job).toMatchObject({
      urn: `urn:sg:revalidation-job:ontology-impact-registry_shape-${shapeBody.declaration.declaration_sha256}`,
      properties: {
        ontology_kind: 'registry_shape',
        scope: 'ontology_impact',
        source_ontology_version: 'auto-declare-shape/v1',
      },
    });
    expect(await deps.graph.listNodesByType('REVALIDATION_JOB')).toHaveLength(3);
  });

  it('repairs a missing automatic job on declaration replay after a job-write failure', async () => {
    const { app, token, deps } = await buildTestApp();
    const pkg = await createOntology(app, token, 'auto-repair/v1', ['alpha']);
    const request = {
      declaration_id: 'auto-repair-current',
      ontology_kind: 'skill_area',
      expected_current_declaration_sha256: null,
      rationale: 'Declare current and repair automatic job creation on replay.',
      action: 'declare',
      ontology_version: pkg.ontology_version,
    };

    const originalInsert = deps.graph.insertNodeIfAbsent.bind(deps.graph);
    let failedOnce = false;
    deps.graph.insertNodeIfAbsent = async (node) => {
      if (!failedOnce && node.entity_type === 'REVALIDATION_JOB') {
        failedOnce = true;
        throw new Error('injected automatic job write failure');
      }
      return await originalInsert(node);
    };
    let failed: Response;
    try {
      failed = await postJson(app, token, '/v1/ontology-current', request);
    } finally {
      deps.graph.insertNodeIfAbsent = originalInsert;
    }
    expect(failedOnce).toBe(true);
    expect(failed.status).toBe(500);
    await expect(failed.json()).resolves.toMatchObject({
      error: { code: 'INTERNAL_ERROR' },
    });
    expect(await deps.graph.listNodesByType('REVALIDATION_JOB')).toEqual([]);
    const currentAfterFailure = await app.request('/v1/ontology-current');
    const currentBody = (await currentAfterFailure.json()) as {
      ontology_current: Array<{
        ontology_kind: string;
        status: string;
        current_declaration: { declaration_id: string; declaration_sha256: string } | null;
      }>;
    };
    const skillStatus = currentBody.ontology_current.find(
      (entry) => entry.ontology_kind === 'skill_area',
    );
    expect(skillStatus).toMatchObject({
      status: 'declared',
      current_declaration: { declaration_id: 'auto-repair-current' },
    });
    const declarationSha = String(skillStatus?.current_declaration?.declaration_sha256);

    const replay = await postJson(app, token, '/v1/ontology-current', request);
    expect(replay.status).toBe(200);
    const replayBody = (await replay.json()) as {
      created: boolean;
      auto_revalidation_job: {
        created: boolean;
        revalidation_job: { urn: string };
      };
    };
    expect(replayBody.created).toBe(false);
    expect(replayBody.auto_revalidation_job).toMatchObject({
      created: true,
      revalidation_job: {
        urn: `urn:sg:revalidation-job:ontology-impact-skill_area-${declarationSha}`,
      },
    });
    expect(await deps.graph.listNodesByType('REVALIDATION_JOB')).toHaveLength(1);

    const replayAgain = await postJson(app, token, '/v1/ontology-current', request);
    expect(replayAgain.status).toBe(200);
    await expect(replayAgain.json()).resolves.toMatchObject({
      created: false,
      auto_revalidation_job: { created: false },
    });
    expect(await deps.graph.listNodesByType('REVALIDATION_JOB')).toHaveLength(1);
  });

  it('maps a pre-existing conflicting deterministic automatic job to 409 without overwriting it', async () => {
    const { app, token, deps } = await buildTestApp();
    const pkg = await createOntology(app, token, 'auto-conflict/v1', ['alpha']);
    const request = {
      declaration_id: 'auto-conflict-current',
      ontology_kind: 'skill_area',
      expected_current_declaration_sha256: null,
      rationale: 'Declare current then simulate a conflicting reserved job record.',
      action: 'declare',
      ontology_version: pkg.ontology_version,
    };
    const originalInsert = deps.graph.insertNodeIfAbsent.bind(deps.graph);
    let failedOnce = false;
    deps.graph.insertNodeIfAbsent = async (node) => {
      if (!failedOnce && node.entity_type === 'REVALIDATION_JOB') {
        failedOnce = true;
        throw new Error('injected automatic job write failure');
      }
      return await originalInsert(node);
    };
    try {
      const failed = await postJson(app, token, '/v1/ontology-current', request);
      expect(failed.status).toBe(500);
    } finally {
      deps.graph.insertNodeIfAbsent = originalInsert;
    }
    const currentResponse = await app.request('/v1/ontology-current');
    const currentBody = (await currentResponse.json()) as {
      ontology_current: Array<{
        ontology_kind: string;
        current_declaration: { declaration_sha256: string } | null;
      }>;
    };
    const sha = String(
      currentBody.ontology_current.find((entry) => entry.ontology_kind === 'skill_area')
        ?.current_declaration?.declaration_sha256,
    );
    const conflictingJobId = `ontology-impact-skill_area-${sha}`;
    await deps.graph.upsertNode({
      urn: revalidationJobUrn(conflictingJobId),
      entity_type: 'REVALIDATION_JOB',
      properties: {
        job_id: conflictingJobId,
        author: 'other-actor',
        created_by: 'other-actor',
        status: 'planned',
        scope: 'due',
        entity_type: 'all',
        limit: 5,
        mode: 'revalidate',
        revision: 1,
        created_at: new Date().toISOString(),
      },
    });

    const replay = await postJson(app, token, '/v1/ontology-current', request);
    expect(replay.status).toBe(409);
    await expect(replay.json()).resolves.toMatchObject({
      error: { code: 'REVALIDATION_JOB_CREATE_CONFLICT' },
    });
    const stillConflicting = await deps.graph.getNode(revalidationJobUrn(conflictingJobId));
    expect(stillConflicting?.properties).toMatchObject({
      author: 'other-actor',
      scope: 'due',
      limit: 5,
    });
    expect(await deps.graph.listNodesByType('REVALIDATION_JOB')).toHaveLength(1);
  });

  it('fails closed and returns the job to planned when impact is unevaluable, too large, or changes across pages', async () => {
    const { app, token, deps } = await buildTestApp();
    const v1 = await createOntology(app, token, 'job-fail/v1', ['alpha']);
    const v2 = await createOntology(app, token, 'job-fail/v2', ['beta'], v1.ontology_version);
    await createPolicy(app, token, CERTIFICATION_POLICY_V1, v1.ontology_version);
    const drift = await certifySkill(
      app,
      token,
      'skill:fail-closed-drift',
      v1.ontology_version,
      CERTIFICATION_POLICY_V1,
    );
    const driftBefore = await deps.graph.getNode(drift);

    // Current ontology is undeclared: execution fails closed without writes
    // and releases the revisioned claim back to planned.
    const create = await postJson(app, token, '/v1/revalidation-jobs', {
      job_id: 'job-undeclared',
      author: 'ops',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      mode: 'recertify',
    });
    expect(create.status).toBe(201);
    const undeclaredExecute = await executeJob(app, token, 'job-undeclared');
    expect(undeclaredExecute.status).toBe(409);
    await expect(undeclaredExecute.json()).resolves.toMatchObject({
      error: { code: 'ONTOLOGY_IMPACT_NOT_EVALUATED' },
    });
    const released = (await deps.graph.getNode(revalidationJobUrn('job-undeclared')))?.properties;
    expect(released).toMatchObject({
      status: 'planned',
      revision: 3,
    });
    expect(released).not.toHaveProperty('execution_started_at');
    expect((await deps.graph.getNode(drift))?.properties).toEqual(driftBefore?.properties);

    // Once current is declared the released job can be retried and completes.
    await declareCurrent(app, token, v2.ontology_version, 'job-fail-current');
    const retry = await executeJob(app, token, 'job-undeclared');
    expect(retry.status, await retry.clone().text()).toBe(200);
    await expect(jobProperties(retry)).resolves.toMatchObject({
      status: 'completed',
      candidate_count: 1,
      passed_count: 1,
      execution_mode: 'recertify',
    });

    // Evaluation-budget failures map to 413 and also release the claim.
    const createLarge = await postJson(app, token, '/v1/revalidation-jobs', {
      job_id: 'job-too-large',
      author: 'ops',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
    });
    expect(createLarge.status).toBe(201);
    const originalImpact = deps.registryCore.getOntologyRecertificationImpact.bind(
      deps.registryCore,
    );
    const tooLarge = vi
      .spyOn(deps.registryCore, 'getOntologyRecertificationImpact')
      .mockRejectedValueOnce(
        new RegistryCoreError(
          'ONTOLOGY_RECERTIFICATION_IMPACT_TOO_LARGE',
          'Ontology recertification impact scope is too large.',
        ),
      );
    const tooLargeExecute = await executeJob(app, token, 'job-too-large');
    tooLarge.mockRestore();
    expect(tooLargeExecute.status).toBe(413);
    await expect(tooLargeExecute.json()).resolves.toMatchObject({
      error: { code: 'ONTOLOGY_RECERTIFICATION_IMPACT_TOO_LARGE' },
    });
    expect((await deps.graph.getNode(revalidationJobUrn('job-too-large')))?.properties).toMatchObject({
      status: 'planned',
      revision: 3,
    });

    // A multi-page selection whose impact total changes between pages fails
    // closed before executing any candidate.
    const createPage = await postJson(app, token, '/v1/revalidation-jobs', {
      job_id: 'job-page-change',
      author: 'ops',
      scope: 'ontology_impact',
      ontology_kind: 'skill_area',
      limit: 2,
      mode: 'revalidate',
    });
    expect(createPage.status).toBe(201);
    const driftBeforePage = await deps.graph.getNode(drift);
    const pageSpy = vi
      .spyOn(deps.registryCore, 'getOntologyRecertificationImpact')
      .mockImplementation(async (input) => {
        const result = await originalImpact(input);
        if (input.offset === 0) {
          return { ...result, total: 201, limit: 200 };
        }
        return { ...result, total: 202, limit: 200 };
      });
    const pageExecute = await executeJob(app, token, 'job-page-change');
    pageSpy.mockRestore();
    expect(pageExecute.status).toBe(409);
    await expect(pageExecute.json()).resolves.toMatchObject({
      error: { code: 'ONTOLOGY_IMPACT_NOT_EVALUATED' },
    });
    expect((await deps.graph.getNode(revalidationJobUrn('job-page-change')))?.properties).toMatchObject({
      status: 'planned',
      revision: 3,
    });
    expect((await deps.graph.getNode(drift))?.properties).toEqual(
      driftBeforePage?.properties,
    );

    // Malformed legacy-style ontology-impact jobs without a revision are
    // rejected before claiming.
    await deps.graph.upsertNode({
      urn: revalidationJobUrn('job-legacy-no-revision'),
      entity_type: 'REVALIDATION_JOB',
      properties: {
        job_id: 'job-legacy-no-revision',
        author: 'ops',
        status: 'planned',
        scope: 'ontology_impact',
        entity_type: 'all',
        limit: 25,
        created_at: new Date().toISOString(),
      },
    });
    const legacyExecute = await executeJob(app, token, 'job-legacy-no-revision');
    expect(legacyExecute.status).toBe(409);
    await expect(legacyExecute.json()).resolves.toMatchObject({
      error: { code: 'REVALIDATION_JOB_EXECUTE_CONFLICT' },
    });
    expect(
      (await deps.graph.getNode(revalidationJobUrn('job-legacy-no-revision')))?.properties,
    ).toMatchObject({ status: 'planned' });
  });
});
