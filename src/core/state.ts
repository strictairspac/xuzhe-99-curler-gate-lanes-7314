import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, subscribeStorage, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import { mergeSave, pendingConflicts, resolveConflict } from './merge'
import type { HandoffEvidence, Item, Parameters, Role, State } from './types'

const TAB_KEY = 'curler-gate-tab-id'

function tabId(): string {
  try {
    let id = sessionStorage.getItem(TAB_KEY)
    if (!id) {
      id = crypto.randomUUID()
      sessionStorage.setItem(TAB_KEY, id)
    }
    return id
  } catch {
    return crypto.randomUUID()
  }
}

function freshWorkspace(role: Role): State {
  const now = new Date().toISOString()
  const items = structuredClone(seedRecords)
  const revisions: State['revisions'] = {}
  for (const item of items) {
    revisions[item.id] = [{ rev: 1, at: now, by: 'operator', tab: 'seed', baseRev: 0 }]
  }
  return { version: 2, items, runs: [], handoffs: [], role, revisions, conflicts: [], idempotency: [] }
}

export type SaveOptions = { baseRev: number; changeId?: string }

export function createWorkspace() {
  const tab = tabId()
  let current: State = readState() ?? freshWorkspace('operator')
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  // 其他页签保存后，本页签立即拿到合并后的最新状态，避免基于旧快照整份覆盖。
  subscribeStorage(next => {
    current = next
    for (const refresh of observers) refresh()
  })

  return {
    state: () => current,
    tabId: () => tab,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    /** 当前门位的修订号；未知门位（新建）为 0。 */
    revisionOf(id: string) {
      const history = current.revisions[id]
      return history?.length ? history[history.length - 1].rev : 0
    },
    pendingConflicts: () => pendingConflicts(current),
    resolve(conflictId: string, choice: 'persisted' | 'incoming' | 'merged', merged?: Item) {
      if (current.role !== 'reviewer') return '请切换到复核员后裁决门位。'
      const conflict = current.conflicts.find(entry => entry.id === conflictId)
      if (!conflict) return '这条冲突已不存在。'
      if (conflict.status !== 'pending') return '这条冲突已经裁决。'
      if (choice === 'merged') {
        if (!merged) return '请提供合并后的门位读数。'
        const check = { ...merged, name: merged.name.trim(), group: merged.group.trim() }
        if (!check.name || !check.group) return '请填写记录名称和分组。'
        const error = validateFields(fields, check.values)
        if (error) return error
      }
      return commit(resolveConflict(current, conflictId, choice, merged))
    },
    save(source: Item, options: SaveOptions) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error

      const { state: next, outcome } = mergeSave(current, item, options.baseRev, tab, options.changeId)
      const writeError = commit(next)
      if (writeError) return writeError
      if (outcome.kind === 'conflict') {
        return '该门位已被另一页签补录且读数不同，双方补录已保留，已挂起到「分组课交接」页等待带班员裁决，没有覆盖任何一边。'
      }
      if (outcome.kind === 'noop') return ''
      return ''
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      // 删除同样以最新存储状态为基准：若该门位正挂起冲突，先保留待裁决，不能静默删掉任一方补录。
      if (current.conflicts.some(conflict => conflict.status === 'pending' && conflict.itemId === id)) {
        return '该门位有待裁决的并发补录，请先在「分组课交接」页裁决后再删除。'
      }
      const next: State = {
        ...current,
        items: current.items.filter(item => item.id !== id),
        revisions: Object.fromEntries(Object.entries(current.revisions).filter(([itemId]) => itemId !== id)),
      }
      return commit(next)
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string, mode: 'proceed' | 'wait' = 'wait') {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      const run = current.runs.find(entry => entry.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'

      const held = pendingConflicts(current).filter(conflict => run.inputs.some(label => label.endsWith(' · ' + conflict.itemId)))
      if (held.length && mode === 'wait') {
        return '尚有 ' + held.length + ' 个门位存在并发补录待裁决：可先裁决后整批签发，或选择先交其余可用门位。'
      }
      const heldItemIds = held.map(conflict => conflict.itemId)
      // 签发瞬间固化读数：深拷贝演算快照与当时门位，之后改记录不会改写旧单。
      const evidence: HandoffEvidence = {
        run: structuredClone(run),
        items: current.items
          .filter(item => run.inputs.some(label => label.endsWith(' · ' + item.id)))
          .map(item => structuredClone(item)),
        heldConflictIds: held.map(conflict => conflict.id),
        heldItemIds,
      }
      const handoffs = [{
        runId,
        at: new Date().toISOString(),
        note: note.trim() + (held.length ? '\n（先交其余可用门位，' + held.length + ' 个冲突门位挂起，待裁决后另行交接。）' : ''),
        evidence,
      }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
  }
}

export const workspace = createWorkspace()
