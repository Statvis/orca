import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, BrowserWindow: {} }))

import { orchestrationTimestampMs } from './workspace-window-coordinator-dispatches'

describe('orchestrationTimestampMs', () => {
  it('reads zoneless SQLite datetimes as UTC and keeps ISO zones', () => {
    const utc = Date.UTC(2026, 11, 7, 21, 47, 20)
    expect(orchestrationTimestampMs('2026-12-07 21:47:20')).toBe(utc)
    expect(orchestrationTimestampMs('2026-12-07T21:47:26.055Z')).toBe(utc + 6055)
    expect(orchestrationTimestampMs('2026-12-07T15:47:20-06:00')).toBe(utc)
    expect(orchestrationTimestampMs('not a date')).toBeNull()
    expect(orchestrationTimestampMs(null)).toBeNull()
  })
})
