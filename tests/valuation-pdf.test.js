const test = require('node:test')
const assert = require('node:assert/strict')
const exporter = require('../utils/report-export')
const layout = require('../utils/report-layout')
const { createFinanceDraft, confirmFinance } = require('../utils/report-finance')
const { toValuationView } = require('../utils/valuation-result')
const { createValuationService } = require('../cloudfunctions/aiChat/lib/service')
const { memoryDb } = require('../cloudfunctions/aiChat/test/helpers/memory-db')

function fixture(extra = {}) {
  return {
    valuationId: 'demo-report-normal-001', status: 'model_estimate', isDemo: true,
    target: { type: 'house', id: 'demo-house-001', name: '演示云栖花园', city: '示例城市', district: '示例区域', propertyType: '住宅', areaSqm: 90, listingUnitPrice: 27800, attributes: { floor: 12, totalFloors: 26, rooms: 3, orientation: '南', decoration: '精装' }, overrides: {} },
    baselineUnitPrice: 25000, modelUnitPrice: 26000, effectiveUnitPrice: 26000, effectiveSource: 'model', totalPriceYuan: 2340000,
    priceRange: { low: 25000, high: 27000 },
    modelEstimate: { unitPrice: 26000, totalPriceYuan: 2340000, priceRange: { low: 25000, high: 27000 }, adjustments: [{ factor: '可比成交', description: '结合所给成交案例形成参考价格。', evidenceIds: ['ev_demo_1'] }], evidenceIds: ['ev_demo_1'], buyerAdvice: '核实房屋现状后结合报价商议。', disposalAdvice: '核实交付条件，按市场参考定位处置。', summary: '演示房源的结构化估价结果。', missingFields: [] },
    buyerAdvice: '核实房屋现状后结合报价商议。', disposalAdvice: '核实交付条件，按市场参考定位处置。', summary: '演示房源的结构化估价结果。',
    evidence: [{ id: 'ev_demo_1', kind: 'sale_deal', unitPrice: 25800, areaSqm: 89, date: '2026-11-10', source: '本地演示成交样本', url: '' }],
    missingFields: [], warnings: [], reviewReasons: [], fallbackReason: null,
    versions: { provider: 'local-demo', model: 'fixture-v1', prompt: 'valuation-json-v1', rule: 'baseline-v1', config: 'demo-config-v1', knowledge: 'demo-knowledge-v1' },
    generatedAt: '2026-11-17T08:00:00.000Z', dataQuality: { asOfDate: '2026-11-17' },
    ...extra
  }
}
function withBudget(valuationReport) {
  const data = { valuationReport, financeDraft: { ...createFinanceDraft(valuationReport), priceWan: '234', deedRate: '1', vatRate: '0', incomeRate: '1' } }
  data.financeConfirmation = confirmFinance(data)
  return data
}
function measureContext() {
  return { font: '', measureText(text) { const size = Number((this.font.match(/(\d+)px/) || [0, 18])[1]); return { width: Array.from(String(text)).reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? size : size * .56), 0) } } }
}
function allText(data) {
  return data.sections.flatMap(section => section.items.map(item => [item.label, item.value, item.note].join(' '))).join('\n')
}
// Chart units and shared observation dates are printed once in the panel header.
function chartRecords(section) {
  return (section.charts || []).flatMap(chart => (chart.rows || chart.points).map(row =>
    readable([chart.title, chart.subtitle, row.label, row.detail, row.value + chart.unit].join(' '))))
}
function hasSection(page, title) { return page.section === title || page.sections?.includes(title) }
function paintedText(pages) {
  return pages.flatMap(page => page.commands.filter(c => c.type === 'text').map(c => c.text)).join('')
}
function displaysChartPrice(pages, value, unit) {
  return pages.filter(page => page.section === '市场图表').some(page => {
    const labels = page.commands.filter(c => c.type === 'text').map(c => readable(c.text))
    return labels.includes(String(value)) && labels.some(label => label.endsWith(unit))
  })
}
function readable(text) { return text.replace(/[\s,，]/g, '') }
function headlineNumbers(page) {
  return page.commands.filter(c => c.type === 'text' && c.size >= 30 && /\d/.test(c.text))
}
function checkHousePrices(page, expectedTotalWan, expectedUnit) {
  const headlines = headlineNumbers(page)
  const total = headlines.find(c => readable(c.text) === expectedTotalWan)
  const unit = headlines.find(c => readable(c.text) === expectedUnit)
  assert.ok(total && total.bold && total.size >= 60, 'adopted prediction total must be the largest headline')
  assert.ok(unit && unit.size >= 32 && unit.size < total.size, 'adopted unit price must be secondary to the total')
  assert.ok(headlines.every(c => c === total || c === unit), 'asking prices and other numeric figures must stay out of the headline')
  const text = paintedText([page])
  assert.ok(text.includes('预测总价') && text.includes('万元') && text.includes('预测单价') && text.includes('元/㎡'))
}
function noPendingLabels(text) {
  assert.doesNotMatch(readable(text), /待核实|待复核|待人工复核|待核验|待核对|待补充|暂无数据|暂无资料/)
}
function noInternalReferences(text) {
  const forbidden = /(?:ev|h|c|k|v|db)_[a-z0-9_]+|https?:\/\/|\bhouses\b|\bcommunities\b|sourceRecordId|evidenceIds|KNOWLEDGE_SOURCE_MISSING|MODEL_TIMEOUT|valuation-json-v|baseline-v|引用证据|源记录|快照|复核阈值/i
  const found = text.match(forbidden)
  assert.ok(!found, found && 'Printed internal term: ' + found[0])
}


test('structured collector uses one valuation snapshot and never reads legacy local forms', () => {
  global.wx = { getStorageSync() { throw new Error('legacy storage must not be read') } }
  const original = fixture()
  const data = exporter.collect({ data: { valuationReport: original, evalPer: 999999, item: { title: 'STALE_PRIVATE_STATE' }, report: { prices: [{ value: '999999' }] } } })
  assert.equal(data.valuationSnapshot.totalPriceYuan, 2340000)
  assert.equal(data.valuationSummary.unitPrice, '26000')
  assert.equal(data.valuationSummary.totalPrice, '2340000 元')
  assert.equal(allText(data).includes('999999'), false)
  assert.equal(allText(data).includes('STALE_PRIVATE_STATE'), false)
  assert.equal(allText(data).includes('[object Object]'), false)
  original.effectiveUnitPrice = 1
  original.target.areaSqm = 1
  assert.equal(data.valuationSnapshot.effectiveUnitPrice, 26000)
  assert.equal(data.valuationSnapshot.target.areaSqm, 90)
})

