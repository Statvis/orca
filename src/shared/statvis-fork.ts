/**
 * Statvis fork: stable/RC updates come from this repo's releases, signed with Statvis' Developer ID.
 * Why upstream's repo is the default: upstream code and tests stay untouched, so rebases rarely
 * conflict. The fork's release build sets Statvis/orca via config/statvis-fork/set-release-repo.sh.
 * Why read from a string: minified bundles drop names, and the release build greps the packaged app for it.
 */
const RELEASE_REPO_DECLARATION = "STATVIS_FORK_RELEASE_REPO = 'stablyai/orca'"
export const STATVIS_FORK_RELEASE_REPO = RELEASE_REPO_DECLARATION.split("'")[1]
export const STATVIS_FORK_LATEST_DOWNLOAD_URL = `https://github.com/${STATVIS_FORK_RELEASE_REPO}/releases/latest/download`
