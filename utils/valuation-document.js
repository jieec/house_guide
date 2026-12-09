// All figures and model opinions belong to this valuation. Page state may contain
// a newer selection. Additional inputs require a matching budget or guide score.
const { customerTextFor, mainComparison, mentionsPeerPricing } = require('./valuation-customer-text.js')
const { marketView, comparisonLabel, comparisonNote } = require('./valuation-market-view.js')
const { READY_STATUSES, FIELD_LABELS } = require('./valuation-result.js')
const { groupDailyPrices, dailySeries, quarterlySaleSeries, medianOfSorted } = require('./valuation-time-series.js')
const STATUS = { model_estimate: '已采用AI估价', needs_review: '估价待复核', rule_only: '按房产资料测算', insufficient_data: '资料不足，暂无法估价' }
const SOURCE = { model: 'AI估价', rule: '按估价规则测算' }
const KIND = { sale_deal: '普通成交', auction_deal: '法拍成交', listing: '出售挂牌', rent: '出租挂牌', community_reference: '小区均价', filing_reference: '备案参考' }
const MISSING = { ...FIELD_LABELS, areaSqm: '单套面积', floor: '所在楼层', totalFloors: '总楼层', rooms: '户型', orientation: '朝向', decoration: '装修', propertyType: '房屋性质', occupancy: '占用情况', deliveryStatus: '交付条件', saleDeals: '普通成交记录', marketPriceReference: '可参考的市场价格', buildYear: '建成年份', ceilingHeightM: '建筑层高', elevator: '电梯', managementGrade: '物业服务情况', bedrooms: '居室数', parking: '车位比', '装修情况': '装修', '装修状况': '装修' }
const NA = '暂无数据'
function number(value, unit = '') {
  return Number.isFinite(value) && value > 0 ? String(Math.round(value * 100) / 100) + unit : NA
}
function join(values) { return values.filter(v => v !== undefined && v !== null && v !== '').join(' · ') }
// Omit the entire unsupported assertion. Removing only its qualifier could
// accidentally turn a conjecture in an archived report into a customer fact.
function recorded(value) {
  if (value == null) return ''
  const text = String(value).trim()
  const placeholder = /^(?:[-—–/]+|无数据|不详|不明|无资料|N\/?A|null|undefined)$/i
  const uncertain = /待(?:进一步|核|复|补|实看|确认|定|查)|尚未|尚待|未经|未核(?:实|对|验)|有冲突|暂无|未知|缺失|缺少|未(?:披露|记录|提供|知晓|确认)|资料不足|难以判断|无法判断|不确定|可能|推测|或许|有望|预计|或将/
  const followUp = /(?:需|须|应|请)(?:另行|要|进一步|再)?(?:核实|核验|核对|复核|确认)|^(?:核实|复核).+后/
  return placeholder.test(text) || uncertain.test(text) || followUp.test(text) ? '' : text
}
function recordedParts(value) {
  return join(String(value || '').split(/；| · /).map(recorded))
}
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
    rows.push(row('议价参照与可比性', '样本面积与时点', '面积最接近的同居室样本为 ' + number(nearest.areaSqm, ' ㎡') + '，' + areaText + '。' + (date ? date + '。' : '')))
  }
  return rows
}

function interval(low, high) { return low === high ? String(low) : low + '–' + high }
function rentalAdvice(rents, area, totalPrice, factsOnly) {
  if (!rents.length) return factsOnly ? '' : '本次没有租金明细可供测算。请取得同户型实际租约，核对免租期、空置期和物业费承担方。'
  const min = Math.min(...rents), max = Math.max(...rents)
  const source = rents.length + ' 条租赁挂牌，租金为 ' + interval(number(min), number(max)) + ' 元/㎡/月' + '。'
  if (!(area > 0)) return factsOnly ? source : source + '缺少对应单套面积，暂无法折算整套月租。'
  const low = min * area, high = max * area
  const rent = '按 ' + number(area, ' ㎡') + ' 折算，整套报价月租约 ' + interval(Math.round(low), Math.round(high)) + ' 元。'
  const yieldText = totalPrice > 0 ? '按本报告总价测算，年化毛租售比约 ' + interval(numberPercent(low * 12 / totalPrice), numberPercent(high * 12 / totalPrice)) + '。' : ''
  return source + rent + yieldText + (factsOnly ? '' : '复核实际签约租金，并扣除空置、管理和维修成本。')
}

function evidenceAttributes(e) {
  const attrs = e.comparisonAttributes || {}
  const floor = e.floor ?? attrs.floor
  const features = [
    e.areaSqm ? number(e.areaSqm, ' ㎡') : '', e.bedrooms ? e.bedrooms + ' 室' : '',
    floor != null ? floorText({ floor, totalFloors: attrs.totalFloors }) : attrs.totalFloors ? '共 ' + attrs.totalFloors + ' 层' : '',
    e.ceilingHeightM ? '建筑层高 ' + number(e.ceilingHeightM, ' 米') : '',
    e.phase || attrs.phase, e.building || attrs.building, e.product || attrs.propertyType, attrs.orientation, attrs.decoration, attrs.buildYear ? attrs.buildYear + ' 年建成' : '', attrs.structure,
    e.managementGrade || attrs.managementGrade ? '物业管理' + (e.managementGrade || attrs.managementGrade) : '',
    attrs.layoutQuality ? '户型' + attrs.layoutQuality : '', attrs.streetNoise, attrs.roofType
  ]
  for (const [key, label] of [['elevator', '电梯'], ['hasBasement', '地下室'], ['privateYard', '独立庭院']]) {
    if (typeof attrs[key] === 'boolean') features.push((attrs[key] ? '有' : '无') + label)
  }
  return features
}

