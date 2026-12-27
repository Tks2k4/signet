import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  FsCasArtifactStore,
  S3CasArtifactStore,
  artifactRetentionBlocksDeletion,
} from '../../../registry/domain/signet/db/graph/freeform/registry/artifact-store.js';

const tempDirs: string[] = [];

async function makeTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'signet-artifact-delete-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe('FsCasArtifactStore deletion', () => {
  it('deletes by digest idempotently and rejects malformed keys', async () => {
    const dir = await makeTempDir();
    const store = new FsCasArtifactStore(dir);
    const rec = await store.put({ bytes: Buffer.from('delete-me', 'utf8') });
    const sibling = await store.put({ bytes: Buffer.from('keep-me', 'utf8') });

    await expect(store.deleteBySha256(rec.sha256)).resolves.toEqual({
      status: 'deleted',
      sha256: rec.sha256,
    });
    await expect(store.getBySha256(rec.sha256)).resolves.toBeNull();
    await expect(store.deleteBySha256(rec.sha256)).resolves.toEqual({
      status: 'not_found',
      sha256: rec.sha256,
    });
    for (const payload of ['../../etc/passwd', rec.sha256.toUpperCase(), '']) {
      await expect(store.deleteBySha256(payload)).resolves.toEqual({
        status: 'not_found',
        sha256: payload,
      });
    }
    expect((await store.getBySha256(sibling.sha256))?.digest_verified).toBe(true);
  });
});

type FakeLockState = {
  retention?: { mode: string; until?: Date | string };
  legalHold?: 'ON' | 'OFF';
  legalHoldStatus?: unknown;
  retentionError?: string;
  legalHoldError?: string;
  deleteError?: string;
};

class FakeS3DeleteClient {
  readonly objects = new Map<string, Uint8Array>();
  readonly locks = new Map<string, FakeLockState>();
  readonly commands: string[] = [];

  async send(command: unknown) {
    const commandValue = command as {
      constructor: { name: string };
      input: Record<string, unknown>;
    };
    const name = commandValue.constructor.name;
    const input = commandValue.input;
    this.commands.push(name);
    if (name === 'PutObjectCommand') {
      const key = String(input['Key']);
      const body = input['Body'];
      this.objects.set(key, body instanceof Uint8Array ? body : new Uint8Array());
      return {};
    }
    if (name === 'GetObjectRetentionCommand') {
      const key = String(input['Key']);
      if (!this.objects.has(key)) throw namedError('NoSuchKey');
      const state = this.locks.get(key);
      if (state?.retentionError) throw namedError(state.retentionError);
      if (!state?.retention) throw namedError('NoSuchObjectLockConfiguration');
      return {
        Retention: {
          Mode: state.retention.mode,
          ...(state.retention.until !== undefined
            ? { RetainUntilDate: state.retention.until }
            : {}),
        },
      };
    }
    if (name === 'GetObjectLegalHoldCommand') {
      const key = String(input['Key']);
      if (!this.objects.has(key)) throw namedError('NoSuchKey');
      const state = this.locks.get(key);
      if (state?.legalHoldError) throw namedError(state.legalHoldError);
      if (state?.legalHoldStatus !== undefined) {
        return { LegalHold: { Status: state.legalHoldStatus } };
      }
      if (!state?.legalHold) throw namedError('NoSuchObjectLockConfiguration');
      return { LegalHold: { Status: state.legalHold } };
    }
    if (name === 'DeleteObjectCommand') {
      const key = String(input['Key']);
      const state = this.locks.get(key);
      if (state?.deleteError) throw namedError(state.deleteError);
      this.objects.delete(key);
      return {};
    }
    if (name === 'GetObjectCommand') {
      const key = String(input['Key']);
      const body = this.objects.get(key);
      if (!body) throw namedError('NoSuchKey');
      return {
        Body: { transformToByteArray: async () => body },
        ContentLength: body.byteLength,
      };
    }
    throw new Error(`Unexpected command: ${name}`);
  }
}

function namedError(name: string) {
  const err = new Error(name);
  err.name = name;
  return err;
}

function makeS3Store() {
  const fake = new FakeS3DeleteClient();
  const store = new S3CasArtifactStore({
    bucket: 'registry-artifacts',
    prefix: 'signet/dev',
    client: fake,
  });
  return { fake, store };
}

