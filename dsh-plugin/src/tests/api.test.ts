import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canonicalSlug, collectQueries, fetchSkillCard, flattenDetail, mapIntegrity,
  mapSecurityReports, mapSkill, mergeBySlug, pageFromOffset, parseSearchResponse,
  parseSlug, searchSkills, sortValue, splitCanonical,
} from '../api.js'
import { categoryLabel, parseCategory } from '../categories.js'
import { withDefaults } from '../config-store.js'
import type { PluginConfig, SkillHubListResponse, SkillHubSkillRaw } from '../types.js'

const WEB = 'http://skillhub.internal'

/** SkillSummaryResponse row as returned by GET /api/web/skills. */
function summary(overrides: Partial<SkillHubSkillRaw> = {}): SkillHubSkillRaw {
  return {
    id: 7,
    slug: 'pdf-ocr',
    displayName: 'PDF OCR',
    summary: 'Extract text',
    namespaceName: 'team-a',
    downloadCount: 42,
    starCount: 3,
    publishedVersion: { version: '1.2.0' },
    ...overrides,
  }
}

function payload(items: SkillHubSkillRaw[] = [summary()], total = items.length): SkillHubListResponse {
  return { code: 0, msg: 'success', data: { items, total, page: 0, size: 12 } }
}

test('parseSearchResponse maps Java ApiResponse items into cards', () => {
  const parsed = parseSearchResponse(payload(), WEB)
  assert.equal(parsed.total, 1)
  assert.equal(parsed.items.length, 1)
  const card = parsed.items[0]
  assert.equal(card.slug, 'team-a--pdf-ocr')
  assert.equal(card.id, '@team-a/team-a--pdf-ocr')
  assert.equal(card.name, 'PDF OCR')
  assert.equal(card.description, 'Extract text')
  assert.equal(card.downloads, 42)
  assert.equal(card.stars, 3)
  assert.equal(card.version, '1.2.0')
  assert.equal(card.pageUrl, `${WEB}/space/team-a/pdf-ocr`)
})

test('parseSearchResponse omits the namespace prefix for global skills', () => {
  const parsed = parseSearchResponse(payload([summary({ namespaceName: 'global', slug: 'demo' })]), WEB)
  assert.equal(parsed.items[0].slug, 'demo')
  assert.equal(parsed.items[0].id, '@global/demo')
  assert.equal(parsed.items[0].pageUrl, `${WEB}/space/global/demo`)
})

test('parseSearchResponse marks installed slugs', () => {
  const parsed = parseSearchResponse(payload(), WEB, new Set(['team-a--pdf-ocr']))
  assert.equal(parsed.items[0].installed, true)
})

test('parseSearchResponse rejects non-zero code and uses msg', () => {
  assert.throws(() => parseSearchResponse({ code: 1, msg: 'fail' }, WEB), /fail/)
})

test('mapSkill skips empty slug and never invents one from a display name', () => {
  assert.equal(mapSkill({ displayName: '纯中文技能' }, WEB), null)
  assert.equal(mapSkill({ name: 'My Private Skill' }, WEB), null)
  assert.equal(mapSkill({ slug: 'demo' }, WEB)?.slug, 'demo')
})

test('pageFromOffset converts offset to a one-based internal page', () => {
  assert.deepEqual(pageFromOffset(0, 12), { page: 1, pageSize: 12, skip: 0 })
  assert.deepEqual(pageFromOffset(12, 12), { page: 2, pageSize: 12, skip: 0 })
  assert.deepEqual(pageFromOffset(5, 12), { page: 1, pageSize: 12, skip: 5 })
})

test('parseSlug keeps internal canonical and Unicode coordinates verbatim', () => {
  assert.equal(parseSlug('team-a--pdf-ocr'), 'team-a--pdf-ocr')
  assert.equal(parseSlug('研发组--周报助手'), '研发组--周报助手')
  assert.equal(parseSlug('🚀-rocket'), '🚀-rocket')
  assert.equal(parseSlug('My-Skill'), 'My-Skill')
  assert.equal(parseSlug('v1.2.0'), 'v1.2.0')
  assert.equal(parseSlug('  demo  '), 'demo')
})

