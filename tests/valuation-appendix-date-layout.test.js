const test = require('node:test')
const assert = require('node:assert/strict')
const { buildPages } = require('../utils/report-layout.js')

const context = { measureText(text) { return { width: Array.from(text).length * 11 } } }
const row = (group, label) => ({ group, label, value: '原有明细' })
function series(title, unit, tone) {
  return { title, unit, series: [{ label: '样本', tone, points: [
    { x: 20660, label: '2026-07-26', value: 15800, count: 2 }
  ] }] }
}
const sale = series('买卖单价（按日期）', '元/㎡', 'sale')
const rent = series('出租挂牌租金（按日期）', '元/㎡/月', 'rent')
function pagesWith(items, dateCharts) {
  return buildPages(context, {
    reportKind: '估价报告', valuationSnapshot: { target: { type: 'house' } },
    sections: [{ number: '附录', title: '市场参考明细', items, dateCharts }]
  })
}
function labels(pages) {
  return pages.flatMap(page => page.commands.filter(c => c.type === 'text').map(c => c.text))
}

test('appendix date bars appear together in the chart section and all original rows stay in the appendix', () => {
  const items = [row('房屋条件分析', '已记录条件'), row('小区价格统计', '成交均价'), row('小区价格统计', '平均租金'),
    row('普通成交', '成交记录甲'), row('出租挂牌', '出租记录乙')]
  const pages = pagesWith(items, [sale, rent])
  assert.deepEqual(pages.map(p => p.section), ['市场参考明细', '市场图表'])
  const order = ['已记录条件', '成交均价', '平均租金', '成交记录甲', '出租记录乙', sale.title, rent.title]
  assert.deepEqual(labels(pages).filter(text => order.includes(text)), order)
  assert.equal(pages[0].commands.filter(c => c.role === 'dateBar').length, 0)
  assert.equal(pages[1].commands.filter(c => c.role === 'dateBar').length, 2)
  for (const page of pages) {
    assert.ok(page.commands.filter(c => c.role === 'dateBar').every(c => c.y + c.h < 990))
  }
})

test('an archive without summary statistics keeps its dated evidence and dedicated chart', () => {
  const pages = pagesWith([row('房屋条件分析', '已记录条件'), row('普通成交', '成交记录甲')], [sale])
  const order = ['已记录条件', '成交记录甲', sale.title]
  assert.deepEqual(labels(pages).filter(text => order.includes(text)), order)
})

test('an archive with no drawable dates preserves the text layout exactly', () => {
  const items = [row('小区价格统计', '挂牌均价'), row('出售挂牌', '原挂牌记录')]
  assert.deepEqual(pagesWith(items, [{ ...sale, series: [] }]), pagesWith(items))
})
