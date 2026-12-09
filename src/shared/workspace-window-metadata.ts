export const WORKSPACE_WINDOW_METADATA_CHANNEL = 'ui:set-workspace-window-metadata'

export type WorkspaceWindowMetadata = {
  displayName: string | null
  repoName?: string | null
  localPath: string | null
}

export const WORKSPACE_WINDOW_COORDINATOR_DISPATCHES_CHANNEL =
  'ui:workspace-window-coordinator-dispatches'

/** Dispatches by id: the workers a bot item links. */
export const WORKSPACE_WINDOW_DISPATCHES_BY_ID_CHANNEL = 'ui:workspace-window-dispatches-by-id'

/** Whose workers to read: a chat by its Orca session id, a terminal agent by its pane. */
export type WorkspaceWindowCoordinator = { orcaSessionId: string | null; paneKey: string | null }

/** A worker a coordinator started that its chat feed doesn't carry: on a paired server, or from a terminal pane. */
export type WorkspaceWindowDispatch = {
  /** The paired server owning the worktree; null for this machine. */
  environmentId: string | null
  worktreeId: string
  running: boolean
  startedAt: number
  settledAt: number | null
}

/** A Dispatch whose worker hasn't finished. */
export const RUNNING_DISPATCH_STATUSES: ReadonlySet<string> = new Set(['pending', 'dispatched'])

/** Orchestration rows mix SQLite `datetime('now')` (UTC, no zone) with ISO strings. */
export function orchestrationTimestampMs(value: string | null): number | null {
  if (!value) {
    return null
  }
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)
  const ms = Date.parse(zoned ? value : `${value.replace(' ', 'T')}Z`)
  return Number.isFinite(ms) ? ms : null
}

/** A Dispatch row as the picker reads it; null without a worktree or start. */
export function workspaceWindowDispatch(
  environmentId: string | null,
  worktreeId: string | null,
  running: boolean,
  started: string | null,
  settled: string | null
): WorkspaceWindowDispatch | null {
  const startedAt = orchestrationTimestampMs(started)
  if (!worktreeId || startedAt === null) {
    return null
  }
  return {
    environmentId,
    worktreeId,
    running,
    startedAt,
    settledAt: running ? null : (orchestrationTimestampMs(settled) ?? startedAt)
  }
}
