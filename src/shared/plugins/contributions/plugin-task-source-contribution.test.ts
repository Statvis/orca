import { describe, expect, it } from 'vitest'
import { parsePluginManifest } from '../manifest/plugin-manifest'
import { pluginExecutionProfile } from './plugin-execution-profile'
import { pluginContributionSummary } from './plugin-contribution-summary'
import { PLUGIN_TASK_SOURCES_SINCE } from './plugin-task-source-contribution'

const source = { id: 'work', title: 'Acme', icon: 'flag', command: 'acme.tasks' }

function manifestWith(
  contributes: Record<string, unknown>,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    manifestVersion: 2,
    execution: 'trusted-worker',
    id: 'acme-tasks',
    publisher: 'acme',
    name: 'Acme Tasks',
    version: '1.0.0',
    engines: { orca: `>=${PLUGIN_TASK_SOURCES_SINCE}` },
    pluginApi: 1,
    main: 'main.mjs',
    contributes: { commands: [{ id: 'acme.tasks', title: 'Acme: Tasks' }], ...contributes },
    capabilities: [],
    ...extra
  }
}

function errorOf(raw: unknown): string {
  const parsed = parsePluginManifest(raw)
  return parsed.ok ? '' : parsed.error
}

describe('contributes.taskSources', () => {
  it('accepts a worker-backed source and needs the trusted-worker profile', () => {
    const parsed = parsePluginManifest(manifestWith({ taskSources: [source] }))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) {
      return
    }
    expect(parsed.manifest.contributes.taskSources).toEqual([source])
    expect(pluginExecutionProfile(parsed.manifest)).toBe('trusted-worker')
    expect(pluginContributionSummary(parsed.manifest)).toContainEqual({
      kind: 'taskSources',
      name: 'Acme'
    })
  })

  it('is no longer a reserved, empty-only point', () => {
    expect(parsePluginManifest(manifestWith({})).ok).toBe(true)
    expect(errorOf(manifestWith({ taskSources: [source] }))).not.toContain('reserved')
  })

  it('refuses a source without main, a duplicate id, or a command it cannot run', () => {
    expect(errorOf(manifestWith({ taskSources: [source] }, { main: undefined }))).toContain(
      'required when contributes.taskSources is non-empty'
    )
    expect(errorOf(manifestWith({ taskSources: [source, source] }))).toContain(
      'duplicate taskSources id: work'
    )
    expect(errorOf(manifestWith({ taskSources: [{ ...source, command: 'missing' }] }))).toContain(
      'unknown contributed command: missing'
    )
    expect(
      errorOf(
        manifestWith({
          commands: [{ id: 'acme.tasks', title: 'Tasks', action: 'view.tasks' }],
          taskSources: [source]
        })
      )
    ).toContain('must be a worker command, not a built-in alias')
  })

  it('refuses unknown keys and icons outside the panel set', () => {
    expect(parsePluginManifest(manifestWith({ taskSources: [{ ...source, url: 'x' }] })).ok).toBe(
      false
    )
    expect(
      parsePluginManifest(manifestWith({ taskSources: [{ ...source, icon: 'not-an-icon' }] })).ok
    ).toBe(false)
  })
})
