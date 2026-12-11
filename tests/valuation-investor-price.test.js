const test = require('node:test')
const assert = require('node:assert/strict')
const { collectValuation } = require('../utils/valuation-document')
const { investorPriceText } = require('../utils/valuation-price-prose')

function fixture(type) {
  return {
    status: 'rule_only', effectiveSource: 'rule', effectiveUnitPrice: 22840, baselineUnitPrice: 22840,
    totalPriceYuan: type === 'house' ? 2192640 : null,
    target: { type, name: '海岸花园', attributes: { rooms: '3室2厅' } },
    market: { listingSampleCount: 1, listingMedian: 17978, listingAvg: 17978 },
    baseline: { marketBase: 22777, marketValue: 22840, incomeValue: 19367, incomeWeight: 0, marketComponents: [
      { source: '平台小区参考价', unitPrice: 24834, weight: .7 },
      { source: '单套挂牌参考价', unitPrice: 17978, weight: .3 }
    ], feature: { adjustmentPct: '0.3%', contributions: [
      { label: '区位配套', detail: '公园217米', percentagePoints: .275 }
    ] } },
    evidence: [{ kind: 'sale_deal', unitPrice: 13301, areaSqm: 172.93, date: '2026-07-29' }]
  }
}
const publicRows = r => collectValuation({ valuationReport: r }).sections.flatMap(s => s.items)
  .map(row => [row.group, row.label, row.value, row.note].filter(Boolean).join(' ')).join('\n')

for (const type of ['house', 'community']) {
  test(type + ' investment report shows the observed prices and direction without the formula', () => {
    const r = fixture(type)
    const text = publicRows(r)
    assert.match(text, /估价依据.*平台小区参考价 24834 元\/㎡.*单套挂牌参考价 17978 元\/㎡/)
    assert.match(text, /区位配套.*公园217米.*对房价有支撑/)
    assert.match(text, /13301 元\/㎡/)
    assert.match(text, /22840 元\/㎡/)
    assert.doesNotMatch(text, /价格是怎么算的|70%|30%|22777|19367|0.275|0.3%|×|占基础单价/)
    assert.equal(r.baseline.marketComponents[0].weight, .7)
  })
}

test('old fallback inputs keep the real asking observation distinct from its discounted internal value', () => {
  const r = fixture('house')
  r.market.listingP25 = 15000
  r.baseline.marketComponents = [{ source: '挂牌P25×95%', unitPrice: 14250, weight: 1 }]
  const text = publicRows(r)
  assert.match(text, /估价依据.*挂牌较低四分之一分界价 15000 元\/㎡/)
  assert.doesNotMatch(text, /×95%|14250/)
  delete r.market.listingP25
  assert.doesNotMatch(publicRows(r), /14250/)
})

test('investor prose removes archived price formulas while keeping adjacent market evidence and budget facts', () => {
  const clean = investorPriceText('同户型收录 3 笔成交。均价 24,834 元/㎡×70% + 挂牌 17,978 元/㎡×30%，特征修正 +0.3%。挂牌价低于本套估价 12%，首付 30%，贷款年利率 3.6%。')
  assert.equal(clean, '同户型收录 3 笔成交。挂牌价低于本套估价 12%，首付 30%，贷款年利率 3.6%。')
  assert.equal(investorPriceText('工抵参考价（备案价×折扣）'), '工抵参考价')
  const real = '2026/08/24 记录成交单价 19,000 元/㎡，挂牌下调3%，房龄10年；年租金回报约 2.5%。'
  assert.equal(investorPriceText(real), real)
  assert.equal(investorPriceText('成交量同比增加2个百分点'), '成交量同比增加2个百分点')
  for (const observed of ['业主已将挂牌价下调12%', '同一套房挂牌价从180万下调至165万',
    '出售挂牌调价幅度为12%', '业主报价下调12个百分点']) {
    assert.equal(investorPriceText(observed), observed)
  }
  for (const formula of ['按权重 70% 与 30% 取得基价', '0.7*24834+0.3*17978=22777', '估价基准＝基础单价乘以调整系数', '挂牌中位占基础单价的30%']) {
    assert.equal(investorPriceText(formula), '')
  }
})
