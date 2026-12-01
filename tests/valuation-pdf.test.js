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
function allText(data) { return data.sections.flatMap(section => section.items.map(item => [item.label, item.value, item.note].join(' '))).join('\n') }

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

test('review candidate is clearly separated from the rule price used by the report', () => {
  const data = exporter.collect({ data: { valuationReport: fixture({ status: 'needs_review', effectiveUnitPrice: 25000, effectiveSource: 'rule', totalPriceYuan: 2250000, priceRange: null, buyerAdvice: null, disposalAdvice: null, summary: null, reviewReasons: ['偏离阈值待校准'] }) } })
  assert.equal(data.valuationSummary.unitPrice, '25000')
  assert.equal(data.valuationSummary.totalPrice, '2250000 元')
  assert.equal(data.valuationSummary.source, '公式基准参考')
  assert.match(allText(data), /模型候选价（待复核）/)
  assert.match(allText(data), /候选参考区间（待复核）/)
  assert.match(allText(data), /未作为已采用结论/)
})

test('review PDF preserves exact server candidate total and keeps price details together', () => {
  const r = fixture({ status: 'needs_review', isDemo: false, baselineUnitPrice: 18951,
    modelUnitPrice: 15900, effectiveUnitPrice: 18951, effectiveSource: 'rule', totalPriceYuan: 1819296,
    priceRange: null, buyerAdvice: null, disposalAdvice: null, summary: null,
    reviewReasons: ['价格偏离复核阈值尚未校准，模型候选价需人工复核', '关键房源信息待核实：总楼层、是否有人占用或出租'] })
  r.target.areaSqm = 96
  r.modelEstimate = { ...r.modelEstimate, unitPrice: 15900, totalPriceYuan: 1526400, priceRange: { low: 14800, high: 17200 } }
  const data = exporter.collect({ data: { valuationReport: r, area: 999, evalPer: 999999 } })
  const prices = data.sections.find(section => section.number === '02').items
  const candidate = prices.find(item => item.label === '候选总价（待复核）')
  assert.equal(candidate.value, '1526400 元')
  assert.equal(candidate.warning, true)
  assert.match(candidate.note, /尚未采纳/)
  assert.equal(prices.find(item => item.label === '采用总价').value, '1819296 元')
  const pages = layout.buildPages(measureContext(), data)
  const detailPages = pages.filter(page => page.section === '估价结果' && page.commands.some(c => c.text === '价格明细'))
  assert.equal(detailPages.length, 1)
  const detailText = detailPages[0].commands.filter(c => c.type === 'text').map(c => c.text).join('')
  assert.match(detailText, /1526400 元/)
  assert.match(detailText, /1819296 元/)
  r.reviewReasons.forEach(reason => assert.ok(detailText.includes(reason)))
  assert.equal(pages.some(page => page.commands.some(c => c.text === '演示数据 · 仅用于功能验证')), false)
})

test('the current cloud rule and a separate model candidate survive the page and PDF path', async () => {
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
        unitPrice: 25500, priceRange: { low: 24500, high: 26500 }, adjustments: [],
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
  assert.equal(toValuationView(r).candidatePrice, '25,500')

  const data = exporter.collect({ data: { valuationReport: r, report: { evaluation: 12345 } } })
  assert.equal(data.valuationId, r.valuationId)
  assert.equal(data.valuationSummary.unitPrice, '25000')
  assert.equal(data.valuationSummary.totalPrice, '2250000 元')
  assert.match(allText(data), /候选总价（待复核） 2295000 元/)
  assert.match(allText(data), /基准规则：baseline-v5/)
})

test('timeout fallback and insufficient evidence do not fabricate model advice or zero price', () => {
  const fallback = exporter.collect({ data: { valuationReport: fixture({ status: 'rule_only', effectiveUnitPrice: 25000, effectiveSource: 'rule', totalPriceYuan: 2250000, modelUnitPrice: null, modelEstimate: null, priceRange: null, buyerAdvice: null, disposalAdvice: null, summary: null, fallbackReason: 'MODEL_TIMEOUT' }) } })
  assert.match(allText(fallback), /MODEL_TIMEOUT/)
  assert.match(allText(fallback), /模型意见未采用/)
  const empty = exporter.collect({ data: { valuationReport: fixture({ status: 'insufficient_data', baselineUnitPrice: null, effectiveUnitPrice: null, effectiveSource: null, totalPriceYuan: null, modelUnitPrice: null, modelEstimate: null, priceRange: null, evidence: [] }) } })
  assert.equal(empty.valuationSummary.unitPrice, '暂无数据')
  assert.equal(empty.valuationSummary.totalPrice, '暂无数据')
  assert.equal(empty.chart.some(row => row.value === '0'), false)
})

test('missing house area and community reports never borrow a mean area to calculate total', () => {
  const missing = fixture()
  missing.target.areaSqm = null
  missing.totalPriceYuan = null
  missing.missingFields = ['areaSqm']
  const data = exporter.collect({ data: { valuationReport: missing, area: 120, report: { averageArea: 120 } } })
  assert.equal(data.valuationSummary.totalPrice, '暂无数据')
  assert.match(allText(data), /单套面积/)
  const community = fixture()
  community.target.type = 'community'
  community.target.areaSqm = null
  community.totalPriceYuan = null
  const communityData = exporter.collect({ data: { valuationReport: community } })
  assert.equal(communityData.reportKind, '小区参考估价报告')
  assert.equal(communityData.valuationSummary.totalPrice, '小区参考，不计算总价')
})