function evidenceDetail(e, house) {
  const features = evidenceAttributes(e), tier = comparisonLabel(e)
  const date = e.kind === 'community_reference' && e.date ? '记录 ' + e.date : e.date || (house ? KIND[e.kind] : '日期待核实')
  return row(KIND[e.kind] || '其他市场参考', date,
    join([number(e.unitPrice, e.kind === 'rent' ? ' 元/㎡/月' : ' 元/㎡'), ...(house ? features.map(recorded) : features)]),
    { note: tier ? join([tier, house ? recordedParts(comparisonNote(e)) : comparisonNote(e)]) : '' })
}

const SERIES = {
  sale_deal: { title: '普通成交单价', tone: 'sale', unit: '元/㎡' },
  auction_deal: { title: '法拍成交单价', tone: 'auction', unit: '元/㎡' },
  listing: { title: '出售挂牌单价', tone: 'listing', unit: '元/㎡' },
  rent: { title: '出租挂牌租金', tone: 'rent', unit: '元/㎡/月' }
}
function canPlotRecord(e) {
  return Object.prototype.hasOwnProperty.call(SERIES, e.kind) && Number.isFinite(e.unitPrice) && e.unitPrice > 0
}
function homeIdentity(e, clean) {
  return [e.areaSqm > 0 && number(e.areaSqm, '㎡'), e.bedrooms > 0 && e.bedrooms + '室',
    e.phase || e.comparisonAttributes?.phase].filter(Boolean).map(clean).filter(Boolean)
}

function appendixDateCharts(groups) {
  const charts = []
  for (const kinds of [['sale_deal', 'listing', 'auction_deal'], ['rent']]) {
    const available = kinds.filter(kind => groups.get(kind)?.points.length)
    if (!available.length) continue
    const series = available.map(kind => ({ label: KIND[kind], tone: SERIES[kind].tone, points: groups.get(kind).points }))
    const excluded = kinds.reduce((total, kind) => total + (groups.get(kind)?.excluded || 0), 0)
    const label = available.length === 1 ? SERIES[available[0]].title :
      available.includes('listing') ? '成交与出售挂牌单价' : '普通与法拍成交单价'
    charts.push({ title: label + '（按日期）', unit: SERIES[kinds[0]].unit, series,
      subtitle: ['每柱为当日同类收录记录的中位数', excluded && '另有 ' + excluded + ' 条因单价或日期无效、或晚于估价日未计入'].filter(Boolean).join(' · ') })
  }
  return charts
}

// A date shared by an entire series belongs in its caption. A missing date
// on even one row means the remaining dates must stay attached to each record.
function observationCharts(evidence, clean, asOf) {
  const charts = []
  const dateGroups = new Map()
  for (const [kind, series] of Object.entries(SERIES)) {
    const all = evidence.filter(e => e.kind === kind)
    if (!all.length) continue
    const records = all.filter(canPlotRecord)
      .sort((a, b) => a.unitPrice - b.unitPrice)
    const daily = groupDailyPrices(records, asOf)
    if (daily.hasCutoff) dateGroups.set(kind, { points: daily.points, excluded: all.length - records.length + daily.unplaced })
    if (!records.length) continue
    const date = e => clean(e.date)
    const commonDate = date(records[0]) && records.every(e => date(e) === date(records[0])) ? date(records[0]) : ''
    const tier = comparisonLabel(records[0])
    const commonTier = tier && records.every(e => comparisonLabel(e) === tier) ? tier : ''
    const byDate = dailySeries(daily, series, KIND[kind], commonTier)
    if (byDate) {
      charts.push(byDate)
      continue
    }
    const rows = records.map((e, i) => {
      const identity = homeIdentity(e, clean)
      // The full known property attributes also serve older records which had
      // no comparison profile. Identity fields already displayed on the left
      // are removed here before building the supplementary line.
      const phase = e.phase || e.comparisonAttributes?.phase
      const attributes = evidenceAttributes(e).slice(2).filter(v => v && v !== phase)
      const conditions = [...new Set([...attributes, e.orientation, e.decoration].filter(Boolean).map(clean).filter(Boolean))]
      // Basic size, floor and orientation are visible in the row itself.
      // Preserve additional matching criteria recorded only as comparison tags.
      const separateTags = tags => (tags || []).filter(tag => !['面积段', '楼层档', '朝向'].includes(tag))
      const matched = separateTags(e.comparisonMatchedFactors)
      const other = separateTags(e.comparisonKnownFactors).filter(tag => !matched.includes(tag))
      if (matched.length) conditions.push(clean('与本套同档：' + matched.join('、')))
      if (other.length) conditions.push(clean('分档不同：' + other.join('、')))
      return { label: join(identity) || KIND[kind] + ' ' + (i + 1), value: e.unitPrice, tone: series.tone,
        detail: join([commonDate ? '' : date(e), commonTier ? '' : comparisonLabel(e), ...conditions]) }
    })
    const median = rows.length > 1 && (kind === 'listing' || kind === 'rent')
      ? medianOfSorted(rows.map(r => r.value)) : null
    charts.push({ kind: 'observations', sourceGroup: KIND[kind], ...series, rows, median,
      subtitle: join([commonDate && '记录日期 ' + commonDate, commonTier, '按单价由低到高排列']) })
  }
  return { charts, dateCharts: appendixDateCharts(dateGroups) }
}

