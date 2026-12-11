const test = require('node:test')
const assert = require('node:assert/strict')
const { collectValuation } = require('../utils/valuation-document')
const { investorText } = require('../utils/valuation-customer-text')
const { buildPages } = require('../utils/report-layout')

function frozen(type) {
  return { valuationId: 'historical-review', status: 'needs_review', effectiveSource: 'rule',
    effectiveUnitPrice: 20800, baselineUnitPrice: 20800, totalPriceYuan: type === 'house' ? 1996800 : null,
    target: { id: 'record-01', type, city: '珠海', name: '示例小区', areaSqm: type === 'house' ? 96 : null },
    modelUnitPrice: 88888, priceRange: { low: 88001, high: 89002 },
    modelEstimate: { unitPrice: 88888, priceRange: { low: 88001, high: 89002 }, summary: '内部候选文本88888元。',
      buyerAdvice: '候选买方意见', disposalAdvice: '候选处置意见',
      adjustments: [{ factor: '候选修正', description: '旧模型的独有解释。' }] },
    summary: '候选摘要', reviewReasons: ['初次估价88888元，待人工复核。'],
    warnings: ['AI意见待复核。', '本组样本只覆盖本小区。'],
    communityFacts: { propertyCompany: '物业名待核实', buildingCount: 12, parking: '1:1.2' },
    evidence: [{ kind: 'sale_deal', unitPrice: 20666, areaSqm: 91, date: '2026-08-20' }],
    knowledgeUsed: [{ title: '小区情况', summary: '小区有一处公共花园。另有会所待核实。' }],
    dataQuality: { asOfDate: '2026-08-24' }
  }
}
function printed(report) {
  const doc = collectValuation({ valuationReport: report })
  const ctx = { measureText(value) { return { width: 10 * Array.from(value).length } } }
  const pages = buildPages(ctx, doc)
  const text = pages.flatMap(page => page.commands.filter(c => c.type === 'text').map(c => c.text)).join('').replace(/[\s,]/g, '')
  return { doc, text }
}
for (const type of ['house', 'community']) {
  test(type + ' investor PDF includes only the adopted valuation and retains market records', () => {
    const report = frozen(type)
    const { doc, text } = printed(report)
    assert.deepEqual(doc.valuationSnapshot, report)
    assert.match(text, /20800/)
    assert.match(text, /20666/)
    assert.match(text, /2026-08-20/)
    assert.match(text, /公共花园/)
    assert.doesNotMatch(text, /88888|88001|89002|候选|独有解释|会所|物业名|待核|待复|待确认|人工核实|AI生成|已审核/)
    assert.ok(doc.chart.every(item => item.key !== 'model'))
  })
  test(type + ' adopted AI report retains independent facts, AI disclosure and price range', () => {
    const report = { ...frozen(type), status: 'model_estimate', effectiveSource: 'model', modelUnitPrice: 20800,
      baselineUnitPrice: 77777, summary: '最近成交面积91㎡。该楼栋处于重点学区，尚待人工复核。实际成交资料共两笔。',
      priceRange: { low: 20123, high: 21123 }, modelEstimate: { unitPrice: 20800 },
      buyerAdvice: '合同中约定车位使用期限。' }
    const { text } = printed(report)
    assert.match(text, /最近成交面积91㎡/)
    assert.match(text, /实际成交资料共两笔/)
    assert.match(text, /AI生成/)
    assert.match(text, /20123.*21123/)
    assert.doesNotMatch(text, /重点学区|待人工|复核|已审核|77777|规则测算价/)
  })
}

test('review and unconfirmed qualifiers never turn into an unconditional factual claim', () => {
  for (const review of ['待复核', '待人工复核', '待审核', '未经核实', '需进一步核验', '已审核']) {
    assert.equal(investorText('临近公园。可就读名校（' + review + '）。公交站约300米。'), '临近公园。公交站约300米。')
  }
  assert.equal(investorText('车位比待核 · 建筑面积96㎡'), '建筑面积96㎡')
  assert.equal(investorText('贷款以银行审批为准。贷款申请仍在银行审批中。'), '贷款以银行审批为准。贷款申请仍在银行审批中。')
})

test('a community archive with no adopted price preserves market observations without a fictitious headline', () => {
  const report = { ...frozen('community'), effectiveSource: null, effectiveUnitPrice: 99777,
    status: 'needs_review', market: { phaseGroups: [{ saleCount: 0, listingCount: 1, listingMedian: 27500 }] } }
  const { doc, text } = printed(report)
  assert.deepEqual(doc.chart, [])
  assert.doesNotMatch(text, /99777|88888|88001|89002/)
  assert.match(text, /本次未形成小区估价/)
  assert.match(text, /期区未载明.*产品类型未载明.*27500/)
  assert.match(text, /20666/)
})
