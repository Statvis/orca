import { describe, expect, it } from 'vitest'
import { pluginTaskSourceSnapshotSchema } from './plugin-task-source-protocol'

describe('pluginTaskSourceSnapshotSchema', () => {
  it('fills defaults for a minimal snapshot', () => {
    expect(
      pluginTaskSourceSnapshotSchema.parse({
        groups: [{ id: 'g', title: 'Inbox', tasks: [{ id: 't', title: 'Do', status: 'open' }] }]
      })
    ).toEqual({
      configured: true,
      canCreate: false,
      groupChoices: [],
      groups: [
        {
          id: 'g',
          title: 'Inbox',
          tasks: [{ id: 't', title: 'Do', status: 'open', tags: [], subtasks: [], editable: [] }]
        }
      ]
    })
  })

  it('keeps setup, workspace links and read-only rows', () => {
    const parsed = pluginTaskSourceSnapshotSchema.parse({
      configured: false,
      setup: { message: 'Sign in first', command: 'acme.signIn' },
      groups: [
        {
          id: 'g',
          title: 'Inbox',
          tasks: [
            {
              id: 't',
              title: 'Do',
              status: 'completed',
              readOnly: true,
              workspace: { id: 'identity:abc', name: 'fix-login' }
            }
          ]
        }
      ]
    })
    expect(parsed.setup).toEqual({ message: 'Sign in first', command: 'acme.signIn' })
    expect(parsed.groups[0]?.tasks[0]).toMatchObject({
      readOnly: true,
      workspace: { id: 'identity:abc', name: 'fix-login' }
    })
  })

  it('refuses a task with an unknown status or editable field', () => {
    for (const task of [
      { id: 't', title: 'Do', status: 'done' },
      { id: 't', title: 'Do', status: 'open', editable: ['title', 'assignee'] }
    ]) {
      expect(
        pluginTaskSourceSnapshotSchema.safeParse({
          groups: [{ id: 'g', title: 'Inbox', tasks: [task] }]
        }).success
      ).toBe(false)
    }
  })
})
