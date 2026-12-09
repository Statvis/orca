import { ipcMain, BrowserWindow } from 'electron'
import {
  WORKSPACE_WINDOW_COORDINATOR_DISPATCHES_CHANNEL,
  WORKSPACE_WINDOW_DISPATCHES_BY_ID_CHANNEL,
  RUNNING_DISPATCH_STATUSES,
  workspaceWindowDispatch,
  type WorkspaceWindowCoordinator,
  type WorkspaceWindowDispatch
} from '../../shared/workspace-window-metadata'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { isRemoteDispatchTerminal } from '../runtime/orchestration/db/remote-owned/remote-dispatch-records'

const READ_LIMIT = 50

type RemoteRow = {
  environment_id: string
  worktree_id: string
  status: string
  worker_state: string | null
  created_at: string
  updated_at: string
}

type LocalRow = {
  status: string
  started_at: string
  completed_at: string | null
  worktree_id: string | null
  environment_id: string | null
  remote_worktree_id: string | null
}

/** Paired-server dispatches a chat or pane started, and the local ones a pane started (a chat's come from its feed). */
export function readCoordinatorDispatches(
  db: Pick<OrchestrationDb, 'db'>,
  coordinator: WorkspaceWindowCoordinator
): WorkspaceWindowDispatch[] {
  if (!coordinator.orcaSessionId && !coordinator.paneKey) {
    return []
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the selected columns of remote_dispatches.
  const remote = db.db
    .prepare(
      `SELECT environment_id, worktree_id, status, worker_state, created_at, updated_at
       FROM remote_dispatches WHERE creator_orca_session_id = ? OR creator_pane_key = ?
       ORDER BY rowid DESC LIMIT ?`
    )
    .all(coordinator.orcaSessionId, coordinator.paneKey, READ_LIMIT) as RemoteRow[]
  const dispatches = remote.flatMap(remoteDispatch)
  if (!coordinator.paneKey) {
    return dispatches
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the selected columns of the joined Dispatch rows.
  const local = db.db
    .prepare(`SELECT ${LOCAL_COLUMNS} WHERE d.creator_pane_key = ? ORDER BY d.rowid DESC LIMIT ?`)
    .all(coordinator.paneKey, READ_LIMIT) as LocalRow[]
  return dispatches.concat(local.flatMap(localDispatch))
}

const LOCAL_COLUMNS = `d.status, COALESCE(d.dispatched_at, d.created_at) AS started_at, d.completed_at,
  w.worktree_id, f.environment_id, f.remote_worktree_id
  FROM dispatch_contexts d
  LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
  LEFT JOIN federated_dispatches f ON f.dispatch_id = d.id`

function localDispatch(row: LocalRow): WorkspaceWindowDispatch[] {
  const dispatch = workspaceWindowDispatch(
    row.environment_id,
    row.environment_id ? row.remote_worktree_id : row.worktree_id,
    RUNNING_DISPATCH_STATUSES.has(row.status),
    row.started_at,
    row.completed_at
  )
  return dispatch ? [dispatch] : []
}

function remoteDispatch(row: RemoteRow): WorkspaceWindowDispatch[] {
  // Why: a settled record's last write is the server's final state.
  const dispatch = workspaceWindowDispatch(
    row.environment_id,
    row.worktree_id,
    !isRemoteDispatchTerminal(row),
    row.created_at,
    row.updated_at
  )
  return dispatch ? [dispatch] : []
}

/** Dispatches by id, run here or on a paired server: the workers a bot item links. */
export function readDispatchesById(
  db: Pick<OrchestrationDb, 'db'>,
  dispatchIds: readonly string[]
): WorkspaceWindowDispatch[] {
  const ids = dispatchIds.slice(0, READ_LIMIT)
  if (ids.length === 0) {
    return []
  }
  const marks = ids.map(() => '?').join(',')
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the selected columns of the joined Dispatch rows.
  const local = db.db
    .prepare(`SELECT ${LOCAL_COLUMNS} WHERE d.id IN (${marks})`)
    .all(...ids) as LocalRow[]
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the selected columns of remote_dispatches.
  const remote = db.db
    .prepare(
      `SELECT environment_id, worktree_id, status, worker_state, created_at, updated_at
       FROM remote_dispatches WHERE dispatch_id IN (${marks})`
    )
    .all(...ids) as RemoteRow[]
  return local.flatMap(localDispatch).concat(remote.flatMap(remoteDispatch))
}

function readCoordinator(value: unknown): WorkspaceWindowCoordinator | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const { orcaSessionId, paneKey } = value as Record<string, unknown>
  return {
    orcaSessionId: typeof orcaSessionId === 'string' ? orcaSessionId : null,
    paneKey: typeof paneKey === 'string' ? paneKey : null
  }
}

function readDispatchIds(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : null
}

let installed = false

/** Workers a chat's feed lacks; the window title reads them here. */
export function installWorkspaceWindowCoordinatorDispatchReads(
  getDb: () => Pick<OrchestrationDb, 'db'> | null,
  platform: NodeJS.Platform = process.platform
): void {
  if (installed || platform !== 'darwin') {
    return
  }
  installed = true
  const handle = <T>(
    channel: string,
    read: (db: Pick<OrchestrationDb, 'db'>, value: T) => WorkspaceWindowDispatch[],
    parse: (value: unknown) => T | null
  ): void => {
    ipcMain.handle(channel, (event, value: unknown): WorkspaceWindowDispatch[] => {
      const isTopLevelWindow =
        BrowserWindow.fromWebContents(event.sender)?.webContents === event.sender
      const parsed = parse(value)
      if (!isTopLevelWindow || parsed === null) {
        return []
      }
      try {
        const db = getDb()
        return db ? read(db, parsed) : []
      } catch {
        // A runtime still starting, or a closed database, just reports nothing.
        return []
      }
    })
  }
  handle(
    WORKSPACE_WINDOW_COORDINATOR_DISPATCHES_CHANNEL,
    readCoordinatorDispatches,
    readCoordinator
  )
  handle(WORKSPACE_WINDOW_DISPATCHES_BY_ID_CHANNEL, readDispatchesById, readDispatchIds)
}
