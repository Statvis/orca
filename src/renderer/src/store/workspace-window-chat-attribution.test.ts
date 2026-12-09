import { describe, expect, it } from 'vitest'
import {
  pickWorkerAttribution,
  dispatchEvents,
  sessionWorkerEvents,
  SETTLED_WORKER_ATTRIBUTION_MS,
  type WorkerEvent
} from './workspace-window-chat-attribution'

const NOW = 1_000_000_000
const MIN = 60_000

function event(overrides: Partial<WorkerEvent>): WorkerEvent {
  return {
    worktreeId: 'wt-a',
    running: true,
    startedAt: NOW - 60 * MIN,
    settledAt: null,
    ...overrides
  }
}

describe('pickWorkerAttribution', () => {
  it('takes the latest start or finish, finished workers only within the settle window', () => {
    const events = [
      event({ worktreeId: 'wt-running', startedAt: NOW - 30 * MIN }),
      event({ worktreeId: 'wt-done', running: false, settledAt: NOW - 2 * MIN }),
      event({
        worktreeId: 'wt-stale',
        running: false,
        settledAt: NOW - SETTLED_WORKER_ATTRIBUTION_MS
      })
    ]
    expect(pickWorkerAttribution(events, 'bot', NOW)).toEqual({
      target: { worktreeId: 'wt-done' },
      revisitAt: NOW - 2 * MIN + SETTLED_WORKER_ATTRIBUTION_MS
    })
    expect(
      pickWorkerAttribution(events, 'bot', NOW + SETTLED_WORKER_ATTRIBUTION_MS).target
    ).toEqual({ worktreeId: 'wt-running' })
  })

  it('keeps a finished worker indefinitely with an unbounded settle window', () => {
    const events = [event({ worktreeId: 'wt-old', running: false, settledAt: NOW - 600 * MIN })]
    expect(pickWorkerAttribution(events, 'bot', NOW, Number.POSITIVE_INFINITY)).toEqual({
      target: { worktreeId: 'wt-old' },
      revisitAt: null
    })
  })

  it('skips the coordinator folder but keeps a paired-server worktree with the same id', () => {
    const events = [
      event({ worktreeId: 'bot', startedAt: NOW }),
      event({ worktreeId: 'bot', executionHostId: 'runtime:stevie', startedAt: NOW - MIN })
    ]
    expect(pickWorkerAttribution(events, 'bot', NOW).target).toEqual({
      worktreeId: 'bot',
      executionHostId: 'runtime:stevie'
    })
  })
})

describe('worker events', () => {
  it('places feed and remote dispatch workers on the host that owns their worktree', () => {
    const base = { state: 'working' as const, startedAt: NOW, settledAt: null }
    const workers = [
      { ...base, worktreeId: 'wt-local', host: 'local' as const },
      { ...base, worktreeId: 'wt-fed', host: 'remote' as const, hostEnvironmentId: 'env 1' },
      { ...base, worktreeId: 'wt-nohost', host: 'remote' as const }
    ]
    expect(sessionWorkerEvents(workers, { kind: 'local' }).map((e) => e.executionHostId)).toEqual([
      undefined,
      'runtime:env%201'
    ])
    expect(
      sessionWorkerEvents(workers, { kind: 'environment', environmentId: 'srv' }).map(
        (e) => e.executionHostId
      )
    ).toEqual(['runtime:srv'])
    expect(
      dispatchEvents([
        { environmentId: null, worktreeId: 'wt', running: true, startedAt: 1, settledAt: null }
      ])[0]?.executionHostId
    ).toBeUndefined()
    expect(
      dispatchEvents([
        {
          environmentId: 'stevie',
          worktreeId: 'r::/w/statvis/grunt',
          running: false,
          startedAt: 1,
          settledAt: 2
        }
      ])
    ).toEqual([
      {
        worktreeId: 'r::/w/statvis/grunt',
        executionHostId: 'runtime:stevie',
        running: false,
        startedAt: 1,
        settledAt: 2
      }
    ])
  })
})