test('only the adopted rule price reaches the house PDF when there is an unapproved candidate', () => {
  const data = exporter.collect({ data: { valuationReport: fixture({ status: 'needs_review', effectiveUnitPrice: 25000, effectiveSource: 'rule', totalPriceYuan: 2250000, priceRange: null, buyerAdvice: null, disposalAdvice: null, summary: null, reviewReasons: ['偏离阈值待校准'] }) } })
  assert.equal(data.valuationSummary.unitPrice, '25000')
  assert.equal(data.valuationSummary.totalPrice, '2250000 元')
  const pages = layout.buildPages(measureContext(), data)
  checkHousePrices(pages[0], '225.00', '25000')
  assert.ok(displaysChartPrice(pages, 25000, '元/㎡'))
  assert.ok(data.sections[1].items.some(item => readable(item.value).includes('25000元/㎡') && readable(item.note).includes('2250000元')),
    'the original adopted-price row accompanies the comparison chart')
  assert.doesNotMatch(readable(paintedText(pages)), /26000|27000|AI参考区间/)
  noPendingLabels(paintedText(pages))
  noInternalReferences(paintedText(pages))
})

test('the PDF preserves the exact adopted total and keeps unadopted figures in the stored record', () => {
  const r = fixture({ status: 'needs_review', isDemo: false, baselineUnitPrice: 18951,
    modelUnitPrice: 15900, effectiveUnitPrice: 18951, effectiveSource: 'rule', totalPriceYuan: 1819296,
    priceRange: null, buyerAdvice: null, disposalAdvice: null, summary: null,
    reviewReasons: ['价格偏离复核阈值尚未校准，模型候选价需人工复核', '关键房源信息待核实：总楼层、是否有人占用或出租'] })
  r.target.areaSqm = 96
  r.modelEstimate = { ...r.modelEstimate, unitPrice: 15900, totalPriceYuan: 1526400, priceRange: { low: 14800, high: 17200 } }
  const data = exporter.collect({ data: { valuationReport: r, area: 999, evalPer: 999999 } })
  const pages = layout.buildPages(measureContext(), data)
  const detailPages = pages.filter(page => hasSection(page, data.sections[1].title))
  const details = readable(paintedText(detailPages))
  const adoptedRow = data.sections[1].items.find(item => readable(item.value) === '18951元/㎡')
  assert.ok(adoptedRow && readable(adoptedRow.note).includes('1819296元'), 'keep the exact adopted total beside its unit price in the original detail row')
  assert.ok(details.includes('1819296元') && details.includes('18951元/㎡') && displaysChartPrice(pages, 18951, '元/㎡'), 'print the detail and the graph')
  const rendered = readable(paintedText(pages))
  assert.doesNotMatch(rendered, /1526400|15900|14800|17200|999999/)
  noPendingLabels(rendered)
  assert.deepEqual(data.valuationSnapshot.modelEstimate, r.modelEstimate)
  checkHousePrices(pages[0], '181.93', '18951')
  noInternalReferences(paintedText(pages))
  assert.equal(pages.some(page => page.commands.some(c => c.text === '演示数据 · 仅用于功能验证')), false)
})

test('the page retains the model candidate while the PDF presents the adopted price from the current cloud rule', async () => {
  const communityId = 'c-merge-fixture'
  const house = { city: '珠海', community: '示例小区', communityId, category: '二手房', propertyType: '住宅' }
  const db = memoryDb({
    communities: [{ _id: communityId, city: house.city, community: house.community, propertyType: '住宅',
      deals: { count: 3, avg_unit_price: 25500 }, reference: { beian_price: 25000 } }],
    houses: [{ ...house, _id: 'target', area_sqm: 90, floor: 5, total_floors: 18, rooms: '3室',
      orientation: '南', decoration: '精装', occupancy: '空置', unit_price: 28000 },
    { ...house, _id: 'listing-a', unit_price: 26000 },
    { ...house, _id: 'listing-b', unit_price: 30000 }],
    ai_config: [{ _id: 'main', maxDeviationRatio: 0.1 }]
  })
  const service = createValuationService({
    db, environment: { DEEPSEEK_KEY: 'TEST_ONLY' }, now: () => new Date('2026-11-18T08:00:00Z'),
    generate: async ({ context }) => ({
      estimate: {
        unitPrice: 25550, priceRange: { low: 24500, high: 26500 }, adjustments: [],
        evidenceIds: [context.evidence.find(item => item.kind === 'listing').id],
        buyerAdvice: '检查实际房况。', disposalAdvice: '核对交付条件。', missingFields: [], summary: '根据两条挂牌比较。'
      }, usage: {}
    })
  })
  const result = await service.handle({
    action: 'createEvaluation', targetType: 'house', houseId: 'target', requestId: 'pdf-current-rule'
  }, 'fixture-user')
  assert.equal(result.ok, true)
  const r = result.report
  assert.equal(r.baseline.marketValue, 27769)
  assert.equal(r.baselineUnitPrice, 25000)
  assert.equal(r.status, 'needs_review')
  assert.ok(r.reviewReasons.some(reason => reason.includes('备案')))
  assert.equal(toValuationView(r).effectivePrice, '25,000')
  assert.equal(toValuationView(r).candidatePrice, '25,550')

  const data = exporter.collect({ data: { valuationReport: r, report: { evaluation: 12345 } } })
  assert.equal(data.valuationId, r.valuationId)
  assert.equal(data.valuationSummary.unitPrice, '25000')
  assert.equal(data.valuationSummary.totalPrice, '2250000 元')
  const detail = readable(paintedText(layout.buildPages(measureContext(), data)))
  assert.doesNotMatch(detail, /历史估价/, 'a new report uses the current cloud rule')
  assert.match(detail, /2250000元/)
  assert.match(detail, /普通成交均价25500元\/㎡/)
  assert.doesNotMatch(detail, /2299500元|25550元\/㎡|24500元\/㎡|26500元\/㎡/)
  noPendingLabels(detail)
  assert.equal(data.valuationSnapshot.versions.rule, r.versions.rule)
  noInternalReferences(detail)
})

test('AI disclosure follows the content printed on each exported page', () => {
  for (const [type, status, source, hasAi] of [
    ['house', 'model_estimate', 'model', true],
    ['community', 'needs_review', 'rule', false],
    ['house', 'needs_review', 'rule', false],
    ['community', 'rule_only', 'rule', false]
  ]) {
    const report = fixture({ isDemo: false, status, effectiveSource: source })
    if (status === 'rule_only') Object.assign(report, { modelEstimate: null, modelUnitPrice: null })
    report.target.type = type
    const pages = layout.buildPages(measureContext(), exporter.collect({ data: withBudget(report) }))
    for (const page of pages) {
      const text = paintedText([page])
      assert.equal(page.commands.some(c => c.text === 'AI生成'), hasAi)
      assert.ok(text.includes('仅供参考'))
      assert.doesNotMatch(text, /待复核|人工核实/)
    }
  }
})

test('community reports retain verified and unknown phase groups with sale and listing figures separate', () => {
  const r = fixture({ isDemo: false, market: {
    phaseGroups: [
      { phase: '二期', product: '普通住宅', areaBand: '90–不足120㎡', saleCount: 1, saleMedian: 18000, listingCount: 2, listingMedian: 19500 },
      { phase: null, product: null, saleCount: 0, listingCount: 1, listingMedian: 27500 }
    ],
    trendInfo: { saleCount: 1, quarters: [{ period: '2026-Q2', count: 1, medianUnitPrice: 18000 }], hasThreeYearCoverage: false }
  } })
  r.target.type = 'community'
  const doc = exporter.collect({ data: { valuationReport: r } })
  const content = readable(allText(doc))
  assert.match(content, /二期·普通住宅·90–不足120㎡普通成交1笔单价18000元\/㎡；出售挂牌2套中位单价19500元\/㎡/)
  assert.match(content, /普通成交0笔；出售挂牌1套单价27500元\/㎡/)
  assert.doesNotMatch(content, /期区待核|产品类型待核/)
  assert.match(content, /2026年第2季度1笔成交单价18000元\/㎡/)
  assert.doesNotMatch(content, /2026年第[134]季度|预测涨幅/)
})