function priceComparison(adoptedUnit, adoptedTotal, target, samples, clean, projectReference) {
  if (!Number.isFinite(adoptedUnit) || adoptedUnit <= 0) return null
  const house = target.type === 'house'
  const rows = [{ label: house ? '本套预测' : '小区参考单价', value: adoptedUnit, tone: 'prediction',
    detail: house && Number.isFinite(adoptedTotal) && adoptedTotal > 0
      ? '整套 ' + adoptedTotal.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' 元' : '' }]
  if (!house && Number.isFinite(projectReference.value) && projectReference.value > 0) rows.push(projectReference)
  if (house && Number.isFinite(target.listingUnitPrice) && target.listingUnitPrice > 0) {
    rows.push({ label: '业主挂牌', value: target.listingUnitPrice, tone: 'asking' })
  }
  for (const e of samples) {
    const kind = e.kind === 'sale_deal' ? '成交' : '挂牌'
    const tier = comparisonLabel(e).replace('辅助对照', '辅助').replace('主要可比', '可比')
    const label = (tier || '样本') + kind
    const conditions = [e.date, ...homeIdentity(e, clean)].map(clean).filter(Boolean)
    rows.push({ label, detail: join(conditions), value: e.unitPrice, tone: SERIES[e.kind].tone })
  }
  return rows.length > 1 ? { kind: 'comparison', sourceGroup: '价格对照',
    title: house ? '预测与市场单价对照' : '小区参考价与市场单价对照', unit: '元/㎡', rows } : null
}

function valuationDetails(report) {
  const detail = [], evidence = report.evidence || []
  const target = report.target || {}, candidate = report.modelEstimate || {}
  const house = target.type === 'house'
  const accepted = !house || report.status === 'model_estimate' && report.effectiveSource === 'model'
  const modelGroup = report.status === 'needs_review' ? '房屋条件分析（AI意见待复核）' : '房屋条件分析'
  for (const adjustment of accepted ? candidate.adjustments || [] : []) {
    let explanation = adjustment.description
    if (/面积/.test(adjustment.factor) && target.areaSqm > 0) {
      const ids = new Set(adjustment.evidenceIds || [])
      const sizes = evidence.filter(e => ids.has(e.id) && e.kind === 'sale_deal' && e.areaSqm > 0).map(e => e.areaSqm)
      if (sizes.length) {
        const lo = Math.min(...sizes), hi = Math.max(...sizes)
        const diff = lo - target.areaSqm
        const comparison = lo === hi
          ? (diff === 0 ? '两者面积相同。' : '相差 ' + number(Math.abs(diff), ' ㎡') + '，还应核对面积更接近的成交。')
          : '请优先比较面积接近、户型相似的成交。'
        explanation = '本套 ' + number(target.areaSqm, ' ㎡') + '；本项参考的成交面积为 ' + interval(number(lo), number(hi)) + ' ㎡。' + comparison
      }
    }
    detail.push(row(modelGroup, adjustment.factor, explanation))
  }
  const market = report.market || {}
  const measures = [
    ['recentDealAvg', '普通成交均价'], ['auctionDealAvg', '法拍成交均价'], ['listingAvg', '出售挂牌均价'],
    ['listingP25', '挂牌价较低的四分之一分界'], ['listingMedian', '挂牌中间价'], ['rentPerSqm', '每平方米月租金'],
    ['filingPrice', '备案参考价'], ['gongdiPrice', '工抵房参考价']
  ]
  const selectedListing = house && market.listingSampleCount === 1 && market.listingAvg === market.listingMedian &&
    (report.baseline?.marketComponents || []).find(part => part.source === '单套挂牌参考价' &&
      part.unitPrice === market.listingMedian && part.weight > 0 && part.weight <= 1)
  for (const [key, label] of measures) {
    if (!(market[key] > 0)) continue
    let note = ''
    if (key === 'recentDealAvg') note = join([market.recentDealSource === 'same_bedroom_sale_evidence' ? '与本套居室数相同' : '', market.dealCount > 0 ? market.dealCount + ' 笔成交' : ''])
    if (['listingP25', 'listingMedian'].includes(key) && market.listingSampleCount > 0) note = '按 ' + market.listingSampleCount + ' 条挂牌计算'
    if (selectedListing && key === 'listingAvg') note = '入选估价的挂牌共 1 套'
    if (selectedListing && key === 'listingMedian') note = join([note, '估价采用的挂牌单价，占基础单价的 ' + numberPercent(selectedListing.weight)])
    if (key === 'listingP25' && market.listingSampleCount === 1 && market[key] === market.listingMedian) continue
    const oneListing = market.referenceInfo && market.listingSampleCount === 1 && key === 'listingMedian'
    detail.push(row('小区价格统计', oneListing ? '一套挂牌单价' : label, number(market[key], key === 'rentPerSqm' ? ' 元/㎡/月' : ' 元/㎡'), { note }))
  }
  for (const kind of new Set(evidence.map(e => e.kind))) {
    for (const e of evidence.filter(e => e.kind === kind)) detail.push(evidenceDetail(e, house))
  }
  const warnings = new Set([...(report.warnings || []), ...((report.baseline || {}).warnings || [])])
  const warningLabels = {
    '模型证据已按类别和日期截取，不代表全部市场记录': '本报告仅覆盖列出的市场记录，小区可能还有其他成交或挂牌。',
    '楼层/总层数缺失，楼层修正按中性': '缺少具体所在层或总层数，本次未按楼层加减价格。',
    '车位比缺失，车位修正按中性': '每户可配的车位数尚未核实，本次未按车位加减价格。',
    '同居室可比成交少于3笔，样本代表性有限': '相同居室数的成交少于 3 笔，难以判断本套实际能成交的价格。'
  }
  const unverifiedTitles = new Set()
  let missingSource = false
  for (const warning of warnings) {
    if (String(warning).startsWith('KNOWLEDGE_SOURCE_MISSING:')) {
      missingSource = true
      const item = (report.knowledgeUsed || []).find(k => k.id === warning.slice('KNOWLEDGE_SOURCE_MISSING:'.length))
      if (item && item.title) unverifiedTitles.add(item.title)
    }
    else if (!house && !/^[A-Z][A-Z0-9_]+(?:[:：]|$)/.test(warning)) detail.push(row('使用这些资料时', '资料限制', warningLabels[warning] || warning))
  }
  for (const k of report.knowledgeUsed || []) {
    if (k.title && (!house || !unverifiedTitles.has(k.title)) && (k.summary || k.content)) detail.push(row('相关资料', k.title, k.summary || k.content))
  }
  if (!house && missingSource) detail.push(row('使用这些资料时', '政策与税费', (unverifiedTitles.size ? Array.from(unverifiedTitles, t => '《' + t + '》').join('、') : '部分参考资料') + '的发布出处仍待核实。涉及限购、入学或纳税时，请在签约前向当地主管部门确认。'))
  return detail
}

