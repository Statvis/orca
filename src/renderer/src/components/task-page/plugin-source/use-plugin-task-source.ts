import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ActivePluginTaskSource } from '@/store/plugins/task-sources/plugin-task-sources'
import {
  pluginTaskSourceSnapshotSchema,
  type PluginTaskSourceRequest,
  type PluginTaskSourceSnapshot,
  type PluginTaskUpdate
} from '../../../../../shared/plugins/workers/plugin-task-source-protocol'

type RequestBody = PluginTaskSourceRequest extends infer R
  ? R extends unknown
    ? Omit<R, 'source'>
    : never
  : never

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function invokePluginTaskSource(
  source: Pick<ActivePluginTaskSource, 'pluginKey' | 'command' | 'id'>,
  request: RequestBody
): Promise<PluginTaskSourceSnapshot> {
  const plugins = window.api?.plugins
  if (!plugins?.invokeCommand) {
    throw new Error('Plugin task sources need the Orca desktop app.')
  }
  const raw = await plugins.invokeCommand({
    pluginKey: source.pluginKey,
    commandId: source.command,
    args: { ...request, source: source.id }
  })
  const parsed = pluginTaskSourceSnapshotSchema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Error(
      `The plugin returned invalid task data${issue ? ` (${issue.path.join('.')}: ${issue.message})` : ''}.`
    )
  }
  return parsed.data
}

export function usePluginTaskSource(source: ActivePluginTaskSource) {
  // Why a generation: a slow load must not overwrite a newer mutation's snapshot.
  const generation = useRef(0)
  const [snapshot, setSnapshot] = useState<PluginTaskSourceSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const { pluginKey, command, id } = source

  const run = useCallback(
    async (request: RequestBody): Promise<boolean> => {
      const current = ++generation.current
      try {
        const next = await invokePluginTaskSource({ pluginKey, command, id }, request)
        if (current === generation.current) {
          setSnapshot(next)
          setError(null)
        }
        return true
      } catch (cause) {
        if (current === generation.current) {
          setError(errorMessage(cause))
        }
        return false
      }
    },
    [command, id, pluginKey]
  )

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true)
    await run({ type: 'load' })
    setLoading(false)
  }, [run])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const createTask = useCallback(
    async (input: {
      title: string
      groupId?: string
      dueString?: string
      urgent?: boolean
    }): Promise<boolean> => {
      setCreating(true)
      const created = await run({ type: 'create', ...input })
      setCreating(false)
      return created
    },
    [run]
  )

  const setCompleted = useCallback(
    async (taskId: string, completed: boolean): Promise<void> => {
      setPendingId(taskId)
      await run({ type: 'setCompleted', taskId, completed })
      setPendingId(null)
    },
    [run]
  )

  const setSubtaskCompleted = useCallback(
    async (taskId: string, subtaskId: string, completed: boolean): Promise<void> => {
      setPendingId(`${taskId}/${subtaskId}`)
      await run({ type: 'setSubtaskCompleted', taskId, subtaskId, completed })
      setPendingId(null)
    },
    [run]
  )

  const updateTask = useCallback(
    async (taskId: string, update: PluginTaskUpdate): Promise<boolean> => {
      setPendingId(taskId)
      const saved = await run({ type: 'update', taskId, ...update })
      setPendingId(null)
      return saved
    },
    [run]
  )

  const taskCount = useMemo(
    () => snapshot?.groups.reduce((total, group) => total + group.tasks.length, 0) ?? 0,
    [snapshot]
  )

  return {
    snapshot,
    loading,
    error,
    dismissError: () => setError(null),
    pendingId,
    creating,
    taskCount,
    refresh,
    createTask,
    setCompleted,
    setSubtaskCompleted,
    updateTask
  }
}