test('report charts use only dated public observations up to the snapshot and preserve the full record list', () => {
  const observations = [
    ['2026-07-30', 18000], ['2026-07-21', 17000], ['2026-07-21', 21000], ['2026-07-21', 15000],
    ['2026-02-30', 24000], ['', 25000], ['2026-11-18', 26000]
  ].map(([date, unitPrice], i) => ({ id: 'sample' + i, kind: 'sale_deal', date, unitPrice }))
  const quarterly = [
    ['2026-Q3', 3, 18000], ['2025-Q4', 4, 16500], ['2026-Q2', 0, 22222], ['2027-Q1', 2, 30000]
  ].map(([period, count, medianUnitPrice]) => ({ period, count, medianUnitPrice }))
  const report = fixture({ evidence: [...observations, { id: 'internal', kind: 'peer_reference', date: '2026-07-30', unitPrice: 88888 }],
    market: { trendInfo: { quarters: quarterly } } })
  const doc = exporter.collect({ data: withBudget(report) })
  const appendix = doc.sections.find(section => section.number === '附录')
  const daily = appendix.charts.find(chart => chart.period === 'day')
  assert.deepEqual(daily.points.map(p => [p.label, p.value, p.count]), [['2026-07-21', 17000, 3], ['2026-07-30', 18000, 1]])
  assert.equal(daily.points[1].x - daily.points[0].x, 9)
  assert.ok(daily.subtitle.includes('另 3 条'))
  for (const record of observations) assert.ok(appendix.items.some(item => readable(item.value).includes(String(record.unitPrice))))
  const trend = doc.sections.flatMap(section => section.charts || []).find(chart => chart.period === 'quarter')
  assert.deepEqual(trend.points.map(p => [p.label, p.value, p.count]), [['2025-Q4', 16500, 4], ['2026-Q3', 18000, 3]])
  assert.equal(trend.points[1].x - trend.points[0].x, 3)
  assert.ok(!JSON.stringify(doc.sections).includes('88888'))
})

test('a community quote uses a unit price and labels a separately entered homebuying budget', () => {
  const r = fixture({ communityFacts: { buildingCount: 19 } })
  r.target.type = 'community'
  r.target.areaSqm = null
  r.totalPriceYuan = null
  const doc = exporter.collect({ data: withBudget(r) })
  const facts = new Map(doc.keyFacts)
  assert.equal(facts.get('小区楼栋'), '19 栋')
  assert.equal(facts.has('所在楼层'), false)
  assert.match(paintedText(layout.buildPages(measureContext(), doc).slice(0, 1)), /小区参考单价/)
  assert.match(allText(doc), /小区估价提供每平方米参考单价。本节以用户确认的拟购总价计算月供和税费/)
  assert.match(allText(doc), /拟购预算总价/)
})

test('timeout fallback and insufficient evidence do not fabricate model advice or zero price', () => {
  const fallback = exporter.collect({ data: { valuationReport: fixture({ status: 'rule_only', effectiveUnitPrice: 25000, effectiveSource: 'rule', totalPriceYuan: 2250000, modelUnitPrice: null, modelEstimate: null, priceRange: null, buyerAdvice: null, disposalAdvice: null, summary: null, fallbackReason: 'MODEL_TIMEOUT' }) } })
  const fallbackText = paintedText(layout.buildPages(measureContext(), fallback))
  noInternalReferences(fallbackText)
  checkHousePrices(layout.buildPages(measureContext(), fallback)[0], '225.00', '25000')
  assert.doesNotMatch(fallbackText, /模型超时|AI估价超时/)
  noPendingLabels(fallbackText)
  assert.match(readable(fallbackText), /25000元\/㎡/)
  assert.equal(fallback.valuationSnapshot.fallbackReason, 'MODEL_TIMEOUT')
  const empty = exporter.collect({ data: { valuationReport: fixture({ status: 'insufficient_data', baselineUnitPrice: null, effectiveUnitPrice: null, effectiveSource: null, totalPriceYuan: null, modelUnitPrice: null, modelEstimate: null, priceRange: null, evidence: [] }) } })
  assert.equal(empty.chart.some(row => row.value === '0'), false)
  const emptyText = paintedText(layout.buildPages(measureContext(), empty))
  assert.match(emptyText, /未(?:生成|形成|计算|得出|出具|提供)(?:价格)?(?:预测|估价)|无估价|没有.*估价|资料不足|无法估价/)
  assert.equal(headlineNumbers(layout.buildPages(measureContext(), empty)[0]).length, 0)
  noPendingLabels(emptyText)
  noInternalReferences(emptyText)

  const stale = fixture({ status: 'insufficient_data', effectiveUnitPrice: 53421, totalPriceYuan: 4807890 })
  const incomplete = exporter.collect({ data: { valuationReport: stale } })
  const incompletePages = layout.buildPages(measureContext(), incomplete)
  assert.equal(headlineNumbers(incompletePages[0]).length, 0, 'a stale price cannot be a headline when no estimate was issued')
  assert.doesNotMatch(readable(paintedText(incompletePages)), /53421|4807890/)
})

test('missing house area and community reports never borrow a mean area to calculate total', () => {
  const missing = fixture()
  missing.target.areaSqm = null
  missing.totalPriceYuan = null
  missing.missingFields = ['areaSqm']
  const data = exporter.collect({ data: { valuationReport: missing, area: 120, report: { averageArea: 120 } } })
  const first = layout.buildPages(measureContext(), data)[0]
  assert.ok(headlineNumbers(first).some(c => readable(c.text) === '26000'))
  assert.doesNotMatch(paintedText([first]), /预测总价|312\.00|暂无数据/)
  const community = fixture()
  community.target.type = 'community'
  community.target.areaSqm = null
  community.totalPriceYuan = null
  const communityData = exporter.collect({ data: { valuationReport: community } })
  assert.equal(communityData.reportKind, '小区参考估价报告')
  assert.equal(communityData.valuationSummary.totalPrice, '小区参考，不计算总价')
})

test('long predicted prices remain in their columns without splitting the number', () => {
  const report = fixture({ effectiveUnitPrice: 250000, totalPriceYuan: 1000000000 })
  report.target.areaSqm = 4000
  const ctx = measureContext()
  const first = layout.buildPages(ctx, exporter.collect({ data: { valuationReport: report } }))[0]
  const total = headlineNumbers(first).find(c => Number(readable(c.text)) === 100000)
  const unit = headlineNumbers(first).find(c => Number(readable(c.text)) === 250000)
  assert.ok(total && unit, 'both amounts must be intact on the first page')
  ctx.font = total.size + 'px sans-serif'
  assert.ok(total.x + ctx.measureText(total.text).width < unit.x, 'long total should not run into the unit price')
  ctx.font = unit.size + 'px sans-serif'
  assert.ok(unit.x + ctx.measureText(unit.text).width <= layout.width - 40, 'unit price fits the page')
})

