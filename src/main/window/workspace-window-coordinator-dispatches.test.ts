import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { readDispatchesById } from './workspace-window-coordinator-dispatches'

let db: OrchestrationDb

beforeEach(() => {
  db = new OrchestrationDb(':memory:')
})

afterEach(() => {
  db.close()
})

describe('readDispatchesById', () => {
  it("reads a bot item's local and paired-server workers by Dispatch id", () => {
    const task = db.tasks.createTask({ runId: 'run_legacy_local', spec: 'Local work' })
    const { dispatch } = db.workerStarts.createStartingWorkerDispatch({
      creator: { kind: 'system' },
      maxDepth: 5,
      taskId: task.id,
      startOptions: { agent: 'claude' }
    })
    db.db
      .prepare('UPDATE worker_dispatches SET worktree_id = ? WHERE dispatch_id = ?')
      .run('repo::/wt/local', dispatch.id)
    db.db
      .prepare(
        `INSERT INTO remote_dispatches
           (dispatch_id, conversation_id, run_id, environment_id, task_id, status, worker_state,
            worktree_id, created_at, updated_at)
         VALUES ('ctx_remote', 'conv', 'run', 'env-1', 'task', 'completed', 'succeeded',
            'repo::/home/dev/wt', '2026-12-08 18:11:38', '2026-12-08 19:07:45')`
      )
      .run()

    const read = readDispatchesById(db, [dispatch.id, 'ctx_remote', 'ctx_missing'])

    expect(read).toHaveLength(2)
    expect(read[0]).toMatchObject({
      environmentId: null,
      worktreeId: 'repo::/wt/local',
      running: true,
      settledAt: null
    })
    expect(read[1]).toEqual({
      environmentId: 'env-1',
      worktreeId: 'repo::/home/dev/wt',
      running: false,
      startedAt: Date.parse('2026-12-08T18:11:38Z'),
      settledAt: Date.parse('2026-12-08T19:07:45Z')
    })
    expect(readDispatchesById(db, [])).toEqual([])
  })
})
