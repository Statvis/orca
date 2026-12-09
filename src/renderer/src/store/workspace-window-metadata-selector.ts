import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { isGitRepoKind } from '../../../shared/repository/repo-kind'
import type { Worktree } from '../../../shared/worktree/types'
import { splitWorktreeId } from '../../../shared/worktree/id'
import type { WorkspaceWindowMetadata } from '../../../shared/workspace-window-metadata'
import { findIndexedRepoOwnerForHost } from '../lib/workspace/ownership/repo-owner-index'
import type { AppState } from './types'

type WorkspaceWindowMetadataState = Pick<
  AppState,
  | 'activePendingCreationId'
  | 'activeView'
  | 'activeWorkspaceExecutionHostId'
  | 'activeWorktreeId'
  | 'repos'
> & {
  pendingWorktreeCreations: Readonly<Record<string, unknown>>
  getKnownWorktreeById: (
    worktreeId: string,
    executionHostId?: ExecutionHostId
  ) =>
    | Pick<Worktree, 'displayName' | 'hostId' | 'path' | 'repoId' | 'runtimeOwnerEnvironmentId'>
    | undefined
}

const EMPTY_WORKSPACE_WINDOW_METADATA: WorkspaceWindowMetadata = {
  displayName: null,
  repoName: null,
  localPath: null
}

export type WorkspaceWindowAttribution = {
  worktreeId: string
  /** Undefined lets the lookup find the worktree on whichever host owns it. */
  executionHostId?: ExecutionHostId
}

/** `attributions` in order of preference; the first this window can name wins. */
export function selectWorkspaceWindowMetadata(
  state: WorkspaceWindowMetadataState,
  attributions: readonly WorkspaceWindowAttribution[] = []
): WorkspaceWindowMetadata {
  const hasActivePendingCreation =
    state.activePendingCreationId !== null &&
    state.pendingWorktreeCreations[state.activePendingCreationId] !== undefined
  if (state.activeView !== 'terminal' || !state.activeWorktreeId || hasActivePendingCreation) {
    return EMPTY_WORKSPACE_WINDOW_METADATA
  }

  // Why: a coordinator's worker worktree wins so time trackers credit the project, not the bot's folder.
  for (const attribution of attributions) {
    const attributed = state.getKnownWorktreeById(
      attribution.worktreeId,
      attribution.executionHostId
    )
    if (attributed) {
      return metadataForWorktree(state, attributed, attribution.executionHostId ?? null)
    }
    const unlisted = attribution.executionHostId
      ? metadataForUnlistedWorktree(state, attribution.worktreeId, attribution.executionHostId)
      : null
    if (unlisted) {
      return unlisted
    }
  }
  const worktree = state.getKnownWorktreeById(
    state.activeWorktreeId,
    state.activeWorkspaceExecutionHostId ?? undefined
  )
  if (!worktree) {
    return EMPTY_WORKSPACE_WINDOW_METADATA
  }
  return metadataForWorktree(state, worktree, state.activeWorkspaceExecutionHostId ?? null)
}

type RepoRow = WorkspaceWindowMetadataState['repos'][number]

function folderName(path: string): string | null {
  return path.split(/[\\/]/).findLast(Boolean) ?? null
}

/** A local checkout of the same project, so trackers get a real, stable path for remote work. */
function findLocalCheckout(repos: readonly RepoRow[], remote: RepoRow | null, repoName: string) {
  const local = repos.filter(
    (repo) => isGitRepoKind(repo) && getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
  )
  const key = remote?.gitRemoteIdentity?.canonicalKey
  const upstream = remote?.upstream
  return (
    (key && local.find((repo) => repo.gitRemoteIdentity?.canonicalKey === key)) ||
    (upstream &&
      local.find(
        (repo) =>
          repo.upstream?.owner.toLowerCase() === upstream.owner.toLowerCase() &&
          repo.upstream?.repo.toLowerCase() === upstream.repo.toLowerCase()
      )) ||
    local.find((repo) => repo.displayName.toLowerCase() === repoName.toLowerCase()) ||
    null
  )
}

function metadataForWorktree(
  state: WorkspaceWindowMetadataState,
  worktree: Pick<
    Worktree,
    'displayName' | 'hostId' | 'path' | 'repoId' | 'runtimeOwnerEnvironmentId'
  >,
  knownExecutionHostId: ExecutionHostId | null
): WorkspaceWindowMetadata {
  const executionHostId = knownExecutionHostId ?? worktree.hostId ?? LOCAL_EXECUTION_HOST_ID
  const repoHostId = worktree.runtimeOwnerEnvironmentId
    ? toRuntimeExecutionHostId(worktree.runtimeOwnerEnvironmentId)
    : executionHostId
  const repo = findIndexedRepoOwnerForHost(state.repos, worktree.repoId, repoHostId)
  const gitRepo = repo && isGitRepoKind(repo) ? repo : null
  const displayName = worktree.displayName || folderName(worktree.path)
  if (executionHostId === LOCAL_EXECUTION_HOST_ID) {
    return { displayName, repoName: gitRepo?.displayName ?? null, localPath: worktree.path }
  }
  return {
    displayName,
    repoName: gitRepo?.displayName ?? null,
    localPath: gitRepo
      ? (findLocalCheckout(state.repos, gitRepo, gitRepo.displayName)?.path ?? null)
      : null
  }
}

/** A paired server's worktree this window hasn't loaded: named from its id, repo first from the repo list. */
function metadataForUnlistedWorktree(
  state: WorkspaceWindowMetadataState,
  worktreeId: string,
  executionHostId: ExecutionHostId
): WorkspaceWindowMetadata | null {
  const parsed = splitWorktreeId(worktreeId)
  const displayName = parsed ? folderName(parsed.worktreePath) : null
  if (!parsed || !displayName) {
    return null
  }
  const repo = findIndexedRepoOwnerForHost(state.repos, parsed.repoId, executionHostId)
  // Orca lays out server worktrees as <workspaces>/<repo>/<worktree>.
  const repoName =
    repo?.displayName ?? folderName(parsed.worktreePath.slice(0, -displayName.length)) ?? null
  return {
    displayName,
    repoName,
    localPath: repoName ? (findLocalCheckout(state.repos, repo, repoName)?.path ?? null) : null
  }
}