test('every dynamically paginated page retains the demo label and long text remains intact', () => {
  const r = fixture()
  r.summary = '房源的房屋性质为住宅。'.repeat(600) + '建筑面积为九十平方米。'
  const data = exporter.collect({ data: { valuationReport: r } })
  const pages = layout.buildPages(measureContext(), data)
  assert.ok(pages.length > 1 && new Set(pages.map(p => p.sheet)).size <= 6)
  assert.ok(pages.every(page => page.commands.some(command => command.type === 'text' && command.text === '演示数据 · 仅用于功能验证')))
  assert.ok(paintedText(pages).includes('建筑面积为九十平方米。'))
  for (const page of pages) for (const command of page.commands) {
    if (command.type === 'rect') assert.ok(command.y >= 0 && command.y + command.h <= layout.height)
    else assert.ok(command.y >= 0 && command.y + command.size <= layout.height)
  }
})

test('legacy form exports remain compatible when there is no structured report', () => {
  global.wx = { getStorageSync: key => key === 'basic' ? { communityName: '旧表单小区', avgPrice: 12345 } : {} }
  const data = exporter.collect({ data: { form: { communityName: '旧表单小区' } } })
  assert.equal(data.title, '旧表单小区')
  assert.equal(data.sections.length, 4)
  assert.equal(data.valuationSnapshot, undefined)
})

test('house and community PDF pages retain subject prices and omit internal peer prices, differences and historical AI commentary', () => {
  for (const type of ['house', 'community']) {
    const r = fixture({ internalPeerCheck: { unitPrice: 87654 }, market: { communityAvg: 25432 },
      summary: '竞品参考价为 87654 元/㎡。与其相差 1234 元/㎡。',
      buyerAdvice: '刚需：周边可比小区均价为87654元/㎡。改善：请核实交付日。',
      warnings: ['内部核价差额为 1234 元/㎡。'] })
    r.target.type = type
    r.evidence.push({ id: 'internal', kind: 'peer_reference', unitPrice: 87654, date: '2026-10-12' })
    r.evidence.push({ id: 'comparison', kind: 'sale_deal', source: '竞品成交', unitPrice: 87654, date: '2026-10-12' })
    r.modelEstimate.adjustments.push({ factor: '竞品差额', description: '1234 元/㎡' })
    const data = exporter.collect({ data: withBudget(r) })
    const text = readable(paintedText(layout.buildPages(measureContext(), data)))
    assert.doesNotMatch(text, /87654|1234元|竞品|内部核价|peer_reference|周边可比小区均价/)
    for (const visible of ['26000', '25800', '25432']) assert.ok(text.includes(visible), visible)
    if (type === 'community') assert.ok(text.includes('请核实交付日'))
    assert.equal(data.valuationSnapshot.internalPeerCheck, undefined)
  }
})

test('legacy PDF omits stored competitor fields, report rows and chart prices', () => {
  global.wx = { getStorageSync: key => key === 'basic' ? { competitors: '测试盘 87654 元/㎡', avgPrice: 25432 } : {} }
  const rows = [{ label: '小区均价', value: '25432', amount: 25432 },
    { key: 'peerReference', label: '竞品参考价', value: '87654', amount: 87654 }]
  const report = { competitors: [{ name: '测试盘', value: '87654 元/㎡' }], prices: rows,
    priceDetails: [{ label: '竞品差额', value: '1234 元/㎡' }] }
  const data = exporter.collect({ data: { report } })
  assert.deepEqual(data.chart.map(c => c.amount), [25432])
  const text = readable(paintedText(layout.buildPages(measureContext(), data)))
  assert.doesNotMatch(text, /竞品|87654|1234元|测试盘/)
  assert.match(text, /25432/)
})

test('manual investor PDF preserves market and budget facts without pricing arithmetic or internal review labels', () => {
  global.wx = { getStorageSync: () => ({}) }
  const report = {
    prices: [
      { label: '评估价格', value: '22000', amount: 22000, note: '挂牌价 × 30% + 小区均价 × 70%' },
      { label: '模型参考价', value: '98765', amount: 98765, note: '候选结果待复核' }
    ],
    priceDetails: [{ label: '工抵参考价（备案价×折扣）', value: '18760 元/㎡' }],
    missing: ['建筑层高'],
    tools: [{ label: '估价', value: '22000 元/㎡', formula: '估值 = 31892 × 0.9' }]
  }
  const before = JSON.stringify(report)
  const doc = exporter.collect({ data: { report } })
  const text = readable(paintedText(layout.buildPages(measureContext(), doc)))
  assert.deepEqual(doc.chart.map(c => c.amount), [22000])
  for (const fact of ['22000', '工抵参考价', '18760元/㎡', '资料未载明', '建筑层高']) assert.ok(text.includes(fact), fact)
  assert.doesNotMatch(text, /98765|31892|待复核|待核实|70%|[×÷]/)
  assert.equal(JSON.stringify(report), before)
})

test('the adopted rule price is the only headline in a house PDF pending review', () => {
  const r = fixture({ status: 'needs_review', effectiveSource: 'rule', modelEstimate: null, modelUnitPrice: null,
    reviewReasons: ['估价与可核实的市场交易情况存在差异，建议复核。'] })
  const doc = exporter.collect({ data: withBudget(r) })
  const text = paintedText(layout.buildPages(measureContext(), doc))
  checkHousePrices(layout.buildPages(measureContext(), doc)[0], '234.00', '26000')
  noPendingLabels(text)
  assert.doesNotMatch(text, /建议复核/)
  assert.doesNotMatch(text, /AI意见待复核|如何理解AI估价/)
})

function platform({ mutate, failCapture = false } = {}) {
  const files = new Map(), opened = [], deleted = [], errors = [], painted = []
  let sequence = 0
  const strokeEnds = [], pointMarks = []
  let endpoint
  const ctx = { ...measureContext(), scale() {}, beginPath() {}, moveTo() {}, lineTo(x, y) { endpoint = [x, y] }, stroke() { strokeEnds.push(endpoint) }, arc(x, y) { pointMarks.push([x, y]) }, quadraticCurveTo() {}, closePath() {}, fill() {}, fillText(text) { painted.push(String(text)) } }
  const canvas = { width: 1, height: 1, getContext: () => ctx, requestAnimationFrame: callback => setTimeout(callback, 0) }
  const fs = {
    readFile: args => { const bytes = files.get(args.filePath); args.success({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }) },
    writeFile: args => { files.set(args.filePath, Buffer.from(args.data)); args.success({}) },
    unlink: args => { deleted.push(args.filePath); files.delete(args.filePath) }
  }
  global.wx = {
    env: { USER_DATA_PATH: '/mock' }, getStorageSync() { throw new Error('unexpected legacy storage access') }, getFileSystemManager: () => fs,
    showLoading() {}, hideLoading() {}, showToast: args => errors.push(args.title),
    createSelectorQuery: () => ({ in() { return this }, select(selector) { assert.equal(selector, '#pdfCanvas'); return this }, fields() { return this }, exec(callback) { callback([{ node: canvas }]) } }),
    canvasToTempFilePath: args => {
      if (mutate && sequence === 0) mutate()
      if (failCapture && sequence === 1) { args.fail({ errMsg: '模拟截图失败' }); return }
      const name = '/page-' + sequence++ + '.jpg'; files.set(name, Buffer.from([255, 216, 255, 217])); args.success({ tempFilePath: name })
    },
    getImageInfo: args => args.success({ width: layout.width * 2, height: layout.height * 2 }),
    openDocument: args => { opened.push(args.filePath); args.success({}) }
  }
  return { files, opened, deleted, errors, painted, canvas, strokeEnds, pointMarks }
}

