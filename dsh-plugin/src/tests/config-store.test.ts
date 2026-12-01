import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { assignConfig, dshHome, overlayPath, publicConfig, readOverlay, sanitizePatch, sanitizeSortBy, withDefaults, writeOverlay } from '../config-store.js'

test('withDefaults fills required fields', () => {
  const cfg = withDefaults({ skillsDir: '/tmp/skills', timeoutMs: 5000, userAgent: 'test' })
  assert.equal(cfg.apiBase, 'https://api.skillhub.cn')
  assert.equal(cfg.webBase, 'https://skillhub.cn')
  assert.equal(cfg.skillsDir, '/tmp/skills')
  assert.equal(cfg.sortBy, 'score')
  assert.equal('cosBase' in cfg, false)
})

test('sanitizePatch strips a trailing /api to avoid double /api paths', () => {
  assert.equal(sanitizePatch({ apiBase: 'http://skillhub.internal/api' }).apiBase, 'http://skillhub.internal')
  assert.equal(sanitizePatch({ apiBase: 'http://skillhub.internal/api/' }).apiBase, 'http://skillhub.internal')
  assert.equal(sanitizePatch({ apiBase: 'http://skillhub.internal' }).apiBase, 'http://skillhub.internal')
  assert.equal(sanitizePatch({ apiBase: 'http://skillhub.internal/apis' }).apiBase, 'http://skillhub.internal/apis')
})

test('apiPrefix defaults to /api and validates gateway paths', () => {
  assert.equal(withDefaults({}).apiPrefix, '/api')
  assert.equal(sanitizePatch({ apiPrefix: '/api/web' }).apiPrefix, '/api/web')
  assert.equal(sanitizePatch({ apiPrefix: '' }).apiPrefix, '/api')
  assert.equal(sanitizePatch({ apiPrefix: '/api/web/' }).apiPrefix, '/api/web')
  assert.throws(() => sanitizePatch({ apiPrefix: 'api/web' }), /必须以 \/ 开头/)
  assert.throws(() => sanitizePatch({ apiPrefix: '/api/../web' }), /不能包含 \.\./)
  assert.throws(() => sanitizePatch({ apiPrefix: '/api web' }), /非法字符/)
  assert.throws(() => sanitizePatch({ apiPrefix: `/${'a'.repeat(129)}` }), /128/)
})

test('apiMode defaults to public and rejects unknown contracts', () => {
  assert.equal(withDefaults({}).apiMode, 'public')
  assert.equal(sanitizePatch({ apiMode: 'internal' }).apiMode, 'internal')
  assert.equal(sanitizePatch({ apiMode: '' }).apiMode, 'public')
  assert.throws(() => sanitizePatch({ apiMode: 'clawhub' }), /public.*internal/)
})

test('assignConfig applies apiMode and publicConfig exposes it', () => {
  const live = withDefaults({})
  assignConfig(live, { apiMode: 'internal' })
  assert.equal(live.apiMode, 'internal')
  assert.equal(publicConfig(live).apiMode, 'internal')
})

test('assignConfig applies apiPrefix and publicConfig exposes it', () => {
  const live = withDefaults({})
  assignConfig(live, { apiPrefix: '/api/web' })
  assert.equal(live.apiPrefix, '/api/web')
  assert.equal(publicConfig(live).apiPrefix, '/api/web')
})

test('sanitizePatch ignores leftover cosBase and invalid urls', () => {
  const patch = sanitizePatch({
    apiBase: 'https://api.example.com/',
    cosBase: 'https://cos.example',
    webBase: 'not-a-url',
    skillsDir: ' ~/.dsh/skills ',
    timeoutMs: 100,
    maxResults: 99,
    sortBy: 'downloads',
  })
  assert.equal(patch.apiBase, 'https://api.example.com')
  assert.equal(patch.webBase, undefined)
  assert.equal(patch.skillsDir, '~/.dsh/skills')
  assert.equal(patch.timeoutMs, undefined)
  assert.equal(patch.maxResults, 80)
  assert.equal(patch.sortBy, 'downloads')
  assert.equal('cosBase' in patch, false)
})

test('publicConfig omits userAgent', () => {
  const pub = publicConfig(withDefaults({ skillsDir: '/tmp/skills', userAgent: 'secret-ua' }))
  assert.equal('userAgent' in pub, false)
  assert.equal(pub.apiBase, 'https://api.skillhub.cn')
})

test('auth switch is configurable but provider secrets never enter the overlay', () => {
  const cfg = withDefaults({ skillsDir: '/tmp/skills' })
  const patch = sanitizePatch({
    authEnabled: true,
    authProvider: 'header-test',
    authOptions: { key: 'secret' },
  })
  assert.equal(patch.authEnabled, true)
  assert.equal(patch.authProvider, 'header-test')
  assert.deepEqual(patch.authOptions, { key: 'secret' })
  assignConfig(cfg, patch)
  const pub = publicConfig(cfg)
  assert.equal(pub.authEnabled, true)
  assert.equal(pub.authProvider, 'header-test')
  assert.equal('authOptions' in pub, false)
})

test('sanitizeSortBy falls back for unknown values', () => {
  assert.equal(sanitizeSortBy('downloads'), 'downloads')
  assert.equal(sanitizeSortBy('nope', 'stars'), 'stars')
  assert.equal(sanitizeSortBy(''), 'score')
})

test('assignConfig copies recognized fields', () => {
  const live = withDefaults({ skillsDir: '/a', userAgent: 'old' })
  assignConfig(live, { apiBase: 'https://api.example', skillsDir: '/b', timeoutMs: 9000, maxResults: 4, sortBy: 'stars' })
  assert.equal(live.apiBase, 'https://api.example')
  assert.equal(live.skillsDir, '/b')
  assert.equal(live.timeoutMs, 9000)
  assert.equal(live.maxResults, 4)
  assert.equal(live.sortBy, 'stars')
})

test('sanitizePatch clamps timeout and maxResults', () => {
  const patch = sanitizePatch({ timeoutMs: 999999, maxResults: 0, userAgent: ' ua ' })
  assert.equal(patch.timeoutMs, 120000)
  assert.equal(patch.maxResults, undefined)
  assert.equal(patch.userAgent, 'ua')
})

test('overlay round-trip uses DSH_HOME and drops userAgent', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'skillhub-cfg-'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  try {
    assert.equal(dshHome(), dir)
    assert.equal(overlayPath(), join(dir, 'skillhub.json'))
    assert.deepEqual(readOverlay(), {})
    const cfg = withDefaults({ skillsDir: join(dir, 'skills'), userAgent: 'secret-ua', maxResults: 7 })
    writeOverlay(cfg)
    const loaded = readOverlay()
    assert.equal(loaded.maxResults, 7)
    assert.equal(loaded.skillsDir, join(dir, 'skills'))
    assert.equal('userAgent' in loaded, false)
    assert.equal('userAgent' in publicConfig(cfg), false)
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    await rm(dir, { recursive: true, force: true })
  }
})

test('readOverlay ignores invalid json', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'skillhub-bad-'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  try {
    await writeFile(join(dir, 'skillhub.json'), '{not json')
    assert.deepEqual(readOverlay(), {})
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    await rm(dir, { recursive: true, force: true })
  }
})
