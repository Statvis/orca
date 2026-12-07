import { describe, expect, it } from 'vitest'
import {
  pickChatWorkerAttribution,
  SETTLED_WORKER_ATTRIBUTION_MS
} from './workspace-window-chat-attribution'

const NOW = 1_000_000_000
const MIN = 60_000

type Worker = Parameters<typeof pickChatWorkerAttribution>[0][number]

function worker(overrides: Partial<Worker>): Worker {
  return {
    worktreeId: 'wt-a',
    host: 'local',
    state: 'working',
    startedAt: NOW - 60 * MIN,
    settledAt: null,
    ...overrides
  }
}

describe('pickChatWorkerAttribution', () => {
  it('returns nothing for a chat without workers', () => {
    expect(pickChatWorkerAttribution([], 'bot', NOW)).toEqual({ worktreeId: null, revisitAt: null })
  })

  it('picks the most recently started running worker', () => {
    const workers = [
      worker({ worktreeId: 'wt-old', startedAt: NOW - 30 * MIN }),
      worker({ worktreeId: 'wt-new', startedAt: NOW - 5 * MIN })
    ]
    expect(pickChatWorkerAttribution(workers, 'bot', NOW).worktreeId).toBe('wt-new')
  })

  it('prefers a worker that just finished over one started earlier', () => {
    const workers = [
      worker({ worktreeId: 'wt-running', startedAt: NOW - 30 * MIN }),
      worker({ worktreeId: 'wt-done', state: 'completed', settledAt: NOW - 2 * MIN })
    ]
    expect(pickChatWorkerAttribution(workers, 'bot', NOW)).toEqual({
      worktreeId: 'wt-done',
      revisitAt: NOW - 2 * MIN + SETTLED_WORKER_ATTRIBUTION_MS
    })
  })

  it('drops settled workers once their window passes', () => {
    const settledAt = NOW - SETTLED_WORKER_ATTRIBUTION_MS
    const workers = [worker({ state: 'completed', settledAt })]
    expect(pickChatWorkerAttribution(workers, 'bot', NOW)).toEqual({
      worktreeId: null,
      revisitAt: null
    })
  })

  it('ignores remote workers, workers without a worktree and the chat folder itself', () => {
    const workers = [
      worker({ worktreeId: 'wt-remote', host: 'remote', startedAt: NOW }),
      worker({ worktreeId: null, startedAt: NOW }),
      worker({ worktreeId: 'bot', startedAt: NOW }),
      worker({ worktreeId: 'wt-local', startedAt: NOW - 10 * MIN })
    ]
    expect(pickChatWorkerAttribution(workers, 'bot', NOW).worktreeId).toBe('wt-local')
  })
})
