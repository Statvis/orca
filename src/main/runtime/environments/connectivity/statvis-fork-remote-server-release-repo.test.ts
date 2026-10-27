import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  REMOTE_SERVER_UPDATE_CAPABILITY,
  REMOTE_SERVER_UPDATE_PINNED_CAPABILITY
} from '../../../../shared/remote-runtime/host-catalog/remote-server-update'

const { requestedUrls, snapshot } = vi.hoisted(() => {
  const requestedUrls: string[] = []
  const snapshot: { current: unknown } = { current: null }
  return { requestedUrls, snapshot }
})

// A fork build: the app updates from Statvis/orca, which publishes no server builds or checksums.
vi.mock('../../../../shared/statvis-fork', () => ({ STATVIS_FORK_RELEASE_REPO: 'Statvis/orca' }))
vi.mock('electron', () => ({
  app: { isPackaged: true, getVersion: () => '1.4.310' }
}))
vi.mock('../../../network/http-client', () => ({
  getMainHttpClient: () => ({
    proxySession: () => null,
    // Release asset HEADs: upstream serves them, so only its download URLs redirect to storage.
    request: ({ url }: { url: string }) => {
      requestedUrls.push(url)
      const request = Object.assign(new EventEmitter(), { abort: () => {} })
      const end = (): void => {
        setTimeout(() =>
          url.startsWith('https://github.com/stablyai/orca/releases/download/')
            ? request.emit('redirect', 302, 'HEAD', 'https://objects.githubusercontent.com/signed')
            : request.emit('response', { statusCode: 404 })
        )
      }
      return Object.assign(request, { end })
    },
    fetch: async (url: string) => {
      requestedUrls.push(url)
      const repo = url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\.atom$/)?.[1]
      if (!repo) {
        return new Response(null, { status: 404 })
      }
      const entry = (tag: string) =>
        `<entry><updated>2026-12-14T10:06:33Z</updated><link href="https://github.com/${repo}/releases/tag/${tag}"/></entry>`
      return new Response(`<feed>${entry('v1.4.310')}${entry('v1.4.309')}</feed>`)
    }
  })
}))
vi.mock('../connections/runtime-environment-request-connections', () => ({
  getRuntimeEnvironmentStatusSnapshot: () => snapshot.current
}))

import { fetchReleaseFeedTags } from '../../../updater/releases/updater-release-feed-fetch'
import { dispatchRemoteServerUpdaterPolicy } from './remote-server-updater-policy-gate'

function supervisedLinuxServer(appVersion: string) {
  return {
    retired: false,
    verification: 'verified',
    transport: 'ready',
    pairingRevision: 1,
    status: {
      runtimeId: 'rt_server',
      appVersion,
      hostPlatform: 'linux',
      capabilities: [REMOTE_SERVER_UPDATE_CAPABILITY, REMOTE_SERVER_UPDATE_PINNED_CAPABILITY],
      remoteUpdateSupport: {
        installMode: 'supervised-headless-serve',
        automatic: true,
        reason: 'available'
      }
    }
  }
}

function checkServer(params: Record<string, unknown>) {
  return dispatchRemoteServerUpdaterPolicy({
    userDataPath: '/unused',
    environmentId: 'env_server',
    runtimeId: 'rt_server',
    method: 'updater.check',
    params,
    settingsReader: null
  })
}

describe('Statvis fork: paired server updates read upstream releases', () => {
  beforeEach(() => {
    requestedUrls.length = 0
    snapshot.current = supervisedLinuxServer('1.4.309')
  })

  it("pins the fork build's own version to upstream's server release", async () => {
    await expect(checkServer({ targetTag: 'v1.4.310' })).resolves.toEqual({
      kind: 'forward',
      params: { targetTag: 'v1.4.310' },
      validatedRuntimeId: 'rt_server'
    })
    expect(requestedUrls).toEqual([
      'https://github.com/stablyai/orca/releases/download/v1.4.310/orca-server-sha256sums.txt'
    ])
  })

  it("resolves the newest upstream release while the app's own feed stays the fork's", async () => {
    const [decision, appFeed] = await Promise.all([checkServer({}), fetchReleaseFeedTags()])
    expect(decision).toEqual({
      kind: 'forward',
      params: { targetTag: 'v1.4.310' },
      validatedRuntimeId: 'rt_server'
    })
    expect(appFeed?.map(({ tag }) => tag)).toEqual(['v1.4.310', 'v1.4.309'])
    expect(requestedUrls.filter((url) => url.includes('/Statvis/'))).toEqual([
      'https://github.com/Statvis/orca/releases.atom'
    ])
    expect(requestedUrls).toContain('https://github.com/stablyai/orca/releases.atom')
    expect(requestedUrls).toContain(
      'https://github.com/stablyai/orca/releases/download/v1.4.310/orca-server-sha256sums.txt'
    )
  })
})
