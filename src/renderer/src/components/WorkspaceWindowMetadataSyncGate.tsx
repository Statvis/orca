import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { selectFocusedTab } from '@/lib/focused-chat-workers'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import {
  rereadOrchestrationSessionWorkersOnNewRow,
  useOrchestrationSessionsWorkers
} from '@/lib/orchestration-session-workers'
import {
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useRemotePaneDispatches } from '@/lib/workspace-window-remote-pane-dispatches'
import {
  useBotChatHome,
  useBotReplyFocus,
  useBotReplyFocusWork
} from '@/lib/workspace-window-reply-focus'
import { selectWorkspaceWindowMetadata } from '@/store/workspace-window-metadata-selector'
import { repoAttributions } from '@/store/workspace-window-repo-attribution'
import {
  pickWorkerAttribution,
  dispatchEvents,
  sessionWorkerEvents,
  type WorkerAttribution
} from '@/store/workspace-window-chat-attribution'
import { isStructuredTab } from '../../../shared/agent-session/view/structured-agent-session-tab'
import type { OrchestrationSessionWorker } from '../../../shared/orchestration-session-workers'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { WorkspaceWindowDispatch } from '../../../shared/workspace-window-metadata'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'

const LOCAL: RuntimeClientTarget = { kind: 'local' }
const NO_WORKERS: readonly OrchestrationSessionWorker[] = []
const NO_DISPATCHES: readonly WorkspaceWindowDispatch[] = []
// These rows announce nothing to the renderer; a cheap indexed read while a coordinator is focused.
const DISPATCH_POLL_MS = 30_000

type Coordinator = {
  sessionId: string | null
  paneKey: string | null
  owner: ExecutionHostId | null
  chat: boolean
}

/** The orchestration session behind the focused tab: a chat, or the agent in a terminal's active pane. */
function selectFocusedCoordinator(state: AppState): Coordinator | null {
  const tab = selectFocusedTab(state, state.activeWorktreeId)
  if (!tab) {
    return null
  }
  if (isStructuredTab(tab)) {
    return {
      sessionId: tab.entityId,
      paneKey: null,
      owner: structuredAgentSessionOwnerForTab(state, tab),
      chat: true
    }
  }
  if (tab.contentType !== 'terminal') {
    return null
  }
  const leafId = state.terminalLayoutsByTabId[tab.entityId]?.activeLeafId
  const paneKey = leafId ? `${tab.entityId}:${leafId}` : null
  const status = paneKey ? state.agentStatusByPaneKey.get(paneKey) : undefined
  // Only an agent pane coordinates workers; a plain shell keeps its worktree.
  return status
    ? {
        sessionId: status.orcaSessionId ?? null,
        paneKey,
        owner: tab.executionHostId ?? state.activeWorkspaceExecutionHostId ?? null,
        chat: false
      }
    : null
}

function useCoordinatorDispatches(
  coordinator: Coordinator | null,
  target: RuntimeClientTarget,
  workers: readonly OrchestrationSessionWorker[]
): readonly WorkspaceWindowDispatch[] {
  const [read, setRead] = useState<{
    key: string
    dispatches: readonly WorkspaceWindowDispatch[]
  } | null>(null)
  // This runtime's records cover only coordinators it hosts.
  const orcaSessionId = target.kind === 'local' ? (coordinator?.sessionId ?? null) : null
  const paneKey = target.kind === 'local' ? (coordinator?.paneKey ?? null) : null
  const key = orcaSessionId || paneKey ? `${orcaSessionId}\n${paneKey}` : null
  useEffect(() => {
    if (!key) {
      return
    }
    let cancelled = false
    const reread = (): void => {
      void window.api.ui
        .readWorkspaceWindowCoordinatorDispatches({ orcaSessionId, paneKey })
        .then((dispatches) => {
          if (!cancelled) {
            setRead({ key, dispatches })
          }
        })
        .catch(() => {})
    }
    reread()
    // Trackers read only the frontmost window: no reads while hidden, slower while unfocused.
    const uninstall = installWindowVisibilityInterval({
      run: reread,
      intervalMs: DISPATCH_POLL_MS,
      slowWhileUnfocused: true
    })
    return () => {
      cancelled = true
      uninstall()
    }
    // `workers` changing is the cue a start or finish just happened.
  }, [key, orcaSessionId, paneKey, workers])
  return read && read.key === key ? read.dispatches : NO_DISPATCHES
}

