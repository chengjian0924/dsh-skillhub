import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, renderInstall, renderList, renderSearch } from '../host.js'
import type { Context } from '@deepseek-ai/cordis'
import type { InstalledSkill, PluginConfig, SearchResult, SkillCard } from '../types.js'

function card(partial: Partial<SkillCard>): SkillCard {
  return {
    id: '@u/demo',
    slug: 'demo',
    name: 'Demo',
    description: '',
    category: '',
    categoryLabel: '',
    version: '1.0.0',
    downloads: 0,
    stars: 0,
    installs: 0,
    pageUrl: 'http://skillhub.internal/space/global/demo',
    ...partial,
  }
}

test('renderSearch asks for a short empty reply', () => {
  const text = renderSearch({
    query: 'pdf',
    sortBy: 'score',
    items: [],
    total: 0,
    offset: 0,
    hasMore: false,
  })
  assert.match(text, /没有找到/)
  assert.match(text, /不要写长文/)
})

test('renderSearch lists cards and forbids restating them', () => {
  const result: SearchResult = {
    query: '周报',
    sortBy: 'downloads',
    items: [card({ name: '周报助手', slug: 'weekly', installed: true })],
    total: 1,
    offset: 0,
    hasMore: true,
  }
  const text = renderSearch(result)
  assert.match(text, /周报助手（已安装）/)
  assert.match(text, /禁止复述给用户/)
  assert.match(text, /offset=1/)
  assert.doesNotMatch(text, /curl/)
})

test('renderInstall does not print install commands', () => {
  const text = renderInstall({
    slug: 'demo',
    name: 'Demo',
    version: '1.0.0',
    path: '/tmp/skills/demo',
    files: 2,
  })
  assert.match(text, /Demo 已安装/)
  assert.match(text, /不要打印安装命令/)
  assert.doesNotMatch(text, /skillhub install|curl/)
})

test('renderList handles empty and versioned skills', () => {
  assert.match(renderList({ items: [], skillsDir: '/tmp/skills' }), /还没有安装技能/)
  const items: InstalledSkill[] = [
    { slug: 'demo', name: 'Demo', description: '', version: '1.2.0', path: '/tmp/skills/demo' },
  ]
  assert.match(renderList({ items, skillsDir: '/tmp/skills' }), /Demo \(demo\) v1\.2\.0/)
})

const config: PluginConfig = {
  apiBase: 'http://skillhub.internal', apiPrefix: '/api/web', webBase: 'http://skillhub.internal', skillsDir: '/skills',
  timeoutMs: 5000, userAgent: 'test', maxResults: 12, sortBy: 'score',
  authEnabled: false, authProvider: 'none', authOptions: {},
}

function hostWithSettings(settings: unknown): { ctx: Context; injections: string[] } {
  const injections: string[] = []
  const ctx = {
    tools: { register: () => {} },
    inject: (names: string[], cb: (c: unknown) => void) => {
      injections.push(...names)
      if (names.includes('settings')) cb({ settings })
    },
  } as unknown as Context
  return { ctx, injections }
}

test('host registers a legacy settings namespace only when the service has register()', () => {
  const calls: Array<[string, unknown]> = []
  const legacy = hostWithSettings({ register: (ns: string, schema: unknown) => calls.push([ns, schema]) })
  apply(legacy.ctx, config)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'skillhub')

  // dsh >= 0.1.7: SettingsForms has describe/update but no register.
  // The old code threw TypeError here, silently swallowed by Cordis.
  const modern = hostWithSettings({ describe: () => [] })
  assert.doesNotThrow(() => apply(modern.ctx, config))
})