test('parseSlug still blocks path traversal and directory-unsafe values', () => {
  assert.throws(() => parseSlug('../etc'), /无效 slug/)
  assert.throws(() => parseSlug('a\\b'), /无效 slug/)
  assert.throws(() => parseSlug('@team-a/pdf-ocr'), /无效 slug/)
  assert.throws(() => parseSlug('abc\0'), /无效 slug/)
  assert.throws(() => parseSlug('ab\nc'), /无效 slug/)
  assert.throws(() => parseSlug('-lead'), /无效 slug/)
  assert.throws(() => parseSlug('trail-'), /无效 slug/)
  assert.throws(() => parseSlug('x'.repeat(257)), /无效 slug/)
  assert.throws(() => parseSlug(''), /无效 slug/)
})

test('pageUrl targets the internal /space route and URL-encodes Unicode coordinates', () => {
  const cjk = parseSearchResponse(payload([summary({ namespaceName: '研发组', slug: '周报助手' })]), WEB)
  assert.equal(cjk.items[0].slug, '研发组--周报助手')
  assert.equal(
    cjk.items[0].pageUrl,
    `${WEB}/space/${encodeURIComponent('研发组')}/${encodeURIComponent('周报助手')}`,
  )
  const emoji = parseSearchResponse(payload([summary({ namespaceName: 'team-a', slug: '🚀-rocket' })]), WEB)
  assert.equal(emoji.items[0].pageUrl, `${WEB}/space/team-a/${encodeURIComponent('🚀-rocket')}`)
  assert.match(emoji.items[0].pageUrl, /%F0%9F%9A%80-rocket$/)
})

test('category helpers', () => {
  assert.equal(categoryLabel('ai-agent'), 'AI Agent')
  assert.equal(parseCategory('office-efficiency'), 'office-efficiency')
  assert.equal(parseCategory('nope'), undefined)
})

test('searchSkills sends q/zero-based page/size/sort and reports hasMore', async () => {
  const cfg = testCfg()
  let seen = ''
  const result = await searchSkills('pdf', {
    cfg,
    limit: 2,
    offset: 0,
    fetchJsonImpl: async <T>(url: string) => {
      seen = String(url)
      return payload([summary(), summary({ slug: 'pdf-table' })], 14) as T
    },
  })
  const u = new URL(seen)
  assert.equal(u.pathname, '/api/web/skills')
  assert.equal(u.searchParams.get('q'), 'pdf')
  assert.equal(u.searchParams.get('page'), '0')
  assert.equal(u.searchParams.get('size'), '2')
  assert.equal(u.searchParams.get('sort'), 'relevance')
  assert.equal(u.searchParams.has('keyword'), false)
  assert.equal(u.searchParams.has('pageSize'), false)
  assert.equal(result.items.length, 2)
  assert.equal(result.total, 14)
  assert.equal(result.hasMore, true)
  assert.equal(result.query, 'pdf')
  assert.deepEqual(result.queries, ['pdf'])
})

test('apiPrefix defaults to /api/web and a custom prefix is applied to search URLs', async () => {
  assert.equal(testCfg().apiPrefix, '/api/web')
  for (const [prefix, expected] of [['/api/web', '/api/web/skills'], ['/custom/api', '/custom/api/skills']] as const) {
    let seen = ''
    await searchSkills('pdf', {
      cfg: testCfg({ apiBase: WEB, apiPrefix: prefix }),
      limit: 2,
      fetchJsonImpl: async <T>(url: string) => {
        seen = String(url)
        return payload() as T
      },
    })
    assert.equal(new URL(seen).pathname, expected)
  }
})

