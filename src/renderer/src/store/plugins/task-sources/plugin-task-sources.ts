import type { PluginHostListEntry } from '../../../../../shared/plugins/plugin-list-entry'
import type { PluginTaskSourceContribution } from '../../../../../shared/plugins/contributions/plugin-task-source-contribution'
import {
  pluginTaskSourceId,
  type PluginTaskSourceId
} from '../../../../../shared/work-items/task-page-source'
import {
  fromPlugin,
  installedPluginDisplayNames,
  isLivePlugin,
  usePluginListDerived
} from '../catalog/plugin-contribution-catalog'

/** A task source of an enabled plugin, as the Tasks page offers it. */
export type ActivePluginTaskSource = PluginTaskSourceContribution & {
  pluginKey: string
  pluginName: string
  sourceId: PluginTaskSourceId
  /** This plugin's commands, so a setup button can name one. */
  pluginCommands: PluginHostListEntry['commands']
}

export function collectActivePluginTaskSources(
  plugins: readonly PluginHostListEntry[]
): ActivePluginTaskSource[] {
  return plugins.filter(isLivePlugin).flatMap((plugin) =>
    (plugin.taskSources ?? []).map((source) => ({
      ...fromPlugin(plugin, source, installedPluginDisplayNames(plugins)),
      sourceId: pluginTaskSourceId(plugin.pluginKey, source.id),
      pluginCommands: plugin.commands
    }))
  )
}

export function usePluginTaskSources(): ActivePluginTaskSource[] {
  return usePluginListDerived(collectActivePluginTaskSources)
}
