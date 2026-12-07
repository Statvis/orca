import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { useFocusedChatWorkers } from '@/lib/focused-chat-workers'
import {
  selectWorkspaceWindowMetadata,
  type WorkspaceWindowAttribution
} from '@/store/workspace-window-metadata-selector'
import { pickChatWorkerAttribution } from '@/store/workspace-window-chat-attribution'
import { toRuntimeExecutionHostId } from '../../../shared/execution-host/execution-host'

export function WorkspaceWindowMetadataSyncGate(): null {
  // Not visible: the chat on screen already feeds and polls these workers.
  const { target, workers } = useFocusedChatWorkers(false)
  const chatWorkspaceId = useAppStore((state) => state.activeWorktreeId)
  const [worktreeId, setWorktreeId] = useState<string | null>(null)
  const [agedOut, setAgedOut] = useState(0)
  useEffect(() => {
    const pick = pickChatWorkerAttribution(workers, chatWorkspaceId, Date.now())
    setWorktreeId(pick.worktreeId)
    if (pick.revisitAt === null) {
      return
    }
    // Re-pick once a settled worker ages out.
    const timer = setTimeout(
      () => setAgedOut((count) => count + 1),
      Math.max(0, pick.revisitAt - Date.now())
    )
    return () => clearTimeout(timer)
  }, [workers, chatWorkspaceId, agedOut])

  const attribution = useMemo<WorkspaceWindowAttribution | null>(() => {
    if (!worktreeId) {
      return null
    }
    return target.kind === 'environment'
      ? {
          worktreeId,
          executionHostId: toRuntimeExecutionHostId(target.environmentId)
        }
      : { worktreeId }
  }, [worktreeId, target])
  const metadata = useAppStore(
    useShallow((state) => selectWorkspaceWindowMetadata(state, attribution))
  )

  useEffect(() => {
    window.api.ui.setWorkspaceWindowMetadata(metadata)
  }, [metadata])

  return null
}
