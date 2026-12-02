// All figures and model opinions belong to this valuation. Page state may contain
// a newer selection. Additional inputs require a matching budget or guide score.
const { READY_STATUSES, FALLBACK_LABELS } = require('./valuation-result.js')
const STATUS = { model_estimate: '模型估价已采用', needs_review: '模型候选待复核', rule_only: '公式参考结果', insufficient_data: '数据不足，无法估价' }
const SOURCE = { model: '模型估价', rule: '公式基准参考' }
const KIND = { sale_deal: '普通成交', auction_deal: '法拍成交', listing: '出售挂牌', rent: '租金样本', community_reference: '小区均价', filing_reference: '备案参考' }
const MISSING = { areaSqm: '单套面积', floor: '所在楼层', totalFloors: '总楼层', rooms: '户型', orientation: '朝向', decoration: '装修', propertyType: '房屋性质', occupancy: '占用情况', deliveryStatus: '交付条件', saleDeals: '普通成交样本', marketPriceReference: '市场价格参考' }
const NA = '暂无数据'
function number(value, unit = '') {
  return Number.isFinite(value) && value > 0 ? String(Math.round(value * 100) / 100) + unit : NA
}
function join(values) { return values.filter(v => v !== undefined && v !== null && v !== '').join(' · ') }
function display(value) { return value === undefined || value === null || value === '' ? NA : String(value) }
function row(group, label, value, extra) { return { group, label, value: display(value), ...extra } }
function time(value) {
  const d = new Date(value)
  return value && Number.isFinite(d.getTime()) ? new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ') + '（北京时间）' : '未记录'
}
function span(range) { return number(range.low) + ' – ' + number(range.high, ' 元/㎡') }
function countText(value, suffix) {
  if (!value) return ''
  const text = String(value).trim()
  return /^\d[\d,]*$/.test(text) ? text + ' ' + suffix : text
}
function floorText(attr) {
  const floor = attr.floor
  if (floor === undefined || floor === null || floor === '') return NA
  if (/^\d+$/.test(String(floor))) return floor + ' 层' + (attr.totalFloors ? ' / 共 ' + attr.totalFloors + ' 层' : '')
  return String(floor) + (attr.totalFloors && !/共|总|\//.test(String(floor)) ? ' / 共 ' + attr.totalFloors + ' 层' : '')
}

function sampleSelection(evidence, match) {
  const referenced = new Set(match.evidenceIds || [])
  const priority = item => referenced.has(item.id) ? 2 : match.targetBedrooms && item.bedrooms === match.targetBedrooms ? 1 : 0
  const sorted = [...evidence].sort((a, b) => priority(b) - priority(a) || String(b.date || '').localeCompare(String(a.date || '')) || String(a.id).localeCompare(String(b.id)))
  const picked = []
  for (const kind of ['sale_deal', 'listing', 'rent', 'auction_deal']) {
    const group = sorted.filter(e => e.kind === kind)
    picked.push(...group.slice(0, kind === 'sale_deal' ? 2 : 1))
  }
  return picked
}

function comparableAdvice(target, match, sales, effectivePrice, asOfDate) {
  const selected = new Set(match.evidenceIds || [])
  const peers = sales.filter(it => selected.has(it.id) && it.unitPrice > 0)
  if (!peers.length || !match.targetBedrooms) return []
  const mean = peers.reduce((sum, peer) => sum + peer.unitPrice, 0) / peers.length
  const difference = effectivePrice > 0 ? effectivePrice - mean : null
  const delta = difference === null ? '' : difference === 0 ? '与采用单价持平' :
    '本套采用单价较其' + (difference > 0 ? '高 ' : '低 ') + number(Math.abs(difference), ' 元/㎡') + '（' + numberPercent(Math.abs(difference) / mean) + '）'
  const rows = [row('议价参照与可比性', '同居室成交对照', join([peers.length + ' 笔' + match.targetBedrooms + '室普通成交，平均 ' + number(mean, ' 元/㎡'), delta]) + '。')]
  const nearest = target.areaSqm > 0 && peers.filter(e => e.areaSqm > 0)
    .sort((a, b) => Math.abs(a.areaSqm - target.areaSqm) - Math.abs(b.areaSqm - target.areaSqm))[0]
  if (nearest) {
    const areaDiff = nearest.areaSqm - target.areaSqm
    const ageDays = (Date.parse(asOfDate) - Date.parse(nearest.date)) / 86400000
    const date = join([nearest.date, Number.isInteger(ageDays) && ageDays >= 0 ? '距估价数据时点 ' + ageDays + ' 天' : ''])
    const areaText = areaDiff === 0 ? '与本套面积相同' : '比本套' + (areaDiff > 0 ? '大 ' : '小 ') + number(Math.abs(areaDiff), ' ㎡')
    rows.push(row('议价参照与可比性', '样本面积与时点', '面积最接近的同居室样本为 ' + number(nearest.areaSqm, ' ㎡') + '，' + areaText + '。' + (date || '成交日期待核实') + '。议价前再查面积相近、日期更新的实际成交。'))
  } else rows.push(row('议价参照与可比性', '样本局限', '同居室样本或本套面积未记录，面积差尚不能量化。请补充成交建筑面积及交付现状再议价。'))
  return rows
}

function interval(low, high) { return low === high ? String(low) : low + '–' + high }
function rentalAdvice(rents, area, totalPrice) {
  if (!rents.length) return '本次没有租金明细可供测算。请取得同户型实际租约，核对免租期、空置期和物业费承担方。'
  const min = Math.min(...rents), max = Math.max(...rents)
  const source = rents.length + ' 条租赁挂牌，租金为 ' + interval(number(min), number(max)) + ' 元/㎡/月' + '。'
  if (!(area > 0)) return source + '缺少对应单套面积，暂无法折算整套月租。'
  const low = min * area, high = max * area
  const rent = '按 ' + number(area, ' ㎡') + ' 折算，整套报价月租约 ' + interval(Math.round(low), Math.round(high)) + ' 元。'
  const yieldText = totalPrice > 0 ? '以采用总价计，年化毛租售比约 ' + interval(numberPercent(low * 12 / totalPrice), numberPercent(high * 12 / totalPrice)) + '。' : ''
  return source + rent + yieldText + '复核实际签约租金，并扣除空置、管理和维修成本。'
}

function evidenceDetail(e) {
  const attrs = e.comparisonAttributes || {}
  const floor = e.floor ?? attrs.floor
  const features = [
    e.areaSqm ? number(e.areaSqm, ' ㎡') : '', e.bedrooms ? e.bedrooms + ' 室' : '',
    floor != null ? floorText({ floor, totalFloors: attrs.totalFloors }) : attrs.totalFloors ? '共 ' + attrs.totalFloors + ' 层' : '',
    e.ceilingHeightM ? '建筑层高 ' + number(e.ceilingHeightM, ' 米') : '',
    attrs.propertyType, attrs.orientation, attrs.decoration, attrs.buildYear ? attrs.buildYear + ' 年建成' : '', attrs.structure,
    e.managementGrade || attrs.managementGrade ? '物业管理' + (e.managementGrade || attrs.managementGrade) : '',
    attrs.layoutQuality ? '户型' + attrs.layoutQuality : '', attrs.streetNoise, attrs.roofType
  ]
  for (const [key, label] of [['elevator', '电梯'], ['hasBasement', '地下室'], ['privateYard', '独立庭院']]) {
    if (typeof attrs[key] === 'boolean') features.push((attrs[key] ? '有' : '无') + label)
  }
  const refs = [e.id ? '证据 ' + e.id : '', e.source ? '来源 ' + e.source : '', e.sourceRecordId ? '源记录 ' + e.sourceRecordId : '', e.url]
  return row(KIND[e.kind] || e.kind || '其他市场参考', e.date || '日期未记录',
    join([number(e.unitPrice, e.kind === 'rent' ? ' 元/㎡/月' : ' 元/㎡'), ...features]), { note: join(refs) })
}

function valuationDetails(report) {
  const detail = [], candidate = report.modelEstimate || {}
  const modelGroup = report.status === 'needs_review' ? '模型修正明细（待复核）' : '模型修正明细'
  // Some historical reports stored edited adopted opinions alongside the
  // original candidate. Preserve both only when their text actually differs.
  for (const [key, label] of [['summary', '原始估价判断'], ['buyerAdvice', '原始买方建议'], ['disposalAdvice', '原始处置建议']]) {
    if (report.status === 'model_estimate' && candidate[key] && report[key] && candidate[key] !== report[key]) {
      detail.push(row(modelGroup, label, candidate[key]))
    }
  }
  for (const adjustment of candidate.adjustments || []) {
    detail.push(row(modelGroup, adjustment.factor, adjustment.description, {
      note: (adjustment.evidenceIds || []).length ? '引用证据 ' + adjustment.evidenceIds.join('、') : ''
    }))
  }
  if ((candidate.evidenceIds || []).length) detail.push(row(modelGroup, '估价结论引用证据', candidate.evidenceIds.join('、')))
  const market = report.market || {}
  const dealSources = { same_bedroom_sale_evidence: '同居室成交样本', community_deal_summary: '小区成交汇总', individual_sale_evidence: '逐笔成交样本' }
  const measures = [
    ['recentDealAvg', '普通成交均价'], ['auctionDealAvg', '法拍成交均价'], ['listingAvg', '挂牌均价'],
    ['listingP25', '挂牌价下四分位数'], ['listingMedian', '挂牌价中位数'], ['rentPerSqm', '单位月租'],
    ['filingPrice', '备案价'], ['gongdiPrice', '工抵价']
  ]
  for (const [key, label] of measures) {
    if (!(market[key] > 0)) continue
    let note = ''
    if (key === 'recentDealAvg') note = join([dealSources[market.recentDealSource], market.dealCount > 0 ? market.dealCount + ' 笔成交' : ''])
    if (['listingP25', 'listingMedian'].includes(key) && market.listingSampleCount > 0) note = market.listingSampleCount + ' 条挂牌样本'
    detail.push(row('市场统计口径', label, number(market[key], key === 'rentPerSqm' ? ' 元/㎡/月' : ' 元/㎡'), { note }))
  }
  const evidence = report.evidence || []
  for (const kind of new Set(evidence.map(e => e.kind))) {
    for (const e of evidence.filter(e => e.kind === kind)) detail.push(evidenceDetail(e))
  }
  for (const k of report.knowledgeUsed || []) {
    const refs = join([k.id, k.version, k.source, k.sourceUrl])
    if (refs || k.content || k.summary) detail.push(row('业务知识来源', k.title || '参考资料',
      k.content || k.summary || refs, { note: k.content || k.summary ? refs : '' }))
  }
  const warnings = new Set([...(report.warnings || []), ...((report.baseline || {}).warnings || [])])
  const missingSources = []
  for (const warning of warnings) {
    const match = /^KNOWLEDGE_SOURCE_MISSING:(.+)$/.exec(warning)
    if (match) {
      const id = match[1], item = (report.knowledgeUsed || []).find(k => k.id === id)
      missingSources.push(item && item.title ? '《' + item.title + '》（' + id + '）' : '资料编号 ' + id)
    } else detail.push(row('数据质量与使用限制', '核查提示', warning, { warning: true }))
  }
  if (missingSources.length) {
    detail.push(row('数据质量与使用限制', '参考资料出处待核',
      '以下 ' + missingSources.length + ' 项参考资料缺少原始出处，引用前请核对发布方和原文。', { note: missingSources.join('、'), warning: true }))
  }
  return detail
}

function collectValuation(d, finance) {
  const r = JSON.parse(JSON.stringify(d.valuationReport))
  if (!READY_STATUSES.includes(r.status)) throw new Error('评估尚未完成，暂不能导出')
  const target = r.target || {}, attr = target.attributes || {}, facts = r.communityFacts || {}
  const market = r.market || {}, baseline = r.baseline || {}, match = market.roomComparison || {}
  const candidate = r.modelEstimate || {}, review = r.status === 'needs_review', house = target.type === 'house'
  const status = STATUS[r.status], source = SOURCE[r.effectiveSource] || '暂无采用价格'
  const fallback = r.fallbackReason ? (FALLBACK_LABELS[r.fallbackReason] || '未取得可采用的模型结果。') + '（' + r.fallbackReason + '）' : ''
  const evidence = r.evidence || [], quality = r.dataQuality || {}, versions = r.versions || {}
  const missing = [...new Set([...(r.missingFields || []), ...(candidate.missingFields || [])].map(k => MISSING[k] || String(k)))]
  const demo = Boolean(r.isDemo || d.demoMode)
  const updated = quality.asOfDate || (r.generatedAt || '').slice(0, 10)
  const reference = evidence.find(item => item.kind === 'community_reference')
  const avg = reference ? reference.unitPrice : market.communityAvg
  const avgLabel = !reference && market.communityAvgSource === 'listing_average' ? '小区挂牌均价' : '小区均价'
  const parkingFactor = (baseline.factors || []).find(f => f.key === 'parking')
  const parking = parkingFactor && parkingFactor.value || facts.parking || market.parking, floor = floorText(attr)
  const buildYear = Number((String(attr.buildYear || facts.buildYear || '').match(/\d{4}/) || [])[0])
  const asOfYear = Number(updated.slice(0, 4))
  const age = buildYear >= 1800 && asOfYear >= buildYear ? (asOfYear - buildYear) + ' 年' : NA
  const room = attr.rooms ? (/^\d+$/.test(String(attr.rooms)) ? attr.rooms + ' 室' : attr.rooms) : null
  const overrideNames = Object.keys(target.overrides || {}).map(key => MISSING[key] || ({ buildYear: '建成年份', ceilingHeightM: '建筑层高', elevator: '电梯' }[key]) || key)
  const sale = evidence.filter(e => e.kind === 'sale_deal')
  const salePrices = sale.map(e => e.unitPrice).filter(v => Number.isFinite(v) && v > 0)
  const rentPrices = evidence.filter(e => e.kind === 'rent').map(e => e.unitPrice).filter(v => Number.isFinite(v) && v > 0)
  const saleSummary = salePrices.length ? salePrices.length + ' 条普通成交样本，单价 ' + number(Math.min(...salePrices)) + '–' + number(Math.max(...salePrices), ' 元/㎡') : '本次快照未收录普通成交明细，成交对照有限'
  const gap = r.effectiveUnitPrice > 0 && target.listingUnitPrice > 0 ? Math.round((target.listingUnitPrice / r.effectiveUnitPrice - 1) * 1000) / 10 : null
  const overview = [
    row('房屋与小区', '房屋属性', join([target.propertyType, room, attr.orientation, house && target.areaSqm ? number(target.areaSqm, ' ㎡') : '', attr.decoration])),
    row('房屋与小区', '建筑与规模', join([buildYear ? buildYear + ' 年建成' : '', facts.buildType, countText(facts.buildingCount, '栋'), countText(facts.householdCount, '户'), attr.ceilingHeightM ? '建筑层高 ' + number(attr.ceilingHeightM, ' 米') : ''])),
    row('房屋与小区', '物业与配套', join([facts.propertyCompany, facts.propertyFee ? '物业费 ' + facts.propertyFee : '', market.schoolDistance != null ? '最近学校 ' + market.schoolDistance + ' 米' : '', market.stationDistance != null ? '最近地铁 ' + market.stationDistance + ' 米' : '']))
  ]
  if (facts.developer || facts.plotRatio || facts.greeningRate) {
    overview.push(row('房屋与小区', '开发与规划', join([facts.developer, facts.plotRatio ? '容积率 ' + facts.plotRatio : '', facts.greeningRate ? '绿化率 ' + facts.greeningRate : ''])))
  }
  if (overrideNames.length) overview.push(row('房屋与小区', '人工补录项', overrideNames.join('、')))
  overview.push(row('主要估价依据', '市场对照', saleSummary), row('主要估价依据', '价格采用依据', review ? '模型候选需人工复核，本次采用' + source + '。' : status + '。' + fallback))
  if (r.status === 'model_estimate' && (r.summary || candidate.summary)) overview.push(row('主要估价依据', '估价判断', r.summary || candidate.summary))
  if (baseline.marketBasis || baseline.marketBase > 0) {
    const parts = baseline.marketComponents || []
    const complete = parts.length && parts.every(c => c.source && Number.isFinite(c.unitPrice) && c.unitPrice > 0 &&
      Number.isFinite(c.weight) && c.weight >= 0 && c.weight <= 1)
    const terms = complete ? parts.map(c => c.source + ' ' + number(c.unitPrice, ' 元/㎡') + ' × ' + numberPercent(c.weight)).join(' + ') : ''
    overview.push(row('主要估价依据', '市场基价取值', baseline.marketBasis || '本次快照未记录具体取值方法',
      { note: terms || (baseline.marketBase > 0 ? '本次快照未记录完整的价格分项及权重。' : '') }))
  }
  if (baseline.marketBase > 0 && baseline.feature && baseline.feature.adjustmentPct) {
    const cap = baseline.cappedByFiling ? '，按备案参考价封顶至 ' + number(r.baselineUnitPrice, ' 元/㎡') : ''
    overview.push(row('主要估价依据', '公式修正过程', '市场基价 ' + number(baseline.marketBase, ' 元/㎡') + '，特征修正 ' + baseline.feature.adjustmentPct + cap + '。'))
  }
  if (baseline.factors && baseline.factors.length) {
    for (const f of baseline.factors) overview.push(row('影响价格的房产因素', f.label, join([f.value, f.effect, f.detail])))
  } else {
    if (baseline.marketValue > 0) overview.push(row('主要估价依据', '市场比较结果', number(baseline.marketValue, ' 元/㎡')))
    if (baseline.incomeValue > 0) overview.push(row('主要估价依据', '租金收益参考', number(baseline.incomeValue, ' 元/㎡') + (Number.isFinite(baseline.incomeWeight) ? '，本版规则权重 ' + numberPercent(baseline.incomeWeight) : '')))
    overview.push(row('资料完整性', '待核实事项', missing.join('、') || '本次评估未列出待核实字段'))
  }
  const chart = [['baseline', '公式基准价', r.baselineUnitPrice], ['model', '模型候选价' + (review ? '（待复核）' : ''), r.modelUnitPrice], ['effective', '当前采用价', r.effectiveUnitPrice]].map(([key, label, raw]) => ({ key, label, amount: raw > 0 ? raw : null, value: number(raw) }))
  const prices = chart.map(it => row('价格明细', it.label, number(it.amount, ' 元/㎡')))
  prices.push(row('价格明细', '采用总价', house ? number(r.totalPriceYuan, ' 元') : '小区参考，不计算总价'))
  if (house && review && candidate.totalPriceYuan > 0) prices.push(row('价格明细', '候选总价（待复核）', number(candidate.totalPriceYuan, ' 元'), { warning: true, note: '候选结果尚未采纳' }))
  if (r.priceRange) prices.push(row('价格明细', '采用参考区间', span(r.priceRange)))
  if (review && candidate.priceRange) prices.push(row('价格明细', '候选参考区间（待复核）', span(candidate.priceRange), { warning: true }))
  if (r.reviewReasons && r.reviewReasons.length) prices.push(row('价格明细', '复核原因', r.reviewReasons.join('；'), { warning: true }))
  if (fallback) prices.push(row('价格明细', '回退原因', fallback, { warning: true }))
  const counts = ['sale_deal', 'auction_deal', 'listing', 'rent'].map(k => KIND[k] + ' ' + evidence.filter(it => it.kind === k).length + ' 条')
  prices.push(row('市场样本与可比性', '快照样本', counts.join(' / ')))
  if (match.targetBedrooms) prices.push(row('市场样本与可比性', '同户型对照', match.targetBedrooms + ' 室，匹配 ' + match.matchedCount + ' 条；' + (match.matchedCount ? '本次使用 ' + match.usedCount + ' 条普通成交' : '采用可用的小区市场参考')))
  const latest = sale.map(e => e.date).filter(v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)).sort().pop()
  if (latest && updated) {
    const days = (Date.parse(updated.slice(0, 10)) - Date.parse(latest)) / 86400000
    if (Number.isInteger(days) && days >= 0) prices.push(row('市场样本与可比性', '成交时效', '最近一笔普通成交为 ' + latest + '，距数据时点 ' + days + ' 天。'))
  }
  const picks = sampleSelection(evidence, match)
  for (const e of picks) {
    const group = '代表性市场记录（' + picks.length + ' 条）'
    const subject = join([e.date || '日期未记录', e.areaSqm ? number(e.areaSqm, ' ㎡') : '', e.bedrooms ? e.bedrooms + ' 室' : '', e.floor, number(e.unitPrice, e.kind === 'rent' ? ' 元/㎡/月' : ' 元/㎡')])
    prices.push(row(group, KIND[e.kind], subject, { note: join([e.id, e.source || '来源未记录']) }))
  }
  if (!picks.length) prices.push(row('市场样本与可比性', '可比明细', '本次快照没有可列示的市场记录'))
  const advice = [
    row('购置用途分析', '刚需自住', join([house ? join([room, target.areaSqm ? number(target.areaSqm, ' ㎡') : '', attr.orientation]) : '本次为小区参考估价', market.schoolDistance != null ? '学校距离约 ' + market.schoolDistance + ' 米' : '学校距离待核实']) + '。现场核对房间采光与通勤时长，有入学需求时另查当年招生范围及资格。'),
    row('购置用途分析', '改善置换', join([floor !== NA ? '所在楼层 ' + floor : '所在楼层待核实', parking ? '车位比 ' + parking : '车位比待核实']) + '。看房时核对电梯等候时间、停车权属与费用，并把两套房的交付日期列入资金安排。'),
    row('购置用途分析', '出租持有', rentalAdvice(rentPrices, house ? target.areaSqm : null, house ? r.totalPriceYuan : null))
  ]
  if (house) advice.push(...comparableAdvice(target, match, sale, r.effectiveUnitPrice, updated))
  // The guide's scoring uses community statistics. Only copy a score that
  // the visible analysis computed for this exact community valuation.
  const guide = d.report || {}
  if (!house && r.valuationId && guide.valuationId === r.valuationId && guide.advice) {
    for (const [key, label] of [['investment', '投资综合'], ['selfuse', '自住综合']]) {
      const score = guide.advice[key]
      if (!score || !Number.isFinite(score.totalScore)) continue
      const parts = (score.categories || []).filter(c => c.name && Number.isFinite(c.score)).map(c => c.name + ' ' + c.score + ' 分')
      advice.push(row('小区用途评分', label, join([score.totalScore + ' 分', score.level]), { note: parts.join(' / ') }))
    }
  }
  if (gap !== null) advice.push(row('报价与交易判断', '挂牌与采用价', '目标挂牌 ' + number(target.listingUnitPrice, ' 元/㎡') + '，' + (gap === 0 ? '与采用单价一致' : '比采用单价' + (gap > 0 ? '高 ' : '低 ') + Math.abs(gap) + '%') + '。'))
  if (r.status === 'model_estimate' || review && r.modelEstimate) {
    const group = review ? '模型候选意见（待复核）' : '模型意见'
    if (review) advice.push(row(group, '意见状态', '以下候选意见未作为已采用结论。', { warning: true }))
    if (review && (candidate.summary || r.summary)) advice.push(row(group, '候选估价判断', candidate.summary || r.summary))
    if (r.buyerAdvice || candidate.buyerAdvice) advice.push(row(group, '买方建议', r.buyerAdvice || candidate.buyerAdvice))
    if (r.disposalAdvice || candidate.disposalAdvice) advice.push(row(group, '处置建议', r.disposalAdvice || candidate.disposalAdvice))
  } else advice.push(row('交易判断', '意见状态', r.status === 'rule_only' ? '模型意见未采用，当前仅提供公式参考结果。' : '关键资料不足，暂无法给出价格与处置意见。'))
  if (missing.length) advice.push(row('签约前核验', '资料缺项', missing.join('、')))
  if (house && (attr.occupancy || attr.deliveryStatus || missing.includes('装修'))) {
    const verify = [missing.includes('装修') ? '装修资料缺失，现场逐项核对保养、设备与预计翻新支出' : '', attr.occupancy ? '已记载占用状态为' + attr.occupancy : '', attr.deliveryStatus ? '已记载交付条件为' + attr.deliveryStatus : ''].filter(Boolean)
    advice.push(row('签约前核验', '看房与交付', verify.join('；') + '。将确认的现状、腾退或维修责任写入交付清单。'))
  }
  const budget = []
  for (const [group, key] of [['贷款测算', 'loanRows'], ['交易税费', 'taxRows']]) {
    if (finance && finance.ready) {
      for (const it of finance[key]) budget.push(row(group, it.label, it.value))
    } else budget.push(row(group, '预算状态', '待完成本次评估的预算确认'))
  }
  budget.push(row('数据出处与口径', '预算假设', '按本次确认的预算总价、贷款条件和三项预算有效税率试算。有效税率为使用者输入值，税费合计仅覆盖本页三项。'), row('数据出处与口径', '数据时点', updated || '未记录'), row('数据出处与口径', '估价版本', join([versions.rule ? '基准规则：' + versions.rule : '', versions.prompt, r.modelEstimate ? (demo ? '模拟结果 ' : '模型候选 ') + join([versions.provider, versions.model]) : '本次无模型候选结果'])),
    row('数据出处与口径', '参考依据', (r.knowledgeUsed || []).map(k => k.title || k.id).filter(Boolean).join('、') || '本次未附知识参考'),
    row('数据出处与口径', '使用范围', '估价对应本次数据时点及房屋状态。预算按本次确认的条件试算，实际贷款以银行审批为准，税款以申报核定为准。'))
  const detail = valuationDetails(r)
  return {
    valuationId: r.valuationId || '', isDemo: demo, demoLabel: demo ? '演示数据 · 仅用于功能验证' : '',
    valuationSnapshot: r, reportKind: house ? '单套房估价报告' : '小区参考估价报告',
    title: target.name || (house ? '单套房产' : '小区参考'), subtitle: join([...new Set([target.city, target.district, target.name, facts.address || (facts.areaLocation ? '片区 ' + facts.areaLocation : '')])]),
    updatedAt: updated || '未记录', generatedAt: time(r.generatedAt), chart, missing,
    valuationSummary: { status, source, unitPrice: number(r.effectiveUnitPrice), totalPrice: house ? number(r.totalPriceYuan, ' 元') : '小区参考，不计算总价' },
    keyFacts: [[avgLabel, number(avg, ' 元/㎡')], ['所在楼层', floor], ['车位比', display(parking)], ['房龄', age]],
    sections: [
      { number: '01', title: '估价结论与房产概况', items: overview },
      { number: '02', title: '估价结果', heading: '价值分析与市场证据', items: prices },
      { number: '03', title: '购置建议与核验事项', items: advice },
      { number: '04', title: '贷款测算与交易税费', items: budget },
      ...(detail.length ? [{ number: '附录', title: '估价依据与核查明细', items: detail }] : [])
    ]
  }
}
function numberPercent(v) { return Math.round(v * 10000) / 100 + '%' }
module.exports = { collectValuation, READY_STATUSES }
