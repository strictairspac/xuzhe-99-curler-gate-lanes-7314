import { meta } from './workspace'
import type { State } from './types'

const legacyKey = meta.slug + ':workspace:v1'
const key = meta.slug + ':workspace:v2'

function isV2(data: unknown): data is State {
  if (!data || typeof data !== 'object') return false
  const value = data as Record<string, unknown>
  return value.version === 2
    && Array.isArray(value.items)
    && Array.isArray(value.runs)
    && Array.isArray(value.handoffs)
    && Array.isArray(value.conflicts)
    && Array.isArray(value.idempotency)
    && typeof value.revisions === 'object' && value.revisions !== null
    && ['operator', 'reviewer', 'reader'].includes(value.role as string)
}

/** 旧版整份覆盖式数据迁移到按门位修订的 v2：既有门位各给一个初始修订。 */
function migrateLegacy(raw: string): State | undefined {
  try {
    const data = JSON.parse(raw)
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
    const now = new Date().toISOString()
    const revisions: State['revisions'] = {}
    for (const item of data.items as { id: string }[]) {
      revisions[item.id] = [{ rev: 1, at: now, by: data.role, tab: 'legacy', baseRev: 0 }]
    }
    return {
      version: 2,
      items: data.items,
      runs: data.runs,
      handoffs: data.handoffs,
      role: data.role,
      revisions,
      conflicts: [],
      idempotency: [],
    }
  } catch {
    return undefined
  }
}

function parse(raw: string | null): State | undefined {
  if (!raw) return undefined
  try {
    const data = JSON.parse(raw)
    if (isV2(data)) return data
  } catch {
    return undefined
  }
  return undefined
}

export function readState(): State | undefined {
  const current = parse(localStorage.getItem(key))
  if (current) return current
  const migrated = migrateLegacy(localStorage.getItem(legacyKey) ?? 'null')
  if (migrated) {
    writeState(migrated)
    return migrated
  }
  return undefined
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}

/**
 * 其他页签写入同一存储键时触发；本页签自身的写入不会收到 storage 事件。
 * 监听者据此重建工作区，保证补录在页签间可靠合并而不是各持一份旧快照。
 */
export function subscribeStorage(listener: (state: State) => void): () => void {
  function handler(event: StorageEvent) {
    if (event.key !== key || !event.newValue) return
    const next = parse(event.newValue)
    if (next) listener(next)
  }
  window.addEventListener('storage', handler)
  return () => window.removeEventListener('storage', handler)
}