test('searchSkills paginates with offset using a zero-based upstream page', async () => {
  let seen = ''
  const result = await searchSkills('pdf', {
    cfg: testCfg(),
    limit: 12,
    offset: 1,
    fetchJsonImpl: async <T>(url: string) => {
      seen = String(url)
      return payload([summary(), summary({ slug: 'pdf-table', displayName: 'PDF Table' })], 14) as T
    },
  })
  assert.equal(new URL(seen).searchParams.get('page'), '0')
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].slug, 'team-a--pdf-table')
  assert.equal(result.offset, 1)
})

test('searchSkills browses with downloads sort and no q', async () => {
  let seen = ''
  await searchSkills('', {
    cfg: testCfg(),
    limit: 20,
    fetchJsonImpl: async <T>(url: string) => {
      seen = String(url)
      return payload([], 0) as T
    },
  })
  const u = new URL(seen)
  assert.equal(u.searchParams.get('sort'), 'downloads')
  assert.equal(u.searchParams.has('q'), false)
})

test('searchSkills merges extra queries into one result', async () => {
  const seen: string[] = []
  const result = await searchSkills('pdf', {
    cfg: testCfg(),
    queries: ['周报'],
    limit: 12,
    fetchJsonImpl: async <T>(url: string) => {
      seen.push(String(url))
      return payload(new URL(String(url)).searchParams.has('q') && String(url).includes('%E5%91%A8%E6%8A%A5')
        ? [summary({ slug: 'weekly', displayName: '周报助手', downloadCount: 9, starCount: 1 })]
        : [summary(), summary({ slug: 'pdf-table', displayName: 'PDF Table' })], 3) as T
    },
  })
  assert.equal(seen.length, 2)
  assert.equal(result.query, 'pdf')
  assert.deepEqual(result.queries, ['pdf', '周报'])
  assert.equal(result.items.length, 3)
  assert.deepEqual(result.items.map((it) => it.slug).sort(), ['team-a--pdf-ocr', 'team-a--pdf-table', 'team-a--weekly'])
})

test('searchSkills falls back to popular when a keyword has no hits', async () => {
  const result = await searchSkills('no-such-skill', {
    cfg: testCfg(),
    limit: 12,
    fetchJsonImpl: async <T>(url: string) => {
      return payload(new URL(String(url)).searchParams.has('q') ? [] : [summary()], 1) as T
    },
  })
  assert.equal(result.fallback, true)
  assert.equal(result.query, 'no-such-skill')
  assert.ok(result.items.length > 0)
})

test('flattenDetail reads the ClawHub compatibility payload', () => {
  const card = mapSkill(flattenDetail({
    slug: 'team-a--tianji',
    latestVersion: { version: '1.0.1' },
    owner: { handle: 'moonrailgun' },
    skill: {
      slug: 'team-a--tianji',
      displayName: 'Tianji',
      summary: '查询网站分析',
      stats: { downloads: 1131, stars: 1, installs: 31 },
    },
  }), WEB)
  assert.equal(card?.slug, 'team-a--tianji')
  assert.equal(card?.name, 'Tianji')
  assert.equal(card?.description, '查询网站分析')
  assert.equal(card?.downloads, 1131)
  assert.equal(card?.stars, 1)
  assert.equal(card?.installs, 31)
  assert.equal(card?.version, '1.0.1')
  assert.equal(card?.owner, 'moonrailgun')
})

test('fetchSkillCard uses /api/v1/skills/{canonical} and never requests a signature', async () => {
  const cfg = testCfg({ apiBase: WEB })
  const urls: string[] = []
  const card = await fetchSkillCard('team-a--demo', cfg, new Set(['team-a--demo']), undefined, async <T>(url: string) => {
    urls.push(String(url))
    return {
      skill: { slug: 'team-a--demo', displayName: 'Demo', summary: 'S', stats: { downloads: 9 } },
      latestVersion: { version: '1.0.0' },
    } as T
  })
  assert.deepEqual(urls, [`${WEB}/api/v1/skills/team-a--demo`])
  assert.equal(card?.name, 'Demo')
  assert.equal(card?.version, '1.0.0')
  assert.equal(card?.downloads, 9)
  assert.equal(card?.installed, true)
})

