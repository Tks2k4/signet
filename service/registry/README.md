## `service/registry` — Canonical Internal Registry Core

This module is the **canonical internal domain/application layer** for the registry.

It owns:
- registry semantics for agents and skills
- the certification state machine (draft/validated/rejected/published/certified/deprecated/revoked/archived) with full agent parity
- W3C SHACL policy validation (authored Turtle + legacy JSON shape documents), ontology validation of `capability_claims`, advisory LLM validation, and the human review workflow
- semantic compiler ingestion and the de facto vocabulary store
- RFC 8785 (JCS) + RDFC-1.0 canonicalization and dual detached signatures
  (Ed25519/Ed448/RSA/ECDSA + ML-DSA-65 PQC; strict key/algorithm binding)
- trust-root lifecycle: trusted public keys with rotation policy (algorithm
  and window validation, supersession chains with immutable rotation
  evidence, two-phase signature trust — attach-now vs verify-at-signing-time,
  revocation immediate everywhere) and the trust-root-posture report
- transparency trust: logs, witnesses (independence + distinct quorum),
  checkpoints, observations, fail-closed gossip provenance, reconciliation
- PROV-O provenance modeling and the internal governance Merkle log
- time-aware platform object semantics for commits, refs, tags, workspaces, manifests, retention roots, and GC jobs
- graph + CAS orchestration
- validation and idempotency rules
- persistence abstractions over graph and artifact stores

It does **not** own:
- the public management-plane HTTP contract
- MCP protocol exposure
- direct warehouse query execution

### Current role in the system
- `service/api` is the external management plane
- `service/mcp` is the AI-facing plane
- both should consume shared registry logic rooted here

### Shared runtime expectation
For local development, `service/api` and `service/mcp` should point at the same registry graph/CAS state:
- graph metadata:
  - default: `data/registry/graph/registry-state.json` (local JSON-file backend)
  - optional: Fuseki-backed `sparql` using the `registry` dataset
- artifacts:
  - `data/registry/objects/`

### Current runtime and storage seams
Graph backends:
- in-memory graph store
- SPARQL/Jena-Fuseki graph store
- JSON-file graph store (the API local default)
- D1 graph store (Cloudflare-native lane: Workers binding or REST)

Artifact storage:
- filesystem CAS under `data/registry/objects/` (local default)
- S3/R2 CAS with per-artifact WORM (Object Lock) reporting

### Local operator path
This area is usually exercised through the public planes, not run directly.

For local work:

```bash
cd signet/infra
make up
```

Related runtime surfaces:
- `service/api` on `http://localhost:3100`
- `service/mcp` on `http://localhost:3000`
- optional local Fuseki on `http://localhost:3030`

### Where to start
- domain + storage model: `domain/signet/`
- shared internal registry core: `application/`
- time-aware internal module: `application/time-aware/`
- graph adapters: `domain/signet/db/graph/freeform/registry/`
- topology doc: `docs/service-map.md`
- registry model doc: `docs/registry-model.md`

### First time-aware capabilities
Current time-aware slice:
- commits
- refs
- tags
- workspaces
- artifact manifests and blobs
- retention roots
- GC jobs

The shared time-aware core now supports:
- commit lineage through parent relationships
- commit-attached manifests and blob reachability
- first-class temporal metadata on refs, tags, and workspaces
  (`transaction_time`, `valid_from`, `valid_to`; validated ISO-like windows;
  pointer-aware list/detail/retention filtering)
- GC reclamation governance: policy-package `reclamation_approval` rules
  (quorum, unsigned/signed enforcement, optional allowlisted approver key
  refs) snapshotted on jobs, and signed approval evidence (trusted-key signatures or
  keyless/Fulcio bundles stored in time-aware CAS with identity/issuer/bundle
  digest metadata) verified with the shared strict detached-signature verifier
  or keyless trust policy and re-verified on preview/reclaim (trusted-key
  revocation and signer key/identity reuse fail closed; keyless validity is
  anchored at the recorded approval time)
- mutable ref pointer moves with optimistic `expected_version`, optimistic
  `POINTER_HISTORY` version allocation via `insertNodeIfAbsent`, exact-snapshot
  `replaceNodeIfUnchanged` CAS for ref node advancement, bounded convergence
  reconciliation of target/history edges (stale replays cannot roll back newer
  moves; multi-step graph updates are idempotent-convergent, not a single
  transaction), validated legacy baseline capture/relinking, and version-sorted
  append-only history reads
- commit-backed temporal query operators:
  - `valid_at`
  - `transaction_as_of`
