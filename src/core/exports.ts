import type { Handoff, Snapshot } from './types'
import { meta } from './workspace'

export function exportHandoff(run: Snapshot, handoff?: Handoff) {
  // 优先导出签发时固化的凭证；证据内含的读数不受后续记录修改影响。
  const frozenRun = handoff?.evidence?.run ?? run
  const text = JSON.stringify({
    workspace: meta.title,
    run: frozenRun,
    handoff: handoff ?? null,
    evidence: handoff?.evidence ?? null,
  }, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + frozenRun.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
