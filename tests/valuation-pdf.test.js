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
function paintedText(pages) {
  return pages.flatMap(page => page.commands.filter(c => c.type === 'text').map(c => c.text)).join('')
}
function readable(text) { return text.replace(/[\s,，]/g, '') }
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

test('review candidate is clearly separated from the rule price used by the report', () => {
  const data = exporter.collect({ data: { valuationReport: fixture({ status: 'needs_review', effectiveUnitPrice: 25000, effectiveSource: 'rule', totalPriceYuan: 2250000, priceRange: null, buyerAdvice: null, disposalAdvice: null, summary: null, reviewReasons: ['偏离阈值待校准'] }) } })
  assert.equal(data.valuationSummary.unitPrice, '25000')
  assert.equal(data.valuationSummary.totalPrice, '2250000 元')
  const pages = layout.buildPages(measureContext(), data)
  const priceText = readable(paintedText(pages.filter(p => p.section === data.sections[1].title)))
  assert.match(priceText, /复核/)
  assert.match(priceText, /26000元\/㎡/)
  assert.match(priceText, /25000[–—至-]27000元\/㎡/)
  assert.match(priceText, /25000元\/㎡/)
  noInternalReferences(paintedText(pages))
})

test('review PDF preserves exact server candidate total and keeps price details together', () => {
  const r = fixture({ status: 'needs_review', isDemo: false, baselineUnitPrice: 18951,
    modelUnitPrice: 15900, effectiveUnitPrice: 18951, effectiveSource: 'rule', totalPriceYuan: 1819296,
    priceRange: null, buyerAdvice: null, disposalAdvice: null, summary: null,
    reviewReasons: ['价格偏离复核阈值尚未校准，模型候选价需人工复核', '关键房源信息待核实：总楼层、是否有人占用或出租'] })
  r.target.areaSqm = 96
  r.modelEstimate = { ...r.modelEstimate, unitPrice: 15900, totalPriceYuan: 1526400, priceRange: { low: 14800, high: 17200 } }
  const data = exporter.collect({ data: { valuationReport: r, area: 999, evalPer: 999999 } })
  const pages = layout.buildPages(measureContext(), data)
  const detailPages = pages.filter(page => page.section === data.sections[1].title)
  assert.ok(detailPages.some(page => {
    const text = readable(paintedText([page]))
    return text.includes('1526400元') && text.includes('1819296元') && text.includes('待复核')
  }), 'keep exact review and adopted totals together')
  const details = paintedText(detailPages)
  assert.match(details, /楼层/)
  assert.match(details, /占用|出租/)
  noInternalReferences(paintedText(pages))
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
  const detail = readable(paintedText(layout.buildPages(measureContext(), data)))
  assert.ok(detail.includes('2295000元') && detail.includes('待复核'))
  assert.equal(data.valuationSnapshot.versions.rule, r.versions.rule)
  noInternalReferences(detail)
})

