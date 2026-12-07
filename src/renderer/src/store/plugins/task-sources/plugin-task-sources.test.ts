import { expect, it } from 'vitest'
import type { PluginHostListEntry } from '../../../../../shared/plugins/plugin-list-entry'
import { collectActivePluginTaskSources } from './plugin-task-sources'
import { collectActivePluginCommands } from '../catalog/plugin-contribution-catalog'

function plugin(
  pluginKey: string,
  status: PluginHostListEntry['status'],
  taskSources?: PluginHostListEntry['taskSources']
): PluginHostListEntry {
  return {
    pluginKey,
    consentFingerprint: null,
    name: 'Acme Tasks',
    version: '1.0.0',
    publisher: 'acme',
    status,
    needsReconsent: false,
    isDev: false,
    official: false,
    bundled: false,
    capabilities: [],
    commands: [
      {
        id: 'acme.tasks',
        title: 'Tasks',
        context: 'global',
        handler: { type: 'worker' },
        keybindings: []
      }
    ],
    hasWorker: true,
    restarts: 0,
    panels: [],
    ...(taskSources ? { taskSources } : {})
  }
}

const source = { id: 'work', title: 'Acme', command: 'acme.tasks' }

it('offers the sources of live plugins with their Tasks page id and commands', () => {
  const [collected] = collectActivePluginTaskSources([plugin('acme.tasks', 'idle', [source])])
  expect(collected).toMatchObject({
    ...source,
    pluginKey: 'acme.tasks',
    pluginName: 'Acme Tasks',
    sourceId: 'plugin-task:acme.tasks/work'
  })
  expect(collected?.pluginCommands.map((command) => command.id)).toEqual(['acme.tasks'])
})

it('skips pending, disabled and errored plugins, and hosts that send no sources', () => {
  expect(
    collectActivePluginTaskSources([
      plugin('acme.pending', 'pending', [source]),
      plugin('acme.disabled', 'disabled', [source]),
      plugin('acme.errored', 'errored', [source]),
      plugin('acme.older', 'running')
    ])
  ).toEqual([])
})

it('keeps task source commands out of the palette and shortcuts', () => {
  const live = plugin('acme.tasks', 'running', [source])
  live.commands.push({ ...live.commands[0]!, id: 'acme.other', title: 'Other' })
  expect(collectActivePluginCommands([live]).map((command) => command.id)).toEqual(['acme.other'])
})
