const RULE_VERSION = 'baseline-v5.1'

function positive(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= Number.MAX_SAFE_INTEGER ? value : null
}

function asNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const match = value.replace(/,/g, '').match(/[\d.]+/)
  return match && Number.isFinite(Number(match[0])) ? Number(match[0]) : null
}

function roundedPrice(value) {
  const rounded = Math.round(value)
  return Number.isSafeInteger(rounded) && rounded > 0 ? rounded : null
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value))
}

// ===== V5 特征修正：楼层 30% + 车位 15% + 位置 55%，上限 ±5% =====
const FEATURE_WEIGHTS = { floor: 0.30, parking: 0.15, location: 0.55, max: 0.05 }

function floorPositionScore(target) {
  const attributes = target && target.attributes || {}
  const explicitFloor = /^第?(-?\d{1,3})(?:层)?$/.exec(String(attributes.floor === undefined || attributes.floor === null ? '' : attributes.floor).trim())
  const explicitTotal = /^共?(\d{1,3})(?:层)?$/.exec(String(attributes.totalFloors === undefined || attributes.totalFloors === null ? '' : attributes.totalFloors).trim())
  const floor = explicitFloor ? Number(explicitFloor[1]) : null
  const totalFloor = explicitTotal ? Number(explicitTotal[1]) : null
  if (!floor || !totalFloor || floor > totalFloor) return { score: 0, floor, totalFloor }
  const position = floor / totalFloor
  let score = 0
  if (position < 0.20) score = -0.80
  else if (position < 0.35) score = -0.55
  else if (position < 0.50) score = -0.25
  else if (position < 0.75) score = 0.15
  else if (position < 0.90) score = 0.50
  else score = 0.10
  return { score, floor, totalFloor }
}