test('actual export path freezes the visible report, creates A4 PDF, and ignores duplicate taps', async () => {
  const page = { data: withBudget(fixture()) }
  const env = platform({ mutate: () => { page.data.valuationReport.target.name = 'LATE_REPLACEMENT'; page.data.valuationReport.effectiveUnitPrice = 1 } })
  const [result] = await Promise.all([exporter.exportReport(page), exporter.exportReport(page)])
  assert.equal(result.ok, true)
  assert.equal(result.valuationId, 'demo-report-normal-001')
  assert.equal(env.opened.length, 1)
  const body = env.files.get(env.opened[0]).toString('latin1')
  assert.match(body, /^%PDF-1\.4/)
  assert.match(body, /MediaBox \[0 0 595\.28 841\.89\]/)
  assert.equal(env.painted.includes('LATE_REPLACEMENT'), false)
  assert.ok(env.painted.includes('26,000'))
  assert.equal(env.canvas.width, 1)
  assert.equal(env.deleted.length, (body.match(/\/Type \/Page \/Parent/g) || []).length)
  assert.equal(env.errors.length, 0)
  assert.equal(page._exportingReport, false)
})

test('both page export buttons automatically paint dated observations as lines and keep same-day asking prices separate', async () => {
  const fs = require('node:fs')
  const vm = require('node:vm')
  const { createRequire } = require('node:module')
  for (const [type, pageName] of [['house', '../pages/houses/analyze/analyze'], ['community', '../pages/guide/guide']]) {
    const env = platform()
    const file = require.resolve(pageName)
    let page
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
      Page(definition) { page = definition }, require: createRequire(file),
      wx: global.wx, getApp: () => ({ globalData: {} })
    })
    const report = fixture({ evidence: [
      { id: 'sale1', kind: 'sale_deal', date: '2026-07-30', unitPrice: 15000, areaSqm: 93 },
      { id: 'sale2', kind: 'sale_deal', date: '2026-07-21', unitPrice: 11000, areaSqm: 92 },
      { id: 'sale3', kind: 'sale_deal', date: '2026-07-30', unitPrice: 17000, areaSqm: 88 },
      { id: 'listing1', kind: 'listing', date: '2026-08-24', unitPrice: 18500, areaSqm: 100 },
      { id: 'listing2', kind: 'listing', date: '2026-08-24', unitPrice: 20000, areaSqm: 90 }
    ] })
    report.target.type = type
    Object.assign(page.data, { valuationReport: report, financeDraft: withBudget(report).financeDraft, canExport: true, loading: false })
    if (type === 'house') page.data.houseId = report.target.id
    else page.data.selectedCommunity = { _id: report.target.id }
    page.setData = patch => Object.assign(page.data, patch)
    page.onBudgetConfirm()
    assert.equal(page.data.financeView.ready, true, page.data.financeView.message)
    const result = await page.exportPdf()
    assert.ok(result, type + ' page did not export: ' + env.errors.join(', '))
    assert.equal(result.ok, true, result.error)
    assert.equal(env.opened.length, 1)
    assert.ok(env.pointMarks.length >= 2 && env.strokeEnds.length, type + ' button must draw a connected chart')
    assert.ok(env.painted.some(s => readable(s).includes('16000')), 'two sales on July 30 have a median of 16000')
    assert.ok(env.painted.includes('18,500') && env.painted.includes('20,000'), 'both asking prices still appear on bars')
    assert.ok(env.painted.includes('2026-07-21') && env.painted.includes('2026-07-30'))
  }
})

test('export refuses stale, pending or failed data before drawing any document', async () => {
  const env = platform()
  for (const change of [{ valuationLoading: true }, { valuationDirty: true }, { valuationError: '请求失败' }, { valuationReport: null }, { valuationReport: fixture({ status: 'processing' }) }, { valuationReport: fixture({ status: 'failed' }) }]) {
    const result = await exporter.exportReport({ data: { valuationReport: fixture(), ...change } })
    assert.equal(result.ok, false)
  }
  assert.equal(env.opened.length, 0)
  assert.equal(env.painted.length, 0)
  assert.equal(env.errors.length, 6)
})

test('a capture failure cleans up generated images and restores canvas for the next export', async () => {
  const env = platform({ failCapture: true })
  const page = { data: withBudget(fixture()) }
  const result = await exporter.exportReport(page)
  assert.equal(result.ok, false)
  assert.match(result.error, /模拟截图失败/)
  assert.equal(env.opened.length, 0)
  assert.equal(env.files.has('/page-0.jpg'), false)
  assert.equal(env.canvas.width, 1)
  assert.equal(page._exportingReport, false)
})

test('typical valuation opens with four business sections followed by its supporting records', () => {
  const r = fixture({ communityFacts: { address: '样例路12号', buildYear: 2016, householdCount: '860户', buildingCount: '37栋', parking: '1.2:1' },
    market: { communityAvg: 25200, schoolDistance: 600, roomComparison: { targetBedrooms: 3, matchedCount: 1, usedCount: 1, evidenceIds: ['ev_demo_1'] } },
    baseline: { marketBase: 25500, feature: { adjustmentPct: '1.1%' }, factors: [{ key: 'rooms', label: '居室户型', value: '3 室', effect: '同居室选样', detail: '优先选择同小区普通成交。' }] } })
  r.target.comparisonProfile = { parkingPerHousehold: 1.2 }
  r.evidence.push({ kind: 'rent', unitPrice: 50, areaSqm: 90, date: '2026-11-12' })
  const data = exporter.collect({ data: withBudget(r) })
  const pages = layout.buildPages(measureContext(), data)
  const texts = pages.map(page => page.commands.filter(c => c.type === 'text').map(c => c.text).join(''))
  assert.deepEqual([...new Set(pages.flatMap(p => p.sections || []))], data.sections.map(s => s.title))
  assert.equal(pages[1].section, '市场图表')
  assert.ok(pages.length <= 6)
  assert.deepEqual(data.sections.map(s => s.number), ['01', '02', '03', '04', '附录'])
  const first = readable(texts[0])
  for (const fact of ['样例路12号', '26000', '234.00万元', '25200元/㎡', '1.2位/户', '10年']) assert.ok(first.includes(fact), fact)
  checkHousePrices(pages[0], '234.00', '26000')
  const sectionText = number => readable(paintedText(pages.filter(page => hasSection(page, data.sections[number - 1].title))))
  assert.ok(displaysChartPrice(pages, 25800, '元/㎡'))
  for (const fact of ['成交', '2026-11-10', '7天']) assert.ok(sectionText(2).includes(fact), fact)
  for (const use of ['刚需自住', '改善置换', '出租持有']) assert.ok(sectionText(3).includes(use))
  for (const fact of ['预算总价', '贷款本金', '契税', '增值税及附加', '三项税费合计', '0元']) assert.ok(sectionText(4).includes(fact), fact)
  assert.ok(first.includes('37栋') && first.includes('860户'))
  noInternalReferences(paintedText(pages))
  assert.doesNotMatch(texts[0], /户\s*户|栋\s*栋/)
})

