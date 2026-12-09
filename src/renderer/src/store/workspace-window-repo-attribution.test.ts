import { describe, expect, it } from 'vitest'
import type { Repo } from '../../../shared/repository/repo-types'
import { repoAttributions } from './workspace-window-repo-attribution'

function repo(overrides: Partial<Repo>): Repo {
  return { id: 'r', displayName: 'x', path: '/x', badgeColor: '', addedAt: 0, ...overrides }
}

describe('repoAttributions', () => {
  const serverStatvis = repo({
    id: 'statvis-server',
    displayName: 'statvis',
    path: '/home/dev/statvis',
    executionHostId: 'runtime:stevie',
    gitRemoteIdentity: {
      canonicalKey: 'github.com/statvis/statvis',
      remoteName: 'origin',
      remoteUrl: ''
    }
  })
  const localStatvis = repo({
    id: 'statvis-local',
    displayName: 'statvis',
    path: '/Users/example/statvis',
    gitRemoteIdentity: {
      canonicalKey: 'github.com/Statvis/statvis',
      remoteName: 'origin',
      remoteUrl: ''
    }
  })
  const orcaFork = repo({
    id: 'orca',
    displayName: 'orca-sv',
    path: '/Users/example/orca',
    upstream: { owner: 'stablyai', repo: 'orca' }
  })
  const folder = repo({ id: 'notes', displayName: 'proj', path: '/notes', kind: 'folder' })

  it("maps each review repo to a checkout's main worktree, this machine's first", () => {
    expect(
      repoAttributions(
        [serverStatvis, localStatvis, orcaFork, folder],
        [
          'github.com/statvis/statvis',
          'github.com/stablyai/orca',
          'gitlab.com/a/proj',
          'x.org/none'
        ]
      )
    ).toEqual([
      { worktreeId: 'statvis-local::/Users/example/statvis' },
      { worktreeId: 'orca::/Users/example/orca' }
    ])
  })

  it('falls back to a paired server checkout on its host', () => {
    expect(repoAttributions([serverStatvis], ['github.com/statvis/statvis'])).toEqual([
      { worktreeId: 'statvis-server::/home/dev/statvis', executionHostId: 'runtime:stevie' }
    ])
  })
})
