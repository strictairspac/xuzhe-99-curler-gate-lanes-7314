import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MemoryStorage, installBrowserMocks } from './browser-mock.ts'
import type { Item } from '../src/core/types.ts'

type WorkspaceModule = typeof import('../src/core/state.ts')

// state.ts 与 storage.ts 在 createWorkspace() 调用时才访问浏览器 API，
// 因此先装好存储桩再动态导入模块。
async function loadWorkspace(): Promise<WorkspaceModule> {
  return import('../src/core/state.ts?' + Date.now())
}

function edit(id: string, travel: number): Item {
  return {
    id, name: '中央热身门', group: '初学门位', note: '',
    values: { gateDepth: 65, gateAngle: 0, halfAngle: 7, release: 0, heading: 0.8, travel },
  }
}

test('两个页签并发补录：后保存不整份覆盖，冲突挂起且跨页签即时可见', async () => {
  const shared = new MemoryStorage()
  installBrowserMocks(shared)
  const { createWorkspace } = await loadWorkspace()
  const tabA = createWorkspace()
  installBrowserMocks(shared)
  const tabB = createWorkspace()
  assert.notEqual(tabA.tabId(), tabB.tabId())

  // 页签 A 补录 C1（基线 rev 1）
  const baseA = tabA.revisionOf('C1')
  const errorA = tabA.save(edit('C1', 90), { baseRev: baseA, changeId: 'a-1' })
  assert.equal(errorA, '')
  // storage 事件已把 A 的写入同步给 B
  assert.equal(tabB.state().items.find(item => item.id === 'C1')?.values.travel, 90)

  // 页签 B 打开编辑器时的基线是旧 rev，随后保存对 C1 的不同读数
  const errorB = tabB.save(edit('C1', 77), { baseRev: 1, changeId: 'b-1' })
  assert.match(errorB, /裁决/)
  // A 也通过 storage 事件看到冲突
  assert.equal(tabA.pendingConflicts().length, 1)
  assert.equal(tabB.pendingConflicts().length, 1)
  const conflict = tabA.pendingConflicts()[0]
  assert.equal(conflict.persisted.item.values.travel, 90)
  assert.equal(conflict.incoming.item.values.travel, 77)
  // 已落库读数仍是 A 的，没有被 B 盖掉；其他 6 条样例都在
  assert.equal(tabA.state().items.length, 7)
  assert.equal(tabA.state().items.find(item => item.id === 'C1')?.values.travel, 90)
})

test('同一份补录重试（相同 changeId）在跨页签场景下仍不新增修订', async () => {
  const shared = new MemoryStorage()
  installBrowserMocks(shared)
  const { createWorkspace } = await loadWorkspace()
  const tabA = createWorkspace()
  installBrowserMocks(shared)
  const tabB = createWorkspace()

  tabA.save(edit('C2', 111), { baseRev: tabA.revisionOf('C2'), changeId: 'retry-me' })
  const revisionsBefore = tabB.state().revisions.C2.length
  // B 用同一个 changeId 重试同一份内容
  const error = tabB.save(edit('C2', 111), { baseRev: 1, changeId: 'retry-me' })
  assert.equal(error, '')
  assert.equal(tabB.state().revisions.C2.length, revisionsBefore)
  assert.equal(tabB.state().idempotency.filter(entry => entry.key === 'retry-me').length, 1)
})

test('裁决后再签发：冲突门位可先挂起、其余门位先交接，凭证固化当时读数', async () => {
  const shared = new MemoryStorage()
  installBrowserMocks(shared)
  const { createWorkspace } = await loadWorkspace()
  const tabA = createWorkspace()
  installBrowserMocks(shared)
  const tabB = createWorkspace()

  // 制造 C1 冲突
  tabA.save(edit('C1', 90), { baseRev: 1, changeId: 'a' })
  tabB.save(edit('C1', 77), { baseRev: 1, changeId: 'b' })
  assert.equal(tabA.pendingConflicts().length, 1)

  // 录入员不能裁决
  assert.match(tabA.resolve(tabA.pendingConflicts()[0].id, 'persisted'), /复核员/)

  // 演算一次（7 条输入）
  const parameters = { stoneDiameter: 7, margin: 1 }
  const runError = tabA.run(parameters, '体验课门位方案', tabA.state().items.map(item => item.id))
  assert.equal(runError, '')
  const runId = tabA.state().runs[0].id

  // 切换复核员（角色变更也会同步）
  tabA.role('reviewer')

  // 整批等待：有冲突时拒绝签发
  const waitError = tabA.sign(runId, '交接说明', 'wait')
  assert.match(waitError, /待裁决/)
  assert.equal(tabA.state().handoffs.length, 0)

  // 先交其余可用门位：签发成功，凭证记录挂起门位
  const signError = tabA.sign(runId, '交接说明', 'proceed')
  assert.equal(signError, '')
  const handoff = tabA.state().handoffs[0]
  assert.ok(handoff.evidence)
  assert.deepEqual(handoff.evidence?.heldItemIds, ['C1'])
  assert.equal(handoff.evidence?.items.length, 7)
  assert.equal(handoff.evidence?.run.id, runId)

  // 之后再改门位记录，旧交接单的固化读数不变
  tabA.role('operator')
  tabA.save(edit('C2', 222), { baseRev: tabA.revisionOf('C2'), changeId: 'later' })
  const evidenceC2 = handoff.evidence?.items.find(item => item.id === 'C2')
  assert.equal(evidenceC2?.values.travel, 97) // 仍是签发当时的样例读数
  assert.equal(tabA.state().items.find(item => item.id === 'C2')?.values.travel, 222)
  // 凭证里的演算快照也是独立深拷贝
  handoff.evidence?.run && assert.ok(handoff.evidence.run.result)
})

test('待裁决门位在冲突解决前禁止删除，避免静默丢失任一方补录', async () => {
  const shared = new MemoryStorage()
  installBrowserMocks(shared)
  const { createWorkspace } = await loadWorkspace()
  const tabA = createWorkspace()
  installBrowserMocks(shared)
  const tabB = createWorkspace()
  tabA.save(edit('C3', 50), { baseRev: 1, changeId: 'a' })
  tabB.save(edit('C3', 60), { baseRev: 1, changeId: 'b' })
  assert.match(tabA.remove('C3'), /待裁决/)
  assert.ok(tabA.state().items.some(item => item.id === 'C3'))
})