test('every frozen market observation retains its full original appendix row alongside the supplemental charts', () => {
  const kinds = ['sale_deal', 'auction_deal', 'listing', 'rent', 'filing_reference', 'community_reference']
  const evidence = Array.from({ length: 60 }, (_, i) => ({
    id: 'ev_item_' + (100 + i), kind: kinds[i % kinds.length], sourceRecordId: 'db_' + (100 + i),
    source: 'houses', url: 'https://example.test/house/' + (100 + i),
    unitPrice: i % kinds.length === 3 ? 40.25 + i : 20000 + i, areaSqm: 120 + i, date: '2026-11-01'
  }))
  Object.assign(evidence[0], { bedrooms: 4, floor: 8, ceilingHeightM: 3.2, comparisonTier: 'primary',
    comparisonReasons: ['同一供暖方式和交付标准'], comparisonMatchedFactors: ['装修'], comparisonKnownFactors: ['装修', '朝向'], comparisonAttributes: {
    propertyType: '住宅', totalFloors: 15, orientation: '南向', decoration: '精装', buildYear: 2010,
    structure: '钢筋混凝土结构', managementGrade: '完善', layoutQuality: '合理', streetNoise: '不临街安静',
    roofType: '坡屋面', hasBasement: false, privateYard: true, elevator: false
  } })
  const candidate = { ...fixture().modelEstimate, summary: '候选估价说明原文完整。',
    buyerAdvice: '买方须核对产权。', disposalAdvice: '处置须核对腾退时间。',
    evidenceIds: evidence.slice(-2).map(e => e.id), missingFields: ['装修资金需求'],
    adjustments: Array.from({ length: 9 }, (_, i) => ({ factor: '因素' + i,
      description: '该项逐笔对照。'.repeat(125) + '终点' + i, evidenceIds: [evidence[i].id] })) }
  const report = fixture({ status: 'needs_review', evidence, modelEstimate: candidate, summary: null, buyerAdvice: null, disposalAdvice: null,
    market: { listingP25: 18881, listingSampleCount: 77, recentDealAvg: 19666, recentDealSource: 'community_deal_summary', dealCount: 31 },
    knowledgeUsed: [{ id: 'guide_id', title: '评估依据', content: '适用于普通住宅的修正细则。', version: '2026版', sourceUrl: 'https://example.test/guide' }],
    warnings: ['部分样本缺少合同核验。'], baseline: { warnings: ['部分样本缺少合同核验。', '物业记录需核验。'] } })
  const data = exporter.collect({ data: withBudget(report) })
  const appendix = data.sections.find(section => section.number === '附录')
  const pages = layout.buildPages(measureContext(), data)
  assert.ok(pages.some(page => hasSection(page, appendix.title)))
  const rendered = paintedText(pages)
  const rows = appendix.items.map(item => readable([item.group, item.label, item.value, item.note].join(' ')))
  const chartRows = chartRecords(appendix)
  const appendixPages = pages.filter(page => hasSection(page, appendix.title))
  const appendixText = readable(paintedText(appendixPages))
  assert.deepEqual(data.valuationSnapshot.evidence, evidence)
  assert.deepEqual(data.valuationSnapshot.modelEstimate, candidate)
  for (const item of evidence) {
    const unit = item.kind === 'rent' ? '元/㎡/月' : '元/㎡'
    const rate = item.unitPrice + unit
    const isThisRecord = row => row.includes(item.areaSqm + '㎡') && row.includes(rate) && row.includes(item.date)
    assert.equal(rows.filter(isThisRecord).length, 1, 'original dated text row for ' + item.id)
    assert.ok(appendixText.includes(rate), 'the original per-record price and unit are printed for ' + item.id)
    if (['sale_deal', 'auction_deal', 'listing', 'rent'].includes(item.kind)) {
      assert.equal(chartRows.filter(isThisRecord).length, 1, 'separate plotted observation for ' + item.id)
      assert.ok(displaysChartPrice(pages, item.unitPrice, unit), 'value on a chart for ' + item.id)
    }
  }
  const firstRecord = rows.find(row => row.includes('20000元/㎡') && row.includes('120㎡'))
  for (const word of ['4室', '8层', '15层', '3.2米', '南向', '精装', '2010年建成', '钢筋混凝土结构', '物业管理完善',
    '户型合理', '不临街安静', '坡屋面', '无电梯', '无地下室', '有独立庭院', '主要可比', '同一供暖方式和交付标准',
    '与本套同档：装修', '分档不同：朝向']) {
    assert.ok(firstRecord.includes(word), 'original full record retains ' + word)
    assert.ok(appendixText.includes(word), 'printed appendix retains ' + word)
  }
  for (const a of candidate.adjustments) assert.ok(!rendered.includes(a.description.slice(-3)), a.factor)
  for (const word of ['适用于普通住宅的修正细则。', '18881元/㎡', '77', '19666元/㎡', '31']) {
    assert.ok(readable(rendered).includes(readable(word)), word)
  }
  for (const word of [candidate.summary, candidate.buyerAdvice, candidate.disposalAdvice, '装修资金需求', 'guide_id']) {
    assert.ok(!rendered.includes(word), word)
  }
  noInternalReferences(rendered)
  noPendingLabels(rendered)
})

test('listing and rental chart medians use only their own priced observations', () => {
  const records = (kind, values) => values.map((unitPrice, i) => ({ kind, unitPrice, id: kind + i, date: '2026-10-01' }))
  const evidence = [...records('listing', [18000, 9500, 26000, 22000]), ...records('rent', [56.781, null, 31.111, 49.125])]
  const report = fixture({ evidence, market: { listingSampleCount: 1, listingMedian: 18000 } })
  const doc = exporter.collect({ data: withBudget(report) })
  const charts = doc.sections.find(s => s.number === '附录').charts
  const sales = charts.find(chart => chart.unit === '元/㎡')
  const rents = charts.find(chart => chart.unit === '元/㎡/月')
  assert.deepEqual(sales.rows.map(r => r.value), [9500, 18000, 22000, 26000])
  assert.deepEqual(rents.rows.map(r => r.value), [31.111, 49.125, 56.781])
  assert.equal(sales.median, 20000)
  assert.equal(rents.median, 49.125)
  const text = readable(paintedText(layout.buildPages(measureContext(), doc)))
  assert.match(text, /中位数.{0,10}20000/)
  assert.match(text, /中位数.{0,10}49\.13/)
  assert.equal(doc.valuationSnapshot.market.listingMedian, 18000)
})