export function WorkspaceWindowMetadataSyncGate(): null {
  const coordinator = useAppStore(useShallow(selectFocusedCoordinator))
  const sessionId = coordinator?.sessionId ?? null
  const target = useMemo(
    () => structuredAgentSessionTargetForHost(coordinator?.owner) ?? LOCAL,
    [coordinator?.owner]
  )
  const sessionIds = useMemo(() => (sessionId ? [sessionId] : []), [sessionId])
  // Not visible: an on-screen chat already polls; host notices keep the rest current.
  const workers =
    useOrchestrationSessionsWorkers(target, sessionIds, { visible: false }).get(sessionId ?? '') ??
    NO_WORKERS
  useEffect(() => {
    // A terminal's agent has no reader of its own: one first read, then host notices.
    if (sessionId) {
      rereadOrchestrationSessionWorkersOnNewRow(target, sessionId)
    }
  }, [target, sessionId])
  const dispatches = useCoordinatorDispatches(coordinator, target, workers)
  const remoteDispatches = useRemotePaneDispatches(
    target.kind === 'environment' ? target.environmentId : null,
    coordinator?.paneKey ?? null
  )
  const coordinatorWorkspaceId = useAppStore((state) => state.activeWorktreeId)
  // A bot chat with no workers of its own credits what its latest reply asks about.
  const home = useBotChatHome(
    coordinator?.chat ? coordinatorWorkspaceId : null,
    coordinator?.owner ?? null
  )
  const replyFocus = useBotReplyFocus(home ? sessionId : null)
  const focusWork = useBotReplyFocusWork(home, replyFocus)
  const focusPick = useMemo(
    // The item's latest worker, however long ago (so the clock is moot): the item is what's being discussed.
    () =>
      pickWorkerAttribution(
        dispatchEvents(focusWork.dispatches),
        coordinatorWorkspaceId,
        0,
        Number.POSITIVE_INFINITY
      ).target,
    [focusWork.dispatches, coordinatorWorkspaceId]
  )

  const [pick, setPick] = useState<WorkerAttribution['target']>(null)
  const [agedOut, setAgedOut] = useState(0)
  useEffect(() => {
    const events = [
      ...sessionWorkerEvents(workers, target),
      ...dispatchEvents(dispatches),
      ...dispatchEvents(remoteDispatches)
    ]
    const next = pickWorkerAttribution(events, coordinatorWorkspaceId, Date.now())
    setPick((current) =>
      current?.worktreeId === next.target?.worktreeId &&
      current?.executionHostId === next.target?.executionHostId
        ? current
        : next.target
    )
    if (next.revisitAt === null) {
      return
    }
    // Re-pick once a settled worker ages out.
    const timer = setTimeout(
      () => setAgedOut((count) => count + 1),
      Math.max(0, next.revisitAt - Date.now())
    )
    return () => clearTimeout(timer)
  }, [workers, dispatches, remoteDispatches, target, coordinatorWorkspaceId, agedOut])

  const metadata = useAppStore(
    useShallow((state) =>
      selectWorkspaceWindowMetadata(state, [
        ...(pick ? [pick] : []),
        ...(focusPick ? [focusPick] : []),
        ...repoAttributions(state.repos, focusWork.repos)
      ])
    )
  )

  useEffect(() => {
    window.api.ui.setWorkspaceWindowMetadata(metadata)
  }, [metadata])

  return null
}