- retention-root reachability analysis across:
  - direct kept commits/blobs
  - inherited commit ancestry
  - commit-linked manifests and blobs

The current public management-plane exposure through `service/api` includes:
- API-only manifest-first authoring creates (`POST /v1/time-aware/manifests`, `/commits`, `/retention-roots`, `/refs`, `/tags`, `/workspaces`) with edge-aware idempotency/conflict handling and referenced-target validation
- read-side commit/ref/tag/workspace details
- filtered pointer queries over commit visibility
- retention-root analysis
- draft workspace creation from ref

The core create methods now validate referenced targets (parent commits/manifests, pointer target/base commits, retained commits/blobs), validate commit temporal metadata, and compare manifest blob edges and retention-root kept-object edges on idempotent replay (conflicting re-creates fail closed with `*_CREATE_CONFLICT`); manifest blobs are persisted to CAS before graph node/edge materialization.

### Current residual gaps
Still intentionally incomplete:
- mutable ref pointer history/versioning and versioned workspace lifecycle transitions/history (`active`/`promoted`/`abandoned`/`expired`, validated ISO-like `expires_at`, expiry-guarded explicit terminal `expired` transitions, legacy baseline capture, GC blockers exclude explicit terminal `promoted`/`abandoned`/`expired` workspaces while legacy/unknown statuses and active-not-transitioned workspaces block fail-safe) are implemented; scheduled/automatic expiry sweeps or additional workspace lifecycle states remain future work (first-class pointer temporal metadata is implemented)
- manifest detail reads (contained blobs and including commits) and GC job detail reads (linked retention roots and plan-only execution state) are implemented; immutable GC execution history and optimistic replanning are implemented (`GC_JOB_EXECUTION` snapshots, `POST /v1/time-aware/gc-jobs/:jobId/execute`, `POST /v1/time-aware/gc-jobs/:jobId/replan`, `GET /v1/time-aware/gc-jobs/:jobId/executions`); governed physical blob reclamation is implemented with deterministic preview digests, global CAS reference/WORM guards, immutable `GC_JOB_RECLAMATION` attempt records, tombstoned blob nodes, terminal `reclaimed` job state, crash-safe pending-claim recovery, a `GraphWriteGate` serializing wrapped graph/CAS writes with guarded deletion (in-process by default; opt-in SQL/D1 exclusive lease via `WRITE_GATE_LEASE_ENABLED` coordinates cooperating API processes/Worker isolates sharing one database, while direct out-of-band writers and non-transactional storage remain outside scope), and an optional per-job approval gate (`reclamation_approval_required` latest-decision mode, `reclamation_approval_quorum` 1..10 distinct-approver quorum, named `reclamation_approval_policy_id` resolved from boot-validated `GC_RECLAMATION_APPROVAL_POLICIES`, or registered policy-package `reclamation_approval_policy_version` rule snapshotting quorum/signature requirement/allowed signer keys/policy digest; optional per-job signature enforcement; immutable `GC_JOB_RECLAMATION_APPROVAL` decisions via `POST|GET /v1/time-aware/gc-jobs/:jobId/reclamation-approvals`, optional canonical-JCS signed approval evidence accepting trusted-key signatures or keyless/Fulcio bundles (keyless bundles stored in time-aware CAS with identity/issuer/bundle digest metadata, live-clock validity at submit, re-verified anchored at recorded approval time, identity checked against allowed key refs) verified at submit and re-verified on preview/reclaim with revocation fail-closed and distinct signer keys/identities across quorum approvers, digest/execution-version binding, per-approver latest decisions in quorum mode, approver separation, stale-approval invalidation, preview approval mode/quorum/approvers/policy version/digest/signature requirement/allowed keys/verified signature posture, `GC_RECLAMATION_APPROVAL_REQUIRED`) (`GET /v1/time-aware/gc-jobs/:jobId/reclamation-preview`, `POST /v1/time-aware/gc-jobs/:jobId/reclaim`, `GET /v1/time-aware/gc-jobs/:jobId/reclamations`); graph metadata nodes (commits/manifests/roots/etc.) are never deleted; read-only reclamation preview/history/approval-history parity is exposed through MCP, TS/Python SDK, CLI, and webapp `/retention` while approval decision writes and reclamation writes stay API-only
- retention analysis is descriptive; GC planning preview, plan-only execution history/replanning, and explicit guarded blob reclamation are implemented (blob bytes only; metadata remains as tombstones)

### Validation today
Validation currently happens through:
- `service/api` tests
- `service/mcp` tests
- optional live SPARQL API e2e path