test('the first chart sheet shows separate sale and monthly rent ranges while the appendix retains every quote', () => {
  const evidence = ['listing', 'rent'].flatMap(kind =>
    Array.from({ length: 24 }, (_, i) => ({
      id: kind + i, kind, unitPrice: kind === 'listing' ? 15000 + i * 150 : 29.75,
      areaSqm: 70 + i, date: '2026-08-24'
    })))
  const doc = exporter.collect({ data: withBudget(fixture({ evidence })) })
  const pages = layout.buildPages(measureContext(), doc)
  const overview = pages.find(page => page.section === '市场图表')
  const labels = overview.commands.filter(cmd => cmd.type === 'text').map(cmd => cmd.text)
  for (const entry of ['出售挂牌价位', '24 条 · 元/㎡', '15,000', '16,725', '18,450', '出租挂牌价位', '24 条 · 元/㎡/月']) {
    assert.ok(labels.includes(entry), entry)
  }
  const rentStart = labels.indexOf('最低', labels.indexOf('出租挂牌价位'))
  assert.deepEqual(labels.slice(rentStart, rentStart + 6), ['最低', '29.75', '中位数', '29.75', '最高', '29.75'])
  const details = doc.sections.find(section => section.number === '附录').items
  for (const group of ['出售挂牌', '出租挂牌']) {
    assert.equal(details.filter(row => row.group === group).length, 24)
  }
})

test('a historical report without evidence, model or sources creates no empty appendix', () => {
  const r = fixture({ status: 'rule_only', effectiveSource: 'rule', evidence: [], modelEstimate: null })
  const data = exporter.collect({ data: withBudget(r) })
  assert.deepEqual(data.sections.map(s => s.number), ['01', '02', '03', '04'])
})

test('knowledge with missing provenance stays traceable without exposing backend warning codes', () => {
  const r = fixture({ knowledgeUsed: [{ id: 'k_first', title: '评估依据', version: '1' }, { id: 'k_second', title: '市场说明' }],
    warnings: ['KNOWLEDGE_SOURCE_MISSING:k_first', 'KNOWLEDGE_SOURCE_MISSING:k_second', '历史成交需核验', 'KNOWLEDGE_SOURCE_MISSING:k_old'],
    baseline: { warnings: ['KNOWLEDGE_SOURCE_MISSING:k_first', '历史成交需核验'] } })
  const data = exporter.collect({ data: withBudget(r) })
  const text = paintedText(layout.buildPages(measureContext(), data))
  assert.doesNotMatch(text, /历史成交需核验|市场说明|评估依据/)
  noPendingLabels(text)
  assert.deepEqual(data.valuationSnapshot.knowledgeUsed, r.knowledgeUsed)
  assert.deepEqual(data.valuationSnapshot.warnings, r.warnings)
  noInternalReferences(text)
})

test('first page explains the saved market price selection and never substitutes the alternate auction weights', () => {
  const baseline = { marketBase: 22777, marketBasis: '住宅市场加权', marketComponents: [
    { source: '小区均价', unitPrice: 24834, weight: .7 }, { source: '挂牌中位', unitPrice: 17978, weight: .3 }
  ], components: [{ kind: 'sale_deal', unitPrice: 13301, weight: .5 }, { kind: 'listing', unitPrice: 17079.1, weight: .5 }] }
  const first = b => {
    const doc = exporter.collect({ data: withBudget(fixture({ baseline: b })) })
    return readable(paintedText(layout.buildPages(measureContext(), doc).filter(p => hasSection(p, doc.sections[0].title))))
  }
  const selected = first(baseline)
  for (const part of ['24834', '17978']) assert.ok(selected.includes(part), part)
  assert.doesNotMatch(selected, /70%|30%|50%|17079|[×÷]/)
  const old = { marketBase: baseline.marketBase, components: baseline.components }
  for (const b of [old, { ...baseline, marketComponents: [{ source: '小区均价', unitPrice: 24834 }] }]) {
    assert.doesNotMatch(first(b), /50%|70%|30%|17079/)
  }
})

test('unconfirmed and changed budgets do not block PDF and are omitted when not ready', async () => {
  const changedBudget = withBudget(fixture())
  changedBudget.financeDraft.deedRate = '0'
  const community = fixture({ target: { ...fixture().target, type: 'community', areaSqm: null }, totalPriceYuan: null })
  for (const current of [changedBudget, { valuationReport: fixture() }, { valuationReport: community }]) {
    const env = platform()
    const result = await exporter.exportReport({ data: current })
    assert.equal(result.ok, true, result.error)
    assert.equal(env.opened.length, 1)
    assert.equal(env.errors.length, 0)
    const doc = exporter.collect({ data: current })
    assert.equal(doc.sections.some(section => section.title === '贷款测算与交易税费'), false)
  }
})

test('PDF includes verified community scores only when the visible guide matches the report', () => {
  const r = fixture()
  const advice = { selfuse: { totalScore: 76, level: '较适合', categories: [{ name: '刚需型', score: 82 }] } }
  const doc = (valuationReport, valuationId) => allText(exporter.collect({ data: { valuationReport, report: { valuationId, advice } } }))
  assert.doesNotMatch(doc(r, r.valuationId), /刚需型 82/)
  r.target.type = 'community'
  assert.doesNotMatch(doc(r, 'different'), /刚需型 82/)
  assert.match(doc(r, r.valuationId), /自住综合 76 分 · 较适合 刚需型 82 分/)
})

test('manual reports use only confirmed loan parameters and tax amounts in the budget section', () => {
  const saved = { basic: { communityName: '手工房源', avgPrice: '12000', tax: 'OLD_TAX' }, finance: { loanAmount: 'OLD_LOAN', rate: 'OLD_RATE' } }
  global.wx = { getStorageSync: key => saved[key] || {} }
  const d = { form: saved.basic, loanAmount: 'PAGE_LOAN', rate: 'PAGE_RATE', financeDraft: {
    ...createFinanceDraft(), priceWan: '100', downPayment: '100', deedRate: '0', vatRate: '0', incomeRate: '0'
  } }
  d.financeConfirmation = confirmFinance(d)
  const out = allText(exporter.collect({ data: d }))
  assert.match(out, /小区均价 12000/)
  assert.match(out, /全款 · 无贷款/)
  assert.match(out, /三项税费合计 0 元/)
  assert.doesNotMatch(out, /OLD_|PAGE_|financeDraft|financeConfirmation/)
})

