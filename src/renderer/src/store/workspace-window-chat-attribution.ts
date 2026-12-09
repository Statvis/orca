import {
  sessionWorkerIsRunning,
  type OrchestrationSessionWorker
} from '../../../shared/orchestration-session-workers'
import {
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { WorkspaceWindowDispatch } from '../../../shared/workspace-window-metadata'

// Why: a chat goes on discussing a worker's report for a while after it settles, then moves on.
export const SETTLED_WORKER_ATTRIBUTION_MS = 15 * 60_000

export type WorkerEvent = {
  worktreeId: string
  /** Undefined lets the lookup find the worktree on whichever host owns it. */
  executionHostId?: ExecutionHostId
  running: boolean
  startedAt: number
  settledAt: number | null
}

export type WorkerAttribution = {
  target: { worktreeId: string; executionHostId?: ExecutionHostId } | null
  /** When the pick can next change on its own (a settled worker ages out); null when it can't. */
  revisitAt: number | null
}

/** A coordinator's feed workers, placed on the host that owns each worktree. */
export function sessionWorkerEvents(
  workers: readonly Pick<
    OrchestrationSessionWorker,
    'worktreeId' | 'host' | 'hostEnvironmentId' | 'state' | 'startedAt' | 'settledAt'
  >[],
  target: RuntimeClientTarget
): WorkerEvent[] {
  return workers.flatMap((worker) => {
    if (!worker.worktreeId) {
      return []
    }
    let executionHostId: ExecutionHostId | undefined
    if (worker.host === 'local') {
      executionHostId =
        target.kind === 'environment' ? toRuntimeExecutionHostId(target.environmentId) : undefined
    } else if (target.kind === 'local' && worker.hostEnvironmentId) {
      executionHostId = toRuntimeExecutionHostId(worker.hostEnvironmentId)
    } else {
      // A server's server: no host this window can name.
      return []
    }
    return [
      {
        worktreeId: worker.worktreeId,
        executionHostId,
        running: sessionWorkerIsRunning(worker),
        startedAt: worker.startedAt,
        settledAt: worker.settledAt
      }
    ]
  })
}

export function dispatchEvents(dispatches: readonly WorkspaceWindowDispatch[]): WorkerEvent[] {
  return dispatches.map((dispatch) => ({
    worktreeId: dispatch.worktreeId,
    ...(dispatch.environmentId
      ? { executionHostId: toRuntimeExecutionHostId(dispatch.environmentId) }
      : {}),
    running: dispatch.running,
    startedAt: dispatch.startedAt,
    settledAt: dispatch.settledAt
  }))
}

/** The worktree a coordinator is working on: its worker with the latest start or finish, finished ones only briefly. */
export function pickWorkerAttribution(
  events: readonly WorkerEvent[],
  coordinatorWorkspaceId: string | null,
  now: number,
  settledForMs = SETTLED_WORKER_ATTRIBUTION_MS
): WorkerAttribution {
  let best: (WorkerEvent & { at: number }) | null = null
  let revisitAt: number | null = null
  for (const event of events) {
    // A worker in the coordinator's own folder adds nothing.
    if (!event.executionHostId && event.worktreeId === coordinatorWorkspaceId) {
      continue
    }
    const at = event.running ? event.startedAt : (event.settledAt ?? event.startedAt)
    if (!event.running) {
      const expiresAt = at + settledForMs
      if (expiresAt <= now) {
        continue
      }
      if (Number.isFinite(expiresAt)) {
        revisitAt = revisitAt === null ? expiresAt : Math.min(revisitAt, expiresAt)
      }
    }
    if (!best || at > best.at) {
      best = { ...event, at }
    }
  }
  return {
    target: best
      ? {
          worktreeId: best.worktreeId,
          ...(best.executionHostId ? { executionHostId: best.executionHostId } : {})
        }
      : null,
    revisitAt
  }
}
