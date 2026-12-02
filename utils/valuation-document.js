// All figures and model opinions belong to this valuation. Page state may contain
// a newer selection. Additional inputs require a matching budget or guide score.
const { customerTextFor, mainComparison } = require('./valuation-customer-text.js')
const { READY_STATUSES } = require('./valuation-result.js')
const STATUS = { model_estimate: '已采用AI估价', needs_review: 'AI意见待复核', rule_only: '按房产资料测算', insufficient_data: '资料不足，暂无法估价' }
const SOURCE = { model: 'AI估价', rule: '按估价规则测算' }
const KIND = { sale_deal: '普通成交', auction_deal: '法拍成交', listing: '出售挂牌', rent: '出租挂牌', community_reference: '小区均价', filing_reference: '备案参考' }
const MISSING = { areaSqm: '单套面积', floor: '所在楼层', totalFloors: '总楼层', rooms: '户型', orientation: '朝向', decoration: '装修', propertyType: '房屋性质', occupancy: '占用情况', deliveryStatus: '交付条件', saleDeals: '普通成交记录', marketPriceReference: '可参考的市场价格', buildYear: '建成年份', ceilingHeightM: '建筑层高', elevator: '电梯', managementGrade: '物业服务情况', bedrooms: '居室数', parking: '车位比', '装修情况': '装修', '装修状况': '装修' }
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
  return row(KIND[e.kind] || '其他市场参考', e.date || '日期待核实',
    join([number(e.unitPrice, e.kind === 'rent' ? ' 元/㎡/月' : ' 元/㎡'), ...features]))
}

