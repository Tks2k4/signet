import type {
  GraphWriteLease,
} from '../../../../registry/application/services/graph-write-gate.js';
import type { DbProvider } from './db-provider.js';

/**
 * SQL-backed exclusive lease for GraphWriteGate (SQLite, Postgres, and D1 via
 * the shared Db provider). Migration 0004 creates the single-row-per-key
 * `write_gate_leases` table; acquire/renew/release are atomic conditional SQL
 * statements so independent API processes or Worker isolates sharing one
 * database serialize wrapped graph/CAS writes and guarded reclamation
 * deletion.
 *
 * This is a cooperative lease lock for writers that use the same gate/lease
 * store. It does not fence direct out-of-band storage writers or non-
 * transactional graph/CAS backends, and relies on bounded TTLs plus
 * synchronized clocks.
 */
export class SqlGraphWriteLease implements GraphWriteLease {
  constructor(private readonly dbProvider: DbProvider) {}

  async acquire(input: {
    lease_key: string;
    owner_id: string;
    now_ms: number;
    ttl_ms: number;
  }): Promise<boolean> {
    await this.dbProvider.ready();
    const db = await this.dbProvider.getDb();
    const expiresAt = input.now_ms + input.ttl_ms;
    const rows = await db.all<Array<{ owner_id: string }>>(
      `INSERT INTO write_gate_leases (lease_key, owner_id, expires_at_ms)
       VALUES (?, ?, ?)
       ON CONFLICT(lease_key) DO UPDATE SET
         owner_id = excluded.owner_id,
         expires_at_ms = excluded.expires_at_ms
       WHERE write_gate_leases.expires_at_ms <= ?
       RETURNING owner_id`,
      input.lease_key,
      input.owner_id,
      expiresAt,
      input.now_ms,
    );
    return rows.length === 1 && rows[0]?.owner_id === input.owner_id;
  }

  async renew(input: {
    lease_key: string;
    owner_id: string;
    now_ms: number;
    ttl_ms: number;
  }): Promise<boolean> {
    await this.dbProvider.ready();
    const db = await this.dbProvider.getDb();
    const expiresAt = input.now_ms + input.ttl_ms;
    const rows = await db.all<Array<{ owner_id: string }>>(
      `UPDATE write_gate_leases
       SET expires_at_ms = ?
       WHERE lease_key = ? AND owner_id = ?
       RETURNING owner_id`,
      expiresAt,
      input.lease_key,
      input.owner_id,
    );
    return rows.length === 1 && rows[0]?.owner_id === input.owner_id;
  }

  async release(input: { lease_key: string; owner_id: string }): Promise<void> {
    await this.dbProvider.ready();
    const db = await this.dbProvider.getDb();
    await db.run(
      `DELETE FROM write_gate_leases
       WHERE lease_key = ? AND owner_id = ?`,
      input.lease_key,
      input.owner_id,
    );
  }
}
