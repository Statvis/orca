import {
  sessionWorkerIsRunning,
  type OrchestrationSessionWorker
} from '../../../shared/orchestration-session-workers'

// Why: a chat goes on discussing a worker's report for a while after it settles, then moves on.
export const SETTLED_WORKER_ATTRIBUTION_MS = 15 * 60_000

type AttributableWorker = Pick<
  OrchestrationSessionWorker,
  'worktreeId' | 'host' | 'state' | 'startedAt' | 'settledAt'
>

export type ChatWorkerAttribution = {
  worktreeId: string | null
  /** When the pick can next change on its own (a settled worker ages out); null when it can't. */
  revisitAt: number | null
}

/** The worktree a chat is working on: its worker with the latest start or finish, finished ones only briefly. */
export function pickChatWorkerAttribution(
  workers: readonly AttributableWorker[],
  chatWorkspaceId: string | null,
  now: number
): ChatWorkerAttribution {
  let best: { worktreeId: string; at: number } | null = null
  let revisitAt: number | null = null
  for (const worker of workers) {
    // Remote workers' ids belong to another computer; a worker in the chat's own folder adds nothing.
    if (!worker.worktreeId || worker.host !== 'local' || worker.worktreeId === chatWorkspaceId) {
      continue
    }
    const running = sessionWorkerIsRunning(worker)
    const at = running ? worker.startedAt : (worker.settledAt ?? worker.startedAt)
    if (!running) {
      const expiresAt = at + SETTLED_WORKER_ATTRIBUTION_MS
      if (expiresAt <= now) {
        continue
      }
      revisitAt = revisitAt === null ? expiresAt : Math.min(revisitAt, expiresAt)
    }
    if (!best || at > best.at) {
      best = { worktreeId: worker.worktreeId, at }
    }
  }
  return { worktreeId: best?.worktreeId ?? null, revisitAt }
}