test('fetchSkillCard returns null when the remote fails', async () => {
  const card = await fetchSkillCard('demo', testCfg(), undefined, undefined, async () => {
    throw new Error('offline')
  })
  assert.equal(card, null)
})

test('mapSecurityReports keeps visible lab reports and drops others', () => {
  const mapped = mapSecurityReports({
    keen: { status: 'benign', statusText: '安全，无风险', reportUrl: 'https://tix.qq.com/r' },
    sanbu: { status: 'queued', statusText: '排队中', reportUrl: 'https://example.com/r' },
  })
  assert.equal(mapped?.keen?.status, 'benign')
  assert.equal(mapped?.sanbu, undefined)
})

test('mapSecurityReports drops javascript and traversal URLs', () => {
  const mapped = mapSecurityReports({
    keen: { status: 'malicious', statusText: 'bad', reportUrl: 'https://evil.example/../x' },
    sanbu: { status: 'scanning', statusText: 'scan', reportUrl: 'https://lab.example/r' },
  })
  assert.equal(mapped?.keen?.status, 'malicious')
  assert.equal(mapped?.keen?.reportUrl, undefined)
  assert.equal(mapped?.sanbu?.reportUrl, 'https://lab.example/r')
})

test('mapIntegrity requires hash or signature', () => {
  assert.equal(mapIntegrity({}), undefined)
  assert.equal(mapIntegrity({ signed: true, content_hash: 'deadbeef', signature: 'abc' })?.signed, true)
  assert.equal(mapIntegrity({ signed: false, content_hash: 'deadbeef' })?.signed, false)
})

test('collectQueries keeps the main keyword and unique synonyms', () => {
  assert.deepEqual(collectQueries('PDF', ['pdf', '文档', 'x']), ['PDF', '文档'])
  assert.deepEqual(collectQueries('周报', '周报, weekly | 日报'), ['周报', 'weekly', '日报'])
  assert.deepEqual(collectQueries('a'), [])
  assert.equal(collectQueries('主词', ['aa', 'bb', 'cc', 'dd', 'ee']).length, 4)
})

test('mergeBySlug dedupes and prefers higher downloads', () => {
  const a = { slug: 'me-skill', name: 'A', downloads: 10, stars: 1 } as never
  const b = { slug: 'me-skill', name: 'B', downloads: 99, stars: 0 } as never
  const c = { slug: 'other', name: 'C', downloads: 5, stars: 9 } as never
  const merged = mergeBySlug([[a, c], [b]])
  assert.equal(merged.length, 2)
  assert.equal(merged[0].name, 'B')
  assert.equal(merged[1].slug, 'other')
})

test('canonical slug uses namespace--slug and omits global', () => {
  assert.equal(canonicalSlug('global', 'demo'), 'demo')
  assert.equal(canonicalSlug('team-a', 'demo'), 'team-a--demo')
  assert.equal(canonicalSlug('team-a', 'team-a--demo'), 'team-a--demo')
  assert.deepEqual(splitCanonical('team-a--demo'), { namespace: 'team-a', slug: 'demo' })
  assert.deepEqual(splitCanonical('demo'), { namespace: 'global', slug: 'demo' })
})

test('sortValue maps UI sorts onto the four upstream values', () => {
  assert.equal(sortValue('downloads', false), 'downloads')
  assert.equal(sortValue('installs', true), 'downloads')
  assert.equal(sortValue('stars', false), 'rating')
  assert.equal(sortValue('updated_at', false), 'newest')
  assert.equal(sortValue('score', true), 'relevance')
  assert.equal(sortValue('score', false), 'downloads')
})

function testCfg(overrides: Partial<PluginConfig> = {}): PluginConfig {
  return withDefaults({ timeoutMs: 5000, userAgent: 'test', skillsDir: '/tmp/skills', ...overrides })
}
