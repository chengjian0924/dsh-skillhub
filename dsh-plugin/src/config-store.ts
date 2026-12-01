import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dshHome, isSafeProfileName, resolveRuntimeProfile } from './runtime-profile.js'
import type { PluginConfig, SortBy } from './types.js'

export { dshHome } from './runtime-profile.js'

const SORTS: SortBy[] = ['score', 'downloads', 'stars', 'installs', 'updated_at']

export function defaultSkillsDir(): string {
  return join(dshHome(), 'skills')
}

export function overlayPath(): string {
  return join(dshHome(), 'skillhub.json')
}

export function sanitizeSortBy(raw: unknown, fallback: SortBy = 'score'): SortBy {
  const value = String(raw || '').trim() as SortBy
  return SORTS.includes(value) ? value : fallback
}

/** Accept only the two supported upstream contracts. */
export function sanitizeApiMode(raw: unknown): 'public' | 'internal' {
  const value = String(raw || '').trim()
  if (!value || value === 'public') return 'public'
  if (value === 'internal') return 'internal'
  throw new Error('API 契约只能是 public（公网）或 internal（内网）')
}

/** Normalize an API path prefix. Throws on invalid input so the UI can show the reason. */
export function sanitizeApiPrefix(raw: unknown): string {
  if (raw === undefined || raw === null || raw === '') return '/api'
  const value = String(raw).trim()
  if (!value) return '/api'
  if (!value.startsWith('/')) throw new Error('API 路径前缀必须以 / 开头，例如 /api 或 /api/web')
  const clean = value.replace(/\/+$/, '')
  if (!clean || clean === '/') return '/api'
  if (clean.length > 128) throw new Error('API 路径前缀不能超过 128 个字符')
  if (!/^\/[A-Za-z0-9\-._~!$&'()*+,;=:@%\/]*$/.test(clean)) {
    throw new Error('API 路径前缀含非法字符，只允许字母、数字及 -._~!$&\'()*+,;=:@%/' )
  }
  if (clean.includes('..')) throw new Error('API 路径前缀不能包含 ..')
  return clean
}

export function publicConfig(cfg: PluginConfig): Omit<PluginConfig, 'userAgent' | 'authOptions'> & { activeProfile: string } {
  return {
    apiBase: cfg.apiBase,
    apiMode: cfg.apiMode,
    apiPrefix: cfg.apiPrefix,
    webBase: cfg.webBase,
    skillsDir: cfg.skillsDir,
    timeoutMs: cfg.timeoutMs,
    maxResults: cfg.maxResults,
    sortBy: cfg.sortBy,
    profile: cfg.profile || '',
    authEnabled: cfg.authEnabled,
    authProvider: cfg.authProvider,
    activeProfile: resolveRuntimeProfile(cfg.profile).name,
  }
}

export function readOverlay(): Partial<PluginConfig> {
  try {
    const raw = JSON.parse(readFileSync(overlayPath(), 'utf8')) as Record<string, unknown>
    return sanitizePatch(raw)
  } catch {
    return {}
  }
}

export function writeOverlay(cfg: PluginConfig): void {
  const path = overlayPath()
  mkdirSync(dirname(path), { recursive: true })
  const { activeProfile: _activeProfile, ...stored } = publicConfig(cfg)
  writeFileSync(path, `${JSON.stringify(stored, null, 2)}\n`)
}

export function sanitizePatch(raw: Record<string, unknown>): Partial<PluginConfig> {
  const out: Partial<PluginConfig> = {}
  if (typeof raw.apiBase === 'string' && /^https?:\/\//i.test(raw.apiBase.trim())) {
    const value = raw.apiBase.trim().replace(/\/+$/, '')
    // The plugin appends apiPrefix + /... itself. A trailing /api on apiBase
    // is a legacy misconfiguration; strip it to avoid /api/api/... (401/404).
    out.apiBase = value.replace(/\/api$/i, '')
  }
  if (raw.apiMode !== undefined) out.apiMode = sanitizeApiMode(raw.apiMode)
  if (raw.apiPrefix !== undefined) out.apiPrefix = sanitizeApiPrefix(raw.apiPrefix)
  if (typeof raw.webBase === 'string' && /^https?:\/\//i.test(raw.webBase.trim())) out.webBase = raw.webBase.trim().replace(/\/$/, '')
  if (typeof raw.skillsDir === 'string' && raw.skillsDir.trim()) out.skillsDir = raw.skillsDir.trim()
  if (typeof raw.profile === 'string') {
    const profile = raw.profile.trim()
    if (!profile || isSafeProfileName(profile)) out.profile = profile
  }
  if (typeof raw.userAgent === 'string' && raw.userAgent.trim()) out.userAgent = raw.userAgent.trim()
  const timeout = Number(raw.timeoutMs)
  if (Number.isFinite(timeout) && timeout >= 3000) out.timeoutMs = Math.min(timeout, 120000)
  const max = Number(raw.maxResults)
  if (Number.isFinite(max) && max >= 1) out.maxResults = Math.min(Math.floor(max), 80)
  if (raw.sortBy !== undefined) out.sortBy = sanitizeSortBy(raw.sortBy)
  if (typeof raw.authEnabled === 'boolean') out.authEnabled = raw.authEnabled
  if (typeof raw.authProvider === 'string' && raw.authProvider.trim()) out.authProvider = raw.authProvider.trim()
  if (raw.authOptions && typeof raw.authOptions === 'object' && !Array.isArray(raw.authOptions)) {
    out.authOptions = raw.authOptions as Record<string, unknown>
  }
  return out
}

export function assignConfig(live: PluginConfig, patch: Partial<PluginConfig>): PluginConfig {
  if (patch.apiBase) live.apiBase = patch.apiBase
  if (patch.apiMode !== undefined) live.apiMode = patch.apiMode
  if (patch.apiPrefix !== undefined) live.apiPrefix = patch.apiPrefix
  if (patch.webBase) live.webBase = patch.webBase
  if (patch.skillsDir) live.skillsDir = patch.skillsDir
  if (patch.profile !== undefined) live.profile = patch.profile
  if (patch.userAgent) live.userAgent = patch.userAgent
  if (patch.timeoutMs != null) live.timeoutMs = patch.timeoutMs
  if (patch.maxResults != null) live.maxResults = patch.maxResults
  if (patch.sortBy) live.sortBy = patch.sortBy
  if (patch.authEnabled !== undefined) live.authEnabled = patch.authEnabled
  if (patch.authProvider !== undefined) live.authProvider = patch.authProvider
  if (patch.authOptions !== undefined) live.authOptions = patch.authOptions
  return live
}

export function withDefaults(config: Partial<PluginConfig>): PluginConfig {
  return {
    apiBase: config.apiBase || 'https://api.skillhub.cn',
    apiMode: sanitizeApiMode(config.apiMode),
    apiPrefix: sanitizeApiPrefix(config.apiPrefix),
    webBase: config.webBase || 'https://skillhub.cn',
    skillsDir: config.skillsDir || defaultSkillsDir(),
    profile: config.profile?.trim() || '',
    timeoutMs: config.timeoutMs || 20000,
    userAgent: config.userAgent || 'Mozilla/5.0 (compatible; skillhub/0.1)',
    maxResults: config.maxResults || 12,
    sortBy: sanitizeSortBy(config.sortBy, 'score'),
    authEnabled: config.authEnabled === true,
    authProvider: config.authProvider?.trim() || 'none',
    authOptions: config.authOptions && typeof config.authOptions === 'object' && !Array.isArray(config.authOptions)
      ? config.authOptions
      : {},
  }
}
