<script setup lang="ts">
import { computed, ref } from 'vue'
import { fields } from '../domain/records'
import { rowTime } from '../core/workspace'
import { emptyRecord } from '../core/validation'
import type { GateConflict, InputValue, Item } from '../core/types'
import { useWorkspace, workspace } from '../store'
import FieldInput from './FieldInput.vue'

const props = defineProps<{ conflicts: GateConflict[] }>()
const app = useWorkspace()
const reviewer = computed(() => app.state.role === 'reviewer')
const openId = ref('')
const error = ref('')
const draft = ref<Item>(emptyRecord(fields))

const fieldLabels = new Map(fields.map(field => [field.key, field.label]))
const resolved = computed(() => app.state.conflicts.filter(conflict => conflict.status === 'resolved').slice(0, 5))

function startManual(conflict: GateConflict) {
  openId.value = openId.value === conflict.id ? '' : conflict.id
  error.value = ''
  draft.value = {
    ...structuredClone(conflict.incoming.item),
    values: { ...conflict.incoming.item.values },
  }
}

function choose(conflict: GateConflict, choice: 'persisted' | 'incoming') {
  error.value = workspace.resolve(conflict.id, choice)
}

function submitMerged(conflict: GateConflict) {
  error.value = workspace.resolve(conflict.id, 'merged', draft.value)
  if (!error) openId.value = ''
}

function setField(key: string, value: InputValue) {
  draft.value = { ...draft.value, values: { ...draft.value.values, [key]: value } }
}

function differs(conflict: GateConflict, key: string): boolean {
  return conflict.persisted.item.values[key] !== conflict.incoming.item.values[key]
}

const resolutionLabel = { persisted: '采用先保存读数', incoming: '采用后保存读数', merged: '手工合并' }
</script>

<template>
  <section class="panel conflict-panel">
    <div class="actions">
      <h2>待裁决门位（并发补录）</h2>
      <StatusPill tone="warn">{{ props.conflicts.length }} 个待处理</StatusPill>
    </div>
    <p class="conflict-intro">两位教练在不同页签同时补录了同一批门位。读数不一致的门位挂起在此，双方补录均已保留，不会互相覆盖。请带班员逐条裁决。</p>

    <article v-for="conflict in props.conflicts" :key="conflict.id" class="conflict-card">
      <header class="conflict-head">
        <strong>{{ conflict.persisted.item.name }}</strong>
        <small>共同基线 v{{ conflict.baseRev }} · 冲突产生于 {{ rowTime(conflict.at) }}</small>
      </header>
      <div class="conflict-readings">
        <div class="reading-card">
          <small>先保存页签（已落库 v{{ conflict.persisted.rev }}）· {{ rowTime(conflict.persisted.at) }}</small>
          <dl>
            <div v-if="conflict.persisted.item.name !== conflict.incoming.item.name" class="reading-row is-diff">
              <dt>名称</dt><dd>{{ conflict.persisted.item.name }}</dd>
            </div>
            <div v-if="conflict.persisted.item.group !== conflict.incoming.item.group" class="reading-row is-diff">
              <dt>分组</dt><dd>{{ conflict.persisted.item.group }}</dd>
            </div>
            <template v-for="field in fields" :key="field.key">
              <div v-if="differs(conflict, field.key)" class="reading-row is-diff">
                <dt>{{ fieldLabels.get(field.key) }}</dt>
                <dd>{{ conflict.persisted.item.values[field.key] }}<small v-if="field.unit"> {{ field.unit }}</small></dd>
              </div>
            </template>
            <div v-if="conflict.persisted.item.note !== conflict.incoming.item.note" class="reading-row is-diff">
              <dt>备注</dt><dd>{{ conflict.persisted.item.note || '—' }}</dd>
            </div>
          </dl>
        </div>
        <div class="reading-card">
          <small>后保存页签（挂起 v{{ conflict.incoming.rev }}）· {{ rowTime(conflict.incoming.at) }}</small>
          <dl>
            <div v-if="conflict.persisted.item.name !== conflict.incoming.item.name" class="reading-row is-diff">
              <dt>名称</dt><dd>{{ conflict.incoming.item.name }}</dd>
            </div>
            <div v-if="conflict.persisted.item.group !== conflict.incoming.item.group" class="reading-row is-diff">
              <dt>分组</dt><dd>{{ conflict.incoming.item.group }}</dd>
            </div>
            <template v-for="field in fields" :key="field.key">
              <div v-if="differs(conflict, field.key)" class="reading-row is-diff">
                <dt>{{ fieldLabels.get(field.key) }}</dt>
                <dd>{{ conflict.incoming.item.values[field.key] }}<small v-if="field.unit"> {{ field.unit }}</small></dd>
            </div>
            </template>
            <div v-if="conflict.persisted.item.note !== conflict.incoming.item.note" class="reading-row is-diff">
              <dt>备注</dt><dd>{{ conflict.incoming.item.note || '—' }}</dd>
            </div>
          </dl>
        </div>
      </div>
      <div v-if="reviewer" class="actions action-row conflict-actions">
        <AppButton primary @click="choose(conflict, 'persisted')">采用先保存读数</AppButton>
        <AppButton primary @click="choose(conflict, 'incoming')">采用后保存读数</AppButton>
        <AppButton @click="startManual(conflict)">{{ openId === conflict.id ? '收起手工合并' : '手工合并' }}</AppButton>
      </div>
      <p v-else class="feedback">仅复核员可裁决，请切换演示身份。</p>

      <form v-if="reviewer && openId === conflict.id" class="panel merge-form" novalidate @submit.prevent="submitMerged(conflict)">
        <label class="field"><span>记录名称</span><input v-model="draft.name" /></label>
        <label class="field"><span>记录分组</span><input v-model="draft.group" /></label>
        <div class="form-grid compact">
          <FieldInput v-for="field in fields" :key="field.key" :field="field"
            :value="draft.values[field.key] ?? ''" @change="setField(field.key, $event)" />
        </div>
        <label class="field"><span>备注</span><textarea v-model="draft.note" rows="2" /></label>
        <div class="actions action-row"><AppButton primary type="submit">确认合并读数</AppButton></div>
      </form>
      <p v-if="error" class="feedback" role="alert">{{ error }}</p>
    </article>

    <section v-if="resolved.length" class="resolved-list">
      <h3>近期已裁决</h3>
      <ul>
        <li v-for="entry in resolved" :key="entry.id">
          {{ entry.persisted.item.name }} ·
          {{ resolutionLabel[entry.resolution as 'persisted' | 'incoming' | 'merged'] }} ·
          {{ rowTime(entry.resolvedAt as string) }}
        </li>
      </ul>
    </section>
  </section>
</template>
