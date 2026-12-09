const test = require('node:test')
const assert = require('node:assert/strict')
const { collectValuation } = require('../utils/valuation-document')

function project(type, evidence, asOfDate = '2026-08-24') {
  const report = { status: 'rule_only', effectiveSource: 'rule', effectiveUnitPrice: 19000,
    target: { type, name: '海岸花园' }, evidence, dataQuality: { asOfDate } }
  return collectValuation({ valuationReport: report })
}
const observed = (kind, date, unitPrice, extra = {}) => ({ kind, date, unitPrice, ...extra })
const daily = (label, value, count) => ({ x: Date.parse(label + 'T00:00:00Z') / 86400000, label, value, count })

function mixedRecords() {
  return [
    observed('sale_deal', '2026-08-24', 22000), observed('sale_deal', '2026-08-01', 18000),
    observed('sale_deal', '2026/8/24', 26000), observed('listing', '2026-08-24T14:30:00+08:00', 19800),
    observed('auction_deal', '2026-08-24', 12800), observed('rent', '2026-08-24', 31.5),
    observed('rent', '2026-08-24', 32.5), observed('rent', '2026-08-24', 41),
    observed('sale_deal', '2026-08-25', 21000), observed('listing', '2026-02-30', 22300),
    observed('sale_deal', '2026-08-24', 0), observed('rent', '', 48),
    observed('peer_reference', '2026-08-24', 88888), observed('listing', '2026-08-24', 77777, { source: '内部核价' }),
    observed('community_reference', '2026-08-24', 99000)
  ]
}

for (const type of ['house', 'community']) {
  test(type + ' appendix projects dated transaction and asking medians independently of the rent scale', () => {
    const document = project(type, mixedRecords())
    const appendix = document.sections.find(s => s.number === '附录')
    const [prices, rents] = appendix.dateCharts
    assert.equal(appendix.dateCharts.length, 2)
    assert.deepEqual([prices.title, prices.unit, rents.title, rents.unit],
      ['成交与出售挂牌单价（按日期）', '元/㎡', '出租挂牌租金（按日期）', '元/㎡/月'])
    assert.deepEqual(prices.series, [
      { label: '普通成交', tone: 'sale', points: [daily('2026-08-01', 18000, 1), daily('2026-08-24', 24000, 2)] },
      { label: '出售挂牌', tone: 'listing', points: [daily('2026-08-24', 19800, 1)] },
      { label: '法拍成交', tone: 'auction', points: [daily('2026-08-24', 12800, 1)] }
    ])
    assert.deepEqual(rents.series, [{ label: '出租挂牌', tone: 'rent', points: [daily('2026-08-24', 32.5, 3)] }])
    assert.match(prices.subtitle, /当日同类收录记录的中位数.*3 条/)
    assert.match(rents.subtitle, /1 条/)
    assert.ok(appendix.items.some(item => item.label === '2026-08-25' && item.value.includes('21000')))
    assert.ok(appendix.items.some(item => item.label === '2026-02-30' && item.value.includes('22300')))
    assert.ok(document.sections.flatMap(s => s.charts || []).every(chart => !chart.series))
  })
}

test('one dated listing produces a single-group column chart, and invalid dates or prices cannot produce a chart', () => {
  const appendix = (records, cutoff) => project('community', records, cutoff).sections.find(s => s.number === '附录')
  const record = observed('listing', '2026-08-24', 19800)
  const summary = appendix([record]).dateCharts
  assert.deepEqual(summary.map(c => c.title), ['出售挂牌单价（按日期）'])
  assert.deepEqual(summary[0].series[0].points, [daily('2026-08-24', 19800, 1)])
  assert.deepEqual(appendix([record], '').dateCharts, [])
  assert.deepEqual(appendix([record], '2026-02-30').dateCharts, [])
  const invalid = [observed('rent', '2026-08', 30), observed('sale_deal', '2026-08-25', 14000),
    observed('auction_deal', '2026-08-01', Infinity), observed('listing', '2026-08-02', '19800')]
  assert.deepEqual(appendix(invalid).dateCharts, [])
})
