<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { fields } from '../domain/records'
import type { Item } from '../core/types'
import type { SaveOptions } from '../core/state'
import { workspace } from '../store'
import FieldInput from './FieldInput.vue'

const props = defineProps<{
  source: Item
  onSave: (item: Item, options: SaveOptions) => string
  onRemove: (id: string) => string
}>()
const emit = defineEmits<{ close: [] }>()
const item = ref({ ...props.source, values: { ...props.source.values } })
const confirm = ref(false)
const error = ref('')
const conflict = ref(false)
const dialog = ref<HTMLElement>()
// 打开编辑器时锁定基线修订号；保存时据此判断是否有并发补录。
const baseRev = workspace.revisionOf(props.source.id)
// 同一份补录的多次重试共用幂等键，不新增记录或版本。
const changeId = crypto.randomUUID()
let previous: HTMLElement | null
onMounted(() => {
  previous = document.activeElement as HTMLElement | null
  dialog.value?.querySelector('input')?.focus()
})
onBeforeUnmount(() => { previous?.focus() })
function finish() {
  conflict.value = false
  const message = props.onSave(item.value, { baseRev, changeId })
  if (!message) emit('close')
  else if (message.startsWith('该门位已被另一页签')) {
    conflict.value = true
    error.value = message
  } else {
    error.value = message
  }
}
function erase() {
  if (!confirm.value) {
    confirm.value = true
    return
  }
  const message = props.onRemove(item.value.id)
  if (!message) emit('close')
  else error.value = message
}
</script>

<template>
  <div class="edit-layer" @keydown.esc="$emit('close')">
    <section ref="dialog" class="edit-sheet" role="dialog" aria-modal="true" aria-labelledby="editor-heading">
      <div class="editor-title"><h2 id="editor-heading">{{ source.id ? '编辑记录' : '新增记录' }}</h2><AppButton @click="$emit('close')">关闭</AppButton></div>
      <form class="form-grid" novalidate @submit.prevent="finish">
        <label class="field"><span>记录名称</span><input v-model="item.name" /></label>
        <label class="field"><span>记录分组</span><input v-model="item.group" /></label>
        <div class="form-grid compact"><FieldInput v-for="field in fields" :key="field.key" :field="field"
          :value="item.values[field.key] ?? ''" @change="item.values[field.key] = $event" /></div>
        <label class="field"><span>备注</span><textarea v-model="item.note" rows="2" /></label>
        <p v-if="error" class="feedback" :class="{ 'conflict-note': conflict }" role="alert">{{ error }}</p>
        <p v-if="conflict" class="conflict-link">两边读数均已保留，请前往<RouterLink class="app-link" to="/handoff" @click="$emit('close')">分组课交接</RouterLink>查看待裁决门位。</p>
        <div class="actions action-row"><AppButton primary type="submit">保存记录</AppButton>
          <AppButton v-if="source.id" @click="erase">{{ confirm ? '确认删除' : '删除记录' }}</AppButton>
        </div>
      </form>
    </section>
  </div>
</template>
