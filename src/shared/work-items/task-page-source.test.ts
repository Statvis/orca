import { describe, expect, it } from 'vitest'
import {
  isPluginTaskSourceId,
  pluginTaskSourceId,
  resolveVisibleTaskPageSource
} from './task-page-source'

describe('plugin task source ids', () => {
  it('round-trips a qualified plugin key and source id', () => {
    const id = pluginTaskSourceId('acme.tasks', 'work')
    expect(id).toBe('plugin-task:acme.tasks/work')
    expect(isPluginTaskSourceId(id)).toBe(true)
  })

  it('refuses built-in providers and malformed ids', () => {
    for (const value of [
      'github',
      'plugin-task:acme/work',
      'plugin-task:acme.tasks',
      'plugin-task:acme.tasks/work/extra',
      'plugin-task:acme.tasks/Work',
      null
    ]) {
      expect(isPluginTaskSourceId(value)).toBe(false)
    }
  })
})

describe('resolveVisibleTaskPageSource', () => {
  const plugin = pluginTaskSourceId('acme.tasks', 'work')

  it('keeps a visible preference, plugin or built-in', () => {
    expect(resolveVisibleTaskPageSource(plugin, ['github', plugin])).toBe(plugin)
    expect(resolveVisibleTaskPageSource('linear', ['github', 'linear'])).toBe('linear')
  })

  it('falls back to the default, then the first visible source', () => {
    expect(resolveVisibleTaskPageSource(plugin, ['github', 'jira'], 'jira')).toBe('jira')
    expect(resolveVisibleTaskPageSource('gitlab', [plugin])).toBe(plugin)
    expect(resolveVisibleTaskPageSource(undefined, [])).toBe('github')
  })
})
