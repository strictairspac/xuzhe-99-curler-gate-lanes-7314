import type { Field, Item } from '../core/types'
export const fields: Field[] = [
  {key: 'gateDepth', label: '发壶线至门线', type: 'number', unit: 'cm', min: 15, max: 220, step: 1},
  {key: 'gateAngle', label: '门中心方位角', type: 'number', unit: '°', min: -45, max: 45, step: 0.1},
  {key: 'halfAngle', label: '门位半张角', type: 'number', unit: '°', min: 0.5, max: 30, step: 0.1},
  {key: 'release', label: '发壶点左右偏移', type: 'number', unit: 'cm', min: -40, max: 40, step: 0.1},
  {key: 'heading', label: '试推方向角', type: 'number', unit: '°', min: -60, max: 60, step: 0.1},
  {key: 'travel', label: '已跟踪的直线长度', type: 'number', unit: 'cm', min: 1, max: 260, step: 0.1},
]
function attempt(id: string, name: string, group: string, gateDepth: number, gateAngle: number, halfAngle: number,
  release: number, heading: number, travel: number, note: string): Item {
  return {id, name, group, note, values: {gateDepth, gateAngle, halfAngle, release, heading, travel}}
}
export const seedRecords: Item[] = [
  attempt('C1', '中央热身门', '初学门位', 65, 0, 7, 0, 0.8, 85, '中央有双条胶带，记录贴内侧。'),
  attempt('C2', '右侧方向门', '初学门位', 82, 12, 5, 1, 11.5, 97, '右侧位置比中央门略远。'),
  attempt('C3', '左侧窄门', '进阶门位', 90, -15, 3, -0.8, -14.2, 110, '两边胶带的内沿靠近。'),
  attempt('C4', '右斜擦门', '进阶门位', 72, 14, 4, -1, 18, 90, '试推时已靠近右门边。'),
  attempt('C5', '深门早停', '进阶门位', 120, 3, 5, 0.2, 3, 96, '直线段末端距深门尚有一截。'),
  attempt('C6', '斜出扇角', '进阶门位', 98, -11, 4, 4, -3, 120, '轨迹偏右，目测没有过门。'),
  attempt('C7', '短桌练习门', '初学门位', 55, -5, 6, -0.5, -5.2, 72, '短桌用同一批练习壶。'),
]
