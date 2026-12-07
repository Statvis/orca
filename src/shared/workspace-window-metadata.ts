export const WORKSPACE_WINDOW_METADATA_CHANNEL = 'ui:set-workspace-window-metadata'

export type WorkspaceWindowMetadata = {
  displayName: string | null
  repoName?: string | null
  localPath: string | null
}

export const WORKSPACE_WINDOW_COORDINATOR_DISPATCHES_CHANNEL =
  'ui:workspace-window-coordinator-dispatches'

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