describe('S3CasArtifactStore deletion and WORM guards', () => {
  it('deletes unlocked objects after checking retention and legal hold', async () => {
    const { fake, store } = makeS3Store();
    const rec = await store.put({ bytes: Buffer.from('unlocked', 'utf8') });
    fake.commands.length = 0;

    await expect(store.deleteBySha256(rec.sha256)).resolves.toEqual({
      status: 'deleted',
      sha256: rec.sha256,
    });
    expect(fake.commands).toEqual([
      'GetObjectRetentionCommand',
      'GetObjectLegalHoldCommand',
      'DeleteObjectCommand',
    ]);
    expect(await store.getBySha256(rec.sha256)).toBeNull();
  });

  it('blocks legal holds and active compliance/governance retention before DeleteObject', async () => {
    const { fake, store } = makeS3Store();
    const hold = await store.put({ bytes: Buffer.from('legal-hold', 'utf8') });
    const compliance = await store.put({ bytes: Buffer.from('compliance', 'utf8') });
    const governance = await store.put({ bytes: Buffer.from('governance', 'utf8') });
    fake.locks.set(`signet/dev/${hold.sha256.slice(0, 2)}/${hold.sha256}`, {
      legalHold: 'ON',
    });
    fake.locks.set(`signet/dev/${compliance.sha256.slice(0, 2)}/${compliance.sha256}`, {
      retention: { mode: 'COMPLIANCE', until: '2999-01-01T00:00:00.000Z' },
      legalHold: 'OFF',
    });
    fake.locks.set(`signet/dev/${governance.sha256.slice(0, 2)}/${governance.sha256}`, {
      retention: { mode: 'GOVERNANCE', until: '2999-01-01T00:00:00.000Z' },
      legalHold: 'OFF',
    });

    await expect(store.deleteBySha256(hold.sha256)).resolves.toMatchObject({
      status: 'locked',
      reason: 'legal_hold',
    });
    await expect(store.deleteBySha256(compliance.sha256)).resolves.toMatchObject({
      status: 'locked',
      reason: 'retention_active',
      retention: { mode: 'COMPLIANCE' },
    });
    await expect(store.deleteBySha256(governance.sha256)).resolves.toMatchObject({
      status: 'locked',
      reason: 'retention_active',
      retention: { mode: 'GOVERNANCE' },
    });
    expect(fake.commands.some((name) => name === 'DeleteObjectCommand')).toBe(false);
    expect((await store.getBySha256(hold.sha256))?.digest_verified).toBe(true);
    expect((await store.getBySha256(compliance.sha256))?.digest_verified).toBe(true);
    expect((await store.getBySha256(governance.sha256))?.digest_verified).toBe(true);
  });

  it('deletes after governance retention expires', async () => {
    const { fake, store } = makeS3Store();
    const rec = await store.put({ bytes: Buffer.from('expired-lock', 'utf8') });
    fake.locks.set(`signet/dev/${rec.sha256.slice(0, 2)}/${rec.sha256}`, {
      retention: { mode: 'GOVERNANCE', until: '2000-01-01T00:00:00.000Z' },
      legalHold: 'OFF',
    });
    await expect(store.deleteBySha256(rec.sha256)).resolves.toEqual({
      status: 'deleted',
      sha256: rec.sha256,
    });
  });

  it('fails closed when retention or legal-hold state cannot be verified', async () => {
    const { fake, store } = makeS3Store();
    const rec = await store.put({ bytes: Buffer.from('unknown-lock', 'utf8') });
    const key = `signet/dev/${rec.sha256.slice(0, 2)}/${rec.sha256}`;
    fake.locks.set(key, { retentionError: 'AccessDenied' });
    fake.commands.length = 0;
    await expect(store.deleteBySha256(rec.sha256)).resolves.toEqual({
      status: 'locked',
      sha256: rec.sha256,
      reason: 'retention_unknown',
    });
    expect(fake.commands).not.toContain('DeleteObjectCommand');
    expect((await store.getBySha256(rec.sha256))?.digest_verified).toBe(true);

    // A missing retention configuration must not let a LegalHold read failure
    // fall through to deletion.
    fake.locks.set(key, { legalHold: 'ON', legalHoldError: 'AccessDenied' });
    fake.commands.length = 0;
    await expect(store.deleteBySha256(rec.sha256)).resolves.toMatchObject({
      status: 'locked',
      sha256: rec.sha256,
      reason: 'retention_unknown',
    });
    expect(fake.commands).not.toContain('DeleteObjectCommand');
    expect((await store.getBySha256(rec.sha256))?.digest_verified).toBe(true);

    await expect(store.inspectDeletionRetention(rec.sha256)).resolves.toMatchObject({
      status: 'locked',
      reason: 'retention_unknown',
    });
  });

  it('fails closed on unrecognized retention shapes and legal-hold status', async () => {
    const { fake, store } = makeS3Store();
    const rec = await store.put({ bytes: Buffer.from('malformed-lock', 'utf8') });
    const key = `signet/dev/${rec.sha256.slice(0, 2)}/${rec.sha256}`;
    fake.locks.set(key, {
      retention: { mode: 'UNKNOWN', until: '2999-01-01T00:00:00.000Z' },
      legalHoldStatus: 'OFF',
    });
    await expect(store.deleteBySha256(rec.sha256)).resolves.toMatchObject({
      status: 'locked',
      reason: 'retention_unknown',
    });
    fake.locks.set(key, {
      retention: { mode: 'GOVERNANCE' },
      legalHoldStatus: 'OFF',
    });
    await expect(store.deleteBySha256(rec.sha256)).resolves.toMatchObject({
      status: 'locked',
      reason: 'retention_active',
    });
    fake.locks.set(key, {
      retention: { mode: 'GOVERNANCE', until: '2999-01-01T00:00:00.000Z' },
      legalHoldStatus: 'MAYBE',
    });
    fake.commands.length = 0;
    await expect(store.deleteBySha256(rec.sha256)).resolves.toMatchObject({
      status: 'locked',
      reason: 'retention_unknown',
    });
    expect(fake.commands).not.toContain('DeleteObjectCommand');
    expect((await store.getBySha256(rec.sha256))?.digest_verified).toBe(true);
  });

  it('reports missing objects and malformed digests idempotently', async () => {
    const { fake, store } = makeS3Store();
    await expect(store.deleteBySha256('f'.repeat(64))).resolves.toEqual({
      status: 'not_found',
      sha256: 'f'.repeat(64),
    });
    expect(fake.commands).toEqual(['GetObjectRetentionCommand']);

    fake.commands.length = 0;
    await expect(store.deleteBySha256('../../etc/passwd')).resolves.toEqual({
      status: 'not_found',
      sha256: '../../etc/passwd',
    });
    expect(fake.commands).toEqual([]);
  });

  it('maps DeleteObject disappearance and lock-race denials fail-closed', async () => {
    const { fake, store } = makeS3Store();
    const rec = await store.put({ bytes: Buffer.from('race', 'utf8') });
    const key = `signet/dev/${rec.sha256.slice(0, 2)}/${rec.sha256}`;
    fake.locks.set(key, { deleteError: 'NoSuchKey' });
    await expect(store.deleteBySha256(rec.sha256)).resolves.toEqual({
      status: 'not_found',
      sha256: rec.sha256,
    });
    fake.locks.set(key, { deleteError: 'AccessDenied' });
    await expect(store.deleteBySha256(rec.sha256)).resolves.toEqual({
      status: 'locked',
      sha256: rec.sha256,
      reason: 'retention_unknown',
    });
  });
});

describe('artifactRetentionBlocksDeletion', () => {
  it('treats legal holds and active windows as blocking', () => {
    const now = Date.parse('2026-01-01T00:00:00.000Z');
    expect(artifactRetentionBlocksDeletion({ mode: null }, now)).toBe(false);
    expect(artifactRetentionBlocksDeletion({ mode: null, legal_hold: true }, now)).toBe(true);
    expect(artifactRetentionBlocksDeletion({ mode: 'COMPLIANCE' }, now)).toBe(true);
    expect(
      artifactRetentionBlocksDeletion(
        { mode: 'GOVERNANCE', retain_until: '2027-01-01T00:00:00.000Z' },
        now,
      ),
    ).toBe(true);
    expect(
      artifactRetentionBlocksDeletion(
        { mode: 'GOVERNANCE', retain_until: '2025-01-01T00:00:00.000Z' },
        now,
      ),
    ).toBe(false);
    expect(artifactRetentionBlocksDeletion({ mode: 'GOVERNANCE' }, now)).toBe(true);
    expect(
      artifactRetentionBlocksDeletion({ mode: 'UNKNOWN' as never }, now),
    ).toBe(true);
  });
});