test('timeout fallback and insufficient evidence do not fabricate model advice or zero price', () => {
  const fallback = exporter.collect({ data: { valuationReport: fixture({ status: 'rule_only', effectiveUnitPrice: 25000, effectiveSource: 'rule', totalPriceYuan: 2250000, modelUnitPrice: null, modelEstimate: null, priceRange: null, buyerAdvice: null, disposalAdvice: null, summary: null, fallbackReason: 'MODEL_TIMEOUT' }) } })
  const fallbackText = paintedText(layout.buildPages(measureContext(), fallback))
  noInternalReferences(fallbackText)
  assert.match(fallbackText, /超时|未能完成|未返回|未取得|暂无可采用的AI估价/)
  assert.match(readable(fallbackText), /25000元\/㎡/)
  assert.equal(fallback.valuationSnapshot.fallbackReason, 'MODEL_TIMEOUT')
  const empty = exporter.collect({ data: { valuationReport: fixture({ status: 'insufficient_data', baselineUnitPrice: null, effectiveUnitPrice: null, effectiveSource: null, totalPriceYuan: null, modelUnitPrice: null, modelEstimate: null, priceRange: null, evidence: [] }) } })
  assert.equal(empty.valuationSummary.unitPrice, '暂无数据')
  assert.equal(empty.valuationSummary.totalPrice, '暂无数据')
  assert.equal(empty.chart.some(row => row.value === '0'), false)
  const emptyText = paintedText(layout.buildPages(measureContext(), empty))
  assert.match(emptyText, /资料不足|数据不足|暂无数据|暂无法/)
  noInternalReferences(emptyText)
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
  r.disposalAdvice = '长处置意见需要完整保留。'.repeat(600) + '请确认腾退日期。'
  const data = exporter.collect({ data: { valuationReport: r } })
  const pages = layout.buildPages(measureContext(), data)
  assert.ok(pages.length > 6)
  assert.ok(pages.every(page => page.commands.some(command => command.type === 'text' && command.text === '演示数据 · 仅用于功能验证')))
  assert.ok(paintedText(pages).includes('请确认腾退日期。'))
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

test('typical valuation opens with four business sections followed by its supporting records', () => {
  const r = fixture({ communityFacts: { address: '样例路12号', buildYear: 2016, householdCount: '860户', buildingCount: '37栋', parking: '1.2:1' },
    market: { communityAvg: 25200, schoolDistance: 600, roomComparison: { targetBedrooms: 3, matchedCount: 1, usedCount: 1, evidenceIds: ['ev_demo_1'] } },
    baseline: { marketBase: 25500, feature: { adjustmentPct: '1.1%' }, factors: [{ key: 'rooms', label: '居室户型', value: '3 室', effect: '同居室选样', detail: '优先选择同小区普通成交。' }] } })
  const data = exporter.collect({ data: withBudget(r) })
  const pages = layout.buildPages(measureContext(), data)
  const texts = pages.map(page => page.commands.filter(c => c.type === 'text').map(c => c.text).join(''))
  assert.deepEqual([...new Set(pages.map(p => p.section))], data.sections.map(s => s.title))
  assert.deepEqual(data.sections.map(s => s.number), ['01', '02', '03', '04', '附录'])
  const first = readable(texts[0])
  for (const fact of ['样例路12号', '26000', '234.00万元', '25200元/㎡', '1.2:1', '10年']) assert.ok(first.includes(fact), fact)
  const amounts = pages[0].commands.filter(c => c.type === 'text')
  const total = amounts.find(c => c.text.includes('234.00'))
  const unit = amounts.find(c => readable(c.text).includes('26000'))
  assert.ok(total && unit && total.size >= 24 && unit.size >= 20, 'headline prices stand out above 15px body text')
  const sectionText = number => readable(paintedText(pages.filter(page => page.section === data.sections[number - 1].title)))
  for (const fact of ['成交', '25800元/㎡', '2026-11-10', '7天']) assert.ok(sectionText(2).includes(fact), fact)
  for (const use of ['刚需自住', '改善置换', '出租持有']) assert.ok(sectionText(3).includes(use))
  for (const fact of ['预算总价', '贷款本金', '契税', '增值税及附加', '三项税费合计', '0元']) assert.ok(sectionText(4).includes(fact), fact)
  assert.ok(first.includes('37栋') && first.includes('860户'))
  noInternalReferences(paintedText(pages))
  assert.doesNotMatch(texts[0], /户\s*户|栋\s*栋/)
})

test('all frozen market observations and substantive adjustment notes reach the PDF without their storage identifiers', () => {
  const kinds = ['sale_deal', 'auction_deal', 'listing', 'rent', 'filing_reference', 'community_reference']
  const evidence = Array.from({ length: 60 }, (_, i) => ({
    id: 'ev_item_' + (100 + i), kind: kinds[i % kinds.length], sourceRecordId: 'db_' + (100 + i),
    source: 'houses', url: 'https://example.test/house/' + (100 + i),
    unitPrice: i % kinds.length === 3 ? 40.25 + i : 20000 + i, areaSqm: 120 + i, date: '2026-11-01'
  }))
  Object.assign(evidence[0], { bedrooms: 4, floor: 8, ceilingHeightM: 3.2, comparisonAttributes: {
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
  assert.ok(pages.filter(page => page.section === appendix.title).length > 2)
  const rendered = paintedText(pages)
  const rows = appendix.items.map(item => readable([item.group, item.label, item.value, item.note].join(' ')))
  assert.deepEqual(data.valuationSnapshot.evidence, evidence)
  assert.deepEqual(data.valuationSnapshot.modelEstimate, candidate)
  for (const item of evidence) {
    const rate = item.unitPrice + (item.kind === 'rent' ? '元/㎡/月' : '元/㎡')
    const matches = rows.filter(row => row.includes(item.areaSqm + '㎡') && row.includes(rate) && row.includes(item.date))
    assert.equal(matches.length, 1, item.id)
    assert.ok(readable(rendered).includes(rate), 'painted unit price for ' + item.id)
  }
  const firstRecord = rows.find(row => row.includes('20000元/㎡') && row.includes('120㎡'))
  for (const word of ['4室', '8层', '15层', '3.2米', '物业管理完善', '户型合理', '无电梯', '无地下室', '有独立庭院']) {
    assert.ok(firstRecord.includes(word), word)
  }
  for (const a of candidate.adjustments) {
    assert.ok(allText(data).includes(a.description), a.factor)
    assert.ok(rendered.includes(a.description.slice(-3)), a.factor)
  }
  for (const word of [candidate.summary, candidate.buyerAdvice, candidate.disposalAdvice, '装修资金需求',
    '适用于普通住宅的修正细则。', '物业记录需核验。', '18881元/㎡', '77', '19666元/㎡', '31']) {
    assert.ok(readable(rendered).includes(readable(word)), word)
  }
  noInternalReferences(rendered)
  assert.ok(!rendered.includes('guide_id'))
  assert.equal(rendered.split(candidate.buyerAdvice).length - 1, 1)
  assert.equal(rendered.split('部分样本缺少合同核验。').length - 1, 1)
})

test('a historical report without evidence, model or sources creates no empty appendix', () => {
  const r = fixture({ status: 'rule_only', evidence: [], modelEstimate: null })
  const data = exporter.collect({ data: withBudget(r) })
  assert.deepEqual(data.sections.map(s => s.number), ['01', '02', '03', '04'])
})

test('knowledge with missing provenance stays traceable without exposing backend warning codes', () => {
  const r = fixture({ knowledgeUsed: [{ id: 'k_first', title: '评估依据', version: '1' }, { id: 'k_second', title: '市场说明' }],
    warnings: ['KNOWLEDGE_SOURCE_MISSING:k_first', 'KNOWLEDGE_SOURCE_MISSING:k_second', '历史成交需核验', 'KNOWLEDGE_SOURCE_MISSING:k_old'],
    baseline: { warnings: ['KNOWLEDGE_SOURCE_MISSING:k_first', '历史成交需核验'] } })
  const data = exporter.collect({ data: withBudget(r) })
  const text = paintedText(layout.buildPages(measureContext(), data))
  assert.match(text, /历史成交需核验/)
  assert.match(text, /来源|出处|原始资料|参考资料/)
  assert.match(text, /核实|核验|确认/)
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
    return readable(paintedText(layout.buildPages(measureContext(), doc).filter(p => p.section === doc.sections[0].title)))
  }
  const selected = first(baseline)
  for (const part of ['24834', '17978', '70%', '30%']) assert.ok(selected.includes(part), part)
  assert.doesNotMatch(selected, /50%|17079/)
  const old = { marketBase: baseline.marketBase, components: baseline.components }
  for (const b of [old, { ...baseline, marketComponents: [{ source: '小区均价', unitPrice: 24834 }] }]) {
    assert.doesNotMatch(first(b), /50%|70%|30%|17079/)
  }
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
  const examples = readable(data.sections[1].items.map(it => [it.label, it.value, it.note].join(' ')).join(' '))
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
  for (const phrase of ['请核对采光', '确认交付日期', '需核对朝向', '合同核验要点']) assert.ok(printed.includes(phrase), phrase)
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
  const text = readable(paintedText(layout.buildPages(measureContext(), doc).filter(page => page.section === appendix.title)))
  assert.ok(text.includes('2026-11-10'), 'the market date includes its year')
  assert.ok(text.includes('25800元/㎡'), 'the original transaction price and unit remain paired')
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
