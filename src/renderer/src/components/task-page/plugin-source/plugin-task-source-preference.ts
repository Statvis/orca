import {
  isPluginTaskSourceId,
  type PluginTaskSourceId
} from '../../../../../shared/work-items/task-page-source'

// Why local: settings.defaultTaskSource holds built-in providers only, and older hosts drop others.
const STORAGE_KEY = 'orca.tasks.pluginTaskSource'

export function readPreferredPluginTaskSource(): PluginTaskSourceId | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return isPluginTaskSourceId(value) ? value : null
  } catch {
    return null
  }
}

/** A plugin source picked last, or null once a built-in source is picked. */
export function writePreferredPluginTaskSource(source: PluginTaskSourceId | null): void {
  try {
    if (source) {
      localStorage.setItem(STORAGE_KEY, source)
    } else {
      localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // Storage can be unavailable; the built-in default still applies.
  }
}
