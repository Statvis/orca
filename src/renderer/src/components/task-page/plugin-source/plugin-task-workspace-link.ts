import { useAppStore } from '@/store'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'

/** The sidebar id for a workspace id as `workspace.list` gives it to plugins. */
export function resolvePluginTaskWorkspaceId(
  pluginWorkspaceId: string,
  worktrees: readonly { id: string; identity?: { key: string } | null }[]
): string | null {
  if (!pluginWorkspaceId.startsWith('identity:')) {
    return pluginWorkspaceId
  }
  const key = pluginWorkspaceId.slice('identity:'.length)
  return worktrees.find((worktree) => worktree.identity?.key === key)?.id ?? null
}

/** Opens the linked workspace as clicking it in the sidebar does; false when it is not here. */
export function openPluginTaskWorkspace(pluginWorkspaceId: string): boolean {
  const workspaceId = resolvePluginTaskWorkspaceId(
    pluginWorkspaceId,
    useAppStore.getState().allWorktrees()
  )
  if (!workspaceId) {
    return false
  }
  return activateAndRevealWorkspace(workspaceId, { navigationIntent: 'user-open' }) !== false
}
