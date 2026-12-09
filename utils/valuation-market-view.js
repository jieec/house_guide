// Project one saved comparison into the mobile preview and the exported report.
// Only the server classifies a record or chooses a price. Reopening an older
// estimate must never assign it a new comparable, basis, or valuation date.
const { customerTextFor } = require('./valuation-customer-text.js')

const TIER_LABELS = { primary: '主要可比', secondary: '辅助对照', background: '市场背景' }
const validPrice = n => Number.isFinite(n) && n > 0
const text = values => values.filter(Boolean).join('；')
const row = (label, value) => ({ label, value })

// Show one compact set of comparison criteria. Community statistics do not
// describe the floor, orientation or finish of a particular apartment.
function profileRows(profile, house, floorConflict) {
  if (!profile) return []
  const groups = [
    ['本套面积与居住条件', house ? [
      ['areaBand', '建筑面积档'], ['orientation', '朝向'], ['westExposure', '西晒'],
      ['floorBand', '所在楼层'], ['decoration', '装修档次']
    ] : []],
    ['学校与就医', [
      ['primarySchoolTier', '小学类别'], ['juniorSchoolTier', '初中类别'],
      ['hospitalDistanceM', '最近医院', ' 米']
    ]],
    ['物业、车位与开发商', [
      ['managementTier', '物业类型'], ['managementStars', '物业服务', ' 星'],
      ['parkingPerHousehold', '每户车位', ' 个'], ['developerType', '开发商类型']
    ]]
  ]
  const rows = [], missing = []
  for (const [label, fields] of groups) {
    const confirmed = []
    for (const [key, name, unit] of fields) {
      const value = profile[key]
      if (value === undefined || value === null || value === '') { missing.push(name); continue }
      const displayValue = typeof value === 'number' && !Number.isInteger(value) ? '约 ' + Number(value.toFixed(3)) : value
      let detail = name + ' ' + displayValue + (unit || '')
      if (key === 'floorBand' && floorConflict) detail += '（资料有冲突，待核实）'
      if (key === 'hospitalDistanceM' && profile.hospitalWithin3km) detail += profile.hospitalWithin3km === '是' ? '（3 公里以内）' : '（超过 3 公里）'
      if (key === 'parkingPerHousehold' && profile.parkingBand) detail += '（' + profile.parkingBand + ' 位/户）'
      confirmed.push(detail)
    }
    if (confirmed.length) rows.push(row(label, text(confirmed)))
  }
  if (missing.length) rows.push(row('对照条件待补', missing.join('、')))
  return rows
}

function comparisonNote(item) {
  const reasons = [...(item.comparisonReasons || [])]
  const matched = item.comparisonMatchedFactors || []
  const different = (item.comparisonKnownFactors || []).filter(label => !matched.includes(label))
  if (matched.length) reasons.push('与本套同档：' + matched.join('、'))
  if (different.length) reasons.push('分档不同：' + different.join('、'))
  return text(reasons)
}