function valuationDetails(report) {
  const detail = [], evidence = report.evidence || []
  const target = report.target || {}, candidate = report.modelEstimate || {}
  const modelGroup = report.status === 'needs_review' ? '房屋条件分析（AI意见待复核）' : '房屋条件分析'
  for (const adjustment of candidate.adjustments || []) {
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
  for (const [key, label] of measures) {
    if (!(market[key] > 0)) continue
    let note = ''
    if (key === 'recentDealAvg') note = join([market.recentDealSource === 'same_bedroom_sale_evidence' ? '与本套居室数相同' : '', market.dealCount > 0 ? market.dealCount + ' 笔成交' : ''])
    if (['listingP25', 'listingMedian'].includes(key) && market.listingSampleCount > 0) note = '按 ' + market.listingSampleCount + ' 条挂牌计算'
    if (key === 'listingP25' && market.listingSampleCount === 1 && market[key] === market.listingMedian) continue
    detail.push(row('小区价格统计', label, number(market[key], key === 'rentPerSqm' ? ' 元/㎡/月' : ' 元/㎡'), { note }))
  }
  for (const kind of new Set(evidence.map(e => e.kind))) {
    for (const e of evidence.filter(e => e.kind === kind)) detail.push(evidenceDetail(e))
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
    else if (!/^[A-Z][A-Z0-9_]+(?:[:：]|$)/.test(warning)) detail.push(row('使用这些资料时', '资料限制', warningLabels[warning] || warning))
  }
  for (const k of report.knowledgeUsed || []) {
    if (k.title && (k.summary || k.content)) detail.push(row('相关资料', k.title, k.summary || k.content))
  }
  if (missingSource) detail.push(row('使用这些资料时', '政策与税费', (unverifiedTitles.size ? Array.from(unverifiedTitles, t => '《' + t + '》').join('、') : '部分参考资料') + '的发布出处仍待核实。涉及限购、入学或纳税时，请在签约前向当地主管部门确认。'))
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
  if (!READY_STATUSES.includes(r.status)) throw new Error('评估尚未完成，暂不能导出')
  const target = r.target || {}, attr = target.attributes || {}, facts = r.communityFacts || {}
  const market = r.market || {}, baseline = r.baseline || {}, match = market.roomComparison || {}
  const candidate = r.modelEstimate || {}, review = r.status === 'needs_review', house = target.type === 'house'
  const status = STATUS[r.status], source = SOURCE[r.effectiveSource] || '暂无采用价格'
  const clean = customerTextFor(r)
  const fallback = r.status === 'rule_only' ? (r.fallbackReason === 'MODEL_TIMEOUT' ? 'AI估价超时，本次未取得分析结果，采用规则测算的参考价。' : '本次未取得可采用的AI估价，按房产资料测算参考价。') :
    r.status === 'insufficient_data' ? '现有价格资料不足，暂无法给出可靠的估价。' : ''
  const evidence = r.evidence || [], quality = r.dataQuality || {}
  const missing = [...new Set([...(r.missingFields || []), ...(candidate.missingFields || [])].map(k => MISSING[k] || clean(k)).filter(k => k && /[^\x00-\x7f]/.test(k)))]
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
  const overrideNames = Object.keys(target.overrides || {}).map(key => MISSING[key] || (/[^\x00-\x7f]/.test(key) ? clean(key) : '')).filter(Boolean)
  const sale = evidence.filter(e => e.kind === 'sale_deal')
  const salePrices = sale.map(e => e.unitPrice).filter(v => Number.isFinite(v) && v > 0)
  const rentPrices = evidence.filter(e => e.kind === 'rent').map(e => e.unitPrice).filter(v => Number.isFinite(v) && v > 0)
  const saleSummary = salePrices.length ? salePrices.length + ' 条普通成交样本，单价 ' + number(Math.min(...salePrices)) + '–' + number(Math.max(...salePrices), ' 元/㎡') : '本次未取得可逐套比较的普通成交'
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
  const priceInsight = mainComparison(target, match, sale, house)
  if (house && target.listingUnitPrice > 0) {
    const listed = target.areaSqm > 0 ? '按本套面积折合 ' + (target.listingUnitPrice * target.areaSqm / 10000).toFixed(2) + ' 万元。' : ''
    const difference = gap === null ? '' : gap === 0 ? '业主报价与报告参考单价相同。' :
      '业主报价比报告参考单价' + (gap > 0 ? '高 ' : '低 ') + number(Math.abs(target.listingUnitPrice - r.effectiveUnitPrice), ' 元/㎡') + '（' + Math.abs(gap) + '%）。'
    overview.unshift(row('价格对照', '业主报价', number(target.listingUnitPrice, ' 元/㎡') + '，' + listed + difference, { emphasis: true }))
  }
  if (baseline.marketBasis || baseline.marketBase > 0) {
    const parts = baseline.marketComponents || []
    const complete = parts.length && parts.every(c => c.source && Number.isFinite(c.unitPrice) && c.unitPrice > 0 && Number.isFinite(c.weight) && c.weight >= 0 && c.weight <= 1)
    const terms = complete ? parts.map(c => c.source + ' ' + number(c.unitPrice, ' 元/㎡') + ' × ' + numberPercent(c.weight)).join(' + ') : ''
    overview.push(row('价格是怎么算的', '基础参考价', number(baseline.marketBase, ' 元/㎡'),
      { note: terms || (baseline.marketBase > 0 ? '这次估价未记录各项价格所占的比重。' : '') }))
    if (baseline.feature && baseline.feature.adjustmentPct) {
      const cap = baseline.cappedByFiling ? '，按备案参考价封顶至 ' + number(r.baselineUnitPrice, ' 元/㎡') : ''
      overview.push(row('价格是怎么算的', '房屋条件调整', '按已核实的房产条件调整 ' + baseline.feature.adjustmentPct + cap + '，测算单价为 ' + number(r.baselineUnitPrice, ' 元/㎡') + '。'))
    }
  } else overview.push(row('价格是怎么算的', '小区实际成交', saleSummary))
  if (fallback) overview.push(row('价格是怎么算的', '估价说明', fallback))

  const chart = [['baseline', '规则测算价', r.baselineUnitPrice], ['model', 'AI估价' + (review ? '（待复核）' : ''), r.modelUnitPrice], ['effective', '报告参考价', r.effectiveUnitPrice]].map(([key, label, raw]) => ({ key, label, amount: raw > 0 ? raw : null, value: number(raw) }))
  const prices = [row('价格对照', '报告参考价', number(r.effectiveUnitPrice, ' 元/㎡'), { emphasis: true,
    note: house && r.totalPriceYuan > 0 ? '整套 ' + number(r.totalPriceYuan, ' 元') : '' })]
  if (r.baselineUnitPrice > 0 && r.effectiveSource !== 'rule') prices.push(row('价格对照', '规则测算价', number(r.baselineUnitPrice, ' 元/㎡')))
  if (r.modelUnitPrice > 0 && r.effectiveSource !== 'model') {
    const aiTotal = house && candidate.totalPriceYuan > 0 && candidate.totalPriceYuan !== r.totalPriceYuan ? '整套 ' + number(candidate.totalPriceYuan, ' 元') : ''
    prices.push(row('价格对照', review ? 'AI估价（待复核）' : 'AI参考价', r.modelUnitPrice === r.effectiveUnitPrice ? '与报告参考单价相同' : number(r.modelUnitPrice, ' 元/㎡'), { note: aiTotal }))
  }
  if (r.priceRange) prices.push(row('价格对照', '报告参考区间', span(r.priceRange)))
  if (review && candidate.priceRange) prices.push(row('价格对照', 'AI参考区间（待复核）', span(candidate.priceRange)))
  const reasons = [...new Set((r.reviewReasons || []).map(clean).filter(Boolean))]
  if (reasons.length) prices.push(row('价格对照', '如何理解AI估价', reasons.join(' ')))
  const counts = ['sale_deal', 'auction_deal', 'listing', 'rent'].map(k => [KIND[k], evidence.filter(it => it.kind === k).length]).filter(([, n]) => n > 0).map(([kind, n]) => kind + ' ' + n + ' 条')
  if (counts.length) prices.push(row('可比较的市场记录', '小区成交与挂牌', counts.join(' / ')))
  if (match.targetBedrooms) prices.push(row('可比较的市场记录', '相同居室数', '本套 ' + match.targetBedrooms + ' 室，' + (match.usedCount > 0 ? '选用 ' + match.usedCount + ' 笔同居室成交作比较。' : '暂用小区整体资料作参考。')))
  const latest = sale.map(e => e.date).filter(v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)).sort().pop()
  if (latest && updated) {
    const days = (Date.parse(updated.slice(0, 10)) - Date.parse(latest)) / 86400000
    if (Number.isInteger(days) && days >= 0) prices.push(row('可比较的市场记录', '最近一笔成交', latest + '，距本次估价数据日期 ' + days + ' 天。'))
  }
  const picks = sampleSelection(evidence, match)
  for (const e of picks) {
    const subject = join([e.date || '日期待核实', e.areaSqm ? number(e.areaSqm, ' ㎡') : '', e.bedrooms ? e.bedrooms + ' 室' : '', e.floor, number(e.unitPrice, e.kind === 'rent' ? ' 元/㎡/月' : ' 元/㎡')])
    prices.push(row('选取的比较实例', KIND[e.kind], subject))
  }
  if (!picks.length) prices.push(row('可比较的市场记录', '逐套价格', '本次未取得有金额的逐套成交或挂牌记录。'))
  for (const f of baseline.factors || []) {
    const effect = { '中性': '本次价格不作调整', '同居室选样': '优先比较相同居室数的房源', '未单独调价': '未单独调整价格', '可比选样': '用于选择可比较房屋', '计入位置分': '已计入地段条件' }
    prices.push(row('哪些条件影响价格', f.label, join([f.value, effect[f.effect] || f.effect, f.detail])))
  }
  if (baseline.incomeValue > 0) prices.push(row('其他估价参考', '按租金测算的单价', number(baseline.incomeValue, ' 元/㎡'), {note: baseline.incomeWeight === 0 ? '仅用于了解租金水平，本次房价未计入这项结果。' : ''}))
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
  if (r.status === 'model_estimate' || review && r.modelEstimate) {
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
  budget.push(row('如何使用这份预算', '测算条件', '月供按本次确认的预算总价、贷款方式、期限和利率计算。税费合计包括契税、增值税及附加、个人所得税。'),
    row('如何使用这份预算', '价格资料日期', updated || '未记录'),
    row('如何使用这份预算', '签约前确认', '贷款以银行审批为准，实际税费以申报核定为准。合同中请写清税费承担方和交付条件。'))
  const detail = valuationDetails(r)
  const sections = [
    { number: '01', title: '估价结论与房产概况', items: overview },
    { number: '02', title: '估价结果', heading: '价格分析与可比房源', items: prices },
    { number: '03', title: '购置建议与核验事项', items: advice },
    { number: '04', title: '贷款测算与交易税费', items: budget },
    ...(detail.length ? [{ number: '附录', title: '市场参考明细', items: detail }] : [])
  ]
  // Only this customer-facing projection is cleaned. The archived valuation,
  // including every original ID and AI response, stays available for review.
  if (priceInsight) priceInsight.value = clean(priceInsight.value)
  for (const section of sections) {
    section.items = section.items.map(item => ({ ...item, group: clean(item.group), label: clean(item.label), value: clean(item.value), note: clean(item.note) }))
      .filter(item => (item.value && item.value !== NA) || item.note || item.emphasis)
  }
  const title = clean(target.name) || (house ? '单套房产' : '小区参考')
  return {
    valuationId: r.valuationId || '', isDemo: demo, demoLabel: demo ? '演示数据 · 仅用于功能验证' : '',
    valuationSnapshot: r, reportKind: house ? '单套房估价报告' : '小区参考估价报告',
    title, subtitle: clean(join([...new Set([target.city, target.district, title, facts.address || (facts.areaLocation ? '片区 ' + facts.areaLocation : '')])])),
    updatedAt: clean(updated) || '未记录', generatedAt: time(r.generatedAt), chart, missing, priceInsight,
    valuationSummary: { status, source, unitPrice: number(r.effectiveUnitPrice), totalPrice: house ? number(r.totalPriceYuan, ' 元') : '小区参考，不计算总价' },
    keyFacts: [[avgLabel, number(avg, ' 元/㎡')], ['所在楼层', clean(floor) || NA], ['车位比', clean(parking) || NA], ['房龄', age]],
    sections: sections.filter(section => section.number !== '附录' || section.items.length)
  }
}
function numberPercent(v) { return Math.round(v * 10000) / 100 + '%' }
module.exports = { collectValuation, READY_STATUSES }
