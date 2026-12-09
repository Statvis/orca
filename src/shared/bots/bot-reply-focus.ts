// What a bot chat is asking about right now, read from its latest reply: the items it links
// (`item:<n>`) and the pull or merge requests it links, so a window title can name that project.
import type { AgentJournalRenderItem } from '../agent-session/journal/agent-session-journal-types'
import { isTextBlock } from '../native-chat/native-chat-types'
import { isQuietBotResult } from '../bot-quiet-result'
import { botItemReferenceNumber } from './items/bot-item-references'
import { parseBotItemPrRef, type BotItemLinkView } from './items/bot-items'

/** `item`: the item's number on the chat's host. `repos`: `host/path`, lower-cased like a remote's canonical key. */
export type BotReplyFocus = { item: number | null; repos: string[] }

export const NO_BOT_REPLY_FOCUS: BotReplyFocus = { item: null, repos: [] }

const MARKDOWN_LINK_TARGET = /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g
const URL_IN_TEXT = /https?:\/\/[^\s)<>\]"'`]+/g
// GitHub and Gitea `/pull(s)/n`, GitLab `/-/merge_requests/n`, Bitbucket `/pull-requests/n`.
const REVIEW_PATH = /^\/(.+?)\/(?:-\/merge_requests|pull-requests|pulls?)\/\d+(?:[/?#].*)?$/

/** The newest root-agent reply with words, skipping a bot's quiet marker; null when none is loaded. */
export function latestBotReplyText(items: readonly AgentJournalRenderItem[]): string | null {
  for (let index = items.length - 1; index >= 0; index--) {
    const { body, agentId } = items[index]!
    // Past the person's newest message too: until the bot answers, its last reply is what's in play.
    if (body.kind !== 'message' || body.role !== 'assistant' || agentId) {
      continue
    }
    const text = body.blocks
      .filter(isTextBlock)
      .map((block) => block.text)
      .join('\n')
    if (text.trim() && !isQuietBotResult(text)) {
      return text
    }
  }
  return null
}

function reviewRepoOfUrl(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  const path = REVIEW_PATH.exec(parsed.pathname)?.[1]
  return path ? `${parsed.hostname.replace(/^www\./, '')}/${path}`.toLowerCase() : null
}

/** The last linked item, and every linked review's repo, newest mention first. */
export function botReplyFocus(markdown: string): BotReplyFocus {
  let item: number | null = null
  for (const match of markdown.matchAll(MARKDOWN_LINK_TARGET)) {
    item = botItemReferenceNumber(match[1]) ?? item
  }
  const repos: string[] = []
  for (const match of markdown.matchAll(URL_IN_TEXT)) {
    const repo = reviewRepoOfUrl(match[0])
    if (repo) {
      repos.unshift(repo)
    }
  }
  return item === null && repos.length === 0
    ? NO_BOT_REPLY_FOCUS
    : { item, repos: [...new Set(repos)] }
}

/** An item's linked workers (each lineage's newest too) and its reviews' repos. */
export function botItemFocusLinks(links: readonly BotItemLinkView[]): {
  dispatchIds: string[]
  repos: string[]
} {
  const dispatchIds = new Set<string>()
  const repos = new Set<string>()
  const addReview = (url: string | null, ref: string | null): void => {
    const parsed = !url && ref ? parseBotItemPrRef(ref) : null
    // An `owner/repo#n` ref is GitHub's.
    const repo = url ? reviewRepoOfUrl(url) : parsed && `github.com/${parsed.repo.toLowerCase()}`
    if (repo) {
      repos.add(repo)
    }
  }
  for (const link of links) {
    if (link.kind === 'dispatch') {
      dispatchIds.add(link.ref)
      if (link.latest) {
        dispatchIds.add(link.latest)
      }
      if (link.pr?.shown) {
        addReview(link.pr.url, link.pr.ref)
      }
    } else if (link.kind === 'pr') {
      addReview(link.pr?.shown ? link.pr.url : null, link.ref)
    }
  }
  return { dispatchIds: [...dispatchIds], repos: [...repos] }
}

export function botReplyFocusKey(focus: BotReplyFocus): string {
  return `${focus.item ?? ''}\n${focus.repos.join('\n')}`
}