function marketView(report) {
  const target = report.target || {}, attr = target.attributes || {}
  const market = report.market || {}, baseline = report.baseline || {}
  const comparables = market.comparables
  const profile = target.comparisonProfile || market.factorProfile
  const band = profile?.floorBand || attr.floorBand
  const sourceBand = /^(低|中|高)(?:楼?层)?$/.exec(String(attr.floor || '').trim())
  const floorFactor = (baseline.factors || []).find(f => f.key === 'floorBand')
  const floorConflict = Boolean(baseline.feature?.floorConflict || floorFactor?.effect?.includes('冲突') ||
    (sourceBand && band && sourceBand[1] !== band))
  const updatedHouse = target.type === 'house' && (comparables || profile || baseline.priceQualification)
  const floorBand = updatedHouse && band ? band + '楼层' : ''
  const sourceFloor = attr.floor == null || attr.floor === '' ? '' : /^\d+$/.test(String(attr.floor)) ? '第 ' + attr.floor + ' 层' : String(attr.floor)
  const recordedFloor = text([sourceFloor, attr.totalFloors && '共 ' + attr.totalFloors + ' 层'])
  const floorNote = floorConflict ? text(['填报层段' + (floorBand || '待核'), recordedFloor && '房源标注' + recordedFloor, '层段资料有冲突，须核实']) : ''
  const clean = customerTextFor(report, { hidePeerPricing: true })
  const house = target.type === 'house'
  const trial = house && baseline.priceQualification === 'indicative_only'
  const cleanRows = rows => rows.map(r => row(clean(r.label), clean(r.value))).filter(r => r.value)
  let insight = null
  if (house && comparables) {
    const primary = (comparables.primarySaleIds || []).length, secondary = (comparables.secondarySaleIds || []).length
    const tierCounts = '主要可比成交 ' + primary + ' 笔，另有 ' + secondary + ' 笔辅助成交。'
    const used = (baseline.selectedSaleIds || comparables.preferredSaleIds || comparables.primarySaleIds || []).length
    const explanation = trial ? (validPrice(report.effectiveUnitPrice) ? '当前仅给出规则试算。' : '暂无法给出价格。') + '请补充同一期、同类且面积接近的近期成交后再核价。' :
      baseline.priceQualification === 'comparable_sales' ? '本次基价采用其中 ' + used + ' 笔条件接近的成交中位单价。' : ''
    insight = { label: trial ? '成交依据有限，价格待复核' : '成交定价依据', value: tierCounts + explanation }
  }
  const ref = market.referenceInfo
  const sourceRows = []
  if (ref && validPrice(ref.unitPrice)) {
    const scope = ref.scopeLabel || '统计范围待核'
    const listingSource = market.communityAvgSource === 'listing_average'
    const period = ref.periodStart && ref.periodEnd ? '统计期 ' + ref.periodStart + ' 至 ' + ref.periodEnd : '统计周期未披露'
    sourceRows.push(row(listingSource ? '挂牌参考从哪里来' : '平台价格从哪里来', text([ref.sourceLabel || '来源待核', ref.sourceProject, scope,
      ref.unitPrice + ' 元/㎡', ref.updatedAt ? '记录更新于 ' + ref.updatedAt : '记录更新时点待核', period])))
  }
  if ((comparables || market.referenceInfo) && market.listingSampleCount > 0 && validPrice(market.listingMedian)) {
    const n = market.listingSampleCount
    sourceRows.push(row(n === 1 ? '一套挂牌参考' : '出售挂牌参考', text([market.listingScopeLabel,
      n + ' 套卖方报价，' + (n === 1 ? '单价 ' : '中位单价 ') + market.listingMedian + ' 元/㎡', '实际成交金额待核实'])))
  }
  const conditionRows = []
  if (floorNote) conditionRows.push(row('楼层记录核对', floorNote))
  if (house && comparables) {
    const phase = attr.phase || comparables.targetPhase
    conditionRows.push(row('期区及楼栋', text([phase || '期区待核实', attr.building || '楼栋待核实',
      attr.deliveryYear && attr.deliveryYear + ' 年交付', attr.buildYear ? attr.buildYear + ' 年建成' : '本栋建成年份待核实'])))
    conditionRows.push(row('装修与现状', text([attr.decoration || '装修标准待核实', attr.renovationYear && attr.renovationYear + ' 年装修',
      attr.renovationCondition || '目前维护状况待核实'])))
    conditionRows.push(row('朝向与采光', text([attr.orientation ? '房源标注' + attr.orientation : '朝向待核实',
      attr.daylighting ? '采光记录：' + attr.daylighting : '客厅采光、楼间距及前方遮挡待实看'])))
    conditionRows.push(row('学校与学位', text([Number.isFinite(market.schoolDistance) && '最近学校约 ' + market.schoolDistance + ' 米',
      attr.schoolZone ? '招生范围记录：' + attr.schoolZone : '该楼栋当年招生范围待核实',
      attr.schoolEligibility ? '本户学位记录：' + attr.schoolEligibility : '本户入学资格待核实'])))
  }
  const groups = house ? [] : market.phaseGroups || []
  const groupRows = groups.filter(g => g.saleCount > 0 || g.listingCount > 0).map(g => {
    const price = (label, count, median, unit) => label + ' ' + count + unit +
      (validPrice(median) && count > 0 ? '，' + (count > 1 ? '中位单价 ' : '单价 ') + median + ' 元/㎡' : '')
    return row([(g.phase || '期区待核'), (g.product || '产品类型待核'), g.areaBand].filter(Boolean).join(' · '),
      text([price('普通成交', g.saleCount || 0, g.saleMedian, ' 笔'), price('出售挂牌', g.listingCount || 0, g.listingMedian, ' 套')]))
  })
  const trend = market.trendInfo
  const trendRows = []
  if (trend) {
    const quarters = (trend.quarters || []).filter(q => q.count > 0 && validPrice(q.medianUnitPrice))
    trendRows.push(row('成交走势覆盖', text([trend.scopeLabel, trend.startDate && trend.endDate && (trend.startDate + ' 至 ' + trend.endDate),
      '收录普通成交 ' + (trend.saleCount || 0) + ' 笔', trend.limitation || (!trend.hasThreeYearCoverage && '现有成交不足以描述完整三年走势')])))
    for (const q of quarters) {
      const label = String(q.period).replace(/^(\d{4})-Q([1-4])$/, '$1 年第 $2 季度')
      trendRows.push(row(label, q.count + ' 笔成交，' + (q.count === 1 ? '单价 ' : '中位单价 ') + q.medianUnitPrice + ' 元/㎡'))
    }
    trendRows.push(row('片区与未来走势', '本次缺少片区同期成交、经济及政策资料，暂无依据判断未来涨跌。'))
  }
  const contributions = (baseline.feature?.contributions || []).filter(c => Number.isFinite(c.percentagePoints) && c.percentagePoints !== 0)
  const adjustmentDetail = text(contributions.map(c => {
    const points = Math.abs(c.percentagePoints)
    const amount = points < 0.01 ? '不足 0.01' : '约 ' + Number(points.toFixed(2))
    return c.label + (c.detail ? '（' + c.detail + '）' : '') + (c.percentagePoints > 0 ? '增加' : '减少') + amount + ' 个百分点'
  }))
  const unavailable = { MODEL_TIMEOUT: 'AI 分析超时，本次没有取得模型意见。', MODEL_DISABLED: '本次未启用 AI 分析。',
    MODEL_NOT_CONFIGURED: '本次未连接 AI 服务。', MODEL_VALIDATION_FAILED: '本次 AI 回复未通过核验。' }
  const modelAvailability = trial && report.status === 'rule_only' ? unavailable[report.fallbackReason] || '本次未取得可用的 AI 分析。' : ''
  return { trial, insight, modelAvailability, floorBand, floorConflict, adjustmentDetail: clean(adjustmentDetail), sourceRows: cleanRows(sourceRows),
    profileRows: cleanRows(profileRows(profile, house, floorConflict)),
    conditionRows: cleanRows(conditionRows), groupRows: cleanRows(groupRows), trendRows: cleanRows(trendRows) }
}

function comparisonLabel(item) {
  return TIER_LABELS[item.comparisonTier] || ''
}

module.exports = { marketView, comparisonLabel, comparisonNote }
