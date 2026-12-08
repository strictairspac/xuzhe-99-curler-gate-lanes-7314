<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'
import ConflictPanel from '../components/ConflictPanel.vue'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
const signed = computed(() => app.state.handoffs.find(item => item.runId === run.value?.id))
const pending = computed(() => workspace.pendingConflicts())
// 当前演算输入中受冲突影响的门位。
const runConflicts = computed(() => {
  const current = run.value
  if (!current) return []
  return pending.value.filter(conflict => current.inputs.some(label => label.endsWith(' · ' + conflict.itemId)))
})
function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
}
function sign(mode: 'proceed' | 'wait') {
  if (!run.value) return
  error.value = workspace.sign(run.value.id, note.value, mode)
}
function exportEvidence() {
  if (!run.value || !signed.value) return
  exportHandoff(signed.value.evidence?.run ?? run.value, signed.value)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="裁决并发补录，检查输入快照和演算结论，签发并导出交接凭证。" />
    <ConflictPanel v-if="pending.length" :conflicts="pending" />
    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong><small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入</small>
          </button>
        </div></section>
        <section class="panel">
          <div class="actions"><h2>交接凭证</h2><StatusPill :tone="signed ? 'good' : 'neutral'">{{ signed ? '已签发' : '待签发' }}</StatusPill></div>
          <div v-if="runConflicts.length && !signed" class="conflict-banner">
            <StatusPill tone="warn">本演算含 {{ runConflicts.length }} 个待裁决门位</StatusPill>
            <p>带班员请选择：先交其余可用门位（冲突门位挂起，凭证内注明），或整批等待裁决后再签发。</p>
          </div>
          <p v-if="signed" class="signed-note">{{ signed.note }}<br /><small>{{ rowTime(signed.at) }}</small></p>
          <label v-else class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer'" /></label>
          <div class="actions action-row">
            <template v-if="!signed">
              <AppButton v-if="runConflicts.length" primary :disabled="app.state.role !== 'reviewer'" @click="sign('proceed')">先交其余可用门位</AppButton>
              <AppButton v-if="runConflicts.length" :disabled="app.state.role !== 'reviewer'" @click="sign('wait')">整批等待裁决</AppButton>
              <AppButton v-else primary :disabled="app.state.role !== 'reviewer'" @click="sign('wait')">{{ meta.handoff }}</AppButton>
            </template>
            <AppButton :disabled="!signed || app.state.role === 'reader'" @click="exportEvidence">导出凭证</AppButton>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
          <p v-if="!signed && app.state.role !== 'reviewer'">请切换到复核员签发。</p>
        </section>

        <section v-if="signed?.evidence" class="panel evidence-panel">
          <h2>签发当时采用的读数（已固化）</h2>
          <p class="evidence-note">以下为 {{ rowTime(signed.at) }} 签发瞬间的门位快照；此后修改记录不会改写本交接单。</p>
          <div class="table-scroll"><table aria-label="凭证固化读数">
            <thead><tr><th scope="col">门位</th><th scope="col">分组</th><th scope="col">发壶线至门线 (cm)</th>
              <th scope="col">方位角 (°)</th><th scope="col">半张角 (°)</th><th scope="col">偏移 (cm)</th>
              <th scope="col">方向角 (°)</th><th scope="col">直线长度 (cm)</th></tr></thead>
            <tbody>
              <tr v-for="item in signed.evidence.items" :key="item.id" :class="{ 'row-held': signed.evidence?.heldItemIds.includes(item.id) }">
                <th scope="row">{{ item.name }}<StatusPill v-if="signed.evidence?.heldItemIds.includes(item.id)" tone="warn">挂起未交</StatusPill></th>
                <td>{{ item.group }}</td>
                <td>{{ item.values.gateDepth }}</td><td>{{ item.values.gateAngle }}</td><td>{{ item.values.halfAngle }}</td>
                <td>{{ item.values.release }}</td><td>{{ item.values.heading }}</td><td>{{ item.values.travel }}</td>
              </tr>
            </tbody>
          </table></div>
        </section>
      </div>
      <ResultPanel :result="run.result" />
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
