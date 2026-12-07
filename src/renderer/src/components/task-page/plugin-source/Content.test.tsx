// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TaskPageComposerActionsModel } from '../use-task-page-composer-actions'
import type { ActivePluginTaskSource } from '@/store/plugins/task-sources/plugin-task-sources'
import { TooltipProvider } from '@/components/ui/tooltip'

const executePluginCommand = vi.fn(async () => undefined)
const openPluginTaskWorkspace = vi.fn(() => true)
vi.mock('@/lib/plugins/commands/plugin-command-execution', () => ({ executePluginCommand }))
vi.mock('./plugin-task-workspace-link', () => ({ openPluginTaskWorkspace }))
vi.mock('@/store/plugins/task-sources/plugin-task-sources', () => ({
  usePluginTaskSources: () => [source]
}))

const { PluginTaskSourceContent } = await import('./Content')

const source: ActivePluginTaskSource = {
  id: 'work',
  title: 'Acme',
  command: 'acme.tasks',
  sourceId: 'plugin-task:acme.tasks/work',
  pluginKey: 'acme.tasks',
  pluginName: 'Acme Tasks',
  pluginCommands: [
    {
      id: 'acme.signIn',
      title: 'Acme: Sign in',
      context: 'global',
      handler: { type: 'worker' },
      keybindings: []
    }
  ]
}

function snapshot(completed = false) {
  return {
    accountLabel: 'Acme · Dana',
    groups: [
      {
        id: 'web',
        title: 'Web',
        tasks: [
          {
            id: 't1',
            title: 'Fix the login redirect',
            status: completed ? 'completed' : 'open',
            subtasks: [{ id: 's1', title: 'Add a test', completed: false }],
            description: 'The first part of a much longer…',
            descriptionTruncated: true,
            dueValue: '2026-12-09',
            groupId: 'web',
            editable: ['title', 'description', 'dueDate', 'urgent', 'group']
          },
          {
            id: 't2',
            title: 'Ship the dashboard',
            status: 'open',
            workspace: { id: 'identity:abc', name: 'dashboard' }
          }
        ]
      }
    ]
  }
}

function renderSource(invokeCommand: ReturnType<typeof vi.fn>) {
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { plugins: { invokeCommand } }
  })
  const openModal = vi.fn<TaskPageComposerActionsModel['openModal']>()
  render(
    <TooltipProvider>
      <PluginTaskSourceContent model={{ taskSource: source.sourceId, openModal }} />
    </TooltipProvider>
  )
  return { openModal }
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('PluginTaskSourceContent', () => {
  it('loads groups, then completes a task through the source command', async () => {
    const invokeCommand = vi.fn(async ({ args }: { args: { type: string } }) =>
      snapshot(args.type === 'setCompleted')
    )
    renderSource(invokeCommand)

    expect(await screen.findByText('Fix the login redirect')).toBeInTheDocument()
    expect(screen.getByText('Web')).toBeInTheDocument()
    expect(screen.getByText('Acme · Dana')).toBeInTheDocument()
    expect(invokeCommand).toHaveBeenCalledWith({
      pluginKey: 'acme.tasks',
      commandId: 'acme.tasks',
      args: { type: 'load', source: 'work' }
    })

    await userEvent.click(screen.getByRole('checkbox', { name: 'Complete Fix the login redirect' }))
    await waitFor(() =>
      expect(invokeCommand).toHaveBeenLastCalledWith(
        expect.objectContaining({
          args: { type: 'setCompleted', source: 'work', taskId: 't1', completed: true }
        })
      )
    )
    expect(
      await screen.findByRole('checkbox', { name: 'Reopen Fix the login redirect' })
    ).toBeChecked()
  })

  it('starts a workspace from a task, or opens the one it links', async () => {
    const { openModal } = renderSource(vi.fn(async () => snapshot()))
    await screen.findByText('Fix the login redirect')

    await userEvent.click(screen.getByRole('button', { name: 'Start workspace' }))
    expect(openModal).toHaveBeenCalledWith('new-workspace-composer', {
      prefilledName: 'fix-the-login-redirect',
      telemetrySource: 'sidebar'
    })

    await userEvent.click(screen.getByRole('button', { name: 'Open workspace dashboard' }))
    expect(openPluginTaskWorkspace).toHaveBeenCalledWith('identity:abc')
  })

  it('edits only the changed field, and never overwrites a shortened description', async () => {
    const invokeCommand = vi.fn(async () => snapshot())
    renderSource(invokeCommand)
    await userEvent.click(await screen.findByRole('button', { name: 'Fix the login redirect' }))

    const title = await screen.findByRole('textbox', { name: 'Task title' })
    await userEvent.clear(title)
    await userEvent.type(title, 'Fix the login redirect loop{Enter}')
    await waitFor(() =>
      expect(invokeCommand).toHaveBeenLastCalledWith(
        expect.objectContaining({
          args: {
            type: 'update',
            source: 'work',
            taskId: 't1',
            title: 'Fix the login redirect loop'
          }
        })
      )
    )

    const due = screen.getByRole('textbox', { name: 'Due date' })
    await userEvent.clear(due)
    await userEvent.tab()
    await waitFor(() =>
      expect(invokeCommand).toHaveBeenLastCalledWith(
        expect.objectContaining({
          args: { type: 'update', source: 'work', taskId: 't1', dueString: '' }
        })
      )
    )
    expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull()
    expect(screen.getByText(/Edit the full description in Acme/)).toBeInTheDocument()
  })

  it('shows setup with a button that runs the named plugin command', async () => {
    renderSource(
      vi.fn(async () => ({
        configured: false,
        setup: { message: 'Sign in to Acme first.', command: 'acme.signIn', actionLabel: 'Sign in' }
      }))
    )
    expect(await screen.findByText('Sign in to Acme first.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(executePluginCommand).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'acme.signIn', pluginKey: 'acme.tasks' }),
      'plugin-palette'
    )
  })

  it('reports a malformed snapshot instead of drawing it', async () => {
    renderSource(vi.fn(async () => ({ groups: [{ id: 'x' }] })))
    expect(await screen.findByText(/The plugin returned invalid task data/)).toBeInTheDocument()
  })
})
