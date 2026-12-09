import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../shared/execution-host/execution-host'
import type { Repo } from '../../../shared/repository/repo-types'
import { isGitRepoKind } from '../../../shared/repository/repo-kind'
import { getRepoMainWorktreeId } from '../../../shared/worktree/id'
import type { WorkspaceWindowAttribution } from './workspace-window-metadata-selector'

type RepoRow = Pick<
  Repo,
  | 'id'
  | 'path'
  | 'kind'
  | 'folderUpgradeGitRootPath'
  | 'displayName'
  | 'upstream'
  | 'gitRemoteIdentity'
  | 'connectionId'
  | 'executionHostId'
>

function findRepo(repos: readonly RepoRow[], key: string): RepoRow | null {
  const name = key.slice(key.lastIndexOf('/') + 1)
  return (
    repos.find(
      (repo) =>
        repo.gitRemoteIdentity?.canonicalKey.trim().replace(/\/+$/, '').toLowerCase() === key
    ) ??
    repos.find(
      (repo) =>
        repo.upstream &&
        `${repo.upstream.host ?? 'github.com'}/${repo.upstream.owner}/${repo.upstream.repo}`.toLowerCase() ===
          key
    ) ??
    repos.find((repo) => repo.displayName.toLowerCase() === name) ??
    null
  )
}

/** Each review repo's checkout (this machine's first), as main-worktree attributions in key order. */
export function repoAttributions(
  repos: readonly RepoRow[],
  keys: readonly string[]
): WorkspaceWindowAttribution[] {
  if (keys.length === 0) {
    return []
  }
  const git = repos.filter(isGitRepoKind)
  const local = git.filter((repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID)
  return keys.flatMap((key) => {
    const repo = findRepo(local, key) ?? findRepo(git, key)
    if (!repo) {
      return []
    }
    const hostId = getRepoExecutionHostId(repo)
    return [
      {
        worktreeId: getRepoMainWorktreeId(repo),
        ...(hostId === LOCAL_EXECUTION_HOST_ID ? {} : { executionHostId: hostId })
      }
    ]
  })
}
