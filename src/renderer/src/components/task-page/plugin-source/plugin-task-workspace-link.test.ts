import { expect, it, vi } from 'vitest'

vi.mock('@/store', () => ({ useAppStore: { getState: () => ({}) } }))
vi.mock('@/lib/workspace/activation/worktree-activation', () => ({
  activateAndRevealWorkspace: vi.fn()
}))

const { resolvePluginTaskWorkspaceId } = await import('./plugin-task-workspace-link')

const worktrees = [
  { id: 'repo-1::/src/fix-login', identity: { key: 'abc' } },
  { id: 'repo-1::/src/main' }
]

it('maps an identity id from workspace.list to the sidebar worktree', () => {
  expect(resolvePluginTaskWorkspaceId('identity:abc', worktrees)).toBe('repo-1::/src/fix-login')
  expect(resolvePluginTaskWorkspaceId('identity:gone', worktrees)).toBeNull()
})

it('passes folder keys and raw worktree ids through', () => {
  expect(resolvePluginTaskWorkspaceId('folder:f1', worktrees)).toBe('folder:f1')
  expect(resolvePluginTaskWorkspaceId('repo-1::/src/main', worktrees)).toBe('repo-1::/src/main')
})
