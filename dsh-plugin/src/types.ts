export type SortBy = 'score' | 'downloads' | 'stars' | 'installs' | 'updated_at'

export interface FetchOptions {
  timeoutMs: number
  userAgent: string
  /** Supplied only by the auth extension point for requests to apiBase. */
  headers?: Record<string, string>
}

export type ApiMode = 'public' | 'internal'

export interface PluginConfig {
  apiBase: string
  /** 'public' = public SkillHub contract; 'internal' = njcb-agency SkillHub contract. */
  apiMode: ApiMode
  /** Path prefix before /skills and /v1. Default '/api'; set '/api/web' for gateways. */
  apiPrefix: string
  webBase: string
  skillsDir: string
  /** Empty or omitted selects the running DSH profile. */
  profile?: string
  timeoutMs: number
  userAgent: string
  maxResults: number
  sortBy: SortBy
  /** Auth is disabled in this build; flip after registering a provider. */
  authEnabled: boolean
  /** Name of the provider registered in auth.ts. */
  authProvider: string
  /** Host-supplied provider settings; never written to the UI overlay. */
  authOptions: Record<string, unknown>
}

export type SecurityStatus = 'benign' | 'scanning' | 'suspicious' | 'malicious'

export interface SecurityReport {
  status: SecurityStatus
  statusText: string
  reportUrl?: string
}

export interface SecurityReports {
  keen?: SecurityReport
  sanbu?: SecurityReport
}

export interface SkillIntegrity {
  signed: boolean
  contentHash?: string
  signature?: string
}

export interface SkillCard {
  id: string
  slug: string
  name: string
  description: string
  category: string
  categoryLabel: string
  version: string
  downloads: number
  stars: number
  installs: number
  iconUrl?: string
  pageUrl: string
  owner?: string
  installed?: boolean
  rating?: number
  verified?: boolean
  publisherName?: string
  security?: SecurityReports
  integrity?: SkillIntegrity
}

export interface SearchResult {
  query: string
  queries?: string[]
  category?: string
  sortBy: SortBy
  items: SkillCard[]
  total: number
  offset: number
  hasMore: boolean
  fallback?: boolean
}

export interface InstalledSkill {
  slug: string
  name: string
  description: string
  version?: string
  path: string
}

/** 已安装技能的本地 Meta 统计(只读,带截断保护)。 */
export interface SkillMetaStat {
  files: number
  totalBytes: number
  mtimeMs: number
  truncated: boolean
}

export type InstalledSkillMeta = InstalledSkill & SkillMetaStat

export interface InstallResult {
  slug: string
  name: string
  version: string
  path: string
  files: number
}

export interface SkillHubSkillRaw {
  slug?: string
  /** 内网源常见 slug 别名。 */
  id?: string
  skillId?: string
  key?: string
  name?: string
  displayName?: string
  description?: string
  description_zh?: string
  summary?: string
  summary_zh?: string
  category?: string
  downloads?: number
  stars?: number
  installs?: number
  stats?: {
    downloads?: number
    stars?: number
    installs?: number
  }
  version?: string
  iconUrl?: string | null
  ownerName?: string
  publisher?: {
    name?: string
    verified?: boolean
  }
  namespace?: {
    canonicalName?: string
    handle?: string
    publicSlug?: string
  }
  securityReports?: {
    keen?: { status?: string; statusText?: string; reportUrl?: string }
    sanbu?: { status?: string; statusText?: string; reportUrl?: string }
  }
}

export interface SkillHubDetailRaw {
  slug?: string
  skill?: SkillHubSkillRaw
  namespace?: SkillHubSkillRaw['namespace']
  owner?: { handle?: string; displayName?: string }
  publisher?: SkillHubSkillRaw['publisher']
  latestVersion?: { version?: string }
  securityReports?: SkillHubSkillRaw['securityReports']
}

export interface SkillHubListResponse {
  code: number
  message?: string
  /** Java ApiResponse uses `msg` instead of `message`. */
  msg?: string
  data?: {
    skills?: SkillHubSkillRaw[]
    /** 内网源常见别名：列表字段名不统一。 */
    items?: SkillHubSkillRaw[]
    list?: SkillHubSkillRaw[]
    records?: SkillHubSkillRaw[]
    total?: number
    count?: number
  }
}