function parkingRatio(parking, householdCount) {
  const count = /^(\d+)(?:个|位)?\s*[（(]/.exec(String(parking || '').replace(/,/g, ''))
  const households = /^(\d+)户?$/.exec(String(householdCount || '').trim().replace(/,/g, ''))
  if (count && households && Number(households[1]) > 0) {
    return { value: Number(count[1]) / Number(households[1]), source: '车位总数÷总户数' }
  }
  const match = String(parking || '').match(/(\d+(?:\.\d+)?)\s*[:：]\s*(\d+(?:\.\d+)?)/)
  const ratio = match && Number(match[2]) > 0 ? Number(match[1]) / Number(match[2]) : null
  return { value: ratio, source: ratio === null ? '' : '沿用V5比例首项÷次项，待核实原表口径' }
}
function parkingScore(ratio) {
  if (ratio === null || ratio < 0) return 0
  if (ratio >= 1.2) return 0.80
  if (ratio >= 1.0) return 0
  if (ratio >= 0.8) return -0.20
  if (ratio >= 0.5) return -0.60
  return -1.0
}

function locationScore(market) {
  const grade = positive(asNumber(market.gradeScore))
  let score = grade ? (grade - 7.5) / 2.5 : 0
  const station = positive(asNumber(market.stationDistance))
  if (station) {
    if (station <= 500) score += 0.30
    else if (station <= 1000) score += 0.15
    else if (station > 1500) score -= 0.15
  }
  const school = positive(asNumber(market.schoolDistance))
  if (school && school <= 300) score += 0.15
  else if (school && school <= 800) score += 0.075
  const mall = positive(asNumber(market.mallDistance))
  if (mall && mall <= 500) score += 0.15
  else if (mall && mall <= 1000) score += 0.075
  const park = positive(asNumber(market.parkDistance))
  if (park && park <= 300) score += 0.10
  const hospital = positive(asNumber(market.hospitalDistance))
  if (hospital && hospital <= 1000) score += 0.10
  return clamp(score, -1, 1)
}

function featureAdjustment(context) {
  const target = context.target || {}
  const market = context.market || {}
  const floor = floorPositionScore(target)
  const parking = parkingRatio(market.parking, market.householdCount)
  const park = parkingScore(parking.value)
  const location = locationScore(market)
  const combined = clamp(
    FEATURE_WEIGHTS.floor * floor.score +
    FEATURE_WEIGHTS.parking * park +
    FEATURE_WEIGHTS.location * location,
    -1, 1
  )
  return {
    floorScore: floor.score,
    floor: floor.floor,
    totalFloor: floor.totalFloor,
    parking: market.parking || '',
    parkingRatio: parking,
    parkingScore: park,
    locationScore: location,
    combined,
    adjustment: combined * FEATURE_WEIGHTS.max
  }
}

function factorDetails(context, feature) {
  const { target = {}, market = {}, communityFacts = {} } = context
  const { attributes = {} } = target
  const room = market.roomComparison || {}
  const matched = room.matchedAttributes || []
  const count = room.usedCount || 0
  const parking = feature.parkingRatio
  const parkingDirection = feature.parkingScore > 0 ? '上调' : feature.parkingScore < 0 ? '下调' : '中性'
  const roomNote = room.targetBedrooms
    ? '同居室普通成交' + (room.matchedCount || 0) + '笔，选用' + count + '笔；同居室挂牌' + (room.matchedListingCount || 0) + '套。'
    : '单套居室数未核实或本次为小区参考，采用小区范围。'
  const school = positive(market.schoolDistance)
  return [
    { key: 'rooms', label: '居室户型', value: room.targetBedrooms ? room.targetBedrooms + '室' : '', effect: count || room.matchedListingCount ? '同居室选样' : '小区口径',
      detail: roomNote + '居室数用于比较样本，合理性与朝向另核。' },
    { key: 'parking', label: '车位比', value: parking.value === null ? '' : Number(parking.value.toFixed(3)) + '位/户',
      effect: parking.value === null ? '待核实' : parkingDirection, detail: parking.value === null ? '未取得可解析的车位供给数据。' : parking.source + '；纳入车位特征分，权重15%。' },
    { key: 'ceilingHeightM', label: '建筑层高', value: attributes.ceilingHeightM ? attributes.ceilingHeightM + '米' : '',
      effect: matched.includes('ceilingHeightM') ? '可比选样' : '未单独调价',
      detail: matched.includes('ceilingHeightM') ? '同居室成交中优先采用建筑层高相同的样本。' : '按明确记录的建筑层高比对，缺少可比测量值时不计独立溢价。' },
    { key: 'managementGrade', label: '物业管理', value: attributes.managementGrade || communityFacts.propertyCompany || '',
      effect: matched.includes('managementGrade') ? '可比选样' : '未单独调价',
      detail: matched.includes('managementGrade') ? '同居室成交中优先采用管理等级相同的样本。' : '仅明确管理分级可用于选样，公司名称和物业费不足以判断服务好坏。' },
    { key: 'school', label: '周边学校', value: school ? school + '米' : '', effect: school && school <= 800 ? '计入位置分' : school ? '中性' : '待核实',
      detail: school ? '最近学校距离已按位置规则处理一次，不代表入学资格或学区溢价。' : '缺少可核实的学校距离，学区和入学资格另行核实。' }
  ]
}

function computeBaseline(context) {
  const { market = {}, target = {} } = context
  const warnings = []
  const filingPrice = positive(market.filingPrice)
  const communityAvg = positive(market.communityAvg)
  const listingP25 = positive(market.listingP25)
  const listingMedian = positive(market.listingMedian)
  const listingValue = listingP25 ? listingP25 * 0.95 : null
  const dealCount = Number.isSafeInteger(market.dealCount) && market.dealCount > 0 ? market.dealCount : 0
  const deal = dealCount ? positive(market.recentDealAvg) : null

  // V4 法拍轨：保留原来的成交优先口径
  let basis = null
  let components = []
  if (deal && listingValue) {
    const dealWeight = dealCount >= 3 ? 0.8 : 0.5
    basis = 'recent_sales_and_listings'
    components = [
      { kind: 'sale_deal', unitPrice: deal, weight: dealWeight },
      { kind: 'listing', unitPrice: listingValue, weight: dealCount >= 3 ? 0.2 : 0.5 }
    ]
  } else if (deal) {
    basis = 'recent_sales'
    components = [{ kind: 'sale_deal', unitPrice: deal, weight: 1 }]
  } else if (listingValue) {
    basis = 'listings'
    components = [{ kind: 'listing', unitPrice: listingValue, weight: 1 }]
  } else if (communityAvg) {
    basis = 'community'
    components = [{ kind: 'community_reference', unitPrice: communityAvg * 0.85, weight: 1 }]
  }
  const v4UnitPrice = components.reduce((sum, component) => sum + component.unitPrice * component.weight, 0) || 0

  // Each selected input carries its weight so the explanation uses exactly the
  // inputs that produced marketBase. Keep the original V4 fields for saved reports.
  const isCommercial = /商业|商铺|办公|写字楼|厂房|工业/.test(target.propertyType || '')
  const fallbackSources = { sale_deal: '普通成交均价', listing: '挂牌P25×95%', community_reference: '小区均价×85%' }
  let marketBasis = '缺项回退沿用V4参考'
  let marketComponents = components.map(({ kind, unitPrice, weight }) => ({ source: fallbackSources[kind], unitPrice, weight }))
  if (!isCommercial && communityAvg && listingMedian) {
    marketBasis = '住宅市场加权'
    marketComponents = [
      { source: '小区均价', unitPrice: communityAvg, weight: 0.7 },
      { source: '挂牌中位', unitPrice: listingMedian, weight: 0.3 }
    ]
  } else if (isCommercial || !v4UnitPrice) {
    const sources = [['挂牌中位', listingMedian], ['挂牌均价', positive(market.listingAvg)]]
    if (isCommercial) sources.push(['小区均价', communityAvg])
    const selected = sources.find(([, value]) => value)
    if (selected) {
      marketBasis = isCommercial ? '商业市场单项参考' : '住宅缺项单项参考'
      marketComponents = [{ source: selected[0], unitPrice: selected[1], weight: 1 }]
    }
  }
  const marketBase = marketComponents.reduce((sum, item) => sum + item.unitPrice * item.weight, 0)

  const feature = featureAdjustment(context)
  const marketRaw = marketBase > 0 ? marketBase * (1 + feature.adjustment) : 0
  const roundedMarketValue = roundedPrice(marketRaw)
  // Results use integer yuan. Flooring a fractional ceiling keeps the result
  // below the filing price even when the market value rounds up.
  const cappedByFiling = filingPrice !== null && (marketRaw > filingPrice || roundedMarketValue > filingPrice)
  const unitPrice = cappedByFiling ? roundedPrice(Math.floor(filingPrice)) : roundedMarketValue
  const auctionUnitPrice = v4UnitPrice > 0 ? roundedPrice(v4UnitPrice * (1 + feature.adjustment)) : null
  const area = target.type === 'house' ? positive(target.areaSqm) : null
  const totalPriceYuan = unitPrice && area ? roundedPrice(unitPrice * area) : null
  if (!marketBase) warnings.push('缺少可用市场价格证据，未生成基准价')
  if (marketBase && !unitPrice) warnings.push('基准价格超出有效数值范围，未生成价格')
  if (unitPrice && area && !totalPriceYuan) warnings.push('评估总价超出有效数值范围，未生成总价')
  if (target.type === 'house' && (!feature.floor || !feature.totalFloor)) warnings.push('楼层/总层数缺失，楼层修正按中性')
  if (target.type === 'house' && feature.parkingRatio.value === null) warnings.push('车位比缺失，车位修正按中性')

  const rent = positive(market.rentPerSqm)
  const capRate = isCommercial ? 0.045 : 0.02
  const incomeValue = rent ? roundedPrice(rent * 12 * 0.95 / capRate) : null
  if (rent && !target.propertyType) warnings.push('物业类型未知，收益法资本化率暂按住宅参考参数计算')

  return {
    unitPrice,
    totalPriceYuan,
    method: unitPrice ? 'market_comparison' : 'insufficient_data',
    marketMethod: 'v5_feature_adjusted',
    factors: factorDetails(context, feature),
    basis,
    components,
    marketValue: roundedMarketValue,
    v4UnitPrice: v4UnitPrice || null,
    auctionUnitPrice,
    marketBasis: marketComponents.length ? marketBasis : '缺少市场价格依据',
    marketComponents,
    marketBase: roundedPrice(marketBase),
    feature: {
      adjustment: feature.adjustment,
      adjustmentPct: (feature.adjustment * 100).toFixed(1) + '%',
      floorScore: feature.floorScore,
      floor: feature.floor,
      totalFloor: feature.totalFloor,
      parkingScore: feature.parkingScore,
      locationScore: feature.locationScore
    },
    listingP25,
    listingMedian,
    recentDealAvg: deal,
    recentDealCount: deal ? dealCount : 0,
    recentDealSource: deal ? market.recentDealSource || null : null,
    filingPrice,
    cappedByFiling,
    incomeValue,
    capRate,
    incomeWeight: 0,
    ruleVersion: RULE_VERSION,
    warnings: [...new Set(warnings)]
  }
}

module.exports = { computeBaseline, RULE_VERSION }
