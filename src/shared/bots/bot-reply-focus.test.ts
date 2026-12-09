import { describe, expect, it } from 'vitest'
import type { AgentJournalRenderItem } from '../agent-session/journal/agent-session-journal-types'
import type { BotItemLinkView } from './items/bot-items'
import { botItemFocusLinks, botReplyFocus, latestBotReplyText } from './bot-reply-focus'

function message(
  role: 'user' | 'assistant',
  text: string,
  extra: Partial<AgentJournalRenderItem> = {}
): AgentJournalRenderItem {
  return {
    itemId: `${role}-${text}`,
    revision: 1,
    sequence: 1,
    observedAt: 0,
    body: { kind: 'message', role, blocks: [{ type: 'text', text }] },
    ...extra
  }
}

describe('latestBotReplyText', () => {
  it("reads the root agent's newest reply with words, past the person and quiet markers", () => {
    const items = [
      message('assistant', 'Next: [details](item:79)'),
      message('assistant', 'subagent words', { agentId: 'sub-1' }),
      message('assistant', 'NO_REPLY'),
      message('user', '1')
    ]
    expect(latestBotReplyText(items)).toBe('Next: [details](item:79)')
  })

  it('is null before any reply', () => {
    expect(latestBotReplyText([message('user', 'hi')])).toBeNull()
  })
})

describe('botReplyFocus', () => {
  it('takes the last item link and every review repo, newest mention first', () => {
    const reply = [
      'Sent C17 to Hazel ([PR 4294](https://github.com/Statvis/statvis/pull/4294)).',
      '**Next: switch Imperial** ([details](item:102)), see',
      'https://gitlab.com/group/sub/proj/-/merge_requests/7 and [notes](item:3) [MR](https://gitlab.com/group/sub/proj/-/merge_requests/8).'
    ].join('\n')
    expect(botReplyFocus(reply)).toEqual({
      item: 3,
      repos: ['gitlab.com/group/sub/proj', 'github.com/statvis/statvis']
    })
  })

  it('ignores issues, plain item words and repo pages', () => {
    expect(
      botReplyFocus(
        'item 54 and https://github.com/Statvis/statvis/issues/9 or https://github.com/a/b'
      )
    ).toEqual({ item: null, repos: [] })
  })
})

describe('botItemFocusLinks', () => {
  it("collects workers, each lineage's newest, and the repos of linked reviews", () => {
    const links: BotItemLinkView[] = [
      {
        kind: 'dispatch',
        ref: 'ctx_a',
        latest: 'ctx_b',
        title: null,
        state: 'completed',
        host: null,
        startedAt: 0,
        settledAt: 1,
        report: null,
        pr: { shown: false, reason: 'server' }
      },
      { kind: 'pr', ref: 'Statvis/orca#14', pr: null },
      { kind: 'url', ref: 'https://example.com' }
    ]
    expect(botItemFocusLinks(links)).toEqual({
      dispatchIds: ['ctx_a', 'ctx_b'],
      repos: ['github.com/statvis/orca']
    })
  })
})
