import type { Finding, Item, Mark, Parameters, PlotLayout, Result } from '../core/types'
type Gate = {depth: number; left: number; right: number; release: number; cos: number; angle: number; distance: number; reach: number; good: boolean}
const radians = (degree: number) => degree * Math.PI / 180
const fixed = (value: number) => value.toFixed(1)
function control(value: string | number | undefined, fallback: number, min: number, max: number) {
  const input = Number(value)
  return Number.isFinite(input) ? Math.max(min, Math.min(max, input)) : fallback
}
function drawGates(gates: Gate[]): PlotLayout {
  const width = 700
  const height = 230
  const visible = gates.slice(0, 8)
  const lane = width / visible.length
  const depth = Math.max(...visible.map(gate => gate.depth))
  return {width, height, paths: visible.flatMap((gate, index) => {
    const center = (index + 0.5) * lane
    const gateWidth = gate.right - gate.left
    const gateCenter = (gate.left + gate.right) / 2
    const trackedDepth = Math.min(gate.distance, gate.reach) * gate.cos
    const end = gate.release + trackedDepth * Math.tan(gate.angle)
    const maxSpan = Math.max(gateWidth / 2, Math.abs(gate.release - gateCenter), Math.abs(end - gateCenter))
    const x = (value: number) => center + (value - gateCenter) * (lane * 0.38) / maxSpan
    const y = (value: number) => height - 20 - value * (height - 42) / depth
    const line: [number, number][] = [[x(gate.left), y(gate.depth)], [x(gate.right), y(gate.depth)]]
    const track: [number, number][] = [[x(gate.release), y(0)], [x(end), y(trackedDepth)]]
    return [{points: line, tone: 'neutral'}, {points: track, tone: gate.good ? 'good' : 'warn'}]
  })}
}
export function evaluate(items: Item[], parameters: Parameters): Result {
  const radius = control(parameters.stoneDiameter, 7, 0.5, 25) / 2
  const margin = control(parameters.margin, 1, 0, 20)
  const marks: Mark[] = []
  const gates: Gate[] = []
  let ready = 0
  let failedWidth = 0
  let short = 0
  let invalid = 0

  const findings: Finding[] = items.map(item => {
    const {gateDepth, gateAngle, halfAngle, release: releaseInput, heading, travel} = item.values
    const [depth, bearing, half, release, direction, reach] = [gateDepth, gateAngle, halfAngle, releaseInput, heading, travel]
      .map(value => value === undefined || String(value).trim() === '' ? NaN : Number(value))
    if (![depth, bearing, half, release, direction, reach].every(Number.isFinite) || depth < 15 || depth > 220
        || Math.abs(bearing) > 45 || half < 0.5 || half > 30 || Math.abs(release) > 40 || Math.abs(direction) > 60 || reach < 1 || reach > 260) {
      invalid += 1
      return {id: item.id, title: item.name, value: '门位待核', detail: '请复核门深、双向角标、起推偏移和直线段长度。', tone: 'warn'}
    }
    const left = depth * Math.tan(radians(bearing - half))
    const right = depth * Math.tan(radians(bearing + half))
    const angle = radians(direction)
    const cos = Math.cos(angle)
    const distance = depth / cos
    const landing = release + depth * Math.tan(angle)
    const clearance = Math.min(landing - left, right - landing) * cos - radius
    const usableWidth = (right - left) * cos - 2 * radius
    const reached = reach + 1e-9 >= distance
    const headroom = clearance + 1e-9 >= margin
    const good = reached && headroom
    if (good) ready += 1
    else if (!reached) short += 1
    else failedWidth += 1
    gates.push({depth, left, right, release, cos, angle, distance, reach, good})
    if (reached) marks.push({label: item.name, value: clearance, limit: margin})
    const geometry = `门边 ${fixed(left)} 至 ${fixed(right)} cm，沿轨迹净宽 ${fixed(usableWidth)} cm（已扣壶径）。`
    const detail = reached
      ? `试推在门线上到 ${fixed(landing)} cm，较近门边净空 ${fixed(clearance)} cm。`
      : `轨迹在 ${fixed(reach)} cm 截止，到门线需 ${fixed(distance)} cm。先补试推，暂不判净空。`
    return {id: item.id, title: item.name, value: good ? '门位可保留' : reached ? clearance < 0 ? '壶身越过门边' : '门边净空不足' : '直线段未到门线',
      detail: geometry + detail, tone: good ? 'good' : 'warn'}
  })
  return {
    headline: items.length ? `${ready} 门建议保留，${items.length - ready} 门需重摆` : '请先登记一个门位和对应的试推直线段',
    summary: '示意图中每列对应一条记录，横线是门宽，斜线沿试推方向到门线或记录终点。各列横向缩放以显示门位细节。',
    metrics: [
      {label: '净空不足', value: `${failedWidth} 门`, detail: `到门线但未留出 ${fixed(margin)} cm 净空`},
      {label: '推段不够', value: `${short} 门`, detail: '直线段没有跟踪到门线'},
      {label: '门位待核', value: `${invalid} 门`, detail: '缺少门位或轨迹读数'},
    ],
    findings,
    plot: {title: '门边净空与前段试推', unit: 'cm', variant: 'range', marks, ...(gates.length ? {layout: drawGates(gates)} : {})},
  }
}
