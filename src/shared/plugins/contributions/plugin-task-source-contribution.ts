import { z, type RefinementCtx } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { safePluginDisplayText } from '../manifest/plugin-display-text'
import { pluginCommandIdSchema, pluginIdSchema } from '../manifest/plugin-manifest-fields'
import { pluginFieldDoc } from '../manifest/plugin-schema-field-docs'
import { PLUGIN_PANEL_ICONS } from './plugin-panel-contribution'

/** First release that reads `contributes.taskSources` (Statvis fork until upstream ships it). */
export const PLUGIN_TASK_SOURCES_SINCE = '1.4.292'
export const PLUGIN_TASK_SOURCE_LIMIT = 8

const SINCE = PLUGIN_TASK_SOURCES_SINCE

export const pluginTaskSourceContributionSchema = lazyZodSchema(() =>
  z
    .object({
      id: pluginIdSchema.meta(
        pluginFieldDoc("Source id, unique among this plugin's task sources.", SINCE, ['work'])
      ),
      title: safePluginDisplayText(z.string().min(1).max(64)).meta(
        pluginFieldDoc('Name shown on the Tasks page source switcher.', SINCE, ['Acme Tasks'])
      ),
      icon: z
        .enum(PLUGIN_PANEL_ICONS)
        .optional()
        .meta(
          pluginFieldDoc('Icon on the source switcher, from the panel icon set.', SINCE, ['flag'])
        ),
      command: pluginCommandIdSchema.meta(
        pluginFieldDoc(
          'Id of a worker command in `contributes.commands` that answers task requests (`load`, `create`, `setCompleted`, `setSubtaskCompleted`, `update`) with a snapshot.',
          SINCE,
          ['acme.tasks']
        )
      )
    })
    .strict()
    .meta({
      id: 'TaskSourceContribution',
      description:
        'A task source on the Tasks page, beside GitHub, GitLab, Linear and Jira. Its worker command returns grouped tasks. Requires `main`.'
    })
)

export type PluginTaskSourceContribution = z.infer<typeof pluginTaskSourceContributionSchema>

export function validatePluginTaskSources(
  manifest: {
    main?: string
    contributes: {
      commands: readonly { id: string; action?: string }[]
      taskSources: readonly { id: string; command: string }[]
    }
  },
  ctx: RefinementCtx
): void {
  const { taskSources } = manifest.contributes
  if (taskSources.length === 0) {
    return
  }
  if (!manifest.main) {
    ctx.addIssue({
      code: 'custom',
      path: ['main'],
      message: 'required when contributes.taskSources is non-empty'
    })
  }
  const ids = new Set<string>()
  const commands = new Map(manifest.contributes.commands.map((command) => [command.id, command]))
  for (const [index, source] of taskSources.entries()) {
    if (ids.has(source.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['contributes', 'taskSources', index],
        message: `duplicate taskSources id: ${source.id}`
      })
    }
    ids.add(source.id)
    const command = commands.get(source.command)
    if (!command) {
      ctx.addIssue({
        code: 'custom',
        path: ['contributes', 'taskSources', index, 'command'],
        message: `unknown contributed command: ${source.command}`
      })
    } else if (command.action !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['contributes', 'taskSources', index, 'command'],
        message: 'must be a worker command, not a built-in alias'
      })
    }
  }
}
