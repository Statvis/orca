// A paired server's terminal agent records its workers in that server's database, not here.
import { useEffect, useState } from 'react'
import { useAppStore } from '@/store'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { AgentStatusOrchestrationContext } from '../../../shared/agent-status/contracts/agent-status-types'
import { toRuntimeExecutionHostId } from '../../../shared/execution-host/execution-host'
import { toHostSessionPaneKey } from '../../../shared/workspace-layout/terminal-surface-id'
import {
  RUNNING_DISPATCH_STATUSES,
  workspaceWindowDispatch,
  type WorkspaceWindowDispatch
} from '../../../shared/workspace-window-metadata'

const NO_DISPATCHES: readonly WorkspaceWindowDispatch[] = []
const READ_CACHE_LIMIT = 200

type Read = { status: string; dispatch: WorkspaceWindowDispatch | null }
// By server, coordinator pane and Dispatch: a worker whose pane has closed still counts until it ages out.
const reads = new Map<string, Read>()

function remember(key: string, read: Read): void {
  reads.delete(key)
  reads.set(key, read)
  if (reads.size > READ_CACHE_LIMIT) {
    reads.delete(reads.keys().next().value!)
  }
}

/** `dispatchId\tstatus` per worker the pane started, from the lineage this client already syncs. */
function childDispatches(
  contexts: Record<string, AgentStatusOrchestrationContext> | undefined,
  hostPaneKey: string
): string {
  if (!contexts) {
    return ''
  }
  const lines: string[] = []
  for (const context of Object.values(contexts)) {
    if (context.parentPaneKey === hostPaneKey) {
      lines.push(`${context.dispatchId}\t${context.dispatchStatus ?? ''}`)
    }
  }
  return lines.sort().join('\n')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/** `orchestration.workerShow`'s worktree and clock; a worker handed on to another host reads as none. */
function parseWorkerShow(environmentId: string, result: unknown): WorkspaceWindowDispatch | null {
  if (!isRecord(result) || !isRecord(result.dispatch) || !isRecord(result.worker)) {
    return null
  }
  const { dispatch, worker } = result
  const status = text(dispatch.status)
  return status
    ? workspaceWindowDispatch(
        environmentId,
        text(worker.worktreeId),
        RUNNING_DISPATCH_STATUSES.has(status),
        text(dispatch.dispatchedAt) ?? text(dispatch.createdAt),
        text(dispatch.completedAt) ?? text(worker.updatedAt)
      )
    : null
}

/** Workers a terminal agent on a paired server started: one server read per Dispatch and status. */
export function useRemotePaneDispatches(
  environmentId: string | null,
  paneKey: string | null
): readonly WorkspaceWindowDispatch[] {
  const hostPaneKey = environmentId && paneKey ? toHostSessionPaneKey(paneKey) : null
  const children = useAppStore((state) =>
    environmentId && hostPaneKey
      ? childDispatches(
          state.remoteAgentOrchestrationByHost[toRuntimeExecutionHostId(environmentId)],
          hostPaneKey
        )
      : ''
  )
  const prefix = hostPaneKey ? `${environmentId}\n${hostPaneKey}\n` : null
  const [read, setRead] = useState<{
    prefix: string
    dispatches: readonly WorkspaceWindowDispatch[]
  } | null>(null)
  useEffect(() => {
    if (!environmentId || !prefix) {
      return
    }
    let cancelled = false
    const publish = (): void => {
      if (cancelled) {
        return
      }
      const dispatches: WorkspaceWindowDispatch[] = []
      for (const [key, entry] of reads) {
        if (key.startsWith(prefix) && entry.dispatch) {
          dispatches.push(entry.dispatch)
        }
      }
      setRead({ prefix, dispatches })
    }
    publish()
    for (const line of children ? children.split('\n') : []) {
      const [dispatchId, status] = line.split('\t')
      const key = `${prefix}${dispatchId}`
      if (reads.get(key)?.status === status) {
        continue
      }
      void callRuntimeRpc<unknown>(
        { kind: 'environment', environmentId },
        'orchestration.workerShow',
        { dispatch: dispatchId },
        // Bookkeeping for the window title: never wake an idle host or count as user activity.
        { suppressFeatureInteraction: true, background: true }
      )
        .then((result) => {
          remember(key, { status, dispatch: parseWorkerShow(environmentId, result) })
          publish()
        })
        .catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [environmentId, prefix, children])
  return read && read.prefix === prefix ? read.dispatches : NO_DISPATCHES
}
