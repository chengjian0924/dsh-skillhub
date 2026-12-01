import assert from 'node:assert/strict'
import test from 'node:test'
import { dimScore, fetchEvalScore, fetchSkillTab, overallScore } from '../skill-detail.js'
import { withDefaults } from '../config-store.js'
import type { PluginConfig } from '../types.js'

test('TRACE scores average item scores', () => {
  const dims = {
    trust: { items: { a: { score: 5 }, b: { score: 4 } } },
    reliability: { items: { a: { score: 4 } } },
  }
  assert.equal(dimScore(dims.trust), 4.5)
  assert.equal(overallScore(dims), 4.3)
  assert.equal(dimScore(null), null)
  assert.equal(overallScore(undefined), null)
})

test('fetchSkillTab reads paged versions from the compatibility route', async () => {
  let seen = ''
  const versions = await fetchSkillTab('team-a--demo', 'versions', testCfg(), {
    fetchJson: async <T>(url: string) => {
      seen = String(url)
      return {
        code: 0,
        msg: 'success',
        data: {
          items: [
            { version: '1.2.0', changelog: 'fix', publishedAt: '2026-11-30T10:00:00Z' },
            { version: '1.1.0', changelog: 'c'.repeat(800), publishedAt: 'bad-date' },
          ],
          total: 2,
          page: 0,
          size: 40,
        },
      } as T
    },
  })
  assert.equal(seen, 'http://skillhub.internal/api/v1/skills/team-a/demo/versions?page=0&size=40')
  const rows = versions.versions as Array<{ version: string; changelog: string; createdAt: number }>
  assert.equal(rows.length, 2)
  assert.equal(rows[0].version, '1.2.0')
  assert.equal(rows[0].createdAt, Date.parse('2026-11-30T10:00:00Z'))
  assert.equal(rows[1].changelog.length, 500)
  assert.equal(rows[1].createdAt, 0)
})

test('a global-skill canonical slug resolves to the global namespace', async () => {
  let seen = ''
  await fetchSkillTab('demo', 'versions', testCfg(), {
    fetchJson: async <T>(url: string) => {
      seen = String(url)
      return { code: 0, data: { items: [] } } as T
    },
  })
  assert.equal(seen, 'http://skillhub.internal/api/v1/skills/global/demo/versions?page=0&size=40')
})

test('TRACE evaluation is unavailable and returns null without a request', async () => {
  let called = false
  const cfg = testCfg()
  assert.equal(await fetchEvalScore(), null)
  assert.deepEqual(await fetchSkillTab('team-a--demo', 'evaluation', cfg, {
    fetchJson: async <T>(): Promise<T> => {
      called = true
      throw new Error('unexpected request')
    },
  }), { tab: 'evaluation', evaluation: null })
  assert.equal(called, false)
})

test('fetchSkillTab rejects unknown tab', async () => {
  await assert.rejects(
    () => fetchSkillTab('demo', 'comments', testCfg(), {
      fetchJson: async <T>() => ({}) as T,
    }),
    /未知 tab/,
  )
})

function testCfg(): PluginConfig {
  return withDefaults({ apiBase: 'http://skillhub.internal', timeoutMs: 5000, userAgent: 'test' })
}
