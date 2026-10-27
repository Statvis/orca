import { AsyncLocalStorage } from 'node:async_hooks'
import { STATVIS_FORK_RELEASE_REPO } from '../../../shared/statvis-fork'
import {
  getReleaseRepoForChannel,
  hasDedicatedReleaseRepo,
  MAIN_RELEASE_REPO,
  type ReleaseChannel
} from '../../../shared/updater/release-channel'

/**
 * Statvis fork: paired servers run upstream Orca, and only upstream publishes server builds and
 * orca-server-sha256sums.txt; fork tags mirror upstream's, so a fork build at vX pins upstream vX.
 * Why a scope: every release lookup under a paired-server check (including ones upstream adds
 * later) reads upstream's releases, while the app's own updater keeps the fork's.
 */
export const REMOTE_SERVER_RELEASE_REPO = MAIN_RELEASE_REPO
const releaseRepoScope = new AsyncLocalStorage<string>()

export function runWithRemoteServerReleaseRepo<T>(fn: () => T): T {
  return releaseRepoScope.run(REMOTE_SERVER_RELEASE_REPO, fn)
}

/** Stable/RC release repo for the running check; hourly and adhoc keep their dedicated repos. */
export function getActiveReleaseRepo(channel: ReleaseChannel = 'stable'): string {
  return hasDedicatedReleaseRepo(channel)
    ? getReleaseRepoForChannel(channel)
    : (releaseRepoScope.getStore() ?? STATVIS_FORK_RELEASE_REPO)
}
