// What a bot chat is asking about, for the window title: its transcript publishes the latest
// reply's links, and the title resolves the linked item to its workers and reviews.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { callBotRpc, type BotOnHost } from '@/lib/bot-hosts'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { findBotByWorkspace } from '@/lib/bots/workspaces/bot-workspace'
import { botOfHomeWorkspace } from '../../../shared/bots/workspaces/bot-homes'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import type { BotItem } from '../../../shared/bots/items/bot-items'
import {
  botItemFocusLinks,
  botReplyFocus,
  botReplyFocusKey,
  latestBotReplyText,
  NO_BOT_REPLY_FOCUS,
  type BotReplyFocus
} from '../../../shared/bots/bot-reply-focus'
import type { AgentJournalRenderItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import type { WorkspaceWindowDispatch } from '../../../shared/workspace-window-metadata'

const FOCUS_CACHE_LIMIT = 50
const focusBySession = new Map<string, BotReplyFocus>()
const listeners = new Set<() => void>()

function publish(sessionId: string, focus: BotReplyFocus): void {
  const current = focusBySession.get(sessionId)
  if (current && botReplyFocusKey(current) === botReplyFocusKey(focus)) {
    return
  }
  focusBySession.delete(sessionId)
  focusBySession.set(sessionId, focus)
  if (focusBySession.size > FOCUS_CACHE_LIMIT) {
    focusBySession.delete(focusBySession.keys().next().value!)
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** A loaded transcript says what its latest reply links; cheap, it reads back to that reply only. */
export function usePublishBotReplyFocus(
  sessionId: string | null | undefined,
  items: readonly AgentJournalRenderItem[] | undefined
): void {
  const text = useMemo(() => (items ? latestBotReplyText(items) : null), [items])
  useEffect(() => {
    if (sessionId && items) {
      publish(sessionId, text ? botReplyFocus(text) : NO_BOT_REPLY_FOCUS)
    }
  }, [sessionId, items, text])
}

export function useBotReplyFocus(sessionId: string | null): BotReplyFocus {
  const read = (): BotReplyFocus =>
    (sessionId && focusBySession.get(sessionId)) || NO_BOT_REPLY_FOCUS
  return useSyncExternalStore(subscribe, read, read)
}

/** The bot or group whose home a chat's workspace is, on the chat's host; null for any other chat. */
export function useBotChatHome(
  workspaceId: string | null,
  hostId: ExecutionHostId | null
): BotOnHost | null {
  // Only a folder workspace can be a home, so no other chat reads the lists.
  const enabled =
    useBotsEnabled() && hostId !== null && parseWorkspaceKey(workspaceId ?? '')?.type === 'folder'
  const bots = useBots(enabled)
  const groups = useBotGroups(enabled)
  if (!enabled) {
    return null
  }
  return (
    findBotByWorkspace(bots, workspaceId, hostId) ??
    botOfHomeWorkspace(
      groups.filter((group) => group.hostId === hostId),
      workspaceId
    )
  )
}

export type BotReplyFocusWork = {
  /** The linked item's workers, wherever they ran. */
  dispatches: readonly WorkspaceWindowDispatch[]
  /** Repos to credit when no worker is: the item's reviews, then the reply's own links. */
  repos: readonly string[]
}

const NO_WORK: BotReplyFocusWork = { dispatches: [], repos: [] }

/** The work behind a reply's links: one item read on the chat's host, then one local Dispatch read. */
export function useBotReplyFocusWork(
  home: BotOnHost | null,
  focus: BotReplyFocus
): BotReplyFocusWork {
  const key = home ? `${home.hostId}\n${botReplyFocusKey(focus)}` : null
  const [read, setRead] = useState<{ key: string; work: BotReplyFocusWork } | null>(null)
  useEffect(() => {
    if (!home || !key) {
      return
    }
    let cancelled = false
    const settle = (work: BotReplyFocusWork): void => {
      if (!cancelled) {
        setRead({ key, work })
      }
    }
    if (focus.item === null) {
      settle({ dispatches: [], repos: focus.repos })
      return
    }
    void callBotRpc<'bots.items.owner.show', { item: BotItem }>(
      home,
      'bots.items.owner.show',
      { item: String(focus.item), newest: true },
      // Bookkeeping for the window title: never wake an idle host or count as user activity.
      { suppressFeatureInteraction: true, background: true }
    )
      .then(async ({ item }) => {
        const links = botItemFocusLinks(item.links)
        const repos = [...new Set([...links.repos, ...focus.repos])]
        // Dispatch ids are records on the item's host; this window reads only its own.
        const dispatches =
          home.hostId === LOCAL_EXECUTION_HOST_ID && links.dispatchIds.length > 0
            ? await window.api.ui.readWorkspaceWindowDispatchesById(links.dispatchIds)
            : []
        settle({ dispatches, repos })
      })
      .catch(() => settle({ dispatches: [], repos: focus.repos }))
    return () => {
      cancelled = true
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- key covers the host and the focus by value.
  }, [key])
  return read && read.key === key ? read.work : NO_WORK
}
