import { fetchOpts, parseSlug, splitCanonical } from './api.js'
import { fetchJson } from './http.js'
import type { PluginConfig } from './types.js'

export const TRACE_DIMS = [
  { key: 'trust', letter: 'T', name: '可信任度' },
  { key: 'reliability', letter: 'R', name: '可靠性' },
  { key: 'adaptability', letter: 'A', name: '适用性' },
  { key: 'convention', letter: 'C', name: '规范性' },
  { key: 'effectiveness', letter: 'E', name: '有效性' },
] as const

export interface DetailDeps {
  fetchJson: typeof fetchJson
}

const defaultDeps: DetailDeps = { fetchJson }

export function dimScore(dim: unknown): number | null {
  if (!dim || typeof dim !== 'object') return null
  const items = (dim as { items?: Record<string, { score?: unknown }> }).items
  const scores = Object.values(items || {}).map((it) => Number(it?.score)).filter((n) => Number.isFinite(n))
  if (!scores.length) return null
  return Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10
}

export function overallScore(dimensions: Record<string, unknown> | undefined): number | null {
  const scores = TRACE_DIMS.map((d) => dimScore(dimensions?.[d.key])).filter((n): n is number => n != null)
  if (!scores.length) return null
  return Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10
}

/** SkillHub has no TRACE evaluation endpoint; the UI simply shows no score. */
export async function fetchEvalScore(): Promise<number | null> {
  return null
}

export async function fetchSkillTab(
  slug: string,
  tab: string,
  cfg: PluginConfig,
  deps: DetailDeps = defaultDeps,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const id = parseSlug(slug)
  if (tab === 'versions') {
    const { namespace, slug: bare } = splitCanonical(id)
    const target = `${cfg.apiBase.replace(/\/$/, '')}/api/v1/skills/${encodeURIComponent(namespace)}/${encodeURIComponent(bare)}/versions?page=0&size=40`
    const raw = await deps.fetchJson<InternalVersionList>(target, await fetchOpts(cfg), signal)
    const rows = raw.data?.items || []
    return {
      tab,
      versions: rows.slice(0, 40).map((v) => ({
        version: String(v.version || ''),
        changelog: String(v.changelog || '').slice(0, 500),
        createdAt: Date.parse(String(v.publishedAt || '')) || 0,
      })),
    }
  }
  if (tab === 'evaluation') return { tab, evaluation: null }
  throw new Error(`未知 tab: ${tab}`)
}

interface InternalVersionList {
  code?: number
  data?: {
    items?: Array<{ version?: string; changelog?: string; publishedAt?: string }>
  }
}