function buyerRows(group, opinion) {
  if (!opinion) return []
  // AI may return one paragraph with labelled advice by purchase purpose.
  const parts = String(opinion).split(/(?=(?:刚需自住|刚需|改善置换|改善|出租持有|出租|共同核验|共同核实|签约前核验)[:：])/)
  return parts.filter(Boolean).map(part => {
    const label = /^(刚需自住|刚需|改善置换|改善|出租持有|出租|共同核验|共同核实|签约前核验)[:：]/.exec(part)
    return row(group, label ? label[1] : '买方建议', label ? part.slice(label[0].length) : part)
  })
}

function collectValuation(d, finance) {
  const r = JSON.parse(JSON.stringify(d.valuationReport))
  // Legacy exports can be rebuilt from a saved record. Only public evidence
  // may feed statistics, sample tables, or the customer PDF.
  delete r.internalPeerCheck
  if (Array.isArray(r.evidence)) r.evidence = r.evidence.filter(e =>
    e && Object.prototype.hasOwnProperty.call(KIND, e.kind) && ![e.source, e.sourceRecordId, e.sourceProject].some(mentionsPeerPricing))
  if (!READY_STATUSES.includes(r.status)) throw new Error('评估尚未完成，暂不能导出')
  const target = r.target || {}, attr = target.attributes || {}, facts = r.communityFacts || {}
  const market = r.market || {}, baseline = r.baseline || {}, match = market.roomComparison || {}
  const candidate = r.modelEstimate || {}, review = r.status === 'needs_review', house = target.type === 'house'
  const adoptedUnit = house && r.status === 'insufficient_data' ? null : r.effectiveUnitPrice
  const showValuation = !house || Number.isFinite(adoptedUnit) && adoptedUnit > 0
  const adoptedTotal = showValuation ? r.totalPriceYuan : null
  const adoptedModel = r.status === 'model_estimate' && r.effectiveSource === 'model' && showValuation
  const marketDisplay = marketView(r)
  const { trial } = marketDisplay
  const status = house ? (r.status === 'insufficient_data' ? '未生成预测价' : '') : STATUS[r.status]
  const source = SOURCE[r.effectiveSource] || (house ? '' : '暂无采用价格')
  const clean = customerTextFor(r, { hidePeerPricing: true })
  const fallback = house ? '' : r.status === 'rule_only' ? (marketDisplay.modelAvailability || (r.fallbackReason === 'MODEL_TIMEOUT' ? 'AI估价超时，本次未取得分析结果，采用规则测算的参考价。' : '本次未取得可采用的AI估价，按房产资料测算参考价。')) :
    r.status === 'insufficient_data' ? '现有价格资料不足，暂无法给出可靠的估价。' : ''
  const evidence = r.evidence || [], quality = r.dataQuality || {}
  const missing = [...new Set([...(r.missingFields || []), ...(candidate.missingFields || [])].map(k => MISSING[k] || clean(k)).filter(k => k && /[^\x00-\x7f]/.test(k)))]
  const demo = Boolean(r.isDemo || d.demoMode)
  const updated = quality.asOfDate || (r.generatedAt || '').slice(0, 10)
  const reference = evidence.find(item => item.kind === 'community_reference')
  const avg = market.referenceInfo ? market.referenceInfo.unitPrice : reference ? reference.unitPrice : market.communityAvg
  const avgLabel = market.communityAvgSource === 'listing_average' ? '小区挂牌均价' : market.referenceInfo ? '平台参考单价' : '小区均价'
  const parkingFactor = (baseline.factors || []).find(f => f.key === 'parking')
  const profile = target.comparisonProfile || market.factorProfile || {}
  const verifiedParking = profile.parkingPerHousehold ?? attr.parkingPerHousehold
  const rawParking = String(market.parking || facts.parking || '')
  const ambiguousRatio = /^\s*\d+(?:\.\d+)?\s*[:：]\s*\d+(?:\.\d+)?\s*$/.test(rawParking)
  const parking = Number.isFinite(verifiedParking) && verifiedParking >= 0 ? Number(verifiedParking.toFixed(3)) + ' 位/户' :
    ambiguousRatio ? (house ? '' : rawParking + '（方向待核实）') : parkingFactor?.value || (/位\s*[/／]\s*户/.test(rawParking) ? rawParking : '')
  const totalStories = Number(attr.totalFloors)
  const sourceFloor = floorText(attr)
  const floor = marketDisplay.floorConflict ? (house ? '' : '层段冲突待核实') : marketDisplay.floorBand && (sourceFloor === NA || /^(?:低|中|高)(?:楼?层)?(?: |$)/.test(sourceFloor)) ?
    marketDisplay.floorBand + (attr.totalFloors ? ' / 共 ' + attr.totalFloors + ' 层' : '') : sourceFloor
  const buildYear = Number((String(attr.buildYear || (!house || !market.comparables ? facts.buildYear : '') || '').match(/\d{4}/) || [])[0])
  const asOfYear = Number(updated.slice(0, 4))
  const age = buildYear >= 1800 && asOfYear >= buildYear ? (asOfYear - buildYear) + ' 年' : NA
  const room = attr.rooms ? (/^\d+$/.test(String(attr.rooms)) ? attr.rooms + ' 室' : attr.rooms) : null
  const overrideNames = Object.keys(target.overrides || {}).map(key => MISSING[key] || (/[^\x00-\x7f]/.test(key) ? clean(key) : '')).filter(Boolean)
  const sale = evidence.filter(e => e.kind === 'sale_deal')
  const salePrices = sale.map(e => e.unitPrice).filter(v => Number.isFinite(v) && v > 0)
  const rentPrices = evidence.filter(e => e.kind === 'rent').map(e => e.unitPrice).filter(v => Number.isFinite(v) && v > 0)
  const saleSummary = salePrices.length ? salePrices.length + ' 条普通成交样本，单价 ' + interval(number(Math.min(...salePrices)), number(Math.max(...salePrices))) + ' 元/㎡' : '本次未取得可逐套比较的普通成交'
  const gap = adoptedUnit > 0 && target.listingUnitPrice > 0 ? Math.round((target.listingUnitPrice / adoptedUnit - 1) * 1000) / 10 : null
  const factsList = values => join(house ? values.map(recorded) : values)
  const overview = [
    row('房屋与小区', '房屋属性', factsList([target.propertyType, room, attr.orientation, house && target.areaSqm ? number(target.areaSqm, ' ㎡') : '', attr.phase, attr.building, attr.decoration])),
    row('房屋与小区', '建筑与规模', factsList([buildYear ? buildYear + ' 年建成' : '', facts.buildType, house && !recorded(floor) && Number.isInteger(totalStories) && totalStories > 0 ? '共 ' + totalStories + ' 层' : '', countText(facts.buildingCount, '栋'), countText(facts.householdCount, '户'), attr.ceilingHeightM ? '建筑层高 ' + number(attr.ceilingHeightM, ' 米') : ''])),
    row('房屋与小区', '物业与配套', factsList([facts.propertyCompany, facts.propertyFee ? '物业费 ' + facts.propertyFee : '', market.schoolDistance != null ? '最近学校 ' + market.schoolDistance + ' 米' : '', market.stationDistance != null ? '最近地铁 ' + market.stationDistance + ' 米' : '']))
  ]
  if (facts.developer || facts.plotRatio || facts.greeningRate) {
    overview.push(row('房屋与小区', '开发与规划', factsList([facts.developer, facts.plotRatio ? '容积率 ' + facts.plotRatio : '', facts.greeningRate ? '绿化率 ' + facts.greeningRate : ''])))
  }
  for (const item of marketDisplay.sourceRows) {
    overview.push(row('价格来源与口径', item.label, house ? recordedParts(item.value) : item.value))
  }
  if (overrideNames.length) overview.push(row('房屋与小区', '人工补录项', overrideNames.join('、')))
  const comparison = market.comparables
  const priceInsight = house && comparison ? { label: '本次成交样本',
    value: join([Array.isArray(comparison.primarySaleIds) ? '主要可比成交 ' + comparison.primarySaleIds.length + ' 笔' : '',
      Array.isArray(comparison.secondarySaleIds) ? '辅助成交 ' + comparison.secondarySaleIds.length + ' 笔' : '']) } :
    house ? (salePrices.length ? { label: '本次成交样本', value: saleSummary } : null) : marketDisplay.insight || mainComparison(target, match, sale, false)
  if (house && target.listingUnitPrice > 0) {
    const listed = target.areaSqm > 0 ? '按本套面积折合 ' + (target.listingUnitPrice * target.areaSqm / 10000).toFixed(2) + ' 万元。' : ''
    const difference = gap === null ? '' : gap === 0 ? '业主报价与预测单价相同。' :
      '业主报价比预测单价' + (gap > 0 ? '高 ' : '低 ') + number(Math.abs(target.listingUnitPrice - adoptedUnit), ' 元/㎡') + '（' + Math.abs(gap) + '%）。'
    overview.unshift(row('价格对照', '业主报价', number(target.listingUnitPrice, ' 元/㎡') + '，' + listed + difference, { emphasis: true }))
  }
  if (showValuation && (baseline.marketBasis || baseline.marketBase > 0)) {
    const parts = baseline.marketComponents || []
    const complete = parts.length && parts.every(c => c.source && Number.isFinite(c.unitPrice) && c.unitPrice > 0 && Number.isFinite(c.weight) && c.weight >= 0 && c.weight <= 1)
    const terms = complete ? parts.map(c => c.source + ' ' + number(c.unitPrice, ' 元/㎡') + ' × ' + numberPercent(c.weight)).join(' + ') : ''
    overview.push(row('价格是怎么算的', house ? '基础单价' : '基础参考价', number(baseline.marketBase, ' 元/㎡'),
      { note: terms || (baseline.marketBase > 0 ? '这次估价未记录各项价格所占的比重。' : '') }))
    if (baseline.priceQualification === 'comparable_sales') {
      const cap = baseline.cappedByFiling ? '按备案参考价封顶后，规则单价为 ' + number(r.baselineUnitPrice, ' 元/㎡') + '。' : ''
      overview.push(row('价格是怎么算的', '可比成交', '本次以主要可比成交为基价，已比较的条件不再叠加调整。' + cap))
    } else if (baseline.feature && baseline.feature.adjustmentPct) {
      const change = baseline.marketValue - baseline.marketBase
      const delta = trial && Number.isFinite(change) && change !== 0 ? '（每平方米' + (change > 0 ? '增加 ' : '减少 ') + number(Math.abs(change), ' 元') + '）' : ''
      const cap = baseline.cappedByFiling ? '，按备案参考价封顶至 ' + number(r.baselineUnitPrice, ' 元/㎡') : ''
      overview.push(row('价格是怎么算的', '房屋条件调整', (marketDisplay.adjustmentDetail ? '按下列条件合计调整约 ' : '按已核实的房产条件调整 ') + baseline.feature.adjustmentPct + delta + cap + '，测算单价为 ' + number(r.baselineUnitPrice, ' 元/㎡') + '。', { note: marketDisplay.adjustmentDetail }))
    }
  } else overview.push(row('价格是怎么算的', '小区实际成交', saleSummary))
  if (fallback) overview.push(row('价格是怎么算的', '估价说明', fallback))

  const effectiveLabel = house ? '预测单价' : '小区参考单价'
  const chart = [['baseline', '规则测算价', r.baselineUnitPrice], ['model', 'AI估价' + (review ? '（待复核）' : ''), r.modelUnitPrice], ['effective', effectiveLabel, adoptedUnit]].filter(([key]) => showValuation && (!house || key !== 'model' || adoptedModel))
    .map(([key, label, raw]) => ({ key, label, amount: raw > 0 ? raw : null, value: number(raw) }))
  const prices = [row('价格对照', effectiveLabel, number(adoptedUnit, ' 元/㎡'), { emphasis: true,
    note: house && adoptedTotal > 0 ? '整套 ' + number(adoptedTotal, ' 元') : '' })]
  if (showValuation && r.baselineUnitPrice > 0 && r.effectiveSource !== 'rule') prices.push(row('价格对照', '规则测算价', number(r.baselineUnitPrice, ' 元/㎡')))
  if (!house && r.modelUnitPrice > 0 && r.effectiveSource !== 'model') {
    prices.push(row('价格对照', review ? 'AI估价（待复核）' : 'AI参考价', r.modelUnitPrice === adoptedUnit ? '与报告参考单价相同' : number(r.modelUnitPrice, ' 元/㎡')))
  }
  if (r.priceRange && (!house || adoptedModel &&
    Number.isFinite(r.priceRange.low) && Number.isFinite(r.priceRange.high) && r.priceRange.low > 0 && r.priceRange.low <= r.priceRange.high)) prices.push(row('价格对照', '报告参考区间', span(r.priceRange)))
  if (!house && review && candidate.priceRange) prices.push(row('价格对照', 'AI参考区间（待复核）', span(candidate.priceRange)))
  const reasons = [...new Set((r.reviewReasons || []).map(clean).filter(Boolean))]
  if (!house && reasons.length) prices.push(row('价格对照', !r.modelEstimate ? '核价依据' : '如何理解AI估价', reasons.join(' ')))
  const counts = ['sale_deal', 'auction_deal', 'listing', 'rent'].map(k => [KIND[k], evidence.filter(it => it.kind === k).length]).filter(([, n]) => n > 0).map(([kind, n]) => kind + ' ' + n + ' 条')
  if (counts.length) prices.push(row('可比较的市场记录', '小区成交与挂牌', counts.join(' / ')))
  if (market.phaseGroups && !house) {
    if (marketDisplay.groupRows.length) {
      for (const item of marketDisplay.groupRows) prices.push(row('本次记录的分期与产品', item.label, item.value))
    } else prices.push(row('本次记录的分期与产品', '分期价格', '现有成交和挂牌不足以列出分期价格。'))
  }
  if (!market.comparables && match.targetBedrooms) prices.push(row('可比较的市场记录', '相同居室数', '本套 ' + match.targetBedrooms + ' 室，' + (match.usedCount > 0 ? '选用 ' + match.usedCount + ' 笔同居室成交作比较。' : '暂用小区整体资料作参考。')))
  const latest = sale.map(e => e.date).filter(v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)).sort().pop()
  if (latest && updated) {
    const days = (Date.parse(updated.slice(0, 10)) - Date.parse(latest)) / 86400000
    if (Number.isInteger(days) && days >= 0) prices.push(row('可比较的市场记录', '最近一笔成交', latest + '，距本次估价数据日期 ' + days + ' 天。'))
  }
  let picks
  if (house && market.comparables) {
    const m = market.comparables
    const records = new Map(evidence.map(e => [e.id, e]))
    const selected = [...(baseline.selectedSaleIds?.length ? baseline.selectedSaleIds : m.preferredSaleIds || m.primarySaleIds || []).slice(0, 3), ...(m.secondarySaleIds || []).slice(0, 3),
      ...(m.primaryListingIds || []).slice(0, 1), ...(m.secondaryListingIds || []).slice(0, 1)]
    picks = [...new Set(selected)].map(id => records.get(id)).filter(Boolean)
  } else picks = sampleSelection(evidence, match)
  const chartText = value => recorded(clean(value))
  const plotted = picks.filter(e => canPlotRecord(e) && (e.kind === 'sale_deal' || e.kind === 'listing'))
  const comparisonChart = r.status === 'insufficient_data' ? null : priceComparison(adoptedUnit, adoptedTotal, target, plotted, chartText,
    { label: avgLabel, value: avg, tone: 'reference' })
  const asOfDay = updated.slice(0, 10)
  const trend = market.trendInfo
  const quarterly = trend && !mentionsPeerPricing(trend.scopeLabel) ? quarterlySaleSeries(trend, chartText(trend.scopeLabel), asOfDay) : null
  for (const e of picks) {
    const subject = join([e.date || (house ? '' : '日期待核实'), e.areaSqm ? number(e.areaSqm, ' ㎡') : '', e.bedrooms ? e.bedrooms + ' 室' : '', e.floor, number(e.unitPrice, e.kind === 'rent' ? ' 元/㎡/月' : ' 元/㎡')])
    prices.push(row('选取的比较实例', join([comparisonLabel(e), KIND[e.kind]]), subject, { note: house ? recordedParts(comparisonNote(e)) : comparisonNote(e) }))
  }
  if (!house && !picks.length) prices.push(row('可比较的市场记录', '逐套价格', '本次未取得有金额的逐套成交或挂牌记录。'))
  for (const item of marketDisplay.profileRows) prices.push(row('选择可比房时对照的条件', item.label, house ? recordedParts(item.value) : item.value))
  for (const item of marketDisplay.conditionRows) {
    if (house && marketDisplay.floorConflict && item.label === '楼层记录核对') continue
    prices.push(row(house ? '房屋条件' : '本套资料与待核事项', item.label, house ? recordedParts(item.value) : item.value))
  }
  for (const item of marketDisplay.trendRows) prices.push(row('普通成交走势', item.label, house ? recordedParts(item.value) : item.value))
  const factorDetails = []
  for (const f of baseline.factors || []) {
    const effect = { '中性': '本次价格不作调整', '同居室选样': '优先比较相同居室数的房源', '未单独调价': '未单独调整价格', '可比选样': '用于选择可比较房屋', '计入位置分': '已计入地段条件' }
    if (house) {
      if (recorded(f.value) && !(marketDisplay.floorConflict && f.key === 'floorBand')) {
        factorDetails.push(row('估价采用的房屋条件', f.label, join([f.value, recorded(effect[f.effect] || f.effect)])))
      }
      continue
    }
    factorDetails.push(row('哪些条件影响价格', f.label, join([f.value, effect[f.effect] || f.effect, f.detail])))
  }
  const hasFactorProfile = !!(market.factorProfile || target.comparisonProfile)
  if (!hasFactorProfile) prices.push(...factorDetails)
  if (showValuation && baseline.incomeValue > 0) prices.push(row('其他估价参考', '按租金测算的单价', number(baseline.incomeValue, ' 元/㎡'), {note: baseline.incomeWeight === 0 ? '仅用于了解租金水平，本次房价未计入这项结果。' : ''}))
  const advice = house ? [
    row('购置用途分析', '刚需自住', join([room, target.areaSqm > 0 ? number(target.areaSqm, ' ㎡') : '', attr.orientation,
      market.schoolDistance != null ? '最近学校 ' + market.schoolDistance + ' 米' : ''].map(recorded))),
    row('购置用途分析', '改善置换', join([recorded(floor) && '所在楼层 ' + floor, recorded(parking) && '车位比 ' + parking])),
    row('购置用途分析', '出租持有', rentalAdvice(rentPrices, target.areaSqm, adoptedTotal, true))
  ] : [
    row('购置用途分析', '刚需自住', join(['本次为小区参考估价', market.schoolDistance != null ? '学校距离约 ' + market.schoolDistance + ' 米' : '学校距离待核实']) + '。现场核对房间采光与通勤时长，有入学需求时另查当年招生范围及资格。'),
    row('购置用途分析', '改善置换', join(['先选定拟购楼栋和户型', parking ? '车位比 ' + parking : '车位比待核实']) + '。看房时核对电梯等候时间、停车权属与费用，并把两套房的交付日期列入资金安排。'),
    row('购置用途分析', '出租持有', rentalAdvice(rentPrices, null, null))
  ]
  if (house && !market.comparables) advice.push(...comparableAdvice(target, match, sale, adoptedUnit, updated))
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
  if (house ? adoptedModel : r.status === 'model_estimate' || review && r.modelEstimate) {
    const group = review ? 'AI购房分析（待复核）' : 'AI购房分析'
    if (candidate.summary || r.summary) prices.push(row(review ? 'AI价格分析（待复核）' : 'AI价格分析', '价格判断', r.summary || candidate.summary))
    const purposeLabels = { '刚需': '刚需自住', '刚需自住': '刚需自住', '改善': '改善置换', '改善置换': '改善置换', '出租': '出租持有', '出租持有': '出租持有' }
    for (const opinion of buyerRows(group, r.buyerAdvice || candidate.buyerAdvice)) {
      const purpose = advice.find(it => it.label === purposeLabels[opinion.label])
      if (purpose) purpose.note = (review ? 'AI补充意见（待复核）：' : 'AI补充意见：') + opinion.value
      else advice.push(opinion)
    }
    if (r.disposalAdvice || candidate.disposalAdvice) advice.push(row(group, '卖方与处置建议', (r.disposalAdvice || candidate.disposalAdvice).replace(/^卖方或银行处置[：:]/, '')))
  }
  if (!house && missing.length) advice.push(row('签约前核验', '资料缺项', missing.join('、')))
  if (house && (attr.occupancy || attr.deliveryStatus)) {
    advice.push(row('房屋使用情况', '占用与交付', join([recorded(attr.occupancy), recorded(attr.deliveryStatus)])))
  }
  const budget = house ? (finance?.ready ? [row('购房预算', '测算口径', '以下贷款和税费金额按列出的预算总价、贷款条件及税率测算。')] : []) : [row('购房预算', '测算口径', '小区估价提供每平方米参考单价。本节以用户确认的拟购总价计算月供和税费。')]
  for (const [group, key] of [['贷款测算', 'loanRows'], ['交易税费', 'taxRows']]) {
    if (finance && finance.ready) {
      for (const it of finance[key]) budget.push(row(group, !house && it.label === '预算总价' ? '拟购预算总价' : it.label, it.value))
    } else if (!house) budget.push(row(group, '预算状态', '待完成本次评估的预算确认'))
  }
  if (!house || finance?.ready) budget.push(row('如何使用这份预算', '测算条件', '月供按预算总价、贷款方式、期限和利率测算。税费合计包括契税、增值税及附加、个人所得税。'),
    row('如何使用这份预算', '价格资料日期', updated || '未记录'),
    row('如何使用这份预算', '签约前确认', '贷款以银行审批为准，实际税费以申报核定为准。合同中请写清税费承担方和交付条件。'))
  const detail = valuationDetails(r)
  const { charts: observations, dateCharts } = observationCharts(evidence, chartText, asOfDay)
  if (hasFactorProfile) detail.push(...factorDetails)
  const sections = [
    { number: '01', title: '估价结论与房产概况', items: overview },
    { number: '02', title: '估价结果', heading: '价格分析与可比房源', items: prices, charts: [comparisonChart, quarterly].filter(Boolean) },
    { number: '03', title: house ? '购置用途分析' : '购置建议与核验事项', items: advice },
    { number: '04', title: '贷款测算与交易税费', items: budget },
    ...(detail.length || observations.length ? [{ number: '附录', title: '市场参考明细', items: detail, charts: observations, dateCharts }] : [])
  ]
  // Only this customer-facing projection is cleaned. The archived valuation,
  // including every original ID and AI response, stays available for review.
  if (priceInsight) priceInsight.value = clean(priceInsight.value)
  for (const section of sections) {
    section.items = section.items.filter(item => ![item.group, item.label, item.value].some(mentionsPeerPricing))
      .map(item => ({ ...item, group: clean(item.group), label: clean(item.label), value: clean(item.value), note: clean(item.note) }))
      .filter(item => (item.value && item.value !== NA) || item.note || item.emphasis)
    if (house) {
      section.items = section.items.filter(item => recorded(item.group) && recorded(item.label) && recorded(item.value))
        .map(item => ({ ...item, note: recorded(item.note) }))
    }
  }
  const keyFacts = [[avgLabel, number(avg, ' 元/㎡')], house ? ['所在楼层', clean(floor) || NA] :
    ['小区楼栋', countText(facts.buildingCount, '栋') || NA], ['车位比', clean(parking) || NA], ['房龄', age]]
  const title = (house ? recorded(clean(target.name)) : clean(target.name)) || (house ? '单套房产' : '小区参考')
  return {
    valuationId: r.valuationId || '', isDemo: demo, demoLabel: demo ? '演示数据 · 仅用于功能验证' : '',
    valuationSnapshot: r, reportKind: house ? '单套房估价报告' : '小区参考估价报告',
    title, subtitle: clean(factsList([...new Set([target.city, target.district, title, facts.address || (facts.areaLocation ? '片区 ' + facts.areaLocation : '')])])),
    updatedAt: clean(updated) || (house ? '' : '未记录'), generatedAt: time(r.generatedAt), chart, missing: house ? [] : missing, priceInsight: priceInsight?.value ? priceInsight : null,
    valuationSummary: { status, source, trial,
      askingUnitPrice: house && target.listingUnitPrice > 0 ? number(target.listingUnitPrice) : '',
      askingTotalWan: house && target.listingUnitPrice > 0 && target.areaSqm > 0 ? (target.listingUnitPrice * target.areaSqm / 10000).toFixed(2) : '', unitPrice: number(adoptedUnit), totalPrice: house ? number(adoptedTotal, ' 元') : '小区参考，不计算总价' },
    keyFacts: house ? keyFacts.filter(([, value]) => recorded(value)) : keyFacts,
    sections: sections.filter(section => (!house && section.number !== '附录') || section.items.length || section.charts?.length || section.number === '01')
  }
}
function numberPercent(v) { return Math.round(v * 10000) / 100 + '%' }
module.exports = { collectValuation, READY_STATUSES }
