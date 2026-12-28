import { cfAccessHeaders, type Env } from './config/env.js';
import { HttpRegistryOperatorApiClient } from './clients/api.js';

export type TimeAwareAction =
  | 'commits-list'
  | 'commits-get'
  | 'refs-list'
  | 'refs-get'
  | 'refs-history'
  | 'tags-list'
  | 'tags-get'
  | 'workspaces-list'
  | 'workspaces-get'
  | 'workspaces-history'
  | 'manifests-list'
  | 'manifests-get'
  | 'retention-roots-list'
  | 'retention-roots-analysis'
  | 'retention-roots-gc-plan'
  | 'gc-jobs-list'
  | 'gc-jobs-get'
  | 'gc-jobs-executions'
  | 'gc-jobs-reclamation-preview'
  | 'gc-jobs-reclamations'
  | 'gc-jobs-reclamation-approvals';

export type TimeAwareCliArgs = Record<string, string | boolean | string[] | undefined>;

export type RunTimeAwareOptions = {
  fetchFn?: typeof fetch;
  log?: (line: string) => void;
};

const RESOURCE_ACTIONS: Record<string, readonly string[]> = {
  commits: ['list', 'get'],
  refs: ['list', 'get', 'history'],
  tags: ['list', 'get'],
  workspaces: ['list', 'get', 'history'],
  manifests: ['list', 'get'],
  'retention-roots': ['list', 'analysis', 'gc-plan'],
  'gc-jobs': [
    'list',
    'get',
    'executions',
    'reclamation-preview',
    'reclamations',
    'reclamation-approvals',
  ],
};

export const TIME_AWARE_USAGE: Record<TimeAwareAction, string> = {
  'commits-list':
    'registry-operator time-aware commits list [--valid-at <iso>] [--transaction-as-of <iso>]',
  'commits-get':
    'registry-operator time-aware commits get --commit-id <id> [--valid-at <iso>] [--transaction-as-of <iso>]',
  'refs-list':
    'registry-operator time-aware refs list [--commit-urn <urn>] [--valid-at <iso>] [--transaction-as-of <iso>]',
  'refs-get':
    'registry-operator time-aware refs get --ref-name <name> [--valid-at <iso>] [--transaction-as-of <iso>]',
  'refs-history':
    'registry-operator time-aware refs history --ref-name <name> [--valid-at <iso>] [--transaction-as-of <iso>]',
  'tags-list':
    'registry-operator time-aware tags list [--commit-urn <urn>] [--valid-at <iso>] [--transaction-as-of <iso>]',
  'tags-get':
    'registry-operator time-aware tags get --tag-name <name> [--valid-at <iso>] [--transaction-as-of <iso>]',
  'workspaces-list':
    'registry-operator time-aware workspaces list [--base-commit-urn <urn>] [--valid-at <iso>] [--transaction-as-of <iso>]',
  'workspaces-get':
    'registry-operator time-aware workspaces get --workspace-id <id> [--valid-at <iso>] [--transaction-as-of <iso>]',
  'workspaces-history':
    'registry-operator time-aware workspaces history --workspace-id <id> [--valid-at <iso>] [--transaction-as-of <iso>]',
  'manifests-list': 'registry-operator time-aware manifests list',
  'manifests-get': 'registry-operator time-aware manifests get --manifest-id <id>',
  'retention-roots-list': 'registry-operator time-aware retention-roots list',
  'retention-roots-analysis':
    'registry-operator time-aware retention-roots analysis --root-id <id> [--valid-at <iso>] [--transaction-as-of <iso>]',
  'retention-roots-gc-plan':
    'registry-operator time-aware retention-roots gc-plan --root-id <id> [--valid-at <iso>] [--transaction-as-of <iso>]',
  'gc-jobs-list': 'registry-operator time-aware gc-jobs list',
  'gc-jobs-get': 'registry-operator time-aware gc-jobs get --job-id <id>',
  'gc-jobs-executions':
    'registry-operator time-aware gc-jobs executions --job-id <id>',
  'gc-jobs-reclamation-preview':
    'registry-operator time-aware gc-jobs reclamation-preview --job-id <id>',
  'gc-jobs-reclamations':
    'registry-operator time-aware gc-jobs reclamations --job-id <id>',
  'gc-jobs-reclamation-approvals':
    'registry-operator time-aware gc-jobs reclamation-approvals --job-id <id>',
};

export function resolveTimeAwareAction(
  resource: string,
  action: string,
): TimeAwareAction | null {
  const actions = RESOURCE_ACTIONS[resource];
  if (!actions || !actions.includes(action)) return null;
  return `${resource}-${action}` as TimeAwareAction;
}

function readOptionalStringArg(
  args: TimeAwareCliArgs,
  key: string,
  usage: string,
  maxLength?: number,
): string | undefined {
  const raw = args[key];
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || raw.length === 0) {
    throw new Error(`Usage: ${usage} (--${key} requires a non-empty value)`);
  }
  if (maxLength !== undefined && raw.length > maxLength) {
    throw new Error(`Usage: ${usage} (--${key} must be 1-${maxLength} characters)`);
  }
  return raw;
}

function requireStringArg(
  args: TimeAwareCliArgs,
  key: string,
  usage: string,
  maxLength = 500,
): string {
  const value = readOptionalStringArg(args, key, usage, maxLength);
  if (value === undefined) {
    throw new Error(`Usage: ${usage} (missing required --${key})`);
  }
  return value;
}