test('every dynamically paginated page retains the demo label and long text remains intact', () => {
  const r = fixture()
  r.disposalAdvice = '长处置意见需要完整保留。'.repeat(600) + 'END_OF_DISPOSAL'
  const data = exporter.collect({ data: { valuationReport: r } })
  const pages = layout.buildPages(measureContext(), data)
  assert.ok(pages.length > 6)
  assert.ok(pages.every(page => page.commands.some(command => command.type === 'text' && command.text === '演示数据 · 仅用于功能验证')))
  assert.ok(pages.flatMap(page => page.commands).filter(command => command.type === 'text').map(command => command.text).join('').includes('END_OF_DISPOSAL'))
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

function platform({ mutate, failCapture = false } = {}) {
  const files = new Map(), opened = [], deleted = [], errors = [], painted = []
  let sequence = 0
  const ctx = { ...measureContext(), scale() {}, beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {}, fill() {}, fillText(text) { painted.push(String(text)) } }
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
  return { files, opened, deleted, errors, painted, canvas }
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

test('typical valuation is four bounded A4 pages with price, factors, recent evidence, scenarios and confirmed budget', () => {
  const r = fixture({ communityFacts: { address: '样例路12号', buildYear: 2016, householdCount: '860户', buildingCount: '37栋', parking: '1.2:1' },
    market: { communityAvg: 25200, schoolDistance: 600, roomComparison: { targetBedrooms: 3, matchedCount: 1, usedCount: 1, evidenceIds: ['ev_demo_1'] } },
    baseline: { marketBase: 25500, feature: { adjustmentPct: '1.1%' }, factors: [{ key: 'rooms', label: '居室户型', value: '3 室', effect: '同居室选样', detail: '优先选择同小区普通成交。' }] } })
  const data = exporter.collect({ data: withBudget(r) })
  const pages = layout.buildPages(measureContext(), data)
  const texts = pages.map(page => page.commands.filter(c => c.type === 'text').map(c => c.text).join(''))
  assert.equal(texts.length, 4)
  for (const fact of ['样例路12号', '26,000', '234.00 万元', '2340000 元', '25200 元/㎡', '1.2:1', '10 年', '同居室选样']) assert.ok(texts[0].includes(fact), fact)
  for (const fact of ['普通成交', '25800 元/㎡', 'ev_demo_1', '距数据时点 7 天']) assert.ok(texts[1].includes(fact), fact)
  for (const use of ['刚需自住', '改善置换', '出租持有']) assert.ok(texts[2].includes(use))
  for (const fact of ['预算总价', '贷款本金', '契税', '增值税及附加', '三项税费合计', '0% · 0 元']) assert.ok(texts[3].includes(fact), fact)
  assert.ok(texts[0].includes('37栋 · 860户'))
  assert.doesNotMatch(texts[0], /户\s*户|栋\s*栋/)
})

test('unconfirmed and changed budgets block PDF before canvas capture', async () => {
  const env = platform()
  const data = withBudget(fixture())
  data.financeDraft.deedRate = '0'
  for (const current of [data, { valuationReport: fixture() }]) {
    const result = await exporter.exportReport({ data: current })
    assert.equal(result.ok, false)
    assert.match(result.error, /贷款|预算/)
  }
  assert.equal(env.painted.length, 0)
  assert.equal(env.opened.length, 0)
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
      { id: 'same', kind: 'sale_deal', bedrooms: 3, areaSqm: 110, unitPrice: 20000, date: '2026-11-10' },
      { id: 'other', kind: 'sale_deal', bedrooms: 2, areaSqm: 90, unitPrice: 90000, date: '2026-11-15' },
      { id: 'recent-two', kind: 'listing', bedrooms: 2, unitPrice: 50000, date: '2026-11-16' },
      { id: 'older-three', kind: 'listing', bedrooms: 3, unitPrice: 24500, date: '2026-11-01' },
      { id: 'rent', kind: 'rent', unitPrice: 50, areaSqm: 92, date: '2026-11-09' }
    ]
  })
  const data = exporter.collect({ data: withBudget(r) })
  assert.ok(data.sections[1].items.some(it => it.note && it.note.includes('older-three')))
  assert.ok(!data.sections[1].items.some(it => it.note && it.note.includes('recent-two')))
  const third = data.sections[2].items.map(it => it.value).join('')
  for (const v of ['20000 元/㎡', '高 6000 元/㎡（30%）', '比本套大 20 ㎡', '距估价数据时点 7 天', '1 条租赁挂牌', '整套报价月租约 4500 元', '年化毛租售比约 2.31%']) assert.ok(third.includes(v), v)
})

test('wrapped report rows keep dates and ordinary closing punctuation with their text', () => {
  const source = exporter.collect({ data: withBudget(fixture()) })
  const text = '核'.repeat(31) + '2026-07-29。'
  source.sections = [{ number: '03', title: '样本时点', items: [{ group: '成交日期', label: '明细', value: text }] }]
  const lines = layout.buildPages(measureContext(), source).flatMap(p => p.commands.filter(c => c.type === 'text').map(c => c.text))
  assert.ok(lines.includes('2026-07-29。'))
  assert.ok(!lines.includes('。'))
})
