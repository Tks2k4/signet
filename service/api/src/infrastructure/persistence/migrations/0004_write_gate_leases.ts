export const migration_0004_write_gate_leases = {
  id: '0004_write_gate_leases',
  up: [
    // Optional storage-backed writer lease for GraphWriteGate when independent
    // API processes/Worker isolates share one SQL database.
    `CREATE TABLE IF NOT EXISTS write_gate_leases (
  lease_key TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  expires_at_ms BIGINT NOT NULL
);`,
  ],
};
