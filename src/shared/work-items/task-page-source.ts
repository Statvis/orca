import { isQualifiedPluginKey } from '../plugins/frames/plugin-tab-key'
import { isSafePluginId } from '../plugins/installation/plugin-id-format'
import type { TaskProvider } from './task-providers'

const PLUGIN_TASK_SOURCE_PREFIX = 'plugin-task:'

/** A plugin task source on the Tasks page: `plugin-task:<publisher>.<name>/<source id>`. */
export type PluginTaskSourceId = `plugin-task:${string}`
export type TaskPageSource = TaskProvider | PluginTaskSourceId

export function pluginTaskSourceId(pluginKey: string, sourceId: string): PluginTaskSourceId {
  return `${PLUGIN_TASK_SOURCE_PREFIX}${pluginKey}/${sourceId}`
}

export function isPluginTaskSourceId(value: unknown): value is PluginTaskSourceId {
  if (typeof value !== 'string' || !value.startsWith(PLUGIN_TASK_SOURCE_PREFIX)) {
    return false
  }
  const [pluginKey, sourceId, ...extra] = value.slice(PLUGIN_TASK_SOURCE_PREFIX.length).split('/')
  return (
    extra.length === 0 && isQualifiedPluginKey(pluginKey ?? '') && isSafePluginId(sourceId ?? '')
  )
}

export function resolveVisibleTaskPageSource(
  preferred: unknown,
  visibleSources: readonly TaskPageSource[],
  fallback: TaskProvider = 'github'
): TaskPageSource {
  const visiblePreferred = visibleSources.find((source) => source === preferred)
  if (visiblePreferred) {
    return visiblePreferred
  }
  return visibleSources.includes(fallback) ? fallback : (visibleSources[0] ?? 'github')
}