test('same-bedroom comparables and rent budget derive from their own evidence categories', () => {
  const r = fixture({
    market: { roomComparison: { targetBedrooms: 3, evidenceIds: ['same'], matchedCount: 1, usedCount: 1 } },
    evidence: [
      { id: 'same', kind: 'sale_deal', bedrooms: 3, areaSqm: 110, floor: 12, unitPrice: 20000, date: '2026-11-10', comparisonTier: 'primary',
        comparisonReasons: ['同一楼栋同一梯户配比'], comparisonMatchedFactors: ['楼层档'], comparisonKnownFactors: ['楼层档', '朝向'] },
      { id: 'other', kind: 'sale_deal', bedrooms: 2, areaSqm: 90, unitPrice: 90000, date: '2026-11-15' },
      { id: 'recent-two', kind: 'listing', bedrooms: 2, unitPrice: 50000, date: '2026-11-16' },
      { id: 'older-three', kind: 'listing', bedrooms: 3, unitPrice: 24500, date: '2026-11-01' },
      { id: 'rent', kind: 'rent', unitPrice: 50, areaSqm: 92, date: '2026-11-09' }
    ]
  })
  const data = exporter.collect({ data: withBudget(r) })
  const comparison = data.sections[1]
  const selected = comparison.items.filter(item => item.group === '选取的比较实例')
  const examples = readable(selected.map(it => [it.label, it.value, it.note].join(' ')).join(' '))
  const chosen = selected.find(it => readable(it.value).includes('20000元/㎡'))
  assert.ok(chosen, 'selected sales appear as full text examples')
  for (const fact of ['主要可比', '普通成交', '2026-11-10', '110㎡', '3室', '12', '同一楼栋同一梯户配比', '与本套同档：楼层档', '分档不同：朝向']) {
    assert.ok(readable([chosen.label, chosen.value, chosen.note].join(' ')).includes(fact), fact)
  }
  const chart = comparison.charts.find(c => c.kind === 'comparison')
  assert.ok(chart.rows.some(row => row.value === 20000) && chart.rows.some(row => row.value === 24500))
  assert.ok(!chart.rows.some(row => row.value === 50000))
  const pages = layout.buildPages(measureContext(), data)
  const comparisonPageText = readable(paintedText(pages.filter(p => hasSection(p, comparison.title))))
  assert.ok(paintedText(pages.filter(p => p.section === '市场图表')).includes(chart.title))
  for (const text of ['选取的比较实例', '同一楼栋同一梯户配比', '分档不同：朝向', '2026-11-01', '24500元/㎡']) {
    assert.ok(comparisonPageText.includes(text), text)
  }
  assert.ok(examples.includes('24500元/㎡'))
  assert.ok(!examples.includes('50000元/㎡'))
  assert.doesNotMatch(examples, /older-three|recent-two/)
  const third = data.sections[2].items.map(it => it.value).join('')
  for (const v of ['20000 元/㎡', '高 6000 元/㎡（30%）', '比本套大 20 ㎡', '距估价数据时点 7 天', '1 条租赁挂牌', '整套报价月租约 4500 元', '未扣成本的年租金回报率约 2.31%']) assert.ok(third.includes(v), v)
})

test('older cloud reports retain their traceable snapshot but print a readable property and customer advice', () => {
  const report = fixture({ isDemo: false, valuationId: 'v_91fe21abc098f', knowledgeUsed: [
    { id: 'k_21391f', title: '合同核验要点', content: '签署前检查共有权人。', sourceUrl: 'https://example.test/k_21391f' }
  ] })
  report.target.id = 'h_77dd103'
  report.evidence[0] = { ...report.evidence[0], id: 'ev_f132a4', source: 'houses', sourceRecordId: 'h_77dd103',
    url: 'https://example.test/houses/h_77dd103' }
  report.summary = '可比成交单价为25800元/㎡（引用证据 ev_f132a4）。'
  report.buyerAdvice = '请核对采光。来源 houses.h_77dd103。来源 https://example.test/houses/h_77dd103'
  report.disposalAdvice = '请确认交付日期。'
  Object.assign(report.modelEstimate, {
    summary: report.summary, buyerAdvice: report.buyerAdvice, disposalAdvice: report.disposalAdvice,
    evidenceIds: ['ev_f132a4'], adjustments: [{ factor: '采光', description: '参考 ev_f132a4 与 houses.h_77dd103，此处需核对朝向。', evidenceIds: ['ev_f132a4'] }]
  })
  const data = exporter.collect({ data: withBudget(report) })
  const pages = layout.buildPages(measureContext(), data)
  const printed = paintedText(pages)
  assert.match(readable(printed), /可比成交单价为25800元\/㎡/)
  assert.doesNotMatch(printed, /请核对采光|请确认交付日期|需核对朝向/)
  noPendingLabels(printed)
  noInternalReferences(printed)
  assert.deepEqual(data.valuationSnapshot, report)
  for (const [i, page] of pages.entries()) {
    const footer = page.commands.filter(c => c.type === 'text' && c.y > layout.height * .93).map(c => c.text).join('')
    assert.match(footer, /2026[年-]11[月-]17/)
    assert.ok(footer.includes((i + 1) + ' / ' + pages.length))
  }
})

test('a numeric internal version or record number never erases matching market dates and prices', () => {
  const report = fixture({ knowledgeUsed: [{ id: 'k_e133d1', version: '2026', title: '年份说明' }] })
  report.evidence[0].sourceRecordId = '25800'
  const doc = exporter.collect({ data: withBudget(report) })
  const appendix = doc.sections.find(section => section.number === '附录')
  const pages = layout.buildPages(measureContext(), doc)
  const text = readable(paintedText(pages.filter(page => hasSection(page, appendix.title))))
  const record = appendix.items.find(item => item.label === '2026-11-10' && readable(item.value).includes('25800元/㎡'))
  assert.ok(record, 'the original dated transaction row remains in the appendix')
  assert.ok(text.includes('2026-11-10') && text.includes('25800元/㎡'), 'the printed market date and original unit price survive')
  assert.ok(displaysChartPrice(pages, 25800, '元/㎡'), 'the original transaction price and unit remain on the same chart page')
})

test('a conflicting historic model area bracket yields to the recorded comparable size and its limitation', () => {
  const id = 'ev_34e3aaadd2fa76c5c3ff'
  const report = fixture({ evidence: [
    { id, kind: 'sale_deal', unitPrice: 13301, areaSqm: 172.93, bedrooms: 3, date: '2026-07-29' }
  ], market: { roomComparison: { targetBedrooms: 3, matchedCount: 1, usedCount: 1, evidenceIds: [id] } } })
  report.target.areaSqm = 96
  report.modelEstimate.adjustments = [{ factor: '面积', description: '目标96㎡属90–143㎡档，系数99；可比成交172.93㎡同档，面积项比值约1，未调整。', evidenceIds: [id] }]
  const data = exporter.collect({ data: withBudget(report) })
  const pages = layout.buildPages(measureContext(), data)
  const printed = readable(paintedText(pages))
  assert.ok(printed.includes('96㎡') && printed.includes('172.93㎡'))
  assert.match(printed, /76.93㎡/)
  assert.doesNotMatch(printed, /同档|系数99|比值约1/)
  assert.equal(data.valuationSnapshot.modelEstimate.adjustments[0].description, report.modelEstimate.adjustments[0].description)
})

test('wrapped report rows keep dates and ordinary closing punctuation with their text', () => {
  const source = exporter.collect({ data: withBudget(fixture()) })
  const text = '核'.repeat(31) + '2026-07-29。'
  source.sections = [{ number: '03', title: '样本时点', items: [{ group: '成交日期', label: '明细', value: text }] }]
  const lines = layout.buildPages(measureContext(), source).flatMap(p => p.commands.filter(c => c.type === 'text').map(c => c.text))
  assert.ok(lines.some(line => line.endsWith('2026-07-29。')))
  assert.ok(!lines.includes('。'))
})
