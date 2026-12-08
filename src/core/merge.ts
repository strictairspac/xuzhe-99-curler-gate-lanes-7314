import type { GateConflict, Item, Revision, State } from './types'

export type SaveOutcome =
  | { kind: 'saved'; itemId: string; rev: number }
  | { kind: 'noop'; itemId: string; rev: number }
  | { kind: 'conflict'; conflictId: string; itemId: string; rev: number }

export type MergeResult = { state: State; outcome: SaveOutcome }

/** 门位记录的业务内容是否相同（不比较 id 以外的元数据）。 */
export function sameItem(a: Item, b: Item): boolean {
  if (a.name !== b.name || a.group !== b.group || a.note !== b.note) return false
  const keys = [...new Set([...Object.keys(a.values), ...Object.keys(b.values)])]
  return keys.every(key => a.values[key] === b.values[key])
}

function currentRev(revisions: Record<string, Revision[]>, itemId: string): number {
  const history = revisions[itemId]
  return history?.length ? history[history.length - 1].rev : 0
}

function bumpRevision(state: State, itemId: string, baseRev: number, tab: string, changeId?: string): number {
  const history = state.revisions[itemId] ?? []
  const rev = currentRev(state.revisions, itemId) + 1
  const entry: Revision = { rev, at: new Date().toISOString(), by: state.role, tab, baseRev, changeId }
  state.revisions = { ...state.revisions, [itemId]: [...history, entry] }
  return rev
}

function cloneState(state: State): State {
  return structuredClone(state)
}

/**
 * 把一次补录可靠合并进工作区。
 * - 同 changeId 的重试直接回放首次结果，不新增记录、修订或冲突；
 * - 按单条门位做三路合并，其他页签对别的门位的补录原样保留；
 * - 两边改了同一条且读数不一致时挂起冲突，双方补录都不丢。
 */
export function mergeSave(previous: State, incoming: Item, baseRev: number, tab: string, changeId?: string): MergeResult {
  if (changeId) {
    const seen = previous.idempotency.find(entry => entry.key === changeId)
    if (seen) {
      const outcome: SaveOutcome = seen.outcome === 'conflict'
        ? { kind: 'conflict', conflictId: seen.conflictId as string, itemId: seen.itemId, rev: seen.rev }
        : { kind: seen.outcome, itemId: seen.itemId, rev: seen.rev }
      return { state: previous, outcome }
    }
  }

  const state = cloneState(previous)
  const now = new Date().toISOString()
  const index = state.items.findIndex(item => item.id === incoming.id)
  const existed = index >= 0
  const persisted = existed ? state.items[index] : undefined
  const headRev = existed ? currentRev(state.revisions, incoming.id) : 0

  // 新建门位：另一页签可能已用同一 id 建过，则按已有门位走合并。
  if (!existed) {
    const id = incoming.id || crypto.randomUUID()
    const saved: Item = { ...incoming, id, values: { ...incoming.values } }
    state.items = [...state.items, saved]
    const rev = bumpRevision(state, id, 0, tab, changeId)
    if (changeId) state.idempotency = [...state.idempotency, { key: changeId, at: now, itemId: id, rev, outcome: 'saved' }]
    return { state, outcome: { kind: 'saved', itemId: id, rev } }
  }

  const saved = persisted as Item

  // 内容没有实际变化：不产生新版本。
  if (sameItem(saved, incoming)) {
    if (changeId) state.idempotency = [...state.idempotency, { key: changeId, at: now, itemId: saved.id, rev: headRev, outcome: 'noop' }]
    return { state, outcome: { kind: 'noop', itemId: saved.id, rev: headRev } }
  }

  // 基线就是当前修订：无并发，直接快进。
  if (baseRev >= headRev) {
    state.items = state.items.map(item => (item.id === saved.id ? { ...incoming, id: saved.id, values: { ...incoming.values } } : item))
    const rev = bumpRevision(state, saved.id, baseRev, tab, changeId)
    if (changeId) state.idempotency = [...state.idempotency, { key: changeId, at: now, itemId: saved.id, rev, outcome: 'saved' }]
    return { state, outcome: { kind: 'saved', itemId: saved.id, rev } }
  }

  // 基线落后：另一页签先改过同一门位。内容相同上面已处理，这里读数不一致 → 挂起冲突，双方补录都保留。
  const persistedHistory = state.revisions[saved.id] ?? []
  const persistedMeta = persistedHistory[persistedHistory.length - 1]
  const incomingRev = headRev + 1
  const conflict: GateConflict = {
    id: crypto.randomUUID(),
    itemId: saved.id,
    at: now,
    baseRev,
    persisted: {
      item: structuredClone(saved),
      rev: headRev,
      tab: persistedMeta?.tab ?? '',
      at: persistedMeta?.at ?? now,
    },
    incoming: {
      item: structuredClone({ ...incoming, id: saved.id }),
      rev: incomingRev,
      tab,
      at: now,
      changeId,
    },
    status: 'pending',
  }
  state.conflicts = [conflict, ...state.conflicts]
  if (changeId) {
    state.idempotency = [...state.idempotency, {
      key: changeId, at: now, itemId: saved.id, rev: headRev, outcome: 'conflict', conflictId: conflict.id,
    }]
  }
  return { state, outcome: { kind: 'conflict', conflictId: conflict.id, itemId: saved.id, rev: headRev } }
}

/** 带班员裁决冲突：采用先保存方、后保存方，或提交手工合并的读数。 */
export function resolveConflict(previous: State, conflictId: string, choice: 'persisted' | 'incoming' | 'merged', merged?: Item): State {
  const state = cloneState(previous)
  const conflict = state.conflicts.find(entry => entry.id === conflictId)
  if (!conflict || conflict.status !== 'pending') return previous

  const chosen: Item = choice === 'persisted'
    ? structuredClone(conflict.persisted.item)
    : choice === 'incoming'
      ? structuredClone(conflict.incoming.item)
      : { ...(merged as Item), id: conflict.itemId, values: { ...(merged as Item).values } }

  state.items = state.items.map(item => (item.id === conflict.itemId ? chosen : item))
  const headRev = currentRev(state.revisions, conflict.itemId)
  const history = state.revisions[conflict.itemId] ?? []
  state.revisions = {
    ...state.revisions,
    [conflict.itemId]: [...history, {
      rev: headRev + 1,
      at: new Date().toISOString(),
      by: state.role,
      tab: 'adjudication',
      baseRev: conflict.baseRev,
    }],
  }
  state.conflicts = state.conflicts.map(entry => entry.id === conflictId
    ? { ...entry, status: 'resolved', resolvedAt: new Date().toISOString(), resolution: choice, resolvedItem: chosen }
    : entry)
  return state
}

export function pendingConflicts(state: State): GateConflict[] {
  return state.conflicts.filter(conflict => conflict.status === 'pending')
}
