import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeSave, resolveConflict, sameItem, pendingConflicts } from '../src/core/merge.ts'
import type { Item, State } from '../src/core/types.ts'

// merge.ts 仅用 crypto.randomUUID 与 structuredClone（Node 22 全局可用）和 new Date()，无 DOM 依赖。

function item(id: string, patch: Partial<Item> = {}): Item {
  return {
    id,
    name: patch.name ?? '中央热身门',
    group: patch.group ?? '初学门位',
    note: patch.note ?? '',
    values: {
      gateDepth: 65, gateAngle: 0, halfAngle: 7, release: 0, heading: 0.8, travel: 85,
      ...(patch.values ?? {}),
    },
  }
}

function seedState(): State {
  const now = new Date().toISOString()
  const a = item('C1')
  const b = item('C2', { name: '右侧方向门' })
  return {
    version: 2,
    items: [a, b],
    runs: [],
    handoffs: [],
    role: 'operator',
    revisions: {
      C1: [{ rev: 1, at: now, by: 'operator', tab: 'seed', baseRev: 0 }],
      C2: [{ rev: 1, at: now, by: 'operator', tab: 'seed', baseRev: 0 }],
    },
    conflicts: [],
    idempotency: [],
  }
}

test('两个页签补录不同门位：两边都保留，不整份覆盖', () => {
  const base = seedState()
  // 页签 A 改 C1，基于 rev 1
  const aEdit = item('C1', { values: { travel: 90 } })
  const first = mergeSave(base, aEdit, 1, 'tab-A', 'change-A')
  assert.equal(first.outcome.kind, 'saved')
  // 页签 B 仍持旧快照（base rev 1），改的是 C2
  const bEdit = item('C2', { values: { travel: 100 } })
  const second = mergeSave(first.state, bEdit, 1, 'tab-B', 'change-B')
  assert.equal(second.outcome.kind, 'saved')
  const c1 = second.state.items.find(row => row.id === 'C1') as Item
  const c2 = second.state.items.find(row => row.id === 'C2') as Item
  assert.equal(c1.values.travel, 90)  // A 的补录还在
  assert.equal(c2.values.travel, 100) // B 的补录也在
  assert.equal(second.state.revisions.C1.at(-1)?.rev, 2)
  assert.equal(second.state.revisions.C2.at(-1)?.rev, 2)
})

test('同一门位两边同时改且读数不同：挂起冲突，双方补录都不丢', () => {
  const base = seedState()
  const first = mergeSave(base, item('C1', { values: { travel: 90 } }), 1, 'tab-A', 'change-A')
  assert.equal(first.outcome.kind, 'saved')
  const second = mergeSave(first.state, item('C1', { values: { travel: 77 } }), 1, 'tab-B', 'change-B')
  assert.equal(second.outcome.kind, 'conflict')
  // 已落库的仍是 A 的读数，没有被 B 整份盖掉
  const current = second.state.items.find(row => row.id === 'C1') as Item
  assert.equal(current.values.travel, 90)
  const conflicts = pendingConflicts(second.state)
  assert.equal(conflicts.length, 1)
  const conflict = conflicts[0]
  assert.equal(conflict.persisted.item.values.travel, 90)
  assert.equal(conflict.incoming.item.values.travel, 77)
  assert.equal(conflict.baseRev, 1)
  // 其他门位不受影响
  assert.equal(second.state.items.length, 2)
})

test('只有一个门位冲突：裁决采用后保存方后该读数生效，冲突标记已解决', () => {
  const base = seedState()
  const first = mergeSave(base, item('C1', { values: { travel: 90 } }), 1, 'tab-A')
  const second = mergeSave(first.state, item('C1', { values: { travel: 77 } }), 1, 'tab-B')
  assert.equal(second.outcome.kind, 'conflict')
  const conflictId = (second.outcome as { conflictId: string }).conflictId
  const resolved = resolveConflict({ ...second.state, role: 'reviewer' }, conflictId, 'incoming')
  assert.equal(pendingConflicts(resolved).length, 0)
  const current = resolved.items.find(row => row.id === 'C1') as Item
  assert.equal(current.values.travel, 77)
  assert.equal(resolved.revisions.C1.at(-1)?.rev, 3)
  const record = resolved.conflicts[0]
  assert.equal(record.status, 'resolved')
  assert.equal(record.resolution, 'incoming')
})

