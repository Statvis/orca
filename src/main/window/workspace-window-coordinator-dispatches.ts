import { ipcMain, BrowserWindow } from 'electron'
import {
  WORKSPACE_WINDOW_COORDINATOR_DISPATCHES_CHANNEL,
  type WorkspaceWindowCoordinator,
  type WorkspaceWindowDispatch
} from '../../shared/workspace-window-metadata'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { isRemoteDispatchTerminal } from '../runtime/orchestration/db/remote-owned/remote-dispatch-records'

const READ_LIMIT = 50
const ACTIVE_STATUSES = new Set(['pending', 'dispatched'])

type RemoteRow = {
  environment_id: string
  worktree_id: string
  status: string
  worker_state: string | null
  created_at: string
  updated_at: string
}

type PaneRow = {
  status: string
  started_at: string
  completed_at: string | null
  worktree_id: string | null
  environment_id: string | null
  remote_worktree_id: string | null
}

/** Orchestration rows mix SQLite `datetime('now')` (UTC, no zone) with ISO strings. */
export function orchestrationTimestampMs(value: string | null): number | null {
  if (!value) {
    return null
  }
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)
  const ms = Date.parse(zoned ? value : `${value.replace(' ', 'T')}Z`)
  return Number.isFinite(ms) ? ms : null
}

function dispatch(
  environmentId: string | null,
  worktreeId: string | null,
  running: boolean,
  started: string,
  settled: string | null
): WorkspaceWindowDispatch[] {
  const startedAt = orchestrationTimestampMs(started)
  if (!worktreeId || startedAt === null) {
    return []
  }
  return [
    {
      environmentId,
      worktreeId,
      running,
      startedAt,
      settledAt: running ? null : (orchestrationTimestampMs(settled) ?? startedAt)
    }
  ]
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
  const dispatches = remote.flatMap((row) =>
    // Why: a settled record's last write is the server's final state.
    dispatch(
      row.environment_id,
      row.worktree_id,
      !isRemoteDispatchTerminal(row),
      row.created_at,
      row.updated_at
    )
  )
  if (!coordinator.paneKey) {
    return dispatches
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the selected columns of the joined Dispatch rows.
  const local = db.db
    .prepare(
      `SELECT d.status, COALESCE(d.dispatched_at, d.created_at) AS started_at, d.completed_at,
         w.worktree_id, f.environment_id, f.remote_worktree_id
       FROM dispatch_contexts d
       LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
       LEFT JOIN federated_dispatches f ON f.dispatch_id = d.id
       WHERE d.creator_pane_key = ? ORDER BY d.rowid DESC LIMIT ?`
    )
    .all(coordinator.paneKey, READ_LIMIT) as PaneRow[]
  return dispatches.concat(
    local.flatMap((row) =>
      dispatch(
        row.environment_id,
        row.environment_id ? row.remote_worktree_id : row.worktree_id,
        ACTIVE_STATUSES.has(row.status),
        row.started_at,
        row.completed_at
      )
    )
  )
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
  ipcMain.handle(
    WORKSPACE_WINDOW_COORDINATOR_DISPATCHES_CHANNEL,
    (event, value: unknown): WorkspaceWindowDispatch[] => {
      const isTopLevelWindow =
        BrowserWindow.fromWebContents(event.sender)?.webContents === event.sender
      const coordinator = readCoordinator(value)
      if (!isTopLevelWindow || !coordinator) {
        return []
      }
      try {
        const db = getDb()
        return db ? readCoordinatorDispatches(db, coordinator) : []
      } catch {
        // A runtime still starting, or a closed database, just reports nothing.
        return []
      }
    }
  )
}