function readIsoArg(
  args: TimeAwareCliArgs,
  key: 'valid-at' | 'transaction-as-of',
  usage: string,
): string | undefined {
  const value = readOptionalStringArg(args, key, usage, 100);
  if (value !== undefined && Number.isNaN(Date.parse(value))) {
    throw new Error(`Usage: ${usage} (--${key} must be an ISO-like datetime)`);
  }
  return value;
}

function readTemporalOptions(
  args: TimeAwareCliArgs,
  usage: string,
): { validAt?: string; transactionAsOf?: string } {
  const validAt = readIsoArg(args, 'valid-at', usage);
  const transactionAsOf = readIsoArg(args, 'transaction-as-of', usage);
  return {
    ...(validAt !== undefined ? { validAt } : {}),
    ...(transactionAsOf !== undefined ? { transactionAsOf } : {}),
  };
}

function readCommitFilter(
  args: TimeAwareCliArgs,
  usage: string,
  key: 'commit-urn' | 'base-commit-urn',
): {
  commitUrn?: string;
  baseCommitUrn?: string;
  validAt?: string;
  transactionAsOf?: string;
} {
  const urn = readOptionalStringArg(args, key, usage, 500);
  const temporal = readTemporalOptions(args, usage);
  return {
    ...(key === 'commit-urn' && urn !== undefined ? { commitUrn: urn } : {}),
    ...(key === 'base-commit-urn' && urn !== undefined ? { baseCommitUrn: urn } : {}),
    ...temporal,
  };
}

export async function runTimeAwareCommand(
  env: Env,
  action: TimeAwareAction,
  args: TimeAwareCliArgs,
  options: RunTimeAwareOptions = {},
): Promise<Record<string, unknown>> {
  const usage = TIME_AWARE_USAGE[action];
  const api = new HttpRegistryOperatorApiClient({
    apiOrigin: env.API_ORIGIN,
    extraHeaders: cfAccessHeaders(env),
    ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
  });

  let result: Record<string, unknown>;
  switch (action) {
    case 'commits-list':
      result = await api.listCommits(readTemporalOptions(args, usage));
      break;
    case 'commits-get': {
      const commitId = requireStringArg(args, 'commit-id', usage);
      result = await api.getCommit(commitId, readTemporalOptions(args, usage));
      break;
    }
    case 'refs-list':
      result = await api.listRefs(readCommitFilter(args, usage, 'commit-urn'));
      break;
    case 'refs-get': {
      const refName = requireStringArg(args, 'ref-name', usage);
      result = await api.getRef(refName, readTemporalOptions(args, usage));
      break;
    }
    case 'refs-history': {
      const refName = requireStringArg(args, 'ref-name', usage);
      result = await api.getRefHistory(refName, readTemporalOptions(args, usage));
      break;
    }
    case 'tags-list':
      result = await api.listTags(readCommitFilter(args, usage, 'commit-urn'));
      break;
    case 'tags-get': {
      const tagName = requireStringArg(args, 'tag-name', usage);
      result = await api.getTag(tagName, readTemporalOptions(args, usage));
      break;
    }
    case 'workspaces-list':
      result = await api.listWorkspaces(
        readCommitFilter(args, usage, 'base-commit-urn'),
      );
      break;
    case 'workspaces-get': {
      const workspaceId = requireStringArg(args, 'workspace-id', usage);
      result = await api.getWorkspace(workspaceId, readTemporalOptions(args, usage));
      break;
    }
    case 'workspaces-history': {
      const workspaceId = requireStringArg(args, 'workspace-id', usage);
      result = await api.getWorkspaceHistory(workspaceId, readTemporalOptions(args, usage));
      break;
    }
    case 'manifests-list':
      result = await api.listArtifactManifests();
      break;
    case 'manifests-get': {
      const manifestId = requireStringArg(args, 'manifest-id', usage);
      result = await api.getArtifactManifest(manifestId);
      break;
    }
    case 'retention-roots-list':
      result = await api.listRetentionRoots();
      break;
    case 'retention-roots-analysis': {
      const rootId = requireStringArg(args, 'root-id', usage);
      result = await api.analyzeRetentionRoot(rootId, readTemporalOptions(args, usage));
      break;
    }
    case 'retention-roots-gc-plan': {
      const rootId = requireStringArg(args, 'root-id', usage);
      result = await api.previewGcPlan(rootId, readTemporalOptions(args, usage));
      break;
    }
    case 'gc-jobs-list':
      result = await api.listGcJobs();
      break;
    case 'gc-jobs-get': {
      const jobId = requireStringArg(args, 'job-id', usage);
      result = await api.getGcJob(jobId);
      break;
    }
    case 'gc-jobs-executions': {
      const jobId = requireStringArg(args, 'job-id', usage);
      result = await api.listGcJobExecutions(jobId);
      break;
    }
    case 'gc-jobs-reclamation-preview': {
      const jobId = requireStringArg(args, 'job-id', usage);
      result = await api.getGcJobReclamationPreview(jobId);
      break;
    }
    case 'gc-jobs-reclamations': {
      const jobId = requireStringArg(args, 'job-id', usage);
      result = await api.listGcJobReclamations(jobId);
      break;
    }
    case 'gc-jobs-reclamation-approvals': {
      const jobId = requireStringArg(args, 'job-id', usage);
      result = await api.listGcJobReclamationApprovals(jobId);
      break;
    }
  }

  const log = options.log ?? console.log;
  log(JSON.stringify(result, null, 2));
  return result;
}
