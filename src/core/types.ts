export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone; color?: string; filled?: boolean }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'

/** 一条门位记录的修订元数据：rev 单调递增，每次实际改动产生一个新版本。 */
export type Revision = {
  rev: number
  at: string
  by: string
  /** 发起本次保存的页签。 */
  tab: string
  /** 本次保存所基于的修订号；新建记录为 0。 */
  baseRev: number
  /** 幂等键，同键重试不产生新修订。 */
  changeId?: string
}

/** 两个页签同时补录同一条门位且读数不一致时，挂起待带班员裁决的冲突。 */
export type GateConflict = {
  id: string
  itemId: string
  at: string
  /** 冲突发生前共同祖先的修订号。 */
  baseRev: number
  /** 已落库的一方（先保存的页签）。 */
  persisted: { item: Item; rev: number; tab: string; at: string }
  /** 后保存、被挂起的一方。 */
  incoming: { item: Item; rev: number; tab: string; at: string; changeId?: string }
  status: 'pending' | 'resolved'
  resolvedAt?: string
  resolution?: 'persisted' | 'incoming' | 'merged'
  /** 手工合并或裁决后最终采用的读数。 */
  resolvedItem?: Item
}

/** 签发瞬间固化的凭证：此后原记录如何修改都不影响旧交接单。 */
export type HandoffEvidence = {
  run: Snapshot
  /** 签发时参与演算的门位读数快照（按门位 id 索引）。 */
  items: Item[]
  heldConflictIds: string[]
  heldItemIds: string[]
}

export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }
export type Handoff = {
  runId: string
  at: string
  note: string
  /** 签发时固化的凭证；旧版数据缺失时按需补建。 */
  evidence?: HandoffEvidence
}

/** 幂等键登记表：同一份补录重试直接返回首次结果。 */
export type IdempotentChange = {
  key: string
  at: string
  itemId: string
  /** 首次保存后的修订号。 */
  rev: number
  outcome: 'saved' | 'noop' | 'conflict'
  conflictId?: string
}

export type State = {
  version: 2
  items: Item[]
  runs: Snapshot[]
  handoffs: Handoff[]
  role: Role
  /** 按门位 id 记录当前修订号与修订历史。 */
  revisions: Record<string, Revision[]>
  conflicts: GateConflict[]
  idempotency: IdempotentChange[]
}