test('手工合并裁决可给出第三种读数', () => {
  const base = seedState()
  const first = mergeSave(base, item('C1', { values: { travel: 90 } }), 1, 'tab-A')
  const second = mergeSave(first.state, item('C1', { values: { travel: 77 } }), 1, 'tab-B')
  const conflictId = (second.outcome as { conflictId: string }).conflictId
  const merged = item('C1', { values: { travel: 82, heading: 2.2 } })
  const resolved = resolveConflict({ ...second.state, role: 'reviewer' }, conflictId, 'merged', merged)
  const current = resolved.items.find(row => row.id === 'C1') as Item
  assert.equal(current.values.travel, 82)
  assert.equal(current.values.heading, 2.2)
  assert.equal(resolved.conflicts[0].resolvedItem?.values.travel, 82)
})

test('同一份补录重试（相同 changeId）不新增记录、修订或冲突', () => {
  const base = seedState()
  const first = mergeSave(base, item('C1', { values: { travel: 90 } }), 1, 'tab-A', 'same-key')
  const retry = mergeSave(first.state, item('C1', { values: { travel: 90 } }), 1, 'tab-A', 'same-key')
  assert.equal(retry.state, first.state) // 同一引用：状态完全未变
  assert.equal(retry.outcome.kind, 'saved')
  assert.equal(first.state.idempotency.length, 1)
  assert.equal(first.state.revisions.C1.length, 1 + 1)

  // 冲突场景下重试同样幂等
  const conflictFirst = mergeSave(first.state, item('C1', { values: { travel: 77 } }), 1, 'tab-B', 'dup-key')
  assert.equal(conflictFirst.outcome.kind, 'conflict')
  const conflictRetry = mergeSave(conflictFirst.state, item('C1', { values: { travel: 77 } }), 1, 'tab-B', 'dup-key')
  assert.equal(conflictRetry.state, conflictFirst.state)
  assert.equal(conflictFirst.state.conflicts.length, 1)
  assert.equal(conflictFirst.state.idempotency.filter(entry => entry.key === 'dup-key').length, 1)
})

test('内容未变化的保存不产生新版本', () => {
  const base = seedState()
  const result = mergeSave(base, item('C1'), 1, 'tab-A', 'noop-key')
  assert.equal(result.outcome.kind, 'noop')
  assert.equal(result.state.revisions.C1.length, 1)
  const retry = mergeSave(result.state, item('C1'), 1, 'tab-A', 'noop-key')
  assert.equal(retry.state, result.state)
})

test('新建门位获得 id 与首个修订，重试不重复建', () => {
  const base = seedState()
  const draft = item('', { name: '新门位' })
  const first = mergeSave(base, draft, 0, 'tab-A', 'create-key')
  assert.equal(first.outcome.kind, 'saved')
  const createdId = first.outcome.itemId
  assert.ok(createdId)
  assert.equal(first.state.items.length, 3)
  assert.equal(first.state.revisions[createdId]?.[0]?.rev, 1)
  const retry = mergeSave(first.state, { ...draft, id: createdId }, 0, 'tab-A', 'create-key')
  assert.equal(retry.state, first.state)
  assert.equal(retry.state.items.length, 3)
})

test('页签在他人更新后做无冲突编辑：不同字段的改动随最新状态保留', () => {
  const base = seedState()
  // A 先改 travel
  const first = mergeSave(base, item('C1', { values: { travel: 90 } }), 1, 'tab-A')
  // B 基线落后，但改的是 heading，且与当前内容不相同
  const bEdit = item('C1', { values: { travel: 85, heading: 5 } })
  const second = mergeSave(first.state, bEdit, 1, 'tab-B')
  // 整条记录内容不同 → 仍需裁决（按门位整体挂起，不做字段级静默合并，避免误判）
  assert.equal(second.outcome.kind, 'conflict')
  assert.equal(second.state.conflicts[0].persisted.item.values.travel, 90)
  assert.equal(second.state.conflicts[0].incoming.item.values.heading, 5)
})

test('sameItem 比较所有业务字段', () => {
  assert.equal(sameItem(item('C1'), item('C1')), true)
  assert.equal(sameItem(item('C1'), item('C1', { note: 'x' })), false)
  assert.equal(sameItem(item('C1'), item('C1', { name: '别的门' })), false)
})
