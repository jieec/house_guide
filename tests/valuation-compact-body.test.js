const test = require('node:test')
const assert = require('node:assert/strict')
const { planCompactBody } = require('../utils/valuation-compact-body')

const font = (point, bold) => (bold ? 'bold ' : '') + point + 'px sans-serif'
function context() {
  return { measureText(s) {
    const size = Number(this.font.match(/(\d+)px/)[1])
    return { width: Array.from(s).reduce((sum, ch) => sum + (ch.codePointAt(0) > 255 ? size : .56 * size), 0) }
  } }
}
const settings = { width: 666, firstHeight: 125, pageHeight: 195 }
const item = (group, label, value, note = '') => ({ group, label, value, note })
const section = (number, title, items) => ({ number, title, items })

test('compact body shares pages between chapters, prints short facts in pairs and retains every original field', () => {
  const chapters = [
    section('01', '房屋信息', [item('房屋属性', '楼层', '中层'), item('房屋属性', '户型', '三室两厅')]),
    section('04', '购置预算', [item('贷款测算', '贷款本金', '119 万元', '首付三成'),
      item('交易税费', '契税', '17,000 元', '税率 1%')]),
    section('附录', '市场参考明细', Array.from({ length: 9 }, (_, i) =>
      item('出售挂牌', '2026-08-24', (17000 + i) + ' 元/㎡ · 96 ㎡', '楼层档匹配 · 面积接近')))
  ]
  const pages = planCompactBody(context(), font, chapters, settings)
  assert.ok(pages[0].sections.includes('房屋信息') && pages[0].sections.includes('购置预算'))
  assert.equal(pages[0].commands.some(c => c.text === '01  房屋信息'), false)
  const texts = pages.flatMap(p => p.commands.filter(c => c.type === 'text'))
  const fields = chapters.flatMap(s => s.items.flatMap(row => [row.label, row.value, row.note].filter(Boolean)))
  for (const value of new Set(fields)) {
    assert.equal(texts.filter(c => c.text === value).length, fields.filter(v => v === value).length, value)
  }
  const floor = texts.find(c => c.text === '中层'), rooms = texts.find(c => c.text === '三室两厅')
  assert.equal(floor.y, rooms.y)
  assert.ok(rooms.x > floor.x + 200)
  pages.forEach((p, i) => {
    assert.ok(p.height <= (i ? settings.pageHeight : settings.firstHeight))
    assert.ok(p.commands.filter(c => c.type === 'text').every(c => c.y + c.size <= p.height))
  })
})

test('long unbroken descriptions continue without losing characters or drawing over the footer', () => {
  const description = '可比房源条件需要逐项核对。'.repeat(80)
  const sections = [section('02', '估价结果', [item('价格判断', '长段落', description)])]
  const options = { width: 320, firstHeight: 90, pageHeight: 170 }
  const pages = planCompactBody(context(), font, sections, options)
  assert.ok(pages.length >= 3)
  const text = pages.flatMap(p => p.commands.filter(c => c.type === 'text' && !['长段落', '价格判断'].includes(c.text)))
  assert.equal(text.map(c => c.text).join(''), description)
  assert.ok(pages.every(p => p.sections.includes('估价结果') && p.commands.some(c => c.text === '价格判断')))
  assert.ok(pages.slice(1).every(p => p.continued && p.height <= options.pageHeight))
})
